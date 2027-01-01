package com.mugsun.start.generator;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import com.mugsun.start.catalog.CatalogModels.Catalog;
import com.mugsun.start.catalog.CatalogModels.DatabaseSpec;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerationWarning;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceArchiveProvider;
import com.mugsun.start.source.SourceSnapshot;
import org.springframework.stereotype.Service;

/**
 * 统一工程生成编排器：协调四大生成器产出同一份 {@link VirtualProject}，
 * 并生成 {@code nextSteps}、{@code cliCommand} 与 {@code curlCommand}。
 */
@Service
public class ProjectGeneratorService {

	private final CatalogRepository catalogRepository;

	private final MugsunStartProperties properties;

	private final SourceArchiveProvider sourceArchiveProvider;

	private final StarterAppGenerator starterAppGenerator;

	private final BootPlatformSlicer bootPlatformSlicer;

	private final PcFrontendSlicer pcFrontendSlicer;

	private final AppClientSlicer appClientSlicer;

	public ProjectGeneratorService(CatalogRepository catalogRepository, MugsunStartProperties properties,
			SourceArchiveProvider sourceArchiveProvider, StarterAppGenerator starterAppGenerator,
			BootPlatformSlicer bootPlatformSlicer, PcFrontendSlicer pcFrontendSlicer,
			AppClientSlicer appClientSlicer) {
		this.catalogRepository = catalogRepository;
		this.properties = properties;
		this.sourceArchiveProvider = sourceArchiveProvider;
		this.starterAppGenerator = starterAppGenerator;
		this.bootPlatformSlicer = bootPlatformSlicer;
		this.pcFrontendSlicer = pcFrontendSlicer;
		this.appClientSlicer = appClientSlicer;
	}

	public record PreviewSources(String revision, java.util.function.Supplier<SourceSnapshot> load) {
	}

	public PreviewSources previewSources(ResolvedGenerateRequest req) {
		var repos = requiredRepos(req);
		if (repos.isEmpty() || this.sourceArchiveProvider.isImmutableMode()) {
			var sources = snapshot(req);
			return new PreviewSources(sources.revision(), () -> sources);
		}
		// Preserve zero-permit preview hits without reading the local working tree twice.
		return new PreviewSources(this.sourceArchiveProvider.lightweightRevision(repos), () -> snapshot(req));
	}

	private static List<String> requiredRepos(ResolvedGenerateRequest req) {
		return bundleBindings(req).stream().map(BundleBinding::repo).toList();
	}

	public SourceSnapshot snapshot(ResolvedGenerateRequest req) {
		return this.sourceArchiveProvider.snapshot(requiredRepos(req));
	}

	public VirtualProject generate(ResolvedGenerateRequest req) {
		return generate(req, snapshot(req));
	}

	public VirtualProject generate(ResolvedGenerateRequest req, SourceSnapshot snapshot) {
		VirtualProject project = new VirtualProject(req.baseDir(), req.projectType().id());
		project.setWarnings(req.warnings());

		// 清单与裁剪共用同一批源对象，避免在一次生成中重新解析已被替换的归档。
		var sources = new LinkedHashMap<String, SourceArchive>();
		for (BundleBinding binding : bundleBindings(req)) {
			sources.put(binding.repo(), snapshot.require(binding.repo()));
		}
		switch (req.projectType().id()) {
			case "starter-service" -> this.starterAppGenerator.generate(req, project);
			case "backend" -> generateBackend(req, project, sources.get("boot"), sources.get("app"));
			case "fullstack" -> generateFullstack(req, project, sources.get("boot"), sources.get("pc"), sources.get("app"));
			case "mobile-app" -> generateMobileApp(req, project, sources.get("app"));
			default -> throw new IllegalStateException("Unsupported projectType: " + req.projectType().id());
		}

		if (!sources.isEmpty()) {
			var manifest = new StringBuilder("catalogVersion=").append(this.catalogRepository.get().catalogVersion()).append('\n');
			sources.values().forEach(archive -> archive.provenance().appendTo(manifest, archive));
			project.putText("SOURCE-MANIFEST.properties", manifest.toString());
		}
		populateNextSteps(req, project);
		project.setCliCommand(buildCliCommand(req));
		project.setCurlCommand(buildCurlCommand(req));
		return project;
	}

