package com.mugsun.start.generator;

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

	private static final List<String> UPSTREAM_META_FILES = List.of(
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
	private static final List<String> UNUSED_ASSETS = List.of(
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

		// 1. 装入上游源码轻量引用
		for (SourceEntry entry : pcArchive.listEntries()) {
			project.putSourceRef(prefix + entry.path(), entry);
		}

		// 2. 裁剪未选模块目录、对应单测目录并汇总需要从 package.json 删除的依赖包
		Set<String> npmToRemove = new LinkedHashSet<>();
		for (ModuleSpec mod : catalog.modules().values()) {
			if (!req.hasModule(mod.id())) {
				project.removeDirectory(prefix + mod.pcModuleDir());
				project.removeDirectory(prefix + "tests/unit/" + mod.id());
				npmToRemove.addAll(mod.pcNpmRemove());
			}
		}
		npmToRemove.remove(PROTECTED_PKG);

		// 2.1 第一档安全瘦身：剔除上游研发/E2E/元文件与经核实 0 引用死图（保留 scripts/offline-icons.extra.txt 供单测）
		for (String unused : UNUSED_ASSETS) {
			project.remove(prefix + unused);
		}
		String e2ePrefix = prefix + "e2e";
		String pwPrefix = prefix + "playwright";
		project.removeIf((p) -> {
			if (p.startsWith(e2ePrefix)) {
				int slash = p.indexOf('/', e2ePrefix.length());
				if (slash > 0) {
					return true;
				}
			}
			return p.startsWith(pwPrefix) && p.endsWith(".config.ts") && p.indexOf('/', pwPrefix.length()) < 0;
		});
		project.removeDirectory(prefix + "tests/unit/e2e");
		project.removeDirectoryExcept(prefix + "scripts/",
				Set.of(prefix + "scripts/offline-icons.extra.txt"));
		project.removeDirectory(prefix + "design-system/");
		for (String meta : UPSTREAM_META_FILES) {
			project.remove(prefix + meta);
		}

		// 多仓模式下移除上游自带 CI 与过时 lockfile（裁剪依赖后由 pnpm install 重新锁定）
		project.removeDirectory(prefix + ".github");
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
