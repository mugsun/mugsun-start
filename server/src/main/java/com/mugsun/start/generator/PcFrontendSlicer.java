package com.mugsun.start.generator;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.mugsun.start.catalog.CatalogModels.Catalog;
import com.mugsun.start.catalog.CatalogModels.ModuleSpec;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceEntry;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * {@code mugsun-pc} 管理台前端裁剪与参数化生成器：
 * <ul>
 * <li>按 {@code catalog.json} 删除未选 {@code modules/{gis,track,ai}} 目录与对应 {@code pcNpmRemove} 依赖；</li>
 * <li>硬守卫绝不删除 {@code vite-plugin-static-copy}（{@code vite.config.ts} 顶层引用）；</li>
 * <li>同步更新 {@code package.json}、{@code index.html}、{@code src/config/index.ts}、{@code .env} 与 {@code .env.development}。</li>
 * </ul>
 */
@Component
public class PcFrontendSlicer {

	private static final String PROTECTED_PKG = "vite-plugin-static-copy";

	private static final Set<String> UPSTREAM_META_FILES = Set.of(
			"AGENTS.md",
			"CLAUDE.md",
			"CHANGELOG.md",
			"README_EN.md",
			"CONTRIBUTING.md",
			".gitleaks.toml");

	/**
	 * 已核实零引用的上游死图：
	 * {@code avatar5.webp} 与 {@code avatar10.webp} 被 {@code art-chat-window/index.vue} 静态 import 引用，必须保留。
	 */
	private static final Set<String> UNUSED_ASSETS = Set.of(
			"src/mock/json/chinaMap.json",
			"src/assets/images/3d/icon1.webp",
			"src/assets/images/avatar/avatar.webp",
			"src/assets/images/avatar/avatar1.webp",
			"src/assets/images/avatar/avatar2.webp",
			"src/assets/images/avatar/avatar3.webp",
			"src/assets/images/avatar/avatar4.webp",
			"src/assets/images/avatar/avatar6.webp",
			"src/assets/images/avatar/avatar7.webp",
			"src/assets/images/avatar/avatar8.webp",
			"src/assets/images/avatar/avatar9.webp");

	/**
	 * 判断 {@code pc} 仓库内某相对路径是否属于第一档通用死文件（任何模块/交付组合下均被剔除的上游研发垃圾）。
	 * <p>保留全部可选模块（{@code modules/{gis,track,ai}} 与对应单测）、{@code pnpm-lock.yaml}（全选模块时保留）、
	 * {@code Dockerfile}/{@code .dockerignore}、{@code scripts/offline-icons.extra.txt} 与已引用头像。
	 */
	public static boolean isBundleDeadFile(String rel) {
		if (rel == null || rel.isEmpty()) {
			return true;
		}
		if (UNUSED_ASSETS.contains(rel) || UPSTREAM_META_FILES.contains(rel)) {
			return true;
		}
		if (rel.startsWith("e2e") && rel.indexOf('/', 3) > 0) {
			return true;
		}
		if (rel.startsWith("playwright") && rel.endsWith(".config.ts") && rel.indexOf('/') < 0) {
			return true;
		}
		if (rel.startsWith("tests/unit/e2e/") || rel.startsWith("design-system/") || rel.startsWith(".github/")) {
			return true;
		}
		return rel.startsWith("scripts/") && !"scripts/offline-icons.extra.txt".equals(rel);
	}

	private static boolean startsWithAny(String path, List<String> prefixes) {
		for (String prefix : prefixes) {
			if (path.startsWith(prefix)) {
				return true;
			}
		}
		return false;
	}

	private static final Pattern TITLE_PATTERN = Pattern.compile("<title>[^<]*</title>");

	private static final Pattern SYSTEM_NAME_PATTERN = Pattern.compile("(systemInfo\\s*:\\s*\\{[\\s\\S]*?name\\s*:\\s*)'[^']*'");

	private final CatalogRepository catalogRepository;

	private final JsonMapper jsonMapper;

	public PcFrontendSlicer(CatalogRepository catalogRepository, JsonMapper jsonMapper) {
		this.catalogRepository = catalogRepository;
		this.jsonMapper = jsonMapper;
	}