	/**
	 * 静态基础分片在生成工程中的目录挂载绑定（{@code prefix} 无尾部斜杠，单仓为空字符串）。
	 */
	public record BundleBinding(String repo, String prefix) {

		public String dirPrefix() {
			return this.prefix.isEmpty() ? "" : this.prefix + "/";
		}

	}

	/**
	 * 返回本次请求实际需要挂载的静态分片清单与目录前缀（与 {@link #generate} 的目录结构 100% 对齐）。
	 */
	public static List<BundleBinding> bundleBindings(ResolvedGenerateRequest req) {
		return switch (req.projectType().id()) {
			case "starter-service" -> List.of();
			case "backend" -> req.includeApp()
					? List.of(new BundleBinding("boot", "backend"), new BundleBinding("app", "mobile"))
					: List.of(new BundleBinding("boot", ""));
			case "fullstack" -> req.includeApp()
					? List.of(new BundleBinding("boot", "backend"), new BundleBinding("pc", "frontend"),
							new BundleBinding("app", "mobile"))
					: List.of(new BundleBinding("boot", "backend"), new BundleBinding("pc", "frontend"));
			case "mobile-app" -> List.of(new BundleBinding("app", ""));
			default -> throw new IllegalStateException("Unsupported projectType: " + req.projectType().id());
		};
	}

	private void generateBackend(ResolvedGenerateRequest req, VirtualProject project,
			SourceArchive boot, SourceArchive app) {
		if (!req.includeApp()) {
			this.bootPlatformSlicer.sliceInto(req, boot, project, "", true);
		}
		else {
			this.bootPlatformSlicer.sliceInto(req, boot, project, "backend/", false);
			this.appClientSlicer.sliceInto(req, app, project, "mobile/", true);
			addCompositeRootFiles(req, project, false, true);
		}
	}

	private void generateFullstack(ResolvedGenerateRequest req, VirtualProject project,
			SourceArchive boot, SourceArchive pc, SourceArchive app) {
		this.bootPlatformSlicer.sliceInto(req, boot, project, "backend/", false);
		this.pcFrontendSlicer.sliceInto(req, pc, project, "frontend/");
		if (app != null) {
			this.appClientSlicer.sliceInto(req, app, project, "mobile/", true);
		}
		addCompositeRootFiles(req, project, true, app != null);
	}

	private void generateMobileApp(ResolvedGenerateRequest req, VirtualProject project,
			SourceArchive app) {
		this.appClientSlicer.sliceInto(req, app, project, "", false);
		project.addKeyFile("README.md");
	}

	void addCompositeRootFiles(ResolvedGenerateRequest req, VirtualProject project, boolean hasFrontend,
			boolean hasMobile) {
		Catalog catalog = this.catalogRepository.get();
		DatabaseSpec db = req.database();
		String bizArtifactId = req.artifactId() + "-biz";

		if (req.deliveryOptions().dockerCompose()) {
			project.putText("docker-compose.yml", BootPlatformSlicer.buildBackendDockerCompose(req, db, "backend/"));
			project.putText(".env.example", BootPlatformSlicer.buildBackendEnvExample(req, db));
			BootPlatformSlicer.addComposeInfraSupportFiles(req, db, project);
			project.addKeyFile("docker-compose.yml");
			if (!req.infraServices().isEmpty()) {
				project.addKeyFile(".env.example");
			}
		}
		if (req.deliveryOptions().githubCi()) {
			project.putText(".github/workflows/ci.yml",
					buildCompositeCi(bizArtifactId, hasFrontend, project.contains("frontend/pnpm-lock.yaml"),
							catalog.platform().pnpmVersion()));
		}
		project.putText("README.md", buildCompositeReadme(req, catalog, db, bizArtifactId, hasFrontend, hasMobile,
				project.warnings()));
		project.addKeyFile("README.md");
	}

