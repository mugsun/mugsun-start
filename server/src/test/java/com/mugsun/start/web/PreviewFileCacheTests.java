package com.mugsun.start.web;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

import com.mugsun.start.TemplateFixtures;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.generator.ProjectGeneratorService;
import com.mugsun.start.model.FilePreviewReader.FilePreview;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.request.ResolvedGenerateRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
class PreviewFileCacheTests {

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
		// 用于验证二进制扩展名、NUL 字节探测与 >256KiB 截断行为
		writeBytes(pc.resolve("public/logo.png"), new byte[] { (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A });
		writeBytes(pc.resolve("public/raw-nul.txt"), new byte[] { 'h', 'i', 0x00, '!' });
		writeFile(pc.resolve("public/huge-utf8.txt"), "中".repeat(100_000)); // 300,000 bytes > 262,144

		registry.add("mugsun.start.sources.mode", () -> "local-dir");
		registry.add("mugsun.start.sources.boot.local-dir", boot::toString);
		registry.add("mugsun.start.sources.pc.local-dir", pc::toString);
		registry.add("mugsun.start.preview.acquire-timeout", () -> "50ms");
		registry.add("mugsun.start.preview.retry-after-seconds", () -> "5");
	}

	@Autowired
	private WebApplicationContext wac;

	@Autowired
	private RequestIdFilter requestIdFilter;

	@Autowired
	private GenerationGuard guard;

	@Autowired
	private GenerateRequestValidator validator;

	@Autowired
	private MugsunStartProperties properties;

	@Autowired
	private JsonMapper jsonMapper;

	@MockitoSpyBean
	private ProjectGeneratorService generatorService;

	private MockMvc mvc;

	@BeforeEach
	void setUp() {
		this.guard.invalidateAll();
		reset(this.generatorService);
		this.mvc = MockMvcBuilders.webAppContextSetup(this.wac)
			.addFilters(this.requestIdFilter)
			.build();
	}

	@Test
	@DisplayName("POST /api/v1/preview 同轮预热全部 keyFiles，后续切换所有关键文件零信号量、零重复生成")
	void previewPrewarmsAllKeyFilesInSinglePassWithZeroPermitHits() throws Exception {
		String fullstackReq = """
				{
					"projectType": "fullstack",
					"groupId": "com.acme",
					"artifactId": "studio-erp",
					"database": "dameng",
					"modules": ["ai"]
				}
				""";

		// 1. POST /api/v1/preview（仅执行一次 generate）
		MvcResult previewRes = this.mvc.perform(post("/api/v1/preview")
				.contentType(MediaType.APPLICATION_JSON)
				.content(fullstackReq))
			.andExpect(status().isOk())
			.andReturn();
		verify(this.generatorService, times(1)).generate(any(), any());

		JsonNode previewJson = this.jsonMapper.readTree(previewRes.getResponse().getContentAsString());
		List<String> keyFiles = new ArrayList<>();
		previewJson.path("keyFiles").forEach((n) -> keyFiles.add(n.asString()));
		assertThat(keyFiles).contains("backend/pom.xml", "backend/mugsun-boot-server/pom.xml",
				"backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml",
				"frontend/package.json", "docker-compose.yml", "README.md");

		long hitsBefore = this.guard.fileStats().hitCount();
		long missesBefore = this.guard.fileStats().missCount();

		// 2. 占满全部 maxConcurrent 并发信号量，模拟高负载压测态
		int permits = this.guard.maxConcurrent();
		this.guard.permits().acquire(permits);
		try {
			Set<String> seenRequestIds = new HashSet<>();
			for (String path : keyFiles) {
				String body = "{\"request\":" + fullstackReq + ",\"path\":" + this.jsonMapper.writeValueAsString(path) + "}";
				MvcResult fileRes = this.mvc.perform(post("/api/v1/preview/file")
						.contentType(MediaType.APPLICATION_JSON)
						.content(body))
					.andExpect(status().isOk())
					.andReturn();
				JsonNode fileJson = this.jsonMapper.readTree(fileRes.getResponse().getContentAsString());
				assertThat(fileJson.path("path").asString()).isEqualTo(path);
				assertThat(fileJson.path("content").asString()).isNotEmpty();
				assertThat(fileJson.path("truncated").asBoolean()).isFalse();
				assertThat(fileJson.path("sizeBytes").asLong()).isGreaterThan(0L);
				assertThat(fileJson.path("language").asString()).isNotBlank();
				seenRequestIds.add(fileJson.path("requestId").asString());
			}
			// 每次缓存命中仍返回独立的新鲜 requestId
			assertThat(seenRequestIds).hasSize(keyFiles.size());
		}
		finally {
			this.guard.permits().release(permits);
		}

		// 零二次生成，且全部 keyFiles 均直接命中 previewFileCache
		verify(this.generatorService, times(1)).generate(any(), any());
		assertThat(this.guard.fileStats().hitCount() - hitsBefore).isEqualTo(keyFiles.size());
		assertThat(this.guard.fileStats().missCount()).isEqualTo(missesBefore);
	}

