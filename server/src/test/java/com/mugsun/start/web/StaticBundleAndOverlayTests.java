package com.mugsun.start.web;

import java.io.BufferedOutputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;

import com.mugsun.start.TemplateFixtures;
import com.mugsun.start.source.SourceArchiveProvider;
import com.mugsun.start.zip.DeterministicZipWriter;
import com.mugsun.start.zip.StaticBundleService;
import com.mugsun.start.zip.StaticZipEntryCache;
import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.WriteListener;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;
import org.apache.commons.compress.compressors.gzip.GzipCompressorOutputStream;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpHeaders;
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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class StaticBundleAndOverlayTests {

	private static final Pattern HEX_12 = Pattern.compile("^[0-9a-f]{12}$");

	private static final Pattern HEX_64 = Pattern.compile("^[0-9a-f]{64}$");

	private static final Pattern SERVER_TIMING = Pattern.compile("^build;dur=\\d+\\.\\d+$");

	private static final String BUNDLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

	@TempDir
	static Path fixturesRoot;

	@DynamicPropertySource
	static void configureArchivesAndStaticDir(DynamicPropertyRegistry registry) throws Exception {
		Path archiveDir = fixturesRoot.resolve("archives");
		Path cacheDir = fixturesRoot.resolve("cache");
		Path staticDir = fixturesRoot.resolve("static");
		Files.createDirectories(archiveDir);
		Files.createDirectories(staticDir);
		Files.writeString(staticDir.resolve("index.html"), "<!doctype html><div id='app'>SPA-HOME</div>",
				StandardCharsets.UTF_8);

		// 1. boot 归档（含全部可选模块、各方言迁移、可执行脚本、敏感文件与第一档死文件）
		Map<String, TarFile> bootFiles = new LinkedHashMap<>();
		bootFiles.put("pom.xml", TarFile.text("""
				<project>
					<modules>
						<module>mugsun-boot-core</module>
						<module>mugsun-boot-gis</module>
						<module>mugsun-boot-track</module>
						<module>mugsun-boot-ai</module>
						<module>mugsun-boot-server</module>
					</modules>
				</project>
				"""));
		bootFiles.put("mvnw", TarFile.exec("#!/usr/bin/env bash\necho mvnw\n"));
		bootFiles.put("Dockerfile", TarFile.text(TemplateFixtures.BOOT_DOCKER));
		bootFiles.put("Dockerfile.dockerignore", TarFile.text("target/\n"));
		bootFiles.put("mugsun-boot-core/pom.xml", TarFile.text("<project><artifactId>mugsun-boot-core</artifactId></project>"));
		bootFiles.put("mugsun-boot-core/src/main/resources/application.yml",
				TarFile.text("spring:\n  config:\n    import:\n      - optional:file:./config/application-local.yml\n"));
		bootFiles.put("mugsun-boot-core/src/main/resources/db/migration/V1__baseline.sql", TarFile.text("-- pg baseline\n"));
		bootFiles.put("mugsun-boot-core/src/main/resources/db/migration-og/V1__baseline.sql", TarFile.text("-- og baseline\n"));
		bootFiles.put("mugsun-boot-core/src/main/resources/db/migration-mysql/V1__baseline.sql", TarFile.text("-- mysql baseline\n"));
		bootFiles.put("mugsun-boot-core/src/main/resources/static/logo.png",
				TarFile.bin(new byte[] { (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A }));
		bootFiles.put("mugsun-boot-core/src/test/java/com/mugsun/boot/CoreGuardTest.java", TarFile.text("class CoreGuardTest {}"));
		bootFiles.put("mugsun-boot-gis/pom.xml", TarFile.text("<project><artifactId>mugsun-boot-gis</artifactId></project>"));
		bootFiles.put("mugsun-boot-gis/src/main/java/com/mugsun/boot/gis/GisService.java", TarFile.text("class GisService {}"));
		bootFiles.put("mugsun-boot-track/pom.xml", TarFile.text("<project><artifactId>mugsun-boot-track</artifactId></project>"));
		bootFiles.put("mugsun-boot-track/src/main/java/com/mugsun/boot/track/TrackService.java", TarFile.text("class TrackService {}"));
		bootFiles.put("mugsun-boot-ai/pom.xml", TarFile.text("<project><artifactId>mugsun-boot-ai</artifactId></project>"));
		bootFiles.put("mugsun-boot-ai/src/main/java/com/mugsun/boot/ai/AiService.java", TarFile.text("class AiService {}"));
		bootFiles.put("mugsun-boot-server/pom.xml", TarFile.text("<project><artifactId>mugsun-boot-server</artifactId></project>"));
		bootFiles.put("mugsun-boot-server/src/test/java/com/mugsun/boot/track/TrackJobTest.java", TarFile.text("class TrackJobTest {}"));
		bootFiles.put("mugsun-boot-server/src/test/java/com/mugsun/boot/ai/AiDisabledApiTest.java", TarFile.text("class AiDisabledApiTest {}"));
		bootFiles.put("mugsun-boot-server/src/test/java/com/mugsun/boot/DemoAccountsApiTest.java", TarFile.text("class DemoAccountsApiTest {}"));
		bootFiles.put("scripts/check-banned-dependencies.sh", TarFile.exec("#!/usr/bin/env bash\nexit 0\n"));
		bootFiles.put("scripts/pg-enable-log-partitions.sql", TarFile.text("-- partitions\n"));
		bootFiles.put("docs/demo/sql/demo-accounts.sql", TarFile.text("-- demo sql\n"));
		bootFiles.put("docs/demo/readonly-endpoints.md", TarFile.text("# readonly\n"));
		bootFiles.put("deploy/k8s/deployment.yaml", TarFile.text("kind: Deployment\n"));
		bootFiles.put("empty-marker.txt", TarFile.text(""));
		// 敏感文件（应被 SourceFilter 排除）
		bootFiles.put("config/application-local.yml", TarFile.text("secret: leaked"));
		bootFiles.put("certs/server.key", TarFile.text("PRIVATE KEY"));
		// 第一档通用死文件（应被静态分片排除）
		bootFiles.put("scripts/customize.py", TarFile.text("print('dev')"));
		bootFiles.put("docs/Spring-AI接入.md", TarFile.text("# internal doc"));
		bootFiles.put("deploy/demo/docker-compose.prod.yml", TarFile.text("services: {}"));
		bootFiles.put("docker-compose.demo.yml", TarFile.text("services: {}"));
		bootFiles.put("docker-compose.full.yml", TarFile.text("services: {}"));
		bootFiles.put("AGENTS.md", TarFile.text("# agents"));
		bootFiles.put(".github/workflows/upstream.yml", TarFile.text("name: upstream"));
		createTarGz(archiveDir.resolve("mugsun-boot-1.1.0.tar.gz"), "mugsun-boot-1.1.0/", bootFiles);

		// 2. pc 归档（含全部可选模块、单测、pnpm-lock、已引用头像与第一档死文件）
		Map<String, TarFile> pcFiles = new LinkedHashMap<>();
		String pcPackage = """
				{
				  "name": "mugsun-pc",
				  "dependencies": {
				    "vue": "^3.5.0",
				    "cesium": "^1.0.0",
				    "ol": "^10.0.0",
				    "rrweb-player": "^2.0.0",
				    "vue-element-plus-x": "^2.0.0"
				  },
				  "devDependencies": {
				    "vite-plugin-static-copy": "^4.1.1"
				  }
				}
				""";
		pcFiles.put("package.json", TarFile.text(pcPackage));
		pcFiles.put("pnpm-lock.yaml", TarFile.text(TemplateFixtures.lock(pcPackage)));
		pcFiles.put("Dockerfile", TarFile.text(TemplateFixtures.PC_DOCKER));
		pcFiles.put(".dockerignore", TarFile.text("node_modules/\n"));
		pcFiles.put("index.html", TarFile.text("<html><head><title>Mugsun</title></head></html>"));
		pcFiles.put("src/main.ts", TarFile.text("console.log('boot')\n"));
		pcFiles.put("src/config/index.ts", TarFile.text("export default { systemInfo: { name: 'Mugsun' } }\n"));
		pcFiles.put(".env", TarFile.text("VITE_PORT = 3006\nVITE_ENABLE_CLOUD = true\nVITE_ENABLE_GIS = true\nVITE_ENABLE_TRACK = true\nVITE_ENABLE_AI = true\n"));
		pcFiles.put(".env.development", TarFile.text("VITE_API_PROXY_URL = http://localhost:8080\n"));
		pcFiles.put("modules/gis/index.ts", TarFile.text("export const gis = true\n"));
		pcFiles.put("modules/track/index.ts", TarFile.text("export const track = true\n"));
		pcFiles.put("modules/ai/index.ts", TarFile.text("export const ai = true\n"));
		pcFiles.put("modules/cloud/index.ts", TarFile.text("export {}\n"));
		pcFiles.put("tests/unit/cloud/api.test.ts", TarFile.text("export {}\n"));
		pcFiles.put("tests/unit/gis/map.test.ts", TarFile.text("test('gis', () => {})\n"));
		pcFiles.put("tests/unit/track/replay.test.ts", TarFile.text("test('track', () => {})\n"));
		pcFiles.put("tests/unit/ai/chat.test.ts", TarFile.text("test('ai', () => {})\n"));
		pcFiles.put("scripts/offline-icons.extra.txt", TarFile.text("ri:home-line\n"));
		pcFiles.put("src/assets/images/avatar/avatar5.webp", TarFile.bin("RIFF5555WEBP".getBytes(StandardCharsets.US_ASCII)));
		pcFiles.put("src/assets/images/avatar/avatar10.webp", TarFile.bin("RIFF1010WEBP".getBytes(StandardCharsets.US_ASCII)));
		pcFiles.put("docs/前端说明-中文.md", TarFile.text("# 中文路径测试\n"));
		// 第一档通用死文件（应被静态分片排除）
		pcFiles.put("src/mock/json/chinaMap.json", TarFile.text("{\"huge\":true}"));
		pcFiles.put("e2e/crawl.spec.ts", TarFile.text("test"));
		pcFiles.put("e2e-smoke/smoke.spec.ts", TarFile.text("test"));
		pcFiles.put("playwright.config.ts", TarFile.text("export default {}"));
		pcFiles.put("tests/unit/e2e/captcha.test.ts", TarFile.text("test"));
		pcFiles.put("scripts/clean-dev.ts", TarFile.text("dev"));
		pcFiles.put("design-system/mugsun/MASTER.md", TarFile.text("ds"));
		pcFiles.put("AGENTS.md", TarFile.text("agents"));
		pcFiles.put(".github/workflows/pc-ci.yml", TarFile.text("name: pc"));
		pcFiles.put("src/assets/images/3d/icon1.webp", TarFile.bin("RIFFDEADWEBP".getBytes(StandardCharsets.US_ASCII)));
		pcFiles.put("src/assets/images/avatar/avatar.webp", TarFile.bin("RIFFDEADWEBP".getBytes(StandardCharsets.US_ASCII)));
		pcFiles.put("src/assets/images/avatar/avatar1.webp", TarFile.bin("RIFFDEADWEBP".getBytes(StandardCharsets.US_ASCII)));
		createTarGz(archiveDir.resolve("mugsun-pc-1.1.0.tar.gz"), "mugsun-pc-1.1.0/", pcFiles);

		// 3. app 归档（含 .github 保留给单仓 mobile-app、脚本权限位、敏感文件排除）
		Map<String, TarFile> appFiles = new LinkedHashMap<>();
		appFiles.put("manifest.json", TarFile.text("{\"name\":\"mugsun-app\",\"appid\":\"__UNI__000\",\"mp-weixin\":{\"appid\":\"\"}}"));
		appFiles.put("pages.json", TarFile.text("{\"globalStyle\":{\"navigationBarTitleText\":\"Mugsun App\"}}"));
		appFiles.put("index.html", TarFile.text("<html><head><title>Mugsun App</title></head></html>"));
		appFiles.put("package.json", TarFile.text(TemplateFixtures.APP_PACKAGE));
		appFiles.put("scripts/check-boot-contract.mjs", TarFile.exec(TemplateFixtures.APP_CONTRACT));
		TemplateFixtures.skills().forEach((path, text) -> appFiles.put(path, TarFile.text(text)));
		appFiles.put("App.uvue", TarFile.text("<script>export default {}</script>\n"));
		appFiles.put("README.md", TarFile.text("# Mugsun App\n"));
		appFiles.put("scripts/doctor.mjs", TarFile.exec("#!/usr/bin/env node\nconsole.log('ok')\n"));
		appFiles.put(".github/workflows/app-ci.yml", TarFile.text("name: app-ci\n"));
		appFiles.put("core/hooks/useDeepLink.ts", TarFile.text("const CUSTOM_SCHEME_RE = /^(?:mugsun|app):\\/\\/(.*)$/i\n"));
		appFiles.put("harmony-configs/AppScope/app.example.json5", TarFile.text("{\"app\":{\"bundleName\":\"com.example.x\"}}"));
		appFiles.put("config/env.ts", TarFile.text("""
				const DEV_CONFIG = {
					appName: 'Mugsun App',
					adapter: 'mock',
					bootBaseUrl: 'http://127.0.0.1:8080',
					restBaseUrl: 'http://127.0.0.1:8080/api',
					storagePrefix: 'ms_app_',
					allowedWebviewHosts: ['beian.miit.gov.cn', 'docs.mugsun.com'],
					features: { devTools: false }
				}
				const PROD_CONFIG = {
					...DEV_CONFIG,
					adapter: 'mugsun-boot',
					apiBaseUrl: 'https://api.example.com',
					restBaseUrl: 'https://api.example.com/api',
					bootBaseUrl: 'https://api.example.com',
					allowedWebviewHosts: ['beian.miit.gov.cn'],
					features: { devTools: true }
				}
				"""));
		appFiles.put("config/compliance.ts", TarFile.text("""
				const COMPLIANCE_CONFIG = {
					appDisplayName: 'Mugsun App',
					companyName: 'Mugsun',
					icpNumber: '',
					contactEmail: 'support@example.com',
					shareBaseUrl: 'https://api.example.com/share'
				}
				"""));
		// 敏感文件（应被 SourceFilter 排除）
		appFiles.put("harmony-configs/build-profile.json5", TarFile.text("{\"signing\":true}"));
		appFiles.put("harmony-configs/AppScope/app.json5", TarFile.text("{\"app\":{\"bundleName\":\"leaked\"}}"));
		createTarGz(archiveDir.resolve("mugsun-app-1.1.0.tar.gz"), "mugsun-app-1.1.0/", appFiles);

		for (String repo : List.of("boot", "pc", "app")) {
			String pin = sha256(Files.readAllBytes(archiveDir.resolve("mugsun-" + repo + "-1.1.0.tar.gz")));
			registry.add("mugsun.start.sources." + repo + ".sha256", () -> pin);
		}
		registry.add("mugsun.start.sources.mode", () -> "archive-dir");
		registry.add("mugsun.start.sources.archive-dir", archiveDir::toString);
		registry.add("mugsun.start.sources.cache-dir", cacheDir::toString);
		registry.add("mugsun.start.static-dir", staticDir::toString);
		registry.add("mugsun.start.preview.max-concurrent", () -> "4");
		registry.add("mugsun.start.preview.max-concurrent-downloads", () -> "64");
		registry.add("mugsun.start.preview.acquire-timeout", () -> "100ms");
	}

	@LocalServerPort
	private int port;

	@Autowired
	private WebApplicationContext wac;

	@Autowired
	private RequestIdFilter requestIdFilter;

	@Autowired
	private SourceArchiveProvider sourceArchiveProvider;

	@Autowired
	private StaticBundleService staticBundleService;

	@Autowired
	private StaticZipEntryCache staticZipEntryCache;

	@Autowired
	private StaticBundleController bundleController;

	@Autowired
	private GenerationGuard guard;

	@Autowired
	private JsonMapper jsonMapper;

	private MockMvc mvc;

	@BeforeEach
	void setUp() {
		this.guard.invalidateAll();
		this.mvc = MockMvcBuilders.webAppContextSetup(this.wac)
			.addFilters(this.requestIdFilter)
			.build();
	}

	@Test
	@DisplayName("GET /api/v1/bundles/{repo}/{rev}.zip 白名单校验、rev 匹配、不可变强缓存、ETag 与 304 契约")
	void bundleEndpointValidationAndCachingHeaders() throws Exception {
		String rev = this.sourceArchiveProvider.currentRevision();
		assertThat(rev).matches(HEX_12);

		// 1. 非法 repo -> 400 INVALID_PARAMETER（中英文文案均无泄漏）
		for (String badRepo : List.of("cloud", "unknown", "BOOT")) {
			MvcResult badZh = this.mvc.perform(get("/api/v1/bundles/" + badRepo + "/" + rev + ".zip")
					.header(HttpHeaders.ACCEPT_LANGUAGE, "zh-CN"))
				.andExpect(status().isBadRequest())
				.andReturn();
			JsonNode errZh = this.jsonMapper.readTree(badZh.getResponse().getContentAsString());
			assertThat(errZh.path("code").asString()).isEqualTo("INVALID_PARAMETER");
			assertThat(errZh.path("details").get(0).path("field").asString()).isEqualTo("repo");
			assertThat(errZh.path("message").asString()).contains("boot");

			MvcResult badEn = this.mvc.perform(get("/api/v1/bundles/" + badRepo + "/" + rev + ".zip")
					.header(HttpHeaders.ACCEPT_LANGUAGE, "en-US"))
				.andExpect(status().isBadRequest())
				.andReturn();
			JsonNode errEn = this.jsonMapper.readTree(badEn.getResponse().getContentAsString());
			assertThat(errEn.path("code").asString()).isEqualTo("INVALID_PARAMETER");
			assertThat(errEn.path("message").asString()).containsIgnoringCase("Unsupported source repository");
		}

		// 2. 非法 rev 格式或过旧不匹配 rev -> 404 FILE_NOT_FOUND
		for (String badRev : List.of("000000000000", "not-a-hex", "ABCDEF012345", "12345")) {
			MvcResult notFound = this.mvc.perform(get("/api/v1/bundles/boot/" + badRev + ".zip"))
				.andExpect(status().isNotFound())
				.andReturn();
			assertThat(this.jsonMapper.readTree(notFound.getResponse().getContentAsString()).path("code").asString())
				.isEqualTo("FILE_NOT_FOUND");
		}

		// 3. 合法三仓分片下载 + 不可变强缓存 + ETag + 304
		for (String repo : List.of("boot", "pc", "app")) {
			MvcResult res = this.mvc.perform(get("/api/v1/bundles/" + repo + "/" + rev + ".zip"))
				.andExpect(status().isOk())
				.andExpect(header().string(HttpHeaders.CONTENT_TYPE, "application/zip"))
				.andExpect(header().string(HttpHeaders.CACHE_CONTROL, BUNDLE_CACHE_CONTROL))
				.andExpect(header().string("X-Content-Type-Options", "nosniff"))
				.andReturn();

			byte[] zipBytes = res.getResponse().getContentAsByteArray();
			String etag = res.getResponse().getHeader(HttpHeaders.ETAG);
			assertThat(res.getResponse().getContentLengthLong()).as(repo).isEqualTo(zipBytes.length);
			assertThat(etag).as(repo).isEqualTo("\"" + sha256(zipBytes) + "\"");
			assertThat(res.getResponse().getHeader("Server-Timing")).as(repo).matches(SERVER_TIMING);
			assertThat(res.getResponse().getHeader(RequestIds.HEADER)).isNotBlank();

			// 强 ETag 命中 304
			MvcResult notMod = this.mvc.perform(get("/api/v1/bundles/" + repo + "/" + rev + ".zip")
					.header(HttpHeaders.IF_NONE_MATCH, etag))
				.andExpect(status().isNotModified())
				.andExpect(header().string(HttpHeaders.ETAG, etag))
				.andExpect(header().string(HttpHeaders.CACHE_CONTROL, BUNDLE_CACHE_CONTROL))
				.andReturn();
			assertThat(notMod.getResponse().getContentAsByteArray()).isEmpty();
			assertThat(notMod.getResponse().getHeader("Server-Timing")).matches(SERVER_TIMING);

			// 弱 ETag 命中 304
			this.mvc.perform(get("/api/v1/bundles/" + repo + "/" + rev + ".zip")
					.header(HttpHeaders.IF_NONE_MATCH, "W/" + etag))
				.andExpect(status().isNotModified());

			// 不匹配 ETag 返回 200 且零新增静态缓存 miss
			long missesBefore = this.staticZipEntryCache.missCount();
			MvcResult second = this.mvc.perform(get("/api/v1/bundles/" + repo + "/" + rev + ".zip")
					.header(HttpHeaders.IF_NONE_MATCH, "\"ffffffff\""))
				.andExpect(status().isOk())
				.andReturn();
			assertThat(this.staticZipEntryCache.missCount()).isEqualTo(missesBefore);
			assertThat(second.getResponse().getContentAsByteArray()).isEqualTo(zipBytes);
		}
	}

	@Test
	@DisplayName("静态分片排除第一档死文件与敏感文件，保留全部可选模块/方言，并输出前端可直接切片的标准 32-bit ZIP")
	void bundleContentsExcludeTier1DeadFilesAndProduceStandardZip32() throws Exception {
		String rev = this.sourceArchiveProvider.currentRevision();

		byte[] bootZip = fetchBundleBytes("boot", rev);
		Map<String, EntryInfo> bootEntries = inspectZip(bootZip);
		assertThat(new ArrayList<>(bootEntries.keySet())).isSorted();
		assertThat(bootEntries).containsKeys(
				"mvnw",
				"mugsun-boot-core/pom.xml",
				"mugsun-boot-core/src/main/resources/db/migration/V1__baseline.sql",
				"mugsun-boot-core/src/main/resources/db/migration-og/V1__baseline.sql",
				"mugsun-boot-core/src/main/resources/db/migration-mysql/V1__baseline.sql",
				"mugsun-boot-core/src/main/resources/static/logo.png",
				"mugsun-boot-gis/pom.xml",
				"mugsun-boot-track/pom.xml",
				"mugsun-boot-ai/pom.xml",
				"mugsun-boot-server/src/test/java/com/mugsun/boot/track/TrackJobTest.java",
				"scripts/check-banned-dependencies.sh",
				"scripts/pg-enable-log-partitions.sql",
				"docs/demo/sql/demo-accounts.sql",
				"docs/demo/readonly-endpoints.md",
				"deploy/k8s/deployment.yaml",
				"empty-marker.txt");
		assertThat(bootEntries).doesNotContainKeys(
				"config/application-local.yml",
				"certs/server.key",
				"scripts/customize.py",
				"docs/Spring-AI接入.md",
				"deploy/demo/docker-compose.prod.yml",
				"docker-compose.demo.yml",
				"docker-compose.full.yml",
				"AGENTS.md",
				".github/workflows/upstream.yml");
		assertThat(bootEntries.get("mvnw").executable()).isTrue();
		assertThat(bootEntries.get("scripts/check-banned-dependencies.sh").executable()).isTrue();
		assertThat(bootEntries.get("mugsun-boot-core/pom.xml").executable()).isFalse();
		assertThat(bootEntries.get("mugsun-boot-core/src/main/resources/static/logo.png").method())
			.isEqualTo(ZipEntry.STORED);
		assertThat(bootEntries.get("empty-marker.txt").method()).isEqualTo(ZipEntry.STORED);
		assertRawZip32BrowserSpliceCompatible(bootZip, bootEntries.size());

		byte[] pcZip = fetchBundleBytes("pc", rev);
		Map<String, EntryInfo> pcEntries = inspectZip(pcZip);
		assertThat(new ArrayList<>(pcEntries.keySet())).isSorted();
		assertThat(pcEntries).containsKeys(
				"src/main.ts",
				"pnpm-lock.yaml",
				"Dockerfile",
				".dockerignore",
				"modules/gis/index.ts",
				"modules/track/index.ts",
				"modules/ai/index.ts",
				"tests/unit/gis/map.test.ts",
				"tests/unit/track/replay.test.ts",
				"tests/unit/ai/chat.test.ts",
				"scripts/offline-icons.extra.txt",
				"src/assets/images/avatar/avatar5.webp",
				"src/assets/images/avatar/avatar10.webp",
				"docs/前端说明-中文.md");
		assertThat(new String(pcEntries.get(".env").bytes(), StandardCharsets.UTF_8)).contains("VITE_ENABLE_CLOUD = false");
		assertThat(pcEntries).doesNotContainKeys(
				"modules/cloud/index.ts",
				"tests/unit/cloud/api.test.ts",
				"src/mock/json/chinaMap.json",
				"e2e/crawl.spec.ts",
				"e2e-smoke/smoke.spec.ts",
				"playwright.config.ts",
				"tests/unit/e2e/captcha.test.ts",
				"scripts/clean-dev.ts",
				"design-system/mugsun/MASTER.md",
				"AGENTS.md",
				".github/workflows/pc-ci.yml",
				"src/assets/images/3d/icon1.webp",
				"src/assets/images/avatar/avatar.webp",
				"src/assets/images/avatar/avatar1.webp");
		assertThat(pcEntries.get("src/assets/images/avatar/avatar5.webp").method()).isEqualTo(ZipEntry.STORED);
		assertRawZip32BrowserSpliceCompatible(pcZip, pcEntries.size());

		byte[] appZip = fetchBundleBytes("app", rev);
		Map<String, EntryInfo> appEntries = inspectZip(appZip);
		assertThat(new ArrayList<>(appEntries.keySet())).isSorted();
		assertThat(appEntries).containsKeys("App.uvue", "scripts/doctor.mjs", ".github/workflows/app-ci.yml");
		assertThat(appEntries.keySet()).containsAll(TemplateFixtures.skills().keySet());
		assertThat(appEntries).doesNotContainKeys("harmony-configs/build-profile.json5", "harmony-configs/AppScope/app.json5");
		assertThat(appEntries.get("scripts/doctor.mjs").executable()).isTrue();
		assertRawZip32BrowserSpliceCompatible(appZip, appEntries.size());
	}

	@Test
	void backendReproductionAndBlankVersionsMatchPostedZip() throws Exception {
		for (String type : List.of("backend", "fullstack")) {
			for (var packages : List.of(List.of("", ""), List.of("com.acme.base", ""),
					List.of("", "com.acme.orders"), List.of("com.acme.base", "com.acme.orders"))) {
				String pkg = packages.get(0);
				String biz = packages.get(1);
				String json = """
						{"projectType":"%s","artifactId":"shop-api","version":"   ",
						 "packageName":"%s","bizPackage":"%s"}
						""".formatted(type, pkg, biz);
				var overlay = this.mvc.perform(post("/api/v1/generate/overlay")
						.contentType(MediaType.APPLICATION_JSON).content(json))
					.andExpect(status().isOk()).andReturn().getResponse();
				String curl = this.jsonMapper.readTree(overlay.getContentAsString()).path("curlCommand").asString();
				String url = curl.substring(curl.indexOf("/starter.zip?"), curl.lastIndexOf("'"));
				var posted = this.mvc.perform(post("/starter.zip").contentType(MediaType.APPLICATION_JSON).content(json))
					.andExpect(status().isOk()).andReturn().getResponse();
				for (String suffix : List.of("", "&version=", "&version=%20", "&version=%20%20%20")) {
					var replay = this.mvc.perform(get(URI.create(url + suffix)))
						.andExpect(status().isOk()).andReturn().getResponse();
					assertThat(replay.getContentLengthLong()).isEqualTo(posted.getContentAsByteArray().length);
					assertThat(replay.getContentAsByteArray()).as(type + suffix).isEqualTo(posted.getContentAsByteArray());
				}
				this.mvc.perform(get(URI.create(url + "&version=%20%09%20")))
						.andExpect(status().isBadRequest());
			}
		}
	}

	@Test
	void commandsPreserveBackendPackageAndBusinessOverride() throws Exception {
		for (String type : List.of("backend", "fullstack")) {
			for (String biz : List.of("", "com.acme.orders")) {
				var response = this.mvc.perform(post("/api/v1/generate/overlay")
						.contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"projectType":"%s","artifactId":"shop-api","version":"  ",
								 "packageName":"com.acme.shop","bizPackage":"%s"}
								""".formatted(type, biz)))
					.andExpect(status().isOk()).andReturn().getResponse();
				var overlay = this.jsonMapper.readTree(response.getContentAsString());
				String cli = overlay.path("cliCommand").asString();
				String curl = overlay.path("curlCommand").asString();
				assertThat(cli).contains("--package-name com.acme.shop").doesNotContain("--version-str");
				assertThat(curl).contains("packageName=com.acme.shop").doesNotContain("version=");
				assertThat(overlay.path("fallbackDownloadUrl").asString()).contains("packageName=com.acme.shop");
				if (!biz.isEmpty()) {
					assertThat(cli).contains("--biz-package " + biz);
					assertThat(curl).contains("bizPackage=" + biz);
				}
			}
		}
	}

	@Test
	@DisplayName("POST /api/v1/generate/overlay + GET /api/v1/bundles 拼装结果与 POST /starter.zip 在全部形态下 100% 字节与权限等价")
	void overlayPlusBundlesMatchesPostStarterZipByteForByteAcrossAllTypes() throws Exception {
		List<OverlayScenario> scenarios = List.of(
				new OverlayScenario("starter-service-default", "zh-CN", """
						{"projectType":"starter-service","groupId":"com.acme","artifactId":"billing-api"}
						""", List.of()),
				new OverlayScenario("starter-service-empty-starters", "en-US", """
						{"projectType":"starter-service","artifactId":"tiny-svc","starters":[]}
						""", List.of()),
				new OverlayScenario("backend-opengauss-gis-ai", "zh-CN", """
						{
							"projectType": "backend",
							"groupId": "cn.gov.demo",
							"artifactId": "gov-portal",
							"bizPackage": "cn.gov.portal",
							"database": "opengauss",
							"modules": ["gis", "ai"],
							"deliveryOptions": { "dockerCompose": false, "dockerfile": true, "githubCi": true }
						}
						""", List.of(new ExpectedBundle("boot", ""))),
				new OverlayScenario("backend-with-app", "zh-CN", """
						{
							"projectType": "backend",
							"artifactId": "suite-api",
							"database": "mysql",
							"modules": ["gis", "ai"],
							"includeApp": true,
							"appOptions": { "appName": "星辰移动", "appSlug": "star-mobile" }
						}
						""", List.of(new ExpectedBundle("boot", "backend"), new ExpectedBundle("app", "mobile"))),
				new OverlayScenario("fullstack-default-zh", "zh-CN", """
						{"projectType":"fullstack","artifactId":"my-erp","name":"My ERP"}
						""", List.of(new ExpectedBundle("boot", "backend"), new ExpectedBundle("pc", "frontend"))),
				new OverlayScenario("fullstack-default-en", "en-US", """
						{"projectType":"fullstack","artifactId":"my-erp-en"}
						""", List.of(new ExpectedBundle("boot", "backend"), new ExpectedBundle("pc", "frontend"))),
				new OverlayScenario("fullstack-all-modules", "zh-CN", """
						{"projectType":"fullstack","artifactId":"all-mods","modules":["gis","track","ai"]}
						""", List.of(new ExpectedBundle("boot", "backend"), new ExpectedBundle("pc", "frontend"))),
				new OverlayScenario("fullstack-include-app-opengauss-gis-ai", "zh-CN", """
						{
							"projectType": "fullstack",
							"groupId": "com.acme",
							"artifactId": "acme-erp",
							"name": "Acme ERP 平台",
							"bizPackage": "com.acme.erp",
							"version": "2.1.0",
							"baseDir": "acme-workspace",
							"database": "opengauss",
							"modules": ["gis", "ai"],
							"includeApp": true,
							"appOptions": {
								"appName": "星辰移动端",
								"appSlug": "star-mobile",
								"adapter": "rest",
								"apiBaseUrl": "https://api.star.cn",
								"wxAppId": "wx1234567890abcdef",
								"harmonyBundleName": "cn.star.mobile",
								"dcloudAppId": "__UNI__1234567",
								"companyName": "星辰科技",
								"icpNumber": "京ICP备2026000001号-1A",
								"contactEmail": "ops@star.cn",
								"cleanDemo": true
							},
							"deliveryOptions": { "dockerCompose": true, "dockerfile": false, "githubCi": true }
						}
						""", List.of(new ExpectedBundle("boot", "backend"),
								new ExpectedBundle("pc", "frontend"),
								new ExpectedBundle("app", "mobile"))),
				new OverlayScenario("mobile-app-with-harmony", "zh-CN", """
						{
							"projectType": "mobile-app",
							"appOptions": {
								"appName": "星海客户端",
								"appSlug": "star-client",
								"adapter": "rest",
								"apiBaseUrl": "https://api.starclient.dev",
								"harmonyBundleName": "dev.starclient.app",
								"cleanDemo": true
							}
						}
						""", List.of(new ExpectedBundle("app", ""))),
				new OverlayScenario("mobile-app-no-harmony", "zh-CN", """
						{
							"projectType": "mobile-app",
							"appOptions": { "appName": "Clean App", "appSlug": "clean-app" }
						}
						""", List.of(new ExpectedBundle("app", ""))));

		Map<String, Map<String, EntryInfo>> downloadedBundles = new LinkedHashMap<>();

		for (OverlayScenario s : scenarios) {
			// 1. POST /api/v1/generate/overlay
			MvcResult ovRes = this.mvc.perform(post("/api/v1/generate/overlay")
					.header(HttpHeaders.ACCEPT_LANGUAGE, s.lang())
					.contentType(MediaType.APPLICATION_JSON)
					.content(s.json()))
				.andExpect(status().isOk())
				.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
				.andReturn();

			assertThat(ovRes.getResponse().getHeader("Server-Timing")).matches(SERVER_TIMING);
			assertThat(ovRes.getResponse().getHeader(RequestIds.HEADER)).isNotBlank();

			JsonNode ov = this.jsonMapper.readTree(ovRes.getResponse().getContentAsString());
			String rootDir = ov.path("rootDir").asString();
			String rev = ov.path("rev").asString();
			long expectedSize = ov.path("sizeBytes").asLong();
			int fileCount = ov.path("fileCount").asInt();

			assertThat(ov.path("requestId").asString()).isNotBlank();
			assertThat(ov.path("filename").asString()).isEqualTo(rootDir + ".zip");
			assertThat(rev).matches(HEX_12);
			assertThat(ov.path("fallbackDownloadUrl").asString()).startsWith("/starter.zip?rev=" + rev);
			assertThat(ov.path("warnings").isArray()).isTrue();
			assertThat(ov.path("nextSteps").path("zh").isArray()).isTrue();
			assertThat(ov.path("nextSteps").path("en").isArray()).isTrue();
			assertThat(ov.path("cliCommand").asString()).contains("npx create-mugsun");
			assertThat(ov.path("curlCommand").asString()).contains("/starter.zip?");

			// 校验 bundles 清单与 prefix 100% 对齐
			JsonNode bundlesNode = ov.path("bundles");
			assertThat(bundlesNode.isArray()).isTrue();
			assertThat(bundlesNode.size()).as(s.name() + " bundle count").isEqualTo(s.expectedBundles().size());

			Map<String, String> prefixByBundle = new LinkedHashMap<>();
			for (int i = 0; i < s.expectedBundles().size(); i++) {
				ExpectedBundle exp = s.expectedBundles().get(i);
				JsonNode b = bundlesNode.get(i);
				assertThat(b.path("id").asString()).as(s.name()).isEqualTo(exp.id());
				assertThat(b.path("prefix").asString()).as(s.name()).isEqualTo(exp.prefix());
				assertThat(b.path("url").asString()).as(s.name())
					.isEqualTo("/api/v1/bundles/" + exp.id() + "/" + rev + ".zip");
				assertThat(b.path("sha256").asString()).as(s.name()).matches(HEX_64);
				assertThat(b.path("sizeBytes").asLong()).as(s.name()).isGreaterThan(22L);
				prefixByBundle.put(exp.id(), exp.prefix());

				// 下载真实分片 ZIP 并校验 sha256 & sizeBytes 完全一致
				String url = b.path("url").asString();
				if (!downloadedBundles.containsKey(url)) {
					MvcResult bRes = this.mvc.perform(get(url)).andExpect(status().isOk()).andReturn();
					byte[] bBytes = bRes.getResponse().getContentAsByteArray();
					assertThat(bBytes.length).isEqualTo(b.path("sizeBytes").asLong());
					assertThat(sha256(bBytes)).isEqualTo(b.path("sha256").asString());
					downloadedBundles.put(url, inspectZip(bBytes));
				}
			}

			// 2. 校验 keepEntries 与 overlayFiles 零冲突并模拟浏览器合并还原完整工程
			JsonNode keepEntriesNode = ov.path("keepEntries");
			JsonNode overlayFilesNode = ov.path("overlayFiles");
			assertThat(keepEntriesNode.isObject()).isTrue();
			assertThat(overlayFilesNode.isArray()).isTrue();

			TreeMap<String, FileState> spliced = new TreeMap<>();
			Set<String> keptFullPaths = new LinkedHashSet<>();
			for (JsonNode b : bundlesNode) {
				String id = b.path("id").asString();
				String prefix = b.path("prefix").asString();
				String dirPrefix = prefix.isEmpty() ? "" : prefix + "/";
				Map<String, EntryInfo> bundleContents = downloadedBundles.get(b.path("url").asString());

				JsonNode relsNode = keepEntriesNode.path(id);
				assertThat(relsNode.isArray()).as(s.name() + " keepEntries." + id).isTrue();
				List<String> relList = new ArrayList<>();
				for (JsonNode relNode : relsNode) {
					String rel = relNode.asString();
					relList.add(rel);
					EntryInfo info = bundleContents.get(rel);
					assertThat(info).as(s.name() + " missing in bundle " + id + ": " + rel).isNotNull();
					String fullPath = dirPrefix + rel;
					assertThat(keptFullPaths.add(fullPath)).as(s.name() + " duplicate kept path: " + fullPath).isTrue();
					spliced.put(fullPath, new FileState(info.bytes(), info.executable()));
				}
				assertThat(relList).as(s.name() + " keepEntries." + id + " sorted").isSorted();
			}

			Set<String> overlayPaths = new LinkedHashSet<>();
			List<String> overlayPathOrder = new ArrayList<>();
			for (JsonNode f : overlayFilesNode) {
				String path = f.path("path").asString();
				byte[] bytes = Base64.getDecoder().decode(f.path("contentBase64").asString());
				boolean exec = f.path("executable").asBoolean();
				overlayPathOrder.add(path);
				assertThat(overlayPaths.add(path)).as(s.name() + " duplicate overlay path: " + path).isTrue();
				assertThat(keptFullPaths).as(s.name() + " conflict between keepEntries and overlayFiles: " + path)
					.doesNotContain(path);
				spliced.put(path, new FileState(bytes, exec));
			}
			assertThat(overlayPathOrder).as(s.name() + " overlayFiles sorted").isSorted();
			assertThat(Collections.disjoint(keptFullPaths, overlayPaths)).isTrue();
			assertThat(keptFullPaths.size() + overlayPaths.size()).isEqualTo(fileCount);
			assertThat(spliced.size()).isEqualTo(fileCount);

			// 3. 对比 POST /starter.zip：文件集合、每个文件的完整字节内容与 0755 可执行权限 100% 完全一致！
			MvcResult postZipRes = this.mvc.perform(post("/starter.zip")
					.header(HttpHeaders.ACCEPT_LANGUAGE, s.lang())
					.contentType(MediaType.APPLICATION_JSON)
					.content(s.json()))
				.andExpect(status().isOk())
				.andReturn();
			byte[] postZipBytes = postZipRes.getResponse().getContentAsByteArray();
			assertThat(postZipBytes.length).as(s.name() + " sizeBytes vs POST /starter.zip").isEqualTo(expectedSize);

			Map<String, EntryInfo> postEntries = inspectZip(postZipBytes);
			TreeMap<String, FileState> expectedFiles = new TreeMap<>();
			String rootPrefix = rootDir + "/";
			for (Map.Entry<String, EntryInfo> e : postEntries.entrySet()) {
				assertThat(e.getKey()).startsWith(rootPrefix);
				expectedFiles.put(e.getKey().substring(rootPrefix.length()),
						new FileState(e.getValue().bytes(), e.getValue().executable()));
			}

			assertThat(spliced.keySet()).as(s.name() + " file set parity").containsExactlyElementsOf(expectedFiles.keySet());
			for (String path : expectedFiles.keySet()) {
				FileState actual = spliced.get(path);
				FileState expected = expectedFiles.get(path);
				assertThat(actual.executable()).as(s.name() + " executable bit: " + path)
					.isEqualTo(expected.executable());
				assertThat(actual.bytes()).as(s.name() + " content bytes: " + path)
					.isEqualTo(expected.bytes());
			}
		}
	}

	@Test
	@DisplayName("overlay 复用 400/429 校验；静态分片下载仅占 downloadPermits，绝不阻塞或受阻于 4 并发构建锁")
	void overlayValidationAndBundleConcurrencyIsolation() throws Exception {
		String rev = this.sourceArchiveProvider.currentRevision();

		// 1. overlay 400 字段校验
		MvcResult bad = this.mvc.perform(post("/api/v1/generate/overlay")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"projectType\":\"starter-service\",\"packageName\":\"com.class.bad\"}"))
			.andExpect(status().isBadRequest())
			.andReturn();
		assertThat(this.jsonMapper.readTree(bad.getResponse().getContentAsString()).path("code").asString())
			.isEqualTo("INVALID_PARAMETER");

		// 2. 占满全部 4 个构建锁：overlay 返回 429，但静态分片下载依然 200 OK（零占用构建锁！）
		int buildPermits = this.guard.maxConcurrent();
		this.guard.permits().acquire(buildPermits);
		try {
			this.mvc.perform(post("/api/v1/generate/overlay")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"projectType\":\"starter-service\",\"artifactId\":\"busy-svc\"}"))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string(HttpHeaders.RETRY_AFTER, "5"));

			MvcResult bundleOk = this.mvc.perform(get("/api/v1/bundles/boot/" + rev + ".zip"))
				.andExpect(status().isOk())
				.andReturn();
			assertThat(bundleOk.getResponse().getContentAsByteArray().length).isGreaterThan(100);
		}
		finally {
			this.guard.permits().release(buildPermits);
		}

		// 3. 4 个并发慢速分片下载流阻塞期间，构建信号量 4/4 全空闲，overlay/preview 零 429
		int slowClients = this.guard.maxConcurrent();
		CountDownLatch allStreaming = new CountDownLatch(slowClients);
		CountDownLatch releaseStreams = new CountDownLatch(1);
		ExecutorService pool = Executors.newFixedThreadPool(slowClients);
		List<Future<byte[]>> futures = new ArrayList<>();
		try {
			for (int i = 0; i < slowClients; i++) {
				futures.add(pool.submit(() -> {
					MockHttpServletRequest req = new MockHttpServletRequest("GET", "/api/v1/bundles/boot/" + rev + ".zip");
					BlockingResponse resp = new BlockingResponse(allStreaming, releaseStreams);
					this.bundleController.downloadBundle("boot", rev, req, resp);
					assertThat(resp.getStatus()).isEqualTo(200);
					return resp.capturedBytes();
				}));
			}

			assertThat(allStreaming.await(5, TimeUnit.SECONDS)).isTrue();
			assertThat(this.guard.availablePermits()).isEqualTo(this.guard.maxConcurrent());
			assertThat(this.guard.availableDownloadPermits()).isEqualTo(this.guard.maxConcurrentDownloads() - slowClients);

			this.mvc.perform(post("/api/v1/generate/overlay")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"projectType\":\"fullstack\",\"artifactId\":\"while-bundle-slow\"}"))
				.andExpect(status().isOk());
		}
		finally {
			releaseStreams.countDown();
			pool.shutdown();
		}
		for (Future<byte[]> f : futures) {
			assertThat(f.get(5, TimeUnit.SECONDS).length).isGreaterThan(100);
		}

		// 4. downloadPermits 占满时静态分片返回 429 Retry-After
		int maxDl = this.guard.maxConcurrentDownloads();
		this.guard.downloadPermits().acquire(maxDl);
		try {
			this.mvc.perform(get("/api/v1/bundles/boot/" + rev + ".zip"))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string(HttpHeaders.RETRY_AFTER, "5"));
		}
		finally {
			this.guard.downloadPermits().release(maxDl);
		}
	}

	@Test
	@DisplayName("真实 Tomcat + SPA static-dir 兼容：/api/v1/bundles/** 不被 SPA 拦截且 gzip 绝不压缩 application/zip，但自动压缩 overlay JSON")
	void realHttpGzipAndSpaFallbackCompatibility() throws Exception {
		String rev = this.sourceArchiveProvider.currentRevision();
		HttpClient client = HttpClient.newHttpClient();

		// 1. 根路径由 SPA 托管
		HttpResponse<String> spa = client.send(
				HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + this.port + "/")).GET().build(),
				HttpResponse.BodyHandlers.ofString());
		assertThat(spa.statusCode()).isEqualTo(200);
		assertThat(spa.body()).contains("SPA-HOME");

		// 2. GET /api/v1/bundles/boot/{rev}.zip 带 Accept-Encoding: gzip -> 不被 SPA 拦截、不被 gzip 压缩、精确 Content-Length
		HttpResponse<byte[]> bundleRes = client.send(
				HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + this.port + "/api/v1/bundles/boot/" + rev + ".zip"))
					.header(HttpHeaders.ACCEPT_ENCODING, "gzip")
					.GET()
					.build(),
				HttpResponse.BodyHandlers.ofByteArray());
		assertThat(bundleRes.statusCode()).isEqualTo(200);
		assertThat(bundleRes.headers().firstValue(HttpHeaders.CONTENT_TYPE)).hasValue("application/zip");
		assertThat(bundleRes.headers().firstValue(HttpHeaders.CONTENT_ENCODING)).isEmpty();
		assertThat(bundleRes.headers().firstValueAsLong(HttpHeaders.CONTENT_LENGTH)).hasValue(bundleRes.body().length);
		assertThat(bundleRes.headers().firstValue(HttpHeaders.CACHE_CONTROL)).hasValue(BUNDLE_CACHE_CONTROL);
		assertThat(inspectZip(bundleRes.body())).containsKey("mvnw");

		// 3. 过期 rev 不被 SPA 拦截，返回 404 JSON
		HttpResponse<String> staleRes = client.send(
				HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + this.port + "/api/v1/bundles/boot/000000000000.zip"))
					.GET()
					.build(),
				HttpResponse.BodyHandlers.ofString());
		assertThat(staleRes.statusCode()).isEqualTo(404);
		assertThat(staleRes.body()).contains("\"code\":\"FILE_NOT_FOUND\"").doesNotContain("SPA-HOME");

		// 4. POST /api/v1/generate/overlay 带 Accept-Encoding: gzip -> 自动 gzip 压缩返回，解压后为合法 JSON
		HttpResponse<byte[]> overlayRes = client.send(
				HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + this.port + "/api/v1/generate/overlay"))
					.header(HttpHeaders.CONTENT_TYPE, MediaType.APPLICATION_JSON_VALUE)
					.header(HttpHeaders.ACCEPT_ENCODING, "gzip")
					.POST(HttpRequest.BodyPublishers.ofString("{\"projectType\":\"fullstack\",\"artifactId\":\"gzip-check\"}"))
					.build(),
				HttpResponse.BodyHandlers.ofByteArray());
		assertThat(overlayRes.statusCode()).isEqualTo(200);
		assertThat(overlayRes.headers().firstValue(HttpHeaders.CONTENT_ENCODING)).hasValue("gzip");
		byte[] gunzipped;
		try (GZIPInputStream gis = new GZIPInputStream(new ByteArrayInputStream(overlayRes.body()))) {
			gunzipped = gis.readAllBytes();
		}
		assertThat(overlayRes.body().length).isLessThan(gunzipped.length);
		JsonNode parsed = this.jsonMapper.readTree(gunzipped);
		assertThat(parsed.path("rootDir").asString()).isEqualTo("gzip-check");
		assertThat(parsed.path("bundles").size()).isEqualTo(2);
	}

	private byte[] fetchBundleBytes(String repo, String rev) throws Exception {
		return this.mvc.perform(get("/api/v1/bundles/" + repo + "/" + rev + ".zip"))
			.andExpect(status().isOk())
			.andReturn()
			.getResponse()
			.getContentAsByteArray();
	}

	/**
	 * 模拟前端纯 TS 32-bit ZIP 解析器校验 EOCD / Central Directory / Local File Header，
	 * 保证所有静态分片均无 ZIP64、无 Data Descriptor (bit 3)、LFH extra=0、保留 Unix externalAttr。
	 */
	private static void assertRawZip32BrowserSpliceCompatible(byte[] zip, int expectedEntryCount) {
		assertThat(zip.length).isGreaterThanOrEqualTo(22);
		ByteBuffer buf = ByteBuffer.wrap(zip).order(ByteOrder.LITTLE_ENDIAN);

		int eocdPos = zip.length - 22;
		assertThat(buf.getInt(eocdPos)).as("EOCD signature").isEqualTo(0x06054b50);
		int totalEntries = Short.toUnsignedInt(buf.getShort(eocdPos + 10));
		long cdSize = Integer.toUnsignedLong(buf.getInt(eocdPos + 12));
		long cdOffset = Integer.toUnsignedLong(buf.getInt(eocdPos + 16));
		assertThat(totalEntries).isEqualTo(expectedEntryCount);
		assertThat(cdOffset + cdSize).isEqualTo(eocdPos);

		int pos = (int) cdOffset;
		for (int i = 0; i < totalEntries; i++) {
			assertThat(buf.getInt(pos)).as("CDFH signature #" + i).isEqualTo(0x02014b50);
			int cdFlags = Short.toUnsignedInt(buf.getShort(pos + 8));
			int cdMethod = Short.toUnsignedInt(buf.getShort(pos + 10));
			long cdCompSize = Integer.toUnsignedLong(buf.getInt(pos + 20));
			int nameLen = Short.toUnsignedInt(buf.getShort(pos + 28));
			int extraLen = Short.toUnsignedInt(buf.getShort(pos + 30));
			int commentLen = Short.toUnsignedInt(buf.getShort(pos + 32));
			int extAttr = buf.getInt(pos + 38);
			int lfhOffset = buf.getInt(pos + 42);

			assertThat(cdFlags & 0x0008).as("CDFH data descriptor bit must be 0").isZero();
			assertThat(cdMethod).isIn(0, 8);
			assertThat(extraLen).as("CDFH extraLen must be 0 for standard Zip32").isZero();
			int unixPerm = (extAttr >>> 16) & 0777;
			assertThat(unixPerm).isIn(0644, 0755);

			assertThat(buf.getInt(lfhOffset)).as("LFH signature #" + i).isEqualTo(0x04034b50);
			int lfhFlags = Short.toUnsignedInt(buf.getShort(lfhOffset + 6));
			int lfhNameLen = Short.toUnsignedInt(buf.getShort(lfhOffset + 26));
			int lfhExtraLen = Short.toUnsignedInt(buf.getShort(lfhOffset + 28));
			assertThat(lfhFlags & 0x0008).as("LFH data descriptor bit must be 0").isZero();
			assertThat(lfhNameLen).isEqualTo(nameLen);
			assertThat(lfhExtraLen).as("LFH extraLen must be 0").isZero();
			assertThat(lfhOffset + 30 + lfhNameLen + cdCompSize).isLessThanOrEqualTo(cdOffset);

			pos += 46 + nameLen + extraLen + commentLen;
		}
		assertThat(pos).isEqualTo(eocdPos);
	}

	private static Map<String, EntryInfo> inspectZip(byte[] zipBytes) throws Exception {
		Map<String, EntryInfo> map = new LinkedHashMap<>();
		try (ZipFile zf = ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(zipBytes)).get()) {
			var en = zf.getEntries();
			while (en.hasMoreElements()) {
				ZipArchiveEntry entry = en.nextElement();
				assertThat(entry.getTime()).isEqualTo(DeterministicZipWriter.FIXED_TIMESTAMP_MS);
				boolean exec = (entry.getUnixMode() & 0111) != 0;
				try (var in = zf.getInputStream(entry)) {
					map.put(entry.getName(), new EntryInfo(in.readAllBytes(), exec, entry.getMethod()));
				}
			}
		}
		return map;
	}

	private record EntryInfo(byte[] bytes, boolean executable, int method) {
	}

	private record FileState(byte[] bytes, boolean executable) {
	}

	private record ExpectedBundle(String id, String prefix) {
	}

	private record OverlayScenario(String name, String lang, String json, List<ExpectedBundle> expectedBundles) {
	}

	private record TarFile(byte[] bytes, boolean executable) {
		static TarFile text(String content) {
			return new TarFile(content.getBytes(StandardCharsets.UTF_8), false);
		}

		static TarFile exec(String content) {
			return new TarFile(content.getBytes(StandardCharsets.UTF_8), true);
		}

		static TarFile bin(byte[] bytes) {
			return new TarFile(bytes, false);
		}
	}

	private static final class BlockingResponse extends MockHttpServletResponse {

		private final ByteArrayOutputStream buffer = new ByteArrayOutputStream();

		private final CountDownLatch enteredStream;

		private final CountDownLatch release;

		private boolean blockedOnce;

		private final ServletOutputStream out;

		BlockingResponse(CountDownLatch enteredStream, CountDownLatch release) {
			this.enteredStream = enteredStream;
			this.release = release;
			this.out = new ServletOutputStream() {
				@Override
				public boolean isReady() {
					return true;
				}

				@Override
				public void setWriteListener(WriteListener writeListener) {
				}

				@Override
				public void write(int b) throws IOException {
					pauseOnce();
					BlockingResponse.this.buffer.write(b);
				}

				@Override
				public void write(byte[] b, int off, int len) throws IOException {
					pauseOnce();
					BlockingResponse.this.buffer.write(b, off, len);
				}

				private void pauseOnce() {
					if (!BlockingResponse.this.blockedOnce) {
						BlockingResponse.this.blockedOnce = true;
						BlockingResponse.this.enteredStream.countDown();
						try {
							BlockingResponse.this.release.await(10, TimeUnit.SECONDS);
						}
						catch (InterruptedException ex) {
							Thread.currentThread().interrupt();
						}
					}
				}
			};
		}

		@Override
		public ServletOutputStream getOutputStream() {
			return this.out;
		}

		byte[] capturedBytes() {
			return this.buffer.toByteArray();
		}

	}

	private static void createTarGz(Path target, String prefix, Map<String, TarFile> files) throws IOException {
		try (OutputStream fos = Files.newOutputStream(target);
				BufferedOutputStream bos = new BufferedOutputStream(fos);
				GzipCompressorOutputStream gzos = new GzipCompressorOutputStream(bos);
				TarArchiveOutputStream taos = new TarArchiveOutputStream(gzos)) {
			taos.setLongFileMode(TarArchiveOutputStream.LONGFILE_POSIX);
			for (var entry : files.entrySet()) {
				TarFile tf = entry.getValue();
				TarArchiveEntry te = new TarArchiveEntry(prefix + entry.getKey());
				te.setSize(tf.bytes().length);
				if (tf.executable()) {
					te.setMode(0755);
				}
				taos.putArchiveEntry(te);
				taos.write(tf.bytes());
				taos.closeArchiveEntry();
			}
			taos.finish();
		}
	}

	private static String sha256(byte[] data) throws Exception {
		return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
	}

}