	private static String buildCompositeCi(String bizArtifactId, boolean hasFrontend, boolean hasLock, String pnpm) {
		StringBuilder sb = new StringBuilder();
		sb.append("""
				name: CI

				on:
				  push:
				    branches: [ main ]
				  pull_request:

				jobs:
				  backend:
				    runs-on: ubuntu-latest
				    steps:
				      - uses: actions/checkout@v4
				      - uses: actions/setup-java@v4
				        with:
				          distribution: temurin
				          java-version: '21'
				          cache: maven
				      - name: Compile and Fast Unit Tests
				        working-directory: backend
				        run: chmod +x mvnw && %s
				""".formatted(BootPlatformSlicer.fastTestCommand(bizArtifactId)));
		if (hasFrontend) {
			sb.append("""
					  frontend:
					    runs-on: ubuntu-latest
					    steps:
					      - uses: actions/checkout@v4
					      - uses: pnpm/action-setup@v4
					        with:
					          version: %s
					      - uses: actions/setup-node@v4
					        with:
					          node-version: 22
					""".formatted(pnpm));
			if (hasLock) {
				sb.append("          cache: pnpm\n          cache-dependency-path: frontend/pnpm-lock.yaml\n");
			}
			sb.append("""
					      - name: Install and Typecheck
					        working-directory: frontend
					        run: pnpm install %s && pnpm typecheck
					""".formatted(hasLock ? "--frozen-lockfile" : "--no-frozen-lockfile"));
		}
		return sb.toString();
	}

	private static String buildCompositeReadme(ResolvedGenerateRequest req, Catalog catalog, DatabaseSpec db,
			String bizArtifactId, boolean hasFrontend, boolean hasMobile, List<GenerationWarning> warnings) {
		StringBuilder sb = new StringBuilder();
		sb.append("# ").append(req.name()).append("\n\n");
		sb.append(req.description()).append("\n\n");
		sb.append("## 工程目录\n\n");
		sb.append("- `backend/`：基于 `mugsun-boot` ").append(catalog.platform().bootVersion())
			.append(" 裁剪生成的后端工程（含定制业务模块 `").append(bizArtifactId).append("`）\n");
		if (hasFrontend) {
			sb.append("- `frontend/`：基于 `mugsun-pc` ").append(catalog.platform().pcVersion())
				.append(" 裁剪生成的管理台工程\n");
		}
		if (hasMobile) {
			sb.append("- `mobile/`：基于 `mugsun-app` ").append(catalog.platform().appVersion())
				.append(" 预初始化的跨端移动应用（`").append(req.appOptions().appSlug()).append("`）\n");
		}
		sb.append("\n## 配置摘要\n\n");
		sb.append("- **数据库方言**：").append(db != null ? db.name().zh() : "PostgreSQL").append('\n');
		sb.append("- **已选业务模块**：")
			.append(req.modules().isEmpty() ? "仅核心基座（core）" : String.join(", ", req.modules())).append('\n');
		sb.append("- **本地容器服务**：")
			.append(BootPlatformSlicer.describeLocalInfraSummary(req, db))
			.append('\n');
		sb.append("- **业务扩展包**：`").append(req.effectiveBizPackage()).append("`\n");
		sb.append("\n## 快速启动\n\n```bash\n");
		if (req.deliveryOptions().dockerCompose()) {
			sb.append("./scripts/init-env.sh && docker compose up -d\n");
		}
		if (db != null && db.initScriptRequired()) {
			String initEnv = req.deliveryOptions().dockerCompose() ? "set -a && source .env && set +a && " : "";
			sb.append(initEnv).append("(cd backend && ./scripts/init-db.sh)\n");
		}
		if (req.deliveryOptions().dockerCompose()) {
			sb.append("set -a && source .env && set +a && cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run\n");
		}
		else {
			sb.append("cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run\n");
		}
		if (hasFrontend) {
			sb.append("# 另开终端启动前端管理台\n");
			sb.append("cd frontend && pnpm install && pnpm dev\n");
		}
		sb.append("```\n");
		sb.append("\n> 验证后端与快速测试：`cd backend && ").append(BootPlatformSlicer.fastTestCommand(bizArtifactId))
			.append("`\n");
		if (hasMobile) {
			sb.append("\n在工程根目录运行 `cd mobile && npm run check:all`，其中 `npm run check:boot` 校验同级 `../backend`。\n");
		}
		if (req.deliveryOptions().dockerfile()) {
			sb.append("\n从工程根目录构建后端镜像 `docker build backend`");
			if (hasFrontend) {
				sb.append("，构建前端镜像 `docker build frontend`");
			}
			sb.append("\n");
		}
		BootPlatformSlicer.appendInfraReadmeSection(sb, req, catalog);
		if (!warnings.isEmpty()) {
			sb.append("\n## 重要提示\n\n");
			for (var w : warnings) {
				sb.append("- **").append(w.code()).append("**：").append(w.message().get("zh")).append('\n');
			}
		}
		return sb.toString();
	}

