package com.mugsun.start.web;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.zip.GZIPOutputStream;

import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.generator.AppClientSlicer;
import com.mugsun.start.generator.BootPlatformSlicer;
import com.mugsun.start.generator.PcFrontendSlicer;
import com.mugsun.start.generator.ProjectGeneratorService;
import com.mugsun.start.generator.StarterAppGenerator;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceArchiveProvider;
import com.mugsun.start.source.SourceEntry;
import com.mugsun.start.zip.StaticBundleService;
import com.mugsun.start.zip.StaticZipEntryCache;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;
import org.apache.commons.compress.compressors.gzip.GzipCompressorOutputStream;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 指向本机真实上游仓库（若存在）验证 fullstack（含 includeApp=true）与 mobile-app 裁剪一致性、
 * preview/file 与 ZIP 字节一致、cesium 移除且 vite-plugin-static-copy 保留、mugsun-app 字段替换准确。
 */
@SpringBootTest
class UpstreamSnapshotParityTests {

	private static final Path WORKSPACE_DIR = resolveWorkspaceDir();

	private static final Path BOOT_DIR = WORKSPACE_DIR.resolve("mugsun-boot");

	private static final Path PC_DIR = WORKSPACE_DIR.resolve("mugsun-pc");

	private static final Path APP_DIR = WORKSPACE_DIR.resolve("mugsun-app");

	private static Path resolveWorkspaceDir() {
		Path cwd = Path.of("").toAbsolutePath().normalize();
		Path repoRoot = Files.isDirectory(cwd.resolve("catalog")) ? cwd : cwd.getParent();
		return (repoRoot != null && repoRoot.getParent() != null) ? repoRoot.getParent() : cwd;
	}

	@DynamicPropertySource
	static void configureLocalSources(DynamicPropertyRegistry registry) {
		if (Files.isDirectory(BOOT_DIR)) {
			registry.add("mugsun.start.sources.boot.local-dir", BOOT_DIR::toString);
		}
		if (Files.isDirectory(PC_DIR)) {
			registry.add("mugsun.start.sources.pc.local-dir", PC_DIR::toString);
		}
		if (Files.isDirectory(APP_DIR)) {
			registry.add("mugsun.start.sources.app.local-dir", APP_DIR::toString);
		}
	}

	@Autowired
	private WebApplicationContext wac;

	@Autowired
	private RequestIdFilter requestIdFilter;

	@Autowired
	private JsonMapper jsonMapper;

	@Autowired
	private CatalogRepository catalogRepository;

	@Autowired
	private GenerateRequestValidator validator;

	@Autowired
	private StarterAppGenerator starterAppGenerator;

	@Autowired
	private BootPlatformSlicer bootPlatformSlicer;

	@Autowired
	private PcFrontendSlicer pcFrontendSlicer;

	@Autowired
	private AppClientSlicer appClientSlicer;

	@Autowired
	private GenerationGuard guard;

	@Autowired
	private SourceArchiveProvider localSourceArchiveProvider;

	private MockMvc mvc;

	@BeforeEach
	void setUp() {
		this.mvc = MockMvcBuilders.webAppContextSetup(this.wac)
			.addFilters(this.requestIdFilter)
			.build();
	}