	@Test
	@DisplayName("非关键文件首次未命中受信号量保护并写入缓存，二次请求零信号量、零重建命中（含等价规范化请求与隔离校验）")
	void nonKeyFileCachesOnFirstMissAndServesZeroPermitHits() throws Exception {
		String reqJson = """
				{
					"projectType": "starter-service",
					"groupId": "com.acme",
					"artifactId": "cache-svc",
					"database": "postgresql"
				}
				""";
		String equivalentReqJson = """
				{
					"artifactId": "cache-svc",
					"database": "postgresql",
					"groupId": "com.acme",
					"projectType": "starter-service",
					"deliveryOptions": { "dockerCompose": true, "dockerfile": true, "githubCi": true }
				}
				""";
		String nonKeyPath = ".gitignore";
		String fileBody = "{\"request\":" + reqJson + ",\"path\":\"" + nonKeyPath + "\"}";

		// 1. 首次未命中且信号量占满 -> 429 + Retry-After
		int permits = this.guard.maxConcurrent();
		this.guard.permits().acquire(permits);
		try {
			this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content(fileBody))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string(HttpHeaders.RETRY_AFTER, "5"));
		}
		finally {
			this.guard.permits().release(permits);
		}
		verify(this.generatorService, times(0)).generate(any(), any());

		// 2. 释放信号量后首次未命中 -> 生成一次并缓存
		long missesBefore = this.guard.fileStats().missCount();
		long hitsBefore = this.guard.fileStats().hitCount();

		MvcResult first = this.mvc.perform(post("/api/v1/preview/file")
				.contentType(MediaType.APPLICATION_JSON)
				.content(fileBody))
			.andExpect(status().isOk())
			.andReturn();
		JsonNode firstJson = this.jsonMapper.readTree(first.getResponse().getContentAsString());
		assertThat(firstJson.path("path").asString()).isEqualTo(nonKeyPath);
		assertThat(firstJson.path("content").asString()).contains("target/");
		verify(this.generatorService, times(1)).generate(any(), any());
		assertThat(this.guard.fileStats().missCount()).isGreaterThan(missesBefore);

		// 3. 再次占满信号量：同请求与等价规范化请求均零信号量、零重建命中
		this.guard.permits().acquire(permits);
		try {
			MvcResult second = this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":" + equivalentReqJson + ",\"path\":\"" + nonKeyPath + "\"}"))
				.andExpect(status().isOk())
				.andReturn();
			JsonNode secondJson = this.jsonMapper.readTree(second.getResponse().getContentAsString());
			assertThat(secondJson.path("content").asString()).isEqualTo(firstJson.path("content").asString());
			assertThat(secondJson.path("sizeBytes").asLong()).isEqualTo(firstJson.path("sizeBytes").asLong());
			assertThat(secondJson.path("requestId").asString()).isNotEqualTo(firstJson.path("requestId").asString());

			// 不同配置（database=mysql）不得串缓存，未命中 -> 429
			this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":{\"projectType\":\"starter-service\",\"groupId\":\"com.acme\",\"artifactId\":\"cache-svc\",\"database\":\"mysql\"},\"path\":\""
							+ nonKeyPath + "\"}"))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string(HttpHeaders.RETRY_AFTER, "5"));
		}
		finally {
			this.guard.permits().release(permits);
		}

		verify(this.generatorService, times(1)).generate(any(), any());
		assertThat(this.guard.fileStats().hitCount()).isGreaterThan(hitsBefore);
	}

	@Test
	@DisplayName("非法路径、缺失文件、二进制文件与 >256KiB 文本文件保持原有安全校验与错误码行为不变")
	void invalidPathsMissingBinaryAndOversizedFilesPreserveExactBehavior() throws Exception {
		String fullstackReq = "{\"projectType\":\"fullstack\",\"artifactId\":\"sec-erp\"}";

		// 先预热一次 /api/v1/preview
		this.mvc.perform(post("/api/v1/preview")
				.contentType(MediaType.APPLICATION_JSON)
				.content(fullstackReq))
			.andExpect(status().isOk());

		// 1. 非法路径在信号量占满时仍优先于缓存/信号量被直接拦截为 400 INVALID_PARAMETER
		int permits = this.guard.maxConcurrent();
		this.guard.permits().acquire(permits);
		try {
			List<String> badPaths = List.of(
					"../pom.xml",
					"backend/../pom.xml",
					"/etc/passwd",
					"/backend/pom.xml",
					"backend\\pom.xml",
					"backend/pom.xml\u0000",
					"backend//pom.xml",
					"backend/./pom.xml",
					"backend/pom.xml/",
					"backend/pom\n.xml");
			for (String badPath : badPaths) {
				MvcResult res = this.mvc.perform(post("/api/v1/preview/file")
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"request\":" + fullstackReq + ",\"path\":"
								+ this.jsonMapper.writeValueAsString(badPath) + "}"))
					.andExpect(status().isBadRequest())
					.andReturn();
				JsonNode err = this.jsonMapper.readTree(res.getResponse().getContentAsString());
				assertThat(err.path("code").asString()).as("badPath=" + badPath).isEqualTo("INVALID_PARAMETER");
				assertThat(err.path("details").get(0).path("field").asString()).isEqualTo("path");
				assertThat(err.path("details").get(0).path("reason").asString()).isEqualTo("invalidPath");
			}

			// 空白路径 -> 400 required
			MvcResult blankPath = this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":" + fullstackReq + ",\"path\":\"   \"}"))
				.andExpect(status().isBadRequest())
				.andReturn();
			assertThat(this.jsonMapper.readTree(blankPath.getResponse().getContentAsString())
				.path("details").get(0).path("reason").asString()).isEqualTo("required");
		}
		finally {
			this.guard.permits().release(permits);
		}

		// 2. 不存在的文件 -> 404 FILE_NOT_FOUND（且不缓存错误结果）
		for (int i = 0; i < 2; i++) {
			MvcResult missing = this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":" + fullstackReq + ",\"path\":\"no/such/file.txt\"}"))
				.andExpect(status().isNotFound())
				.andReturn();
			assertThat(this.jsonMapper.readTree(missing.getResponse().getContentAsString()).path("code").asString())
				.isEqualTo("FILE_NOT_FOUND");
		}

		// 3. 二进制文件（扩展名与 NUL 字节）-> 400 BINARY_FILE_NOT_PREVIEWABLE（且不缓存错误结果）
		for (String binPath : List.of("frontend/public/logo.png", "frontend/public/raw-nul.txt")) {
			for (int i = 0; i < 2; i++) {
				MvcResult bin = this.mvc.perform(post("/api/v1/preview/file")
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"request\":" + fullstackReq + ",\"path\":\"" + binPath + "\"}"))
					.andExpect(status().isBadRequest())
					.andReturn();
				assertThat(this.jsonMapper.readTree(bin.getResponse().getContentAsString()).path("code").asString())
					.as("binPath=" + binPath)
					.isEqualTo("BINARY_FILE_NOT_PREVIEWABLE");
			}
		}

		// 4. >256 KiB 文本文件 -> 200 OK 且在 256 KiB UTF-8 字符边界安全截断
		MvcResult huge = this.mvc.perform(post("/api/v1/preview/file")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"request\":" + fullstackReq + ",\"path\":\"frontend/public/huge-utf8.txt\"}"))
			.andExpect(status().isOk())
			.andReturn();
		JsonNode hugeJson = this.jsonMapper.readTree(huge.getResponse().getContentAsString());
		assertThat(hugeJson.path("truncated").asBoolean()).isTrue();
		assertThat(hugeJson.path("sizeBytes").asLong()).isEqualTo(300_000L);
		String content = hugeJson.path("content").asString();
		assertThat(content.getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(262_144);
		assertThat(content).doesNotContain("\uFFFD");
	}

	@Test
	@DisplayName("keyFiles 中若混入二进制或 >256KiB 文件，/api/v1/preview 正常成功且绝不预热不合格条目")
	void prewarmSkipsBinaryAndOversizedKeyFilesGracefully() throws Exception {
		VirtualProject synthetic = new VirtualProject("synthetic-app", "starter-service");
		synthetic.putText("pom.xml", "<project/>");
		synthetic.addKeyFile("pom.xml");
		synthetic.putBytes("icon.png", new byte[] { (byte) 0x89, 'P', 'N', 'G' }, false);
		synthetic.addKeyFile("icon.png");
		synthetic.putBytes("nul.txt", new byte[] { 'a', 0x00, 'b' }, false);
		synthetic.addKeyFile("nul.txt");
		synthetic.putText("big.txt", "a".repeat(262_145)); // 256 KiB + 1 byte
		synthetic.addKeyFile("big.txt");

		doReturn(synthetic).when(this.generatorService).generate(any(ResolvedGenerateRequest.class), any());

		String req = "{\"projectType\":\"starter-service\",\"artifactId\":\"synthetic-app\"}";
		this.mvc.perform(post("/api/v1/preview")
				.contentType(MediaType.APPLICATION_JSON)
				.content(req))
			.andExpect(status().isOk());

		int permits = this.guard.maxConcurrent();
		this.guard.permits().acquire(permits);
		try {
			// 合格的 pom.xml 已预热 -> 零信号量 200
			this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":" + req + ",\"path\":\"pom.xml\"}"))
				.andExpect(status().isOk());

			// 不合格的二进制与 >256KiB 文件未被预热 -> 占满信号量时返回 429
			for (String skipped : List.of("icon.png", "nul.txt", "big.txt")) {
				this.mvc.perform(post("/api/v1/preview/file")
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"request\":" + req + ",\"path\":\"" + skipped + "\"}"))
					.andExpect(status().isTooManyRequests());
			}
		}
		finally {
			this.guard.permits().release(permits);
		}

		// 释放信号量后，二进制仍返回 400 BINARY_FILE_NOT_PREVIEWABLE，超长文本仍返回 truncated=true
		MvcResult binRes = this.mvc.perform(post("/api/v1/preview/file")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"request\":" + req + ",\"path\":\"icon.png\"}"))
			.andExpect(status().isBadRequest())
			.andReturn();
		assertThat(this.jsonMapper.readTree(binRes.getResponse().getContentAsString()).path("code").asString())
			.isEqualTo("BINARY_FILE_NOT_PREVIEWABLE");

		MvcResult bigRes = this.mvc.perform(post("/api/v1/preview/file")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"request\":" + req + ",\"path\":\"big.txt\"}"))
			.andExpect(status().isOk())
			.andReturn();
		JsonNode bigJson = this.jsonMapper.readTree(bigRes.getResponse().getContentAsString());
		assertThat(bigJson.path("truncated").asBoolean()).isTrue();
		assertThat(bigJson.path("sizeBytes").asLong()).isEqualTo(262_145L);
	}

	@Test
	@DisplayName("GenerationGuard 文件缓存容量上限、权重淘汰、非法配置校验与 invalidateAll 单元测试")
	void generationGuardFileCacheBoundsAndInvalidation() throws Exception {
		MugsunStartProperties badProps = new MugsunStartProperties();
		badProps.getPreview().getCache().setFileMaxWeight(-1L);
		assertThatThrownBy(() -> new GenerationGuard(badProps))
			.isInstanceOf(IllegalArgumentException.class);

		MugsunStartProperties tightProps = new MugsunStartProperties();
		tightProps.getPreview().getCache().setFileMaxWeight(4_096L);
		tightProps.getPreview().getCache().setTtl(Duration.ofMinutes(5));
		GenerationGuard localGuard = new GenerationGuard(tightProps);

		// 每条约 (reqKey + path + content)*2 + 512 >= 2530 bytes，总容量 4096 最多容纳 1 条
		String payload = "x".repeat(1_000);
		localGuard.putPreviewFile("req-1", "a.txt", new FilePreview("a.txt", "plaintext", payload, false, 1000L));
		localGuard.putPreviewFile("req-1", "b.txt", new FilePreview("b.txt", "plaintext", payload, false, 1000L));
		localGuard.putPreviewFile("req-1", "c.txt", new FilePreview("c.txt", "plaintext", payload, false, 1000L));
		localGuard.cleanUpCaches();
		assertThat(localGuard.estimatedFileCacheSize()).isLessThanOrEqualTo(1L);

		// 空内容但超长 key 同样计入权重，防止空文件键泛洪突破容量上限
		localGuard.invalidateAll();
		String longReqKey = "k".repeat(1_000);
		String longPath = "p".repeat(300);
		localGuard.putPreviewFile(longReqKey + "1", longPath, new FilePreview(longPath, "plaintext", "", false, 0L));
		localGuard.putPreviewFile(longReqKey + "2", longPath, new FilePreview(longPath, "plaintext", "", false, 0L));
		localGuard.cleanUpCaches();
		assertThat(localGuard.estimatedFileCacheSize()).isLessThanOrEqualTo(1L);

		// invalidateAll 清空文件缓存，后续读取重新触发 loader
		AtomicInteger loads = new AtomicInteger();
		localGuard.putPreviewFile("req-2", "pom.xml", new FilePreview("pom.xml", "xml", "<p/>", false, 4L));
		localGuard.getPreviewFile("req-2", "pom.xml", () -> {
			loads.incrementAndGet();
			return new FilePreview("pom.xml", "xml", "<p/>", false, 4L);
		});
		assertThat(loads.get()).isZero();

		localGuard.invalidateAll();
		localGuard.getPreviewFile("req-2", "pom.xml", () -> {
			loads.incrementAndGet();
			return new FilePreview("pom.xml", "xml", "<p/>", false, 4L);
		});
		assertThat(loads.get()).isEqualTo(1);

		// 直接用 PreviewController 验证 requestId 在缓存命中时仍独立取值
		PreviewController controller = new PreviewController(this.validator, this.generatorService, localGuard,
				this.properties);
		MockHttpServletRequest r1 = new MockHttpServletRequest("POST", "/api/v1/preview/file");
		r1.setAttribute(RequestIds.ATTRIBUTE, "REQ_ID_1");
		MockHttpServletRequest r2 = new MockHttpServletRequest("POST", "/api/v1/preview/file");
		r2.setAttribute(RequestIds.ATTRIBUTE, "REQ_ID_2");

		PreviewController.FilePreviewRequest reqObj = new PreviewController.FilePreviewRequest();
		com.mugsun.start.request.GenerateRequest genReq = new com.mugsun.start.request.GenerateRequest();
		genReq.setProjectType("starter-service");
		reqObj.setRequest(genReq);
		reqObj.setPath("pom.xml");

		var resp1 = controller.previewFile(r1, reqObj);
		var resp2 = controller.previewFile(r2, reqObj);
		assertThat(resp1.getBody().get("requestId")).isEqualTo("REQ_ID_1");
		assertThat(resp2.getBody().get("requestId")).isEqualTo("REQ_ID_2");
		assertThat(resp2.getBody().get("content")).isEqualTo(resp1.getBody().get("content"));
	}

	private static void writeFile(Path path, String content) throws IOException {
		Files.createDirectories(path.getParent());
		Files.writeString(path, content, StandardCharsets.UTF_8);
	}

	private static void writeBytes(Path path, byte[] bytes) throws IOException {
		Files.createDirectories(path.getParent());
		Files.write(path, bytes);
	}

}