	private static void populateNextSteps(ResolvedGenerateRequest req, VirtualProject project) {
		List<String> zh = new ArrayList<>();
		List<String> en = new ArrayList<>();
		String base = req.baseDir();
		zh.add("unzip " + base + ".zip && cd " + base);
		en.add("unzip " + base + ".zip && cd " + base);

		DatabaseSpec db = req.database();

		switch (req.projectType().id()) {
			case "starter-service" -> {
				boolean hasComposeInfra = req.deliveryOptions().dockerCompose()
						&& (StarterAppGenerator.hasLocalInfraContainers(req, db));
				if (hasComposeInfra) {
					zh.add("./scripts/init-env.sh && docker compose up -d");
					en.add("./scripts/init-env.sh && docker compose up -d");
				}
				zh.add("./mvnw -B test");
				en.add("./mvnw -B test");
				String runCmd = hasComposeInfra
						? "set -a && source .env && set +a && ./mvnw spring-boot:run"
						: "./mvnw spring-boot:run";
				zh.add(runCmd);
				en.add(runCmd);
			}
			case "mobile-app" -> {
				zh.add("使用 HBuilderX 4.x 打开目录，或执行 node scripts/doctor.mjs 检查运行环境");
				en.add("Open the folder in HBuilderX 4.x, or run node scripts/doctor.mjs to verify your environment");
				zh.add("执行 npm test 验证预初始化配置与合规检查");
				en.add("Run npm test to verify initialization and compliance checks");
			}
			case "backend" -> {
				boolean composite = req.includeApp();
				String cdBackend = composite ? "cd backend && " : "";
				String envPrefix = req.deliveryOptions().dockerCompose() ? "set -a && source .env && set +a && " : "";
				if (req.deliveryOptions().dockerCompose()) {
					zh.add("./scripts/init-env.sh && docker compose up -d");
					en.add("./scripts/init-env.sh && docker compose up -d");
				}
				if (db != null && db.initScriptRequired()) {
					String initStep = envPrefix + (composite ? "(cd backend && ./scripts/init-db.sh)" : "./scripts/init-db.sh");
					zh.add(initStep);
					en.add(initStep);
				}
				zh.add(envPrefix + cdBackend + "./mvnw -pl mugsun-boot-server -am spring-boot:run");
				en.add(envPrefix + cdBackend + "./mvnw -pl mugsun-boot-server -am spring-boot:run");
			}
			case "fullstack" -> {
				String envPrefix = req.deliveryOptions().dockerCompose() ? "set -a && source .env && set +a && " : "";
				if (req.deliveryOptions().dockerCompose()) {
					zh.add("./scripts/init-env.sh && docker compose up -d");
					en.add("./scripts/init-env.sh && docker compose up -d");
				}
				if (db != null && db.initScriptRequired()) {
					String initStep = envPrefix + "(cd backend && ./scripts/init-db.sh)";
					zh.add(initStep);
					en.add(initStep);
				}
				zh.add(envPrefix + "cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run");
				en.add(envPrefix + "cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run");
				zh.add("cd frontend && pnpm install && pnpm dev");
				en.add("cd frontend && pnpm install && pnpm dev");
			}
			default -> {
			}
		}
		project.setNextSteps(zh, en);
	}