	@Test
	@DisplayName("真实上游 fullstack (includeApp=true, modules=[ai])：preview/file 与 ZIP 逐字节一致，cesium 移除且 vite-plugin-static-copy 保留")
	void realFullstackWithAppParity() throws Exception {
		Assumptions.assumeTrue(Files.isDirectory(BOOT_DIR) && Files.isDirectory(PC_DIR) && Files.isDirectory(APP_DIR),
				"Local upstream repos not present");

		MvcResult health = this.mvc.perform(get("/healthz")).andExpect(status().isOk()).andReturn();
		assertThat(this.jsonMapper.readTree(health.getResponse().getContentAsString()).path("status").asString())
			.isEqualTo("UP");

		String reqJson = """
				{
					"projectType": "fullstack",
					"groupId": "com.acme",
					"artifactId": "acme-suite",
					"name": "Acme Suite",
					"bizPackage": "com.acme.suite",
					"database": "mysql",
					"modules": ["ai"],
					"includeApp": true,
					"appOptions": {
						"appName": "Acme Mobile",
						"appSlug": "acme-mobile",
						"adapter": "mugsun-boot",
						"apiBaseUrl": "https://api.acme.example",
						"wxAppId": "wx1234567890abcdef",
						"harmonyBundleName": "com.acme.mobile",
						"companyName": "Acme Tech",
						"icpNumber": "京ICP备2026000002号-1A",
						"contactEmail": "ops@acme.example",
						"cleanDemo": true
					}
				}
				""";

		// 1. 生成 ZIP 并断言精确 Content-Length 与 POST /api/v1/generate/prepare 一致性
		MvcResult prepRes = this.mvc.perform(post("/api/v1/generate/prepare")
				.contentType(MediaType.APPLICATION_JSON)
				.content(reqJson))
			.andExpect(status().isOk())
			.andReturn();
		JsonNode prep = this.jsonMapper.readTree(prepRes.getResponse().getContentAsString());
		String downloadUrl = prep.path("downloadUrl").asString();
		long preparedSize = prep.path("sizeBytes").asLong();

		MvcResult postZipRes = this.mvc.perform(post("/starter.zip")
				.contentType(MediaType.APPLICATION_JSON)
				.content(reqJson))
			.andExpect(status().isOk())
			.andReturn();
		byte[] zipBytes = postZipRes.getResponse().getContentAsByteArray();
		assertThat(postZipRes.getResponse().getContentLengthLong()).isEqualTo(zipBytes.length).isEqualTo(preparedSize);

		MvcResult getZipRes = this.mvc.perform(get(URI.create(downloadUrl)))
			.andExpect(status().isOk())
			.andReturn();
		byte[] getZipBytes = getZipRes.getResponse().getContentAsByteArray();
		assertThat(getZipRes.getResponse().getContentLengthLong()).isEqualTo(getZipBytes.length).isEqualTo(preparedSize);
		assertThat(sha256(getZipBytes)).isEqualTo(sha256(zipBytes));

		Map<String, byte[]> entries = unzipToMap(zipBytes, "acme-suite/");
		assertThat(entries.keySet())
			.noneMatch((p) -> p.contains("/.git/") || p.startsWith(".git/")
					|| p.contains("/node_modules/") || p.contains("/target/")
					|| p.contains("/.codex/") || p.contains("/.impeccable/")
					|| p.endsWith("config/application-local.yml") || p.endsWith(".env.local")
					|| p.endsWith("harmony-configs/build-profile.json5")
					|| p.endsWith(".jqwik-database") || p.endsWith(".auto-import.json")
					|| p.endsWith("/docker/.env"));

		// 第一档安全瘦身实证：死文件/E2E/冗余脚本与元文件全部移除，单测守卫文件与已引用头像完好保留
		assertThat(entries).doesNotContainKeys(
				"frontend/src/mock/json/chinaMap.json",
				"frontend/playwright.config.ts",
				"frontend/AGENTS.md",
				"frontend/src/assets/images/3d/icon1.webp",
				"frontend/src/assets/images/avatar/avatar.webp",
				"backend/AGENTS.md",
				"backend/docker-compose.demo.yml",
				"backend/docker-compose.full.yml",
				"backend/scripts/customize.py");
		assertThat(entries.keySet()).noneMatch((p) -> p.startsWith("frontend/e2e")
				|| p.startsWith("frontend/tests/unit/gis/")
				|| p.startsWith("frontend/tests/unit/track/")
				|| p.startsWith("backend/deploy/demo/"));
		assertThat(entries.keySet()).anyMatch((p) -> p.startsWith("frontend/tests/unit/ai/"));
		assertThat(entries).containsKeys(
				"backend/scripts/check-banned-dependencies.sh",
				"backend/docs/demo/sql/demo-accounts.sql",
				"backend/mugsun-boot-core/src/main/resources/db/migration/V1__baseline.sql",
				"frontend/scripts/offline-icons.extra.txt",
				"frontend/src/assets/images/avatar/avatar5.webp",
				"frontend/src/assets/images/avatar/avatar10.webp");
		for (String mig : List.of("V18__dba_perf_indexes.sql", "V19__tenant_audit_chain.sql")) {
			if (Files.isRegularFile(BOOT_DIR.resolve("mugsun-boot-core/src/main/resources/db/migration/" + mig))) {
				assertThat(entries).containsKey("backend/mugsun-boot-core/src/main/resources/db/migration/" + mig);
			}
		}
		assertThat(entries.keySet()).anyMatch((p) -> p.startsWith("backend/mugsun-boot-core/src/test/"));

		// 未选 gis/track 目录被彻底移除
		assertThat(entries.keySet()).noneMatch((p) -> p.startsWith("backend/mugsun-boot-gis/"));
		assertThat(entries.keySet()).noneMatch((p) -> p.startsWith("backend/mugsun-boot-track/"));
		assertThat(entries.keySet()).anyMatch((p) -> p.startsWith("backend/mugsun-boot-ai/"));
		assertThat(entries.keySet()).noneMatch((p) -> p.startsWith("frontend/modules/gis/"));
		assertThat(entries.keySet()).noneMatch((p) -> p.startsWith("frontend/modules/track/"));
		assertThat(entries.keySet()).anyMatch((p) -> p.startsWith("frontend/modules/ai/"));

		// 前端 package.json: cesium/ol/gcoord/rrweb-player 移除，vite-plugin-static-copy 保留
		JsonNode pkg = this.jsonMapper.readTree(entries.get("frontend/package.json"));
		assertThat(pkg.path("name").asString()).isEqualTo("acme-suite-pc");
		assertThat(pkg.path("dependencies").has("cesium")).isFalse();
		assertThat(pkg.path("dependencies").has("ol")).isFalse();
		assertThat(pkg.path("dependencies").has("gcoord")).isFalse();
		assertThat(pkg.path("dependencies").has("rrweb-player")).isFalse();
		assertThat(pkg.path("dependencies").has("vue-element-plus-x")).isTrue();
		assertThat(pkg.path("devDependencies").has("vite-plugin-static-copy")).isTrue();

		// 移动端关键字段替换校验
		JsonNode manifest = this.jsonMapper.readTree(entries.get("mobile/manifest.json"));
		assertThat(manifest.path("name").asString()).isEqualTo("Acme Mobile");
		assertThat(manifest.path("mp-weixin").path("appid").asString()).isEqualTo("wx1234567890abcdef");
		JsonNode harmony = this.jsonMapper.readTree(entries.get("mobile/harmony-configs/AppScope/app.json5"));
		assertThat(harmony.path("app").path("bundleName").asString()).isEqualTo("com.acme.mobile");
		String envTs = new String(entries.get("mobile/config/env.ts"), StandardCharsets.UTF_8);
		assertThat(envTs).contains("storagePrefix: 'acme_mobile_'")
			.contains("adapter: 'mugsun-boot'")
			.contains("apiBaseUrl: 'https://api.acme.example'")
			.contains("bootBaseUrl: 'http://127.0.0.1:8080'");

		// 2. POST /api/v1/preview/file 与 ZIP 逐字节一致
		for (String path : List.of(
				"README.md",
				"backend/pom.xml",
				"backend/mugsun-boot-server/pom.xml",
				"backend/acme-suite-biz/pom.xml",
				"frontend/package.json",
				"frontend/.env",
				"mobile/manifest.json",
				"mobile/config/env.ts",
				"mobile/config/compliance.ts")) {
			String fileReq = "{\"request\":" + reqJson + ",\"path\":\"" + path + "\"}";
			MvcResult fr = this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content(fileReq))
				.andExpect(status().isOk())
				.andReturn();
			JsonNode node = this.jsonMapper.readTree(fr.getResponse().getContentAsString());
			assertThat(node.path("content").asString()).as(path)
				.isEqualTo(new String(entries.get(path), StandardCharsets.UTF_8));
		}
	}

	@Test
	@DisplayName("真实上游 mobile-app：独立初始化替换所有关键文件并与 preview/file 逐字节一致")
	void realMobileAppParity() throws Exception {
		Assumptions.assumeTrue(Files.isDirectory(APP_DIR), "Local mugsun-app not present");

		String reqJson = """
				{
					"projectType": "mobile-app",
					"appOptions": {
						"appName": "星海客户端",
						"appSlug": "star-client",
						"adapter": "rest",
						"apiBaseUrl": "https://api.starclient.dev",
						"harmonyBundleName": "dev.starclient.app",
						"companyName": "星海科技",
						"contactEmail": "hi@starclient.dev"
					}
				}
				""";

		byte[] zipBytes = this.mvc.perform(post("/starter.zip")
				.contentType(MediaType.APPLICATION_JSON)
				.content(reqJson))
			.andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getContentAsByteArray();

		Map<String, byte[]> entries = unzipToMap(zipBytes, "star-client/");
		assertThat(entries).containsKeys("manifest.json", "pages.json", "index.html",
				"config/env.ts", "config/compliance.ts", "core/hooks/useDeepLink.ts",
				"harmony-configs/AppScope/app.json5");
		assertThat(entries).doesNotContainKey("harmony-configs/build-profile.json5");

		// 未传 harmonyBundleName 时绝不泄漏本机 harmony-configs/AppScope/app.json5
		byte[] noHarmonyZip = this.mvc.perform(post("/starter.zip")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"projectType\":\"mobile-app\",\"appOptions\":{\"appName\":\"Clean App\",\"appSlug\":\"clean-app\"}}"))
			.andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getContentAsByteArray();
		Map<String, byte[]> cleanEntries = unzipToMap(noHarmonyZip, "clean-app/");
		assertThat(cleanEntries)
			.doesNotContainKeys("harmony-configs/AppScope/app.json5", "harmony-configs/build-profile.json5");
		assertThat(new String(cleanEntries.get("config/env.ts"), StandardCharsets.UTF_8))
			.doesNotContain("'api.example.com'");

		assertThat(new String(entries.get("core/hooks/useDeepLink.ts"), StandardCharsets.UTF_8))
			.contains("const CUSTOM_SCHEME_RE = /^(?:starclient|app):\\/\\/(.*)$/i");
		assertThat(new String(entries.get("pages.json"), StandardCharsets.UTF_8))
			.contains("\"navigationBarTitleText\": \"星海客户端\"");

		MvcResult fr = this.mvc.perform(post("/api/v1/preview/file")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"request\":" + reqJson + ",\"path\":\"config/compliance.ts\"}"))
			.andExpect(status().isOk())
			.andReturn();
		assertThat(this.jsonMapper.readTree(fr.getResponse().getContentAsString()).path("content").asString())
			.isEqualTo(new String(entries.get("config/compliance.ts"), StandardCharsets.UTF_8));
	}

	@Test
	@DisplayName("真实上游三仓归档（archive-dir 不可变模式）：实测 overlay gzip 体积、热命中耗时 <25ms，并与 POST /starter.zip 100% 字节与权限等价")
	void realUpstreamImmutableArchiveOverlaySizeLatencyAndParity(@TempDir Path tmp) throws Exception {
		Assumptions.assumeTrue(Files.isDirectory(BOOT_DIR) && Files.isDirectory(PC_DIR) && Files.isDirectory(APP_DIR),
				"Local upstream repos not present");

		// 1. 从本机真实上游三仓打包临时不可变 tar.gz（完全模拟生产 deploy/prepare-archives.sh）
		Path archiveDir = tmp.resolve("archives");
		Path cacheDir = tmp.resolve("cache");
		Files.createDirectories(archiveDir);
		for (String repo : List.of("boot", "pc", "app")) {
			SourceArchive local = this.localSourceArchiveProvider.requireArchive(repo);
			packArchiveEntries(archiveDir.resolve("mugsun-" + repo + "-1.1.0.tar.gz"),
					"mugsun-" + repo + "-1.1.0/", local.listEntries());
		}

		MugsunStartProperties props = new MugsunStartProperties();
		props.getSources().setMode("archive-dir");
		props.getSources().setArchiveDir(archiveDir.toString());
		for (String repo : List.of("boot", "pc", "app")) {
			props.getSources().repo(repo).setSha256(com.mugsun.start.source.ArchiveExtractor.sha256Hex(
					archiveDir.resolve("mugsun-" + repo + "-1.1.0.tar.gz")));
		}
		props.getSources().setCacheDir(cacheDir.toString());

		SourceArchiveProvider archProvider = new SourceArchiveProvider(props, this.catalogRepository);
		StaticZipEntryCache zipCache = new StaticZipEntryCache();
		StaticBundleService bundleService = new StaticBundleService(zipCache, this.catalogRepository);
		ProjectGeneratorService genService = new ProjectGeneratorService(this.catalogRepository, props, archProvider,
				this.starterAppGenerator, this.bootPlatformSlicer, this.pcFrontendSlicer, this.appClientSlicer);
		StarterDownloadController downloadCtrl = new StarterDownloadController(this.validator, genService, this.guard,
				this.jsonMapper, this.catalogRepository, archProvider, zipCache, bundleService);
		StaticBundleController bundleCtrl = new StaticBundleController(archProvider, bundleService, this.guard);

		// 2. 启动预热（等价于 StaticZipWarmupRunner）
		for (String repo : List.of("boot", "pc", "app")) {
			bundleService.warmBundle(archProvider.requireArchive(repo));
		}

		// 3. 实测热命中 fullstack overlay 体积（原始 & gzip）与延迟
		GenerateRequest req = new GenerateRequest();
		req.setProjectType("fullstack");
		req.setGroupId("com.acme");
		req.setArtifactId("my-erp");
		req.setName("My ERP");
		req.setDatabase("postgresql");

		// 预热 JIT 一次后再计时 5 次取中位耗时
		MockHttpServletRequest warmReq = new MockHttpServletRequest("POST", "/api/v1/generate/overlay");
		warmReq.setAttribute(RequestIds.ATTRIBUTE, RequestIds.ulid());
		downloadCtrl.overlay(warmReq, req);

		long[] durationsNanos = new long[5];
		Map<String, Object> lastBody = null;
		long missesBefore = zipCache.missCount();
		for (int i = 0; i < durationsNanos.length; i++) {
			MockHttpServletRequest httpReq = new MockHttpServletRequest("POST", "/api/v1/generate/overlay");
			httpReq.setAttribute(RequestIds.ATTRIBUTE, RequestIds.ulid());
			long t0 = System.nanoTime();
			var respEntity = downloadCtrl.overlay(httpReq, req);
			durationsNanos[i] = System.nanoTime() - t0;
			lastBody = respEntity.getBody();
		}
		java.util.Arrays.sort(durationsNanos);
		double medianOverlayMs = durationsNanos[durationsNanos.length / 2] / 1_000_000.0;
		assertThat(zipCache.missCount()).as("热命中 overlay 零新增静态条目压缩").isEqualTo(missesBefore);

		byte[] overlayJsonBytes = this.jsonMapper.writeValueAsBytes(lastBody);
		byte[] overlayGzipBytes = gzip(overlayJsonBytes);
		JsonNode ovNode = this.jsonMapper.readTree(overlayJsonBytes);

		// 实测热命中静态分片流式写出耗时与体积（使用覆盖批量 write(byte[],off,len) 的流以贴近真实 Tomcat CoyoteOutputStream）
		String rev = ovNode.path("rev").asString();
		Map<String, Map<String, ZipEntryState>> bundleContents = new LinkedHashMap<>();
		StringBuilder bundleReport = new StringBuilder();
		for (JsonNode b : ovNode.path("bundles")) {
			String id = b.path("id").asString();
			MockHttpServletRequest bReq = new MockHttpServletRequest("GET", b.path("url").asString());
			FastCaptureResponse bResp = new FastCaptureResponse();
			long bt0 = System.nanoTime();
			bundleCtrl.downloadBundle(id, rev, bReq, bResp);
			double bundleMs = (System.nanoTime() - bt0) / 1_000_000.0;
			assertThat(bResp.getStatus()).isEqualTo(200);
			byte[] bBytes = bResp.capturedBytes();
			assertThat(bBytes.length).isEqualTo(b.path("sizeBytes").asLong());
			assertThat(sha256(bBytes)).isEqualTo(b.path("sha256").asString());
			bundleContents.put(id, unzipWithPermissions(bBytes));
			bundleReport.append(String.format("%s=%.2fMB(total=%.1fms,%s) ", id, bBytes.length / 1_048_576.0, bundleMs,
					bResp.getHeader("Server-Timing")));
		}

		System.out.printf(
				"[OVERLAY-BENCHMARK] real fullstack: files=%d overlayFiles=%d rawJson=%dB(%.1fKB) gzipJson=%dB(%.1fKB) medianOverlay=%.2fms bundles=[%s]%n",
				ovNode.path("fileCount").asInt(),
				ovNode.path("overlayFiles").size(),
				overlayJsonBytes.length, overlayJsonBytes.length / 1024.0,
				overlayGzipBytes.length, overlayGzipBytes.length / 1024.0,
				medianOverlayMs,
				bundleReport.toString().trim());

		// 性能与体积硬断言
		assertThat(overlayGzipBytes.length).as("fullstack overlay gzip 后体积应 <= 60 KB").isLessThanOrEqualTo(60 * 1024);
		assertThat(medianOverlayMs).as("fullstack 热命中 overlay 中位耗时应 < 25 ms").isLessThan(25.0);

		// 4. 用 Java 解包静态分片 + keepEntries + overlayFiles，逐文件与 POST /starter.zip 100% 字节与权限等价
		MockHttpServletRequest postZipReq = new MockHttpServletRequest("POST", "/starter.zip");
		postZipReq.setContentType(MediaType.APPLICATION_JSON_VALUE);
		postZipReq.setContent(this.jsonMapper.writeValueAsBytes(req));
		MockHttpServletResponse postZipResp = new MockHttpServletResponse();
		downloadCtrl.downloadPost(postZipReq, postZipResp);
		assertThat(postZipResp.getStatus()).isEqualTo(200);
		byte[] postZipBytes = postZipResp.getContentAsByteArray();
		assertThat(postZipBytes.length).isEqualTo(ovNode.path("sizeBytes").asLong());

		String rootPrefix = ovNode.path("rootDir").asString() + "/";
		Map<String, ZipEntryState> expectedMap = new TreeMap<>();
		for (var e : unzipWithPermissions(postZipBytes).entrySet()) {
			assertThat(e.getKey()).startsWith(rootPrefix);
			expectedMap.put(e.getKey().substring(rootPrefix.length()), e.getValue());
		}

		Map<String, ZipEntryState> splicedMap = new TreeMap<>();
		Set<String> keptPaths = new LinkedHashSet<>();
		for (JsonNode b : ovNode.path("bundles")) {
			String id = b.path("id").asString();
			String prefix = b.path("prefix").asString();
			String dirPrefix = prefix.isEmpty() ? "" : prefix + "/";
			Map<String, ZipEntryState> bEntries = bundleContents.get(id);
			for (JsonNode relNode : ovNode.path("keepEntries").path(id)) {
				String rel = relNode.asString();
				ZipEntryState state = bEntries.get(rel);
				assertThat(state).as("missing in real bundle " + id + ": " + rel).isNotNull();
				String full = dirPrefix + rel;
				assertThat(keptPaths.add(full)).isTrue();
				splicedMap.put(full, state);
			}
		}
		Set<String> overlayPaths = new LinkedHashSet<>();
		for (JsonNode f : ovNode.path("overlayFiles")) {
			String path = f.path("path").asString();
			byte[] bytes = Base64.getDecoder().decode(f.path("contentBase64").asString());
			boolean exec = f.path("executable").asBoolean();
			assertThat(overlayPaths.add(path)).isTrue();
			splicedMap.put(path, new ZipEntryState(bytes, exec));
		}
		assertThat(Collections.disjoint(keptPaths, overlayPaths)).isTrue();
		assertThat(splicedMap.keySet()).containsExactlyElementsOf(expectedMap.keySet());
		for (String path : expectedMap.keySet()) {
			assertThat(splicedMap.get(path).executable()).as("exec " + path).isEqualTo(expectedMap.get(path).executable());
			assertThat(splicedMap.get(path).bytes()).as("bytes " + path).isEqualTo(expectedMap.get(path).bytes());
		}
	}

	private record ZipEntryState(byte[] bytes, boolean executable) {
	}

	private static final class FastCaptureResponse extends MockHttpServletResponse {

		private final ByteArrayOutputStream buffer = new ByteArrayOutputStream(65_536);

		private final jakarta.servlet.ServletOutputStream out = new jakarta.servlet.ServletOutputStream() {
			@Override
			public boolean isReady() {
				return true;
			}

			@Override
			public void setWriteListener(jakarta.servlet.WriteListener writeListener) {
			}

			@Override
			public void write(int b) {
				FastCaptureResponse.this.buffer.write(b);
			}

			@Override
			public void write(byte[] b, int off, int len) {
				FastCaptureResponse.this.buffer.write(b, off, len);
			}
		};

		@Override
		public jakarta.servlet.ServletOutputStream getOutputStream() {
			return this.out;
		}

		byte[] capturedBytes() {
			return this.buffer.toByteArray();
		}

	}

	private static Map<String, ZipEntryState> unzipWithPermissions(byte[] zipBytes) throws Exception {
		Map<String, ZipEntryState> map = new LinkedHashMap<>();
		try (ZipFile zf = ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(zipBytes)).get()) {
			var en = zf.getEntries();
			while (en.hasMoreElements()) {
				ZipArchiveEntry entry = en.nextElement();
				boolean exec = (entry.getUnixMode() & 0111) != 0;
				try (var in = zf.getInputStream(entry)) {
					map.put(entry.getName(), new ZipEntryState(in.readAllBytes(), exec));
				}
			}
		}
		return map;
	}

	private static void packArchiveEntries(Path target, String prefix, List<SourceEntry> entries) throws Exception {
		try (var fos = Files.newOutputStream(target);
				var bos = new java.io.BufferedOutputStream(fos);
				var gzos = new GzipCompressorOutputStream(bos);
				var taos = new TarArchiveOutputStream(gzos)) {
			taos.setLongFileMode(TarArchiveOutputStream.LONGFILE_POSIX);
			for (SourceEntry e : entries) {
				byte[] data = e.readAllBytes();
				TarArchiveEntry te = new TarArchiveEntry(prefix + e.path());
				te.setSize(data.length);
				te.setMode(e.executable() ? 0755 : 0644);
				taos.putArchiveEntry(te);
				taos.write(data);
				taos.closeArchiveEntry();
			}
			taos.finish();
		}
	}

	private static byte[] gzip(byte[] raw) throws Exception {
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		try (GZIPOutputStream gzos = new GZIPOutputStream(out)) {
			gzos.write(raw);
		}
		return out.toByteArray();
	}

	private static Map<String, byte[]> unzipToMap(byte[] zipBytes, String expectedPrefix) throws Exception {
		Map<String, byte[]> map = new LinkedHashMap<>();
		try (ZipFile zf = ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(zipBytes)).get()) {
			var en = zf.getEntries();
			while (en.hasMoreElements()) {
				ZipArchiveEntry entry = en.nextElement();
				assertThat(entry.getName()).startsWith(expectedPrefix);
				try (var in = zf.getInputStream(entry)) {
					map.put(entry.getName().substring(expectedPrefix.length()), in.readAllBytes());
				}
			}
		}
		return map;
	}

	private static String sha256(byte[] data) throws Exception {
		return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
	}

}