	public void sliceInto(ResolvedGenerateRequest req, SourceArchive pcArchive, VirtualProject project,
			String prefix) {
		Catalog catalog = this.catalogRepository.get();

		// 1. 预计算未选模块裁剪目录与待删除 npm 依赖，装入上游文件时一步跳过通用死文件与未选模块
		List<String> excludedDirs = new ArrayList<>();
		Set<String> npmToRemove = new LinkedHashSet<>();
		for (ModuleSpec mod : catalog.modules().values()) {
			if (!req.hasModule(mod.id())) {
				String modDir = mod.pcModuleDir();
				excludedDirs.add(modDir.endsWith("/") ? modDir : modDir + "/");
				excludedDirs.add("tests/unit/" + mod.id() + "/");
				npmToRemove.addAll(mod.pcNpmRemove());
			}
		}
		npmToRemove.remove(PROTECTED_PKG);

		for (SourceEntry entry : pcArchive.listEntries()) {
			String rel = entry.path();
			if (isBundleDeadFile(rel) || startsWithAny(rel, excludedDirs)) {
				continue;
			}
			project.putSourceRef(prefix + rel, entry);
		}

		// 2. 裁剪依赖后移除过时 lockfile（由 pnpm install 重新锁定）
		if (!npmToRemove.isEmpty()) {
			project.remove(prefix + "pnpm-lock.yaml");
		}
		if (!req.deliveryOptions().dockerfile()) {
			project.remove(prefix + "Dockerfile");
			project.remove(prefix + ".dockerignore");
		}

		// 3. 精准改写 package.json（使用 Jackson 3）
		String pkgPath = prefix + "package.json";
		String pkgRaw = project.readText(pkgPath);
		if (pkgRaw != null) {
			project.putText(pkgPath, rewritePackageJson(pkgRaw, req.artifactId() + "-pc", npmToRemove));
			project.addKeyFile(pkgPath);
		}

		// 4. 更新 index.html 标题与描述
		String htmlPath = prefix + "index.html";
		String htmlRaw = project.readText(htmlPath);
		if (htmlRaw != null) {
			String escapedTitle = htmlEscape(req.name());
			String updated = TITLE_PATTERN.matcher(htmlRaw)
				.replaceFirst(Matcher.quoteReplacement("<title>" + escapedTitle + "</title>"));
			project.putText(htmlPath, updated);
		}

		// 5. 更新 src/config/index.ts 中的 systemInfo.name
		String cfgPath = prefix + "src/config/index.ts";
		String cfgRaw = project.readText(cfgPath);
		if (cfgRaw != null) {
			String safeName = escapeSingleQuote(req.name());
			String updated = SYSTEM_NAME_PATTERN.matcher(cfgRaw)
				.replaceFirst((mr) -> Matcher.quoteReplacement(mr.group(1) + "'" + safeName + "'"));
			project.putText(cfgPath, updated);
			project.addKeyFile(cfgPath);
		}

		// 6. 更新 .env 与 .env.development
		String envPath = prefix + ".env";
		String envRaw = project.readText(envPath);
		if (envRaw != null) {
			String updated = envRaw;
			updated = replaceEnvKey(updated, "VITE_PORT", "3006");
			for (ModuleSpec mod : catalog.modules().values()) {
				if (mod.pcEnvFlag() != null && !mod.pcEnvFlag().isBlank()) {
					updated = replaceEnvKey(updated, mod.pcEnvFlag(), Boolean.toString(req.hasModule(mod.id())));
				}
			}
			project.putText(envPath, updated);
			project.addKeyFile(envPath);
		}

		String envDevPath = prefix + ".env.development";
		String envDevRaw = project.readText(envDevPath);
		if (envDevRaw != null) {
			String updated = replaceEnvKey(envDevRaw, "VITE_API_PROXY_URL", "http://localhost:8080");
			project.putText(envDevPath, updated);
			project.addKeyFile(envDevPath);
		}
	}

	private String rewritePackageJson(String raw, String pkgName, Set<String> npmToRemove) {
		JsonNode root = this.jsonMapper.readTree(raw);
		if (!(root instanceof ObjectNode obj)) {
			return raw;
		}
		obj.put("name", pkgName);
		removeDeps(obj.get("dependencies"), npmToRemove);
		removeDeps(obj.get("devDependencies"), npmToRemove);
		return this.jsonMapper.writerWithDefaultPrettyPrinter().writeValueAsString(obj) + "\n";
	}

	private static void removeDeps(JsonNode section, Set<String> npmToRemove) {
		if (section instanceof ObjectNode deps) {
			for (String pkg : npmToRemove) {
				if (!PROTECTED_PKG.equals(pkg)) {
					deps.remove(pkg);
				}
			}
		}
	}

	private static String replaceEnvKey(String content, String key, String value) {
		Pattern p = Pattern.compile("(?m)^(" + Pattern.quote(key) + "\\s*=\\s*).*$");
		Matcher m = p.matcher(content);
		if (m.find()) {
			return m.replaceFirst((mr) -> Matcher.quoteReplacement(mr.group(1) + value));
		}
		return content + (content.endsWith("\n") ? "" : "\n") + key + " = " + value + "\n";
	}

	private static String htmlEscape(String s) {
		return s.replace("&", "&amp;")
			.replace("<", "&lt;")
			.replace(">", "&gt;")
			.replace("\"", "&quot;");
	}

	private static String escapeSingleQuote(String s) {
		return s.replace("\\", "\\\\").replace("'", "\\'");
	}

}
