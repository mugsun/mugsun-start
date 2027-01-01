package com.mugsun.start.web;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.WriteListener;
import com.mugsun.start.TemplateFixtures;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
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

@SpringBootTest
class GeneratePrepareAndConcurrencyTests {

	private static final Pattern HEX_12 = Pattern.compile("^[0-9a-f]{12}$");

	private static final Pattern ETAG_SHA256 = Pattern.compile("^\"[0-9a-f]{64}\"$");

	private static final Pattern SERVER_TIMING = Pattern.compile("^build;dur=\\d+\\.\\d+$");

	@TempDir
	static Path fixturesRoot;

	@DynamicPropertySource
	static void configureFixtures(DynamicPropertyRegistry registry) throws Exception {
		Path boot = fixturesRoot.resolve("boot");
		writeFile(boot.resolve("pom.xml"), """
				<project>
					<modules>
						<module>mugsun-boot-core</module>
						<module>mugsun-boot-gis</module>
						<module>mugsun-boot-track</module>
						<module>mugsun-boot-ai</module>
						<module>mugsun-boot-server</module>
					</modules>
				</project>
				""");
		writeFile(boot.resolve("mvnw"), "#!/bin/sh\n");
		writeFile(boot.resolve("mugsun-boot-core/src/main/resources/application.yml"),
				"spring:\n  config:\n    import:\n      - optional:file:./config/application-local.yml\n");
		writeFile(boot.resolve("mugsun-boot-core/src/main/resources/db/migration/V1__baseline.sql"), "-- pg\n");
		writeFile(boot.resolve("mugsun-boot-gis/pom.xml"), "<project/>");
		writeFile(boot.resolve("mugsun-boot-track/pom.xml"), "<project/>");
		writeFile(boot.resolve("mugsun-boot-ai/pom.xml"), "<project/>");
		writeFile(boot.resolve("mugsun-boot-server/pom.xml"), "<project/>");

		TemplateFixtures.boot(boot);
		Path pc = fixturesRoot.resolve("pc");
		writeFile(pc.resolve("package.json"), """
				{
				  "name": "mugsun-pc",
				  "dependencies": { "vue": "^3.5.0", "cesium": "^1.0.0", "vue-element-plus-x": "^2.0.0" },
				  "devDependencies": { "vite-plugin-static-copy": "^4.1.1" }
				}
				""");
		TemplateFixtures.pc(pc);
		writeFile(pc.resolve("index.html"), "<head><title>Mugsun</title></head>");
		writeFile(pc.resolve("src/config/index.ts"), "export default { systemInfo: { name: 'Mugsun' } }\n");
		writeFile(pc.resolve(".env"), "VITE_PORT = 3006\nVITE_ENABLE_GIS = true\nVITE_ENABLE_TRACK = true\nVITE_ENABLE_AI = true\n");
		writeFile(pc.resolve(".env.development"), "VITE_API_PROXY_URL = http://localhost:8080\n");
		writeFile(pc.resolve("modules/gis/index.ts"), "export {}");
		writeFile(pc.resolve("modules/track/index.ts"), "export {}");
		writeFile(pc.resolve("modules/ai/index.ts"), "export {}");

		Path app = fixturesRoot.resolve("app");
		writeFile(app.resolve("manifest.json"), "{\"name\":\"mugsun-app\",\"appid\":\"__UNI__000\",\"mp-weixin\":{\"appid\":\"\"}}");
		writeFile(app.resolve("pages.json"), "{\"globalStyle\":{\"navigationBarTitleText\":\"Mugsun App\"}}");
		writeFile(app.resolve("index.html"), "<html><head><title>Mugsun App</title></head></html>");
		TemplateFixtures.app(app);
		writeFile(app.resolve("core/hooks/useDeepLink.ts"), "const CUSTOM_SCHEME_RE = /^(?:mugsun|app):\\/\\/(.*)$/i\n");
		writeFile(app.resolve("harmony-configs/AppScope/app.example.json5"), "{\"app\":{\"bundleName\":\"com.example.x\"}}");
		writeFile(app.resolve("config/env.ts"), """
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
					apiBaseUrl: 'https://origin.example.test',
					restBaseUrl: 'https://origin.example.test/api',
					bootBaseUrl: 'https://origin.example.test',
					allowedWebviewHosts: ['beian.miit.gov.cn'],
					features: { devTools: true }
				}
				""");
		writeFile(app.resolve("config/compliance.ts"), """
				const COMPLIANCE_CONFIG = {
					appDisplayName: 'Mugsun App',
					companyName: 'Mugsun',
					icpNumber: '',
					contactEmail: 'support@example.com',
					shareBaseUrl: 'https://origin.example.test/share'
				}
				""");

		registry.add("mugsun.start.sources.mode", () -> "local-dir");
		registry.add("mugsun.start.sources.boot.local-dir", boot::toString);
		registry.add("mugsun.start.sources.pc.local-dir", pc::toString);
		registry.add("mugsun.start.sources.app.local-dir", app::toString);
		registry.add("mugsun.start.preview.max-concurrent", () -> "4");
		registry.add("mugsun.start.preview.max-concurrent-downloads", () -> "64");
		registry.add("mugsun.start.preview.acquire-timeout", () -> "100ms");
	}