	private static boolean shouldEmitPackageName(ResolvedGenerateRequest req) {
		return req.projectType().supportsStarters()
				|| (req.projectType().supportsBizPackage() && req.hasCustomPackageName());
	}

	private String buildCliCommand(ResolvedGenerateRequest req) {
		var defaults = this.catalogRepository.get().defaults();
		boolean isMobileOnly = "mobile-app".equals(req.projectType().id());

		StringBuilder sb = new StringBuilder("npx create-mugsun ").append(shellArg(req.baseDir()));
		sb.append(" --type ").append(shellArg(req.projectType().id()));

		if (!isMobileOnly) {
			sb.append(" --group-id ").append(shellArg(req.groupId()));
			sb.append(" --artifact-id ").append(shellArg(req.artifactId()));
			if (!req.name().equals(req.artifactId())) {
				sb.append(" --name ").append(shellArg(req.name()));
			}
			if (!req.version().isEmpty() && !req.version().equals(defaults.version())) {
				sb.append(" --version-str ").append(shellArg(req.version()));
			}
			if (!req.baseDir().equals(req.artifactId())) {
				sb.append(" --base-dir ").append(shellArg(req.baseDir()));
			}
		}
		else {
			if (!req.baseDir().equals(req.appOptions().appSlug())) {
				sb.append(" --base-dir ").append(shellArg(req.baseDir()));
			}
		}

		if (isCustomDescription(req.description(), defaults)) {
			sb.append(" --description ").append(shellArg(req.description()));
		}

		if (shouldEmitPackageName(req)) {
			sb.append(" --package-name ").append(shellArg(req.packageName()));
		}
		if (req.projectType().supportsBizPackage() && !req.bizPackage().isEmpty()) {
			sb.append(" --biz-package ").append(shellArg(req.bizPackage()));
		}
		if (req.projectType().supportsDatabase() && req.database() != null) {
			sb.append(" --database ").append(shellArg(req.database().id()));
		}
		if (req.projectType().supportsModules() && !req.modules().isEmpty()) {
			sb.append(" --modules ").append(shellArg(String.join(",", req.modules())));
		}
		if (req.projectType().supportsStarters()) {
			// starter-service 显式输出 --starters（空集合时输出 --starters ''，避免 CLI 回退默认 5 项）
			sb.append(" --starters ").append(shellArg(String.join(",", req.starters())));
		}
		if (req.projectType().supportsInfraServices() && !req.infraServices().isEmpty()) {
			sb.append(" --infra ").append(shellArg(String.join(",", req.infraServices())));
		}
		if (req.includeApp()) {
			sb.append(" --include-app");
		}
		if (req.needsApp()) {
			var app = req.appOptions();
			var appDef = defaults.appOptions();
			if (!app.appName().isEmpty()) {
				sb.append(" --app-name ").append(shellArg(app.appName()));
			}
			if (!app.appSlug().isEmpty()) {
				sb.append(" --app-slug ").append(shellArg(app.appSlug()));
			}
			if (!app.adapter().isEmpty()) {
				sb.append(" --app-adapter ").append(shellArg(app.adapter()));
			}
			if (!app.apiBaseUrl().equals(appDef.apiBaseUrl())) {
				sb.append(" --app-api-url ").append(shellArg(app.apiBaseUrl()));
			}
			if (!app.wxAppId().isEmpty()) {
				sb.append(" --wx-appid ").append(shellArg(app.wxAppId()));
			}
			if (!app.harmonyBundleName().isEmpty()) {
				sb.append(" --harmony-bundle ").append(shellArg(app.harmonyBundleName()));
			}
			if (!app.dcloudAppId().isEmpty()) {
				sb.append(" --dcloud-appid ").append(shellArg(app.dcloudAppId()));
			}
			if (!app.companyName().isEmpty()) {
				sb.append(" --company ").append(shellArg(app.companyName()));
			}
			if (!app.icpNumber().isEmpty()) {
				sb.append(" --icp ").append(shellArg(app.icpNumber()));
			}
			if (!app.contactEmail().isEmpty()) {
				sb.append(" --email ").append(shellArg(app.contactEmail()));
			}
			if (app.cleanDemo()) {
				sb.append(" --clean-demo");
			}
		}
		if (req.projectType().supportsDeliveryOptions()) {
			if (!req.deliveryOptions().dockerCompose()) {
				sb.append(" --no-docker-compose");
			}
			if (!req.deliveryOptions().dockerfile()) {
				sb.append(" --no-dockerfile");
			}
			if (!req.deliveryOptions().githubCi()) {
				sb.append(" --no-github-ci");
			}
		}
		sb.append(" --yes");
		return sb.toString();
	}

