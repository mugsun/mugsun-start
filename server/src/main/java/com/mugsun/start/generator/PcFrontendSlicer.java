package com.mugsun.start.generator;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.mugsun.start.catalog.CatalogModels.Catalog;
import com.mugsun.start.catalog.CatalogModels.ModuleSpec;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerationWarning;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceEntry;
import com.mugsun.start.web.MugsunRequestException;
import org.springframework.stereotype.Component;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;
import org.yaml.snakeyaml.error.YAMLException;
import tools.jackson.core.JacksonException;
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

	static final String PROTECTED_PKG = "vite-plugin-static-copy";

	static final String PNPM_INTEGRITY = "\\+sha(?:224\\.[0-9a-f]{56}|256\\.[0-9a-f]{64}"
			+ "|384\\.[0-9a-f]{96}|512\\.[0-9a-f]{128})";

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
	 * <p>保留全部可选模块（{@code modules/{gis,track,ai}} 与对应单测）、{@code pnpm-lock.yaml}（按依赖同步裁剪）、
	 * {@code Dockerfile}/{@code .dockerignore}、{@code scripts/offline-icons.extra.txt}、
	 * {@code scripts/prepare-dts.mjs}（{@code typecheck}/{@code lint}/{@code build} 前置声明生成脚本）与已引用头像。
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
		return rel.startsWith("scripts/") && !"scripts/offline-icons.extra.txt".equals(rel)
				&& !"scripts/prepare-dts.mjs".equals(rel);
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

	// 使用完整的锁、依赖清单和裁剪集合，任何一项变化都必须重新验证可达解析图。
	private record LockInput(String lock, String manifest, Set<String> removed) {
	}

	private final Cache<LockInput, Boolean> verifiedLocks = Caffeine.newBuilder()
			.maximumWeight(8 * 1024 * 1024)
			.weigher((LockInput input, Boolean valid) -> input.lock().length() + input.manifest().length())
			.build();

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

		// 2. 同步裁剪 package.json 和根 importer。全选保留原始锁引用，但仍检查冻结安装前提。
		String lockPath = prefix + "pnpm-lock.yaml";
		String pkgPath = prefix + "package.json";
		String lock = project.readText(lockPath);
		String pkgRaw = project.readText(pkgPath);
		boolean release = "release".equals(pcArchive.mode()) || "release".equals(pcArchive.provenance().origin());
		if (pkgRaw == null || (release && lock == null)) {
			throw MugsunRequestException.templateUnavailable();
		}
		if (lock == null) {
			var warnings = new ArrayList<>(project.warnings());
			warnings.add(GenerationWarning.of("PC_LOCKFILE_MISSING", "warning", "projectType",
					"本地前端快照缺少 pnpm-lock.yaml，将使用 --no-frozen-lockfile。请在发布前生成并提交锁文件。",
					"The local frontend has no pnpm-lock.yaml. Installs use --no-frozen-lockfile. Generate and commit the lockfile before release."));
			project.setWarnings(warnings);
		}
		if (lock != null && !npmToRemove.isEmpty()) {
			lock = pruneRootImporter(lock, npmToRemove);
			project.putText(lockPath, lock);
		}
		String pnpm = catalog.platform().pnpmVersion();
		project.putText(pkgPath, rewritePackageJson(pkgRaw, req.artifactId() + "-pc", npmToRemove, lock, pnpm));
		project.addKeyFile(pkgPath);

		// 3. 有锁时始终冻结安装。兼容裁剪后不带锁的快照，CI=true 下也要显式关闭冻结。
		if (!req.deliveryOptions().dockerfile()) {
			project.remove(prefix + "Dockerfile");
			project.remove(prefix + ".dockerignore");
			project.remove(prefix + "Dockerfile.dockerignore");
		}
		else {
			String docker = project.readText(prefix + "Dockerfile");
			if (docker == null || docker.lines().noneMatch(line -> line.matches(
					"COPY +package[.]json +pnpm-lock[.]yaml +(pnpm-workspace[.]yaml +)?[.]/ *"))
					|| (docker.contains("pnpm-workspace.yaml") && !project.contains(prefix + "pnpm-workspace.yaml"))
					|| docker.lines().filter(line -> !line.stripLeading().startsWith("#"))
							.noneMatch(line -> line.contains("pnpm install --frozen-lockfile"))) {
				throw MugsunRequestException.templateUnavailable();
			}
			if (lock == null) {
				docker = docker.replaceAll("(?m)^(COPY +package\\.json +)pnpm-lock\\.yaml +", "$1")
						.replace("pnpm install --frozen-lockfile", "pnpm install --no-frozen-lockfile");
				if (docker.lines().map(String::strip).anyMatch(line -> !line.startsWith("#")
						&& (line.contains("pnpm-lock.yaml") || line.contains("--frozen-lockfile")))) {
					throw MugsunRequestException.templateUnavailable();
				}
			}
			project.putText(prefix + "Dockerfile", pinDockerPnpm(docker, pnpm));
			// 放行公开的 Vite 特性开关模板 .env（仍排除 .env.local 与 .env.*.local），避免 Docker 构建期忽略裁剪开关。
			String dockerignorePath = prefix + ".dockerignore";
			String dockerignore = project.readText(dockerignorePath);
			if (dockerignore != null && dockerignore.lines().anyMatch(l -> ".env".equals(l.trim()))
					&& dockerignore.lines().noneMatch(l -> "!.env".equals(l.trim()))) {
				String normalized = dockerignore.replace("\r\n", "\n");
				String suffix = normalized.endsWith("\n") ? "!.env\n" : "\n!.env\n";
				project.putText(dockerignorePath, normalized + suffix);
			}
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

		// 6. 更新 .env、.env.production 与 .env.development，确保宿主机与 Docker 生产构建口径完全一致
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

		String envProdPath = prefix + ".env.production";
		String envProdRaw = project.readText(envProdPath);
		if (envProdRaw != null) {
			String updated = envProdRaw;
			for (ModuleSpec mod : catalog.modules().values()) {
				if (mod.pcEnvFlag() != null && !mod.pcEnvFlag().isBlank()) {
					updated = replaceEnvKey(updated, mod.pcEnvFlag(), Boolean.toString(req.hasModule(mod.id())));
				}
			}
			project.putText(envProdPath, updated);
		}

		String envDevPath = prefix + ".env.development";
		String envDevRaw = project.readText(envDevPath);
		if (envDevRaw != null) {
			String updated = replaceEnvKey(envDevRaw, "VITE_API_PROXY_URL", "http://localhost:8080");
			project.putText(envDevPath, updated);
			project.addKeyFile(envDevPath);
		}
		disablePlannedModules(project, prefix, catalog);
	}

	/** 规划中的 PC 扩展不参与用户选项，直接生成和静态分片共用此规则。 */
	static void disablePlannedModules(VirtualProject project, String prefix, Catalog catalog) {
		for (var mod : catalog.plannedPcModules()) {
			project.removeDirectory(prefix + mod.pcModuleDir());
			project.removeDirectory(prefix + "tests/unit/" + mod.id());
			for (String name : List.of(".env", ".env.production", ".env.development")) {
				String path = prefix + name;
				String content = project.readText(path);
				if (content != null) {
					project.putText(path, replaceEnvKey(content, mod.pcEnvFlag(), "false"));
				}
			}
		}
	}

	/** pnpm v9 lock 格式。只处理 importers -> . 下的直接依赖，不重排 YAML 或改动 peer 解析。 */
	static String pruneRootImporter(String lock, Set<String> removed) {
		StringBuilder result = new StringBuilder(lock.length());
		int end = lock.indexOf("\npackages:");
		String header = end < 0 ? lock : lock.substring(0, end + 1);
		boolean importers = false, root = false, deps = false, skip = false;
		for (String line : header.split("(?<=\\n)")) {
			String key = line.strip();
			if (!key.isEmpty() && !key.startsWith("#")) {
				int indent = line.length() - line.stripLeading().length();
				if (indent == 0) {
					importers = key.equals("importers:");
				}
				if (indent <= 2) {
					root = importers && indent == 2 && key.equals(".:");
				}
				if (indent <= 4) {
					deps = root && (key.equals("dependencies:") || key.equals("devDependencies:")
							|| key.equals("optionalDependencies:"));
				}
				if (indent <= 6) {
					skip = deps && indent == 6 && key.endsWith(":")
							&& removed.contains(key.substring(0, key.length() - 1).replace("'", "").replace("\"", ""));
				}
			}
			if (!skip) {
				result.append(line);
			}
		}
		return result.append(lock, header.length(), lock.length()).toString();
	}

	private static String pinDockerPnpm(String docker, String version) {
		String pinned = "pnpm@" + version;
		docker = docker.replaceAll("(?m)^((?:ARG|ENV)\\h+PNPM_VERSION(?:=|\\h+))\\S+", "$1" + version)
				.replaceAll("(?<![\\w/-])pnpm@[^\\s;|&\"'\\\\]+", pinned)
				.replaceAll("(npm\\h+(?:i|install)\\h+(?:-g|--global)\\h+)pnpm(?=\\s|$)", "$1" + pinned);
		Matcher copy = Pattern.compile("(?m)^COPY +package\\.json +").matcher(docker);
		if (!copy.find()) {
			throw MugsunRequestException.templateUnavailable();
		}
		String beforeCopy = docker.substring(0, copy.start());
		if (beforeCopy.lines().map(String::stripLeading).filter(line -> !line.startsWith("#"))
				.anyMatch(line -> line.contains(pinned))) {
			return docker;
		}
		String install = beforeCopy.contains("corepack enable")
				? "corepack prepare " + pinned + " --activate" : "npm install --global " + pinned;
		return beforeCopy + "RUN " + install + "\n" + docker.substring(copy.start());
	}

	private String rewritePackageJson(String raw, String pkgName, Set<String> npmToRemove, String lock, String pnpm) {
		try {
			if (!(this.jsonMapper.readTree(raw) instanceof ObjectNode obj) || !obj.path("dependencies").isObject()) {
				throw MugsunRequestException.templateUnavailable();
			}
			obj.put("name", pkgName);
			String manager = "pnpm@" + pnpm;
			if (!obj.path("packageManager").asString("").matches(Pattern.quote(manager) + PNPM_INTEGRITY)) {
				obj.put("packageManager", manager);
			}
			removeDeps(obj.get("dependencies"), npmToRemove);
			removeDeps(obj.get("devDependencies"), npmToRemove);
			removeDeps(obj.get("optionalDependencies"), npmToRemove);
			if (lock != null) {
				this.verifiedLocks.get(new LockInput(lock, raw, Set.copyOf(npmToRemove)), input -> {
					validateRootImporter(input.lock(), obj);
					return true;
				});
			}
			return this.jsonMapper.writerWithDefaultPrettyPrinter().writeValueAsString(obj) + "\n";
		}
		catch (JacksonException | YAMLException ex) {
			throw MugsunRequestException.templateUnavailable();
		}
	}

	/** 解析整份 v9 锁文件，不重新序列化共享解析图。只遍历保留的依赖可达的快照。 */
	static void validateRootImporter(String lock, ObjectNode pkg) {
		LoaderOptions options = new LoaderOptions();
		options.setAllowDuplicateKeys(false);
		options.setMaxAliasesForCollections(0);
		Object parsed = new Yaml(new SafeConstructor(options)).load(lock);
		if (!(parsed instanceof Map<?, ?> data) || !"9.0".equals(data.get("lockfileVersion"))
				|| !(data.get("importers") instanceof Map<?, ?> importers)
				|| !(importers.get(".") instanceof Map<?, ?> root)
				|| !root.containsKey("dependencies")
				|| !(data.get("packages") instanceof Map<?, ?> packages) || packages.isEmpty()
				|| !(data.get("snapshots") instanceof Map<?, ?> snapshots) || snapshots.isEmpty()) {
			throw MugsunRequestException.templateUnavailable();
		}
		var pending = new ArrayDeque<String>();
		for (String group : List.of("dependencies", "devDependencies", "optionalDependencies")) {
			JsonNode declared = pkg.get(group);
			Object section = root.get(group);
			if (section != null && !(section instanceof Map<?, ?>)) {
				throw MugsunRequestException.templateUnavailable();
			}
			Map<?, ?> locked = section instanceof Map<?, ?> deps ? deps : Map.of();
			if (locked.size() != (declared == null ? 0 : declared.size())) {
				throw MugsunRequestException.templateUnavailable();
			}
			for (var dep : locked.entrySet()) {
				if (!(dep.getKey() instanceof String name) || !(dep.getValue() instanceof Map<?, ?> value)
						|| !(value.get("specifier") instanceof String spec) || spec.isBlank()
						|| !(value.get("version") instanceof String version) || version.isBlank()
						|| !spec.equals(declared.path(name).asString(null))) {
					throw MugsunRequestException.templateUnavailable();
				}
				String key = snapshotKey(name, version);
				// 只有 npm 别名可以把根依赖重定向到其他包，不能拿无关的完整解析图冒充。
				String target = name;
				if (spec.startsWith("npm:")) {
					String alias = spec.substring(4);
					int separator = alias.lastIndexOf('@');
					target = separator > 0 ? alias.substring(0, separator) : alias;
				}
				if (!key.startsWith(target + "@")) {
					throw MugsunRequestException.templateUnavailable();
				}
				pending.add(key);
			}
		}
		var visited = new LinkedHashSet<String>();
		while (!pending.isEmpty()) {
			String key = pending.removeFirst();
			if (!visited.add(key)) {
				continue;
			}
			int peers = key.indexOf('(');
			String id = peers < 0 ? key : key.substring(0, peers);
			if (!(snapshots.get(key) instanceof Map<?, ?> snapshot)
					|| !(packages.get(id) instanceof Map<?, ?> metadata)
					|| !(metadata.get("resolution") instanceof Map<?, ?> resolution)
					|| !(nonBlank(resolution.get("integrity")) || nonBlank(resolution.get("tarball")))) {
				throw MugsunRequestException.templateUnavailable();
			}
			for (String group : List.of("dependencies", "optionalDependencies")) {
				if (!snapshot.containsKey(group)) {
					continue;
				}
				if (!(snapshot.get(group) instanceof Map<?, ?> dependencies)) {
					throw MugsunRequestException.templateUnavailable();
				}
				for (var dep : dependencies.entrySet()) {
					if (!(dep.getKey() instanceof String name) || !(dep.getValue() instanceof String version)
							|| name.isBlank() || version.isBlank()) {
						throw MugsunRequestException.templateUnavailable();
					}
					pending.add(snapshotKey(name, version));
				}
			}
		}
	}

	private static boolean nonBlank(Object value) {
		return value instanceof String text && !text.isBlank();
	}

	// npm 别名的 version 已包含实际包名。peer 后缀属于 snapshot 键，不属于 packages 键。
	private static String snapshotKey(String name, String version) {
		int peer = version.indexOf('(');
		String base = peer < 0 ? version : version.substring(0, peer);
		return base.lastIndexOf('@') > 0 ? version : name + "@" + version;
	}

	private static void removeDeps(JsonNode section, Set<String> npmToRemove) {
		if (section == null) {
			return;
		}
		if (!(section instanceof ObjectNode deps)) {
			throw MugsunRequestException.templateUnavailable();
		}
		for (String pkg : npmToRemove) {
			if (!PROTECTED_PKG.equals(pkg)) {
				deps.remove(pkg);
			}
		}
	}

	private static String replaceEnvKey(String content, String key, String value) {
		Pattern p = Pattern.compile("(?m)^(\\h*(?:export\\h+)?" + Pattern.quote(key) + "\\h*=\\h*).*$");
		Matcher m = p.matcher(content);
		if (m.find()) {
			return m.replaceAll((mr) -> Matcher.quoteReplacement(mr.group(1) + value));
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