	@Autowired
	private WebApplicationContext wac;

	@Autowired
	private RequestIdFilter requestIdFilter;

	@Autowired
	private StarterDownloadController downloadController;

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

	private JsonNode generate(String endpoint, String json, String locale) throws Exception {
		var response = this.mvc.perform(post("/api/v1/generate/" + endpoint)
				.header(HttpHeaders.ACCEPT_LANGUAGE, locale).contentType(MediaType.APPLICATION_JSON).content(json))
				.andExpect(status().isOk()).andReturn().getResponse();
		return this.jsonMapper.readTree(response.getContentAsByteArray());
	}

	@Test
	void emptyProductionUrlSurvivesPostCanonicalGetAndReplay() throws Exception {
		for (String options : List.of("\"projectType\":\"mobile-app\"",
				"\"projectType\":\"backend\",\"includeApp\":true")) {
			String empty = "{" + options + ",\"appOptions\":{\"apiBaseUrl\":\"\"}}";
			var prep = generate("prepare", empty, "zh");
			var overlay = generate("overlay", empty, "zh");
			String canonical = prep.get("downloadUrl").asString();
			assertThat(overlay.get("fallbackDownloadUrl").asString()).isEqualTo(canonical);
			assertThat(canonical).containsPattern("[&?]apiBaseUrl=(&|$)");
			assertThat(prep.get("cliCommand").asString()).contains("--app-api-url ''");
			String curl = prep.get("curlCommand").asString();
			assertThat(curl).containsPattern("[&?]apiBaseUrl=(&|')");
			// MockMvc treats '+' as a literal in a URI. Servlet query binding decodes form spaces.
			String replay = curl.substring(curl.indexOf("/starter.zip?"), curl.lastIndexOf("'")).replace("+", "%20");
			byte[] posted = this.mvc.perform(post("/starter.zip").header(HttpHeaders.ACCEPT_LANGUAGE, "zh")
					.contentType(MediaType.APPLICATION_JSON).content(empty)).andExpect(status().isOk())
					.andReturn().getResponse().getContentAsByteArray();
			for (String url : List.of(canonical, replay, canonical.replace("apiBaseUrl=", "appApiBaseUrl="),
					canonical.replace("apiBaseUrl=", "appOptions.apiBaseUrl="))) {
				var result = this.mvc.perform(get(URI.create(url)).header(HttpHeaders.ACCEPT_LANGUAGE, "zh"))
						.andExpect(status().isOk()).andReturn().getResponse();
				assertThat(result.getContentAsByteArray()).as(url).isEqualTo(posted);
			}
			String noUrl = "{" + options + "}";
			String nullUrl = empty.replace("\"apiBaseUrl\":\"\"", "\"apiBaseUrl\":null");
			var omitted = generate("prepare", noUrl, "zh");
			var explicitNull = generate("prepare", nullUrl, "zh");
			assertThat(omitted.get("downloadUrl")).isEqualTo(explicitNull.get("downloadUrl"));
			assertThat(omitted.get("cliCommand").asString()).doesNotContain("--app-api-url");
			String defaultCurl = omitted.get("curlCommand").asString();
			assertThat(defaultCurl).doesNotContain("apiBaseUrl=");
			String defaultUrl = omitted.get("downloadUrl").asString();
			assertThat(defaultUrl).doesNotContain("apiBaseUrl");
			byte[] defaults = this.mvc.perform(get(URI.create(defaultUrl))).andExpect(status().isOk())
					.andReturn().getResponse().getContentAsByteArray();
			assertThat(defaults).isNotEqualTo(posted);
			for (String json : List.of(noUrl, nullUrl)) {
				var response = this.mvc.perform(post("/starter.zip").header(HttpHeaders.ACCEPT_LANGUAGE, "zh")
						.contentType(MediaType.APPLICATION_JSON).content(json)).andExpect(status().isOk())
						.andReturn().getResponse();
				assertThat(response.getContentAsByteArray()).isEqualTo(defaults);
			}
			String defaultReplay = defaultCurl.substring(defaultCurl.indexOf("/starter.zip?"),
					defaultCurl.lastIndexOf("'")).replace("+", "%20");
			assertThat(this.mvc.perform(get(URI.create(defaultReplay)).header(HttpHeaders.ACCEPT_LANGUAGE, "zh"))
					.andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray()).isEqualTo(defaults);
		}
	}