	private String buildCurlCommand(ResolvedGenerateRequest req) {
		var defaults = this.catalogRepository.get().defaults();
		boolean isMobileOnly = "mobile-app".equals(req.projectType().id());

		Map<String, String> q = new LinkedHashMap<>();
		q.put("type", req.projectType().id());
		if (!isMobileOnly) {
			q.put("groupId", req.groupId());
			q.put("artifactId", req.artifactId());
			if (!req.name().equals(req.artifactId())) {
				q.put("name", req.name());
			}
			if (!req.version().isEmpty() && !req.version().equals(defaults.version())) {
				q.put("version", req.version());
			}
			if (!req.baseDir().equals(req.artifactId())) {
				q.put("baseDir", req.baseDir());
			}
		}
		else {
			if (!req.baseDir().equals(req.appOptions().appSlug())) {
				q.put("baseDir", req.baseDir());
			}
		}
		if (isCustomDescription(req.description(), defaults)) {
			q.put("description", req.description());
		}
		if (shouldEmitPackageName(req)) {
			q.put("packageName", req.packageName());
		}
		if (req.projectType().supportsBizPackage() && !req.bizPackage().isEmpty()) {
			q.put("bizPackage", req.bizPackage());
		}
		if (req.projectType().supportsDatabase() && req.database() != null) {
			q.put("database", req.database().id());
		}
		if (req.projectType().supportsModules() && !req.modules().isEmpty()) {
			q.put("modules", String.join(",", req.modules()));
		}
		if (req.projectType().supportsStarters()) {
			q.put("starters", String.join(",", req.starters()));
		}
		if (req.projectType().supportsInfraServices() && !req.infraServices().isEmpty()) {
			q.put("infraServices", String.join(",", req.infraServices()));
		}
		if (req.includeApp()) {
			q.put("includeApp", "true");
		}
		if (req.needsApp()) {
			var app = req.appOptions();
			var appDef = defaults.appOptions();
			if (!app.appName().isEmpty()) {
				q.put("appName", app.appName());
			}
			if (!app.appSlug().isEmpty()) {
				q.put("appSlug", app.appSlug());
			}
			if (!app.adapter().isEmpty()) {
				q.put("adapter", app.adapter());
			}
			if (!app.apiBaseUrl().equals(appDef.apiBaseUrl())) {
				q.put("apiBaseUrl", app.apiBaseUrl());
			}
			if (!app.wxAppId().isEmpty()) {
				q.put("wxAppId", app.wxAppId());
			}
			if (!app.harmonyBundleName().isEmpty()) {
				q.put("harmonyBundleName", app.harmonyBundleName());
			}
			if (!app.dcloudAppId().isEmpty()) {
				q.put("dcloudAppId", app.dcloudAppId());
			}
			if (!app.companyName().isEmpty()) {
				q.put("companyName", app.companyName());
			}
			if (!app.icpNumber().isEmpty()) {
				q.put("icpNumber", app.icpNumber());
			}
			if (!app.contactEmail().isEmpty()) {
				q.put("contactEmail", app.contactEmail());
			}
			if (app.cleanDemo()) {
				q.put("cleanDemo", "true");
			}
		}
		if (req.projectType().supportsDeliveryOptions()) {
			if (!req.deliveryOptions().dockerCompose()) {
				q.put("dockerCompose", "false");
			}
			if (!req.deliveryOptions().dockerfile()) {
				q.put("dockerfile", "false");
			}
			if (!req.deliveryOptions().githubCi()) {
				q.put("githubCi", "false");
			}
		}
		StringBuilder query = new StringBuilder();
		for (Map.Entry<String, String> e : q.entrySet()) {
			if (query.length() > 0) {
				query.append('&');
			}
			query.append(urlEncode(e.getKey())).append('=').append(urlEncode(e.getValue()));
		}
		String url = this.properties.getPublicBaseUrl() + "/starter.zip?" + query;
		return "curl -fSL -o " + shellArg(req.baseDir() + ".zip") + " '" + url + "'";
	}

