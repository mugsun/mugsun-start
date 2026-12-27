package com.mugsun.start.web;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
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

	private static final Path BOOT_DIR = Path.of("/home/wdx/mugsun/mugsun-boot");

	private static final Path PC_DIR = Path.of("/home/wdx/mugsun/mugsun-pc");

	private static final Path APP_DIR = Path.of("/home/wdx/mugsun/mugsun-app");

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