	@Test
	void starterRevisionAndEtagIgnoreUpstreamAvailabilityAcrossLocales() throws Exception {
		String json = "{\"projectType\":\"starter-service\",\"artifactId\":\"stable\"}";
		var provider = this.wac.getBean(com.mugsun.start.source.SourceArchiveProvider.class);
		String revision = provider.snapshot(List.of()).revision();
		String all = provider.currentRevision();
		for (String language : List.of("zh-CN", "en-US")) {
			var prep = generate("prepare", json, language);
			assertThat(prep.get("rev").asString()).isEqualTo(revision);
			String url = prep.get("downloadUrl").asString();
			var first = this.mvc.perform(get(URI.create(url)).header(HttpHeaders.ACCEPT_LANGUAGE, language))
					.andExpect(status().isOk()).andReturn().getResponse();
			String etag = first.getHeader(HttpHeaders.ETAG);
			assertThat(etag).matches(ETAG_SHA256);
			var hidden = new ArrayList<String>();
			try {
				for (String repo : List.of("boot", "pc", "app")) {
					Files.move(fixturesRoot.resolve(repo), fixturesRoot.resolve(repo + "-offline"));
					hidden.add(repo);
				}
				assertThat(provider.currentRevision()).isNotEqualTo(all);
				var overlay = generate("overlay", json, language);
				assertThat(overlay.get("rev").asString()).isEqualTo(revision);
				assertThat(overlay.get("bundles").size()).isZero();
				String fallback = overlay.get("fallbackDownloadUrl").asString();
				assertThat(fallback).isEqualTo(url);
				String other = language.equals("zh-CN") ? "en-US" : "zh-CN";
				var result = this.mvc.perform(get(URI.create(fallback)).header(HttpHeaders.ACCEPT_LANGUAGE, other))
						.andExpect(status().isOk()).andExpect(header().string(HttpHeaders.ETAG, etag))
						.andReturn().getResponse();
				assertThat(result.getContentAsByteArray()).isEqualTo(first.getContentAsByteArray());
				this.mvc.perform(get(URI.create(fallback.replace("projectType=", "type=")))
						.header(HttpHeaders.ACCEPT_LANGUAGE, other).header(HttpHeaders.IF_NONE_MATCH, "W/" + etag))
						.andExpect(status().isNotModified()).andExpect(header().string(HttpHeaders.ETAG, etag));
			}
			finally {
				for (String repo : hidden) {
					Files.move(fixturesRoot.resolve(repo + "-offline"), fixturesRoot.resolve(repo));
				}
			}
		}
	}