	/**
	 * 构造带快照版本号 {@code rev} 的规范化相对下载路径：{@code /starter.zip?rev=<rev>&...}。
	 * <ul>
	 * <li>{@code rev} 固定居首，其余仅携带所有非默认参数并按参数名 ASCII 升序稳定排序（利于 CDN/ESA 边缘缓存命中）；</li>
	 * <li>完整无损保留所有用户配置项（含 {@code appOptions.*}、空 {@code starters=}、布尔 {@code dockerCompose=false}
	 * 及非默认 {@code description}），保证 {@code GET downloadUrl} 产出的 ZIP 与 {@code POST /starter.zip} 100% 字节一致。</li>
	 * </ul>
	 */
	public String buildCanonicalDownloadUrl(ResolvedGenerateRequest req, String rev) {
		var defaults = this.catalogRepository.get().defaults();
		boolean isMobileOnly = "mobile-app".equals(req.projectType().id());
		TreeMap<String, String> params = new TreeMap<>();

		if (!req.projectType().id().equals(defaults.projectType())) {
			params.put("projectType", req.projectType().id());
		}

		if (!isMobileOnly) {
			if (!req.groupId().equals(defaults.groupId())) {
				params.put("groupId", req.groupId());
			}
			if (!req.artifactId().equals(defaults.artifactId())) {
				params.put("artifactId", req.artifactId());
			}
			String defaultName = req.artifactId().isBlank() ? defaults.name() : req.artifactId();
			if (!req.name().equals(defaultName)) {
				params.put("name", req.name());
			}
			if (!req.version().equals(defaults.version())) {
				params.put("version", req.version());
			}
			String defaultBaseDir = req.artifactId().isBlank() ? defaults.baseDir() : req.artifactId();
			if (!req.baseDir().equals(defaultBaseDir)) {
				params.put("baseDir", req.baseDir());
			}
			if (!req.description().equals(defaults.description().zh())) {
				params.put("description", req.description());
			}
			if (req.hasCustomPackageName()) {
				params.put("packageName", req.packageName());
			}
		}
		else {
			if (!req.artifactId().equals(req.appOptions().appSlug())) {
				params.put("artifactId", req.artifactId());
			}
			if (!req.name().equals(req.appOptions().appName())) {
				params.put("name", req.name());
			}
			String defaultBaseDir = req.artifactId().isBlank() ? defaults.baseDir() : req.artifactId();
			if (!req.baseDir().equals(defaultBaseDir)) {
				params.put("baseDir", req.baseDir());
			}
		}

		if (req.projectType().supportsBizPackage() && !req.bizPackage().equals(defaults.bizPackage())) {
			params.put("bizPackage", req.bizPackage());
		}
		if (req.projectType().supportsDatabase() && req.database() != null
				&& !req.database().id().equals(defaults.database())) {
			params.put("database", req.database().id());
		}
		if (req.projectType().supportsModules() && !req.modules().equals(defaults.modules())) {
			params.put("modules", String.join(",", req.modules()));
		}
		if (req.projectType().supportsStarters() && !req.starters().equals(defaults.starters())) {
			params.put("starters", String.join(",", req.starters()));
		}
		if (req.projectType().supportsInfraServices() && !req.infraServices().equals(defaults.infraServices())) {
			params.put("infraServices", String.join(",", req.infraServices()));
		}
		if (req.projectType().supportsAppAddon() && req.includeApp() != defaults.includeApp()) {
			params.put("includeApp", Boolean.toString(req.includeApp()));
		}

		if (req.needsApp()) {
			var app = req.appOptions();
			var appDef = defaults.appOptions();
			if (!app.appName().equals(appDef.appName())) {
				params.put("appName", app.appName());
			}
			if (!app.appSlug().equals(appDef.appSlug())) {
				params.put("appSlug", app.appSlug());
			}
			if (!app.adapter().equals(appDef.adapter())) {
				params.put("adapter", app.adapter());
			}
			if (!app.apiBaseUrl().equals(appDef.apiBaseUrl())) {
				params.put("apiBaseUrl", app.apiBaseUrl());
			}
			if (!app.wxAppId().equals(appDef.wxAppId())) {
				params.put("wxAppId", app.wxAppId());
			}
			if (!app.harmonyBundleName().equals(appDef.harmonyBundleName())) {
				params.put("harmonyBundleName", app.harmonyBundleName());
			}
			if (!app.dcloudAppId().equals(appDef.dcloudAppId())) {
				params.put("dcloudAppId", app.dcloudAppId());
			}
			if (!app.companyName().equals(appDef.companyName())) {
				params.put("companyName", app.companyName());
			}
			if (!app.icpNumber().equals(appDef.icpNumber())) {
				params.put("icpNumber", app.icpNumber());
			}
			if (!app.contactEmail().equals(appDef.contactEmail())) {
				params.put("contactEmail", app.contactEmail());
			}
			if (app.cleanDemo() != appDef.cleanDemo()) {
				params.put("cleanDemo", Boolean.toString(app.cleanDemo()));
			}
		}

		if (req.projectType().supportsDeliveryOptions()) {
			var del = req.deliveryOptions();
			var delDef = defaults.deliveryOptions();
			if (del.dockerCompose() != delDef.dockerCompose()) {
				params.put("dockerCompose", Boolean.toString(del.dockerCompose()));
			}
			if (del.dockerfile() != delDef.dockerfile()) {
				params.put("dockerfile", Boolean.toString(del.dockerfile()));
			}
			if (del.githubCi() != delDef.githubCi()) {
				params.put("githubCi", Boolean.toString(del.githubCi()));
			}
		}

		StringBuilder url = new StringBuilder("/starter.zip?rev=").append(urlEncodePathQuery(rev));
		for (Map.Entry<String, String> entry : params.entrySet()) {
			url.append('&').append(urlEncodePathQuery(entry.getKey()))
				.append('=').append(urlEncodePathQuery(entry.getValue()));
		}
		return url.toString();
	}

	private static String urlEncodePathQuery(String s) {
		return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20");
	}

	private static boolean isCustomDescription(String description,
			com.mugsun.start.catalog.CatalogModels.CatalogDefaults defaults) {
		if (description == null || description.isBlank()) {
			return false;
		}
		return !description.equals(defaults.description().zh()) && !description.equals(defaults.description().en());
	}

	static String shellArg(String value) {
		if (value == null || value.isEmpty()) {
			return "''";
		}
		if (value.matches("^[A-Za-z0-9._/@:,=-]+$")) {
			return value;
		}
		return "'" + value.replace("'", "'\\''") + "'";
	}

	private static String urlEncode(String s) {
		return URLEncoder.encode(s, StandardCharsets.UTF_8);
	}

}