	@Test
	void starterWithFixedDescriptionHasOneEtagAcrossLocalesAndSourceEdits() throws Exception {
		String json = """
				{"type":"starter-service","artifactId":"fixed","description":"Same ZIP"}
				""";
		var provider = this.wac.getBean(com.mugsun.start.source.SourceArchiveProvider.class);
		String before = provider.currentRevision();
		var prepared = generate("prepare", json, "zh-CN");
		var url = URI.create(prepared.get("downloadUrl").asString());
		var first = this.mvc.perform(get(url).header(HttpHeaders.ACCEPT_LANGUAGE, "en-US"))
				.andExpect(status().isOk()).andReturn().getResponse();
		String etag = first.getHeader(HttpHeaders.ETAG);
		assertThat(etag).isEqualTo("\"" + sha256(first.getContentAsByteArray()) + "\"");
		Path edit = Files.createTempFile(fixturesRoot.resolve("boot"), "changed-", ".txt");
		try {
			Files.writeString(edit, "v2");
			assertThat(provider.currentRevision()).isNotEqualTo(before);
			var overlay = generate("overlay", json, "en-US");
			assertThat(overlay.get("rev")).isEqualTo(prepared.get("rev"));
			assertThat(overlay.get("fallbackDownloadUrl").asString()).isEqualTo(url.toString());
			this.mvc.perform(get(url).header(HttpHeaders.ACCEPT_LANGUAGE, "zh-CN")
					.header(HttpHeaders.IF_NONE_MATCH, etag))
					.andExpect(status().isNotModified()).andExpect(header().string(HttpHeaders.ETAG, etag));
		}
		finally {
			Files.deleteIfExists(edit);
		}
	}

	@Test
	@DisplayName("POST /api/v1/generate/prepare 返回精确 sizeBytes 与规范化 downloadUrl，且 GET downloadUrl 与 POST /starter.zip 100% 字节一致")
	void prepareDownloadUrlMatchesPostZipByteForByteAcrossAllProjectTypes() throws Exception {
		List<Scenario> scenarios = List.of(
				new Scenario("fullstack-default-zh", "zh-CN", "{}"),
				new Scenario("fullstack-default-en", "en-US", "{\"projectType\":\"fullstack\"}"),
				new Scenario("fullstack-full-custom", "zh-CN", """
						{
							"projectType": "fullstack",
							"groupId": "com.acme",
							"artifactId": "acme-erp",
							"name": "Acme ERP 平台",
							"description": "Custom ERP Platform + 中文",
							"bizPackage": "com.acme.erp",
							"version": "2.1.0",
							"baseDir": "acme-workspace",
							"database": "mysql",
							"modules": ["ai", "gis"],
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
							"deliveryOptions": {
								"dockerCompose": false,
								"dockerfile": false,
								"githubCi": false
							}
						}
						"""),
				new Scenario("backend-opengauss", "zh-CN", """
						{
							"projectType": "backend",
							"groupId": "cn.gov.demo",
							"artifactId": "gov-portal",
							"bizPackage": "cn.gov.portal",
							"database": "opengauss",
							"modules": ["gis", "track"],
							"deliveryOptions": { "dockerCompose": false, "dockerfile": true, "githubCi": false }
						}
						"""),
				new Scenario("starter-service-empty-starters", "en", """
						{
							"projectType": "starter-service",
							"groupId": "com.tiny",
							"artifactId": "tiny-svc",
							"name": "Tiny Service",
							"description": "",
							"packageName": "com.tiny.custom",
							"version": "0.9.0",
							"baseDir": "tiny-dir",
							"database": "mysql",
							"starters": [],
							"deliveryOptions": { "dockerCompose": false, "dockerfile": false, "githubCi": false }
						}
						"""),
				new Scenario("starter-service-subset", "zh-CN", """
						{
							"projectType": "starter-service",
							"artifactId": "billing-api",
							"starters": ["web", "mybatis", "cache"]
						}
						"""),
				new Scenario("mobile-app-full", "zh-CN", """
						{
							"projectType": "mobile-app",
							"artifactId": "custom-art",
							"name": "Custom Mobile Name",
							"baseDir": "custom-mobile-dir",
							"appOptions": {
								"appName": "星海客户端",
								"appSlug": "star-client",
								"adapter": "mock",
								"apiBaseUrl": "",
								"wxAppId": "wxabcdef1234567890",
								"harmonyBundleName": "dev.starclient.app",
								"dcloudAppId": "__UNI__7654321",
								"companyName": "星海科技",
								"icpNumber": "沪ICP备2026000008号-1A",
								"contactEmail": "hi@starclient.dev",
								"cleanDemo": true
							}
						}
						"""));

		for (Scenario s : scenarios) {
			// 1. POST /api/v1/generate/prepare
			MvcResult prepRes = this.mvc.perform(post("/api/v1/generate/prepare")
					.header(HttpHeaders.ACCEPT_LANGUAGE, s.lang())
					.contentType(MediaType.APPLICATION_JSON)
					.content(s.json()))
				.andExpect(status().isOk())
				.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
				.andReturn();

			assertThat(prepRes.getResponse().getHeader("Server-Timing")).matches(SERVER_TIMING);
			assertThat(prepRes.getResponse().getHeader(RequestIds.HEADER)).isNotBlank();

			JsonNode prep = this.jsonMapper.readTree(prepRes.getResponse().getContentAsString());
			String downloadUrl = prep.path("downloadUrl").asString();
			String rev = prep.path("rev").asString();
			long expectedSize = prep.path("sizeBytes").asLong();
			int fileCount = prep.path("fileCount").asInt();

			assertThat(rev).as(s.name()).matches(HEX_12);
			assertThat(downloadUrl).as(s.name()).startsWith("/starter.zip?rev=" + rev);
			assertThat(prep.path("filename").asString()).as(s.name()).endsWith(".zip");
			assertThat(expectedSize).as(s.name()).isGreaterThan(100L);
			assertThat(fileCount).as(s.name()).isGreaterThan(0);
			assertThat(prep.path("warnings").isArray()).isTrue();
			assertThat(prep.path("nextSteps").path("zh").isArray()).isTrue();
			assertThat(prep.path("cliCommand").asString()).contains("npx create-mugsun");
			assertThat(prep.path("curlCommand").asString()).contains("/starter.zip?");

			// 校验 downloadUrl 查询参数除首位 rev 外按 ASCII 升序固定排序
			String query = downloadUrl.substring(downloadUrl.indexOf('?') + 1);
			String[] pairs = query.split("&");
			assertThat(pairs[0]).startsWith("rev=");
			List<String> keysAfterRev = new ArrayList<>();
			for (int i = 1; i < pairs.length; i++) {
				keysAfterRev.add(pairs[i].substring(0, pairs[i].indexOf('=')));
			}
			assertThat(keysAfterRev).as(s.name() + " query keys order").isSorted();

			// 2. POST /starter.zip（同 Accept-Language）
			MvcResult postRes = this.mvc.perform(post("/starter.zip")
					.header(HttpHeaders.ACCEPT_LANGUAGE, s.lang())
					.contentType(MediaType.APPLICATION_JSON)
					.content(s.json()))
				.andExpect(status().isOk())
				.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
				.andReturn();
			byte[] postBytes = postRes.getResponse().getContentAsByteArray();
			assertThat(postRes.getResponse().getContentLengthLong()).as(s.name() + " POST Content-Length")
				.isEqualTo(postBytes.length)
				.isEqualTo(expectedSize);
			assertThat(postRes.getResponse().getHeader("Server-Timing")).matches(SERVER_TIMING);

			// 3. GET downloadUrl（刻意切到相反 Accept-Language，验证规范化 URL 完全独立于语言头且 100% 字节一致！）
			String oppositeLang = s.lang().startsWith("en") ? "zh-CN" : "en-US";
			MvcResult getRes = this.mvc.perform(get(URI.create(downloadUrl))
					.header(HttpHeaders.ACCEPT_LANGUAGE, oppositeLang))
				.andExpect(status().isOk())
				.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "public, max-age=86400, immutable"))
				.andReturn();
			byte[] getBytes = getRes.getResponse().getContentAsByteArray();
			String etag = getRes.getResponse().getHeader(HttpHeaders.ETAG);

			assertThat(getRes.getResponse().getContentLengthLong()).as(s.name() + " GET Content-Length")
				.isEqualTo(getBytes.length)
				.isEqualTo(expectedSize);
			assertThat(etag).as(s.name() + " ETag").matches(ETAG_SHA256)
				.isEqualTo("\"" + sha256(getBytes) + "\"");
			assertThat(getRes.getResponse().getHeader("Server-Timing")).matches(SERVER_TIMING);
			assertThat(sha256(getBytes)).as(s.name() + " GET downloadUrl vs POST /starter.zip SHA-256")
				.isEqualTo(sha256(postBytes));
		}
	}

	@Test
	@DisplayName("GET /starter.zip 兼容无 rev、错误 rev 降级 no-store、合法 rev 强/弱 ETag 命中 304")
	void revCachingAndIfNoneMatch304() throws Exception {
		// 1. 不传 rev -> 兼容旧行为，Cache-Control: no-store，无 ETag，精确 Content-Length
		MvcResult legacy = this.mvc.perform(get("/starter.zip")
				.param("type", "starter-service")
				.param("artifactId", "legacy-svc"))
			.andExpect(status().isOk())
			.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
			.andExpect(header().doesNotExist(HttpHeaders.ETAG))
			.andReturn();
		assertThat(legacy.getResponse().getContentLengthLong())
			.isEqualTo(legacy.getResponse().getContentAsByteArray().length);

		// 2. 传入过期/不匹配 rev -> 仍成功下载，但降级为 no-store 且不下发 immutable/ETag
		MvcResult staleRev = this.mvc.perform(get("/starter.zip")
				.param("rev", "000000000000")
				.param("type", "starter-service")
				.param("artifactId", "legacy-svc"))
			.andExpect(status().isOk())
			.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
			.andExpect(header().doesNotExist(HttpHeaders.ETAG))
			.andReturn();
		assertThat(staleRev.getResponse().getContentAsByteArray())
			.isEqualTo(legacy.getResponse().getContentAsByteArray());

		// 3. 经 prepare 拿到当前合法 rev -> immutable + ETag + 304
		MvcResult prepRes = this.mvc.perform(post("/api/v1/generate/prepare")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"projectType\":\"starter-service\",\"artifactId\":\"etag-svc\"}"))
			.andExpect(status().isOk())
			.andReturn();
		String downloadUrl = this.jsonMapper.readTree(prepRes.getResponse().getContentAsString())
			.path("downloadUrl").asString();

		MvcResult firstGet = this.mvc.perform(get(URI.create(downloadUrl)))
			.andExpect(status().isOk())
			.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "public, max-age=86400, immutable"))
			.andReturn();
		String etag = firstGet.getResponse().getHeader(HttpHeaders.ETAG);
		assertThat(etag).matches(ETAG_SHA256);

		// 强 ETag 命中 304（空响应体）
		MvcResult notMod1 = this.mvc.perform(get(URI.create(downloadUrl))
				.header(HttpHeaders.IF_NONE_MATCH, etag))
			.andExpect(status().isNotModified())
			.andExpect(header().string(HttpHeaders.ETAG, etag))
			.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "public, max-age=86400, immutable"))
			.andReturn();
		assertThat(notMod1.getResponse().getContentAsByteArray()).isEmpty();
		assertThat(notMod1.getResponse().getHeader("Server-Timing")).matches(SERVER_TIMING);

		// 弱 ETag 命中 304
		this.mvc.perform(get(URI.create(downloadUrl))
				.header(HttpHeaders.IF_NONE_MATCH, "W/" + etag))
			.andExpect(status().isNotModified());

		// 不匹配 ETag 返回 200 完整字节
		MvcResult mismatch = this.mvc.perform(get(URI.create(downloadUrl))
				.header(HttpHeaders.IF_NONE_MATCH, "\"ffffffff\""))
			.andExpect(status().isOk())
			.andReturn();
		assertThat(mismatch.getResponse().getContentAsByteArray())
			.isEqualTo(firstGet.getResponse().getContentAsByteArray());
	}

	@Test
	@DisplayName("POST /api/v1/generate/prepare 参数非法返回 400 details[]，构建信号量满返回 429 Retry-After")
	void prepareValidationAndRateLimit() throws Exception {
		MvcResult bad = this.mvc.perform(post("/api/v1/generate/prepare")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"projectType\":\"starter-service\",\"packageName\":\"com.class.bad\"}"))
			.andExpect(status().isBadRequest())
			.andReturn();
		JsonNode err = this.jsonMapper.readTree(bad.getResponse().getContentAsString());
		assertThat(err.path("code").asString()).isEqualTo("INVALID_PARAMETER");
		assertThat(err.path("details").get(0).path("reason").asString()).isEqualTo("keyword");

		int permits = this.guard.maxConcurrent();
		this.guard.permits().acquire(permits);
		try {
			this.mvc.perform(post("/api/v1/generate/prepare")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"projectType\":\"starter-service\",\"artifactId\":\"busy-svc\"}"))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string(HttpHeaders.RETRY_AFTER, "5"));
		}
		finally {
			this.guard.permits().release(permits);
		}
	}

	@Test
	@DisplayName("4 并发慢网络下载流阻塞写出期间，build permit 已释放，/api/v1/preview、/prepare 与第 5 个下载均零 429")
	void fourConcurrentSlowStreamDownloadsDoNotBlockPreviewOrDownloads() throws Exception {
		int slowClients = this.guard.maxConcurrent(); // 4 个并发慢下载（等于 build maxConcurrent）
		CountDownLatch allStreaming = new CountDownLatch(slowClients);
		CountDownLatch releaseStreams = new CountDownLatch(1);
		ExecutorService pool = Executors.newFixedThreadPool(slowClients);

		List<Future<byte[]>> futures = new ArrayList<>();
		try {
			for (int i = 0; i < slowClients; i++) {
				final int idx = i;
				futures.add(pool.submit(() -> {
					MockHttpServletRequest req = new MockHttpServletRequest("GET", "/starter.zip");
					req.addParameter("type", "starter-service");
					req.addParameter("artifactId", "slow-svc-" + idx);
					BlockingResponse resp = new BlockingResponse(allStreaming, releaseStreams);
					this.downloadController.downloadGet(req, resp);
					assertThat(resp.getStatus()).isEqualTo(200);
					return resp.capturedBytes();
				}));
			}

			// 等待全部 4 个慢客户端均进入网络流写出阻塞态
			assertThat(allStreaming.await(5, TimeUnit.SECONDS)).isTrue();

			// 核心并发不变量：4 个慢下载占满原 build 并发数，但此刻 build permits 全部空闲，仅占 4/64 downloadPermits！
			assertThat(this.guard.availablePermits()).isEqualTo(this.guard.maxConcurrent());
			assertThat(this.guard.availableDownloadPermits()).isEqualTo(this.guard.maxConcurrentDownloads() - slowClients);

			// 未缓存 /api/v1/preview 畅通无阻（0 429）
			this.mvc.perform(post("/api/v1/preview")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"projectType\":\"starter-service\",\"artifactId\":\"preview-while-slow\"}"))
				.andExpect(status().isOk());

			// /api/v1/generate/prepare 畅通无阻（0 429）
			this.mvc.perform(post("/api/v1/generate/prepare")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"projectType\":\"starter-service\",\"artifactId\":\"prepare-while-slow\"}"))
				.andExpect(status().isOk());

			// 第 5 个下载同样畅通无阻（0 429）
			MvcResult fifth = this.mvc.perform(get("/starter.zip")
					.param("type", "starter-service")
					.param("artifactId", "fifth-download"))
				.andExpect(status().isOk())
				.andReturn();
			assertThat(fifth.getResponse().getContentAsByteArray().length).isGreaterThan(1000);
		}
		finally {
			releaseStreams.countDown();
			pool.shutdown();
		}

		for (Future<byte[]> f : futures) {
			assertThat(f.get(5, TimeUnit.SECONDS).length).isGreaterThan(1000);
		}
		assertThat(this.guard.availablePermits()).isEqualTo(this.guard.maxConcurrent());
		assertThat(this.guard.availableDownloadPermits()).isEqualTo(this.guard.maxConcurrentDownloads());
	}

	@Test
	@DisplayName("下载流并发上限（downloadPermits）占满时 /starter.zip 返回 429，但 /api/v1/preview 仍保持 200")
	void downloadPermitExhaustionReturns429WithoutBlockingPreview() throws Exception {
		int maxDl = this.guard.maxConcurrentDownloads();
		this.guard.downloadPermits().acquire(maxDl);
		try {
			this.mvc.perform(get("/starter.zip")
					.param("type", "starter-service")
					.param("artifactId", "dl-full"))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string(HttpHeaders.RETRY_AFTER, "5"));

			// /api/v1/preview 仍完全可用
			this.mvc.perform(post("/api/v1/preview")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"projectType\":\"starter-service\",\"artifactId\":\"preview-still-ok\"}"))
				.andExpect(status().isOk());
		}
		finally {
			this.guard.downloadPermits().release(maxDl);
		}
	}

	private record Scenario(String name, String lang, String json) {
	}

	/** 模拟慢速公网客户端：首字节写入后阻塞在 Latch 上，直到测试验证完并发不变量再放行 */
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

	private static void writeFile(Path path, String content) throws IOException {
		Files.createDirectories(path.getParent());
		Files.writeString(path, content, StandardCharsets.UTF_8);
	}

	private static String sha256(byte[] data) throws Exception {
		return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
	}

}
