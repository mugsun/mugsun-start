package com.mugsun.start.web;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.mugsun.start.model.FilePreviewReader;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.zip.DeterministicZipWriter;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
class StarterServicePreviewAndZipTests {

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
	@DisplayName("starter-service 在线预览内容与 ZIP 内文件 100% 字节一致，且 ZIP 确定性可复现并保留 mvnw 0755")
	void previewMatchesZipByteForByteAndIsDeterministic() throws Exception {
		String requestJson = """
				{
					"projectType": "starter-service",
					"groupId": "com.acme",
					"artifactId": "billing-api",
					"packageName": "com.acme.billing",
					"database": "mysql",
					"starters": ["web", "i18n", "mybatis", "cache", "doc"]
				}
				""";

		// 1. POST /api/v1/preview
		MvcResult previewRes = this.mvc.perform(post("/api/v1/preview")
				.contentType(MediaType.APPLICATION_JSON)
				.content(requestJson))
			.andExpect(status().isOk())
			.andReturn();
		JsonNode preview = this.jsonMapper.readTree(previewRes.getResponse().getContentAsString());
		assertThat(preview.path("root").asString()).isEqualTo("billing-api");
		assertThat(preview.path("projectType").asString()).isEqualTo("starter-service");
		assertThat(preview.path("truncated").asBoolean()).isFalse();
		assertThat(preview.path("summary").path("fileCount").asInt()).isGreaterThan(10);
		assertThat(preview.path("cliCommand").asString()).contains("npx create-mugsun billing-api");
		assertThat(preview.path("curlCommand").asString()).contains("/starter.zip?");
		assertThat(preview.path("nextSteps").path("zh").size()).isGreaterThan(1);
		assertThat(preview.path("warnings").size()).isGreaterThanOrEqualTo(2);

		// 2. 连续两次 POST /starter.zip 验证字节级确定性
		MvcResult zip1 = this.mvc.perform(post("/starter.zip")
				.contentType(MediaType.APPLICATION_JSON)
				.content(requestJson))
			.andExpect(status().isOk())
			.andExpect(header().string("Content-Type", "application/zip"))
			.andExpect(header().string("Cache-Control", "no-store"))
			.andExpect(header().string("X-Content-Type-Options", "nosniff"))
			.andExpect(header().string("Content-Disposition",
					"attachment; filename=\"billing-api.zip\"; filename*=UTF-8''billing-api.zip"))
			.andReturn();
		MvcResult zip2 = this.mvc.perform(post("/starter.zip")
				.contentType(MediaType.APPLICATION_JSON)
				.content(requestJson))
			.andExpect(status().isOk())
			.andReturn();

		byte[] bytes1 = zip1.getResponse().getContentAsByteArray();
		byte[] bytes2 = zip2.getResponse().getContentAsByteArray();
		assertThat(sha256(bytes1)).isEqualTo(sha256(bytes2));

		// 3. 检查 ZIP 排序、固定时间戳与 mvnw 0755 权限
		Map<String, byte[]> zipEntries = new LinkedHashMap<>();
		List<String> entryNames = new ArrayList<>();
		try (ZipFile zf = ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(bytes1)).get()) {
			var en = zf.getEntries();
			while (en.hasMoreElements()) {
				ZipArchiveEntry e = en.nextElement();
				entryNames.add(e.getName());
				assertThat(e.getName()).startsWith("billing-api/");
				assertThat(e.getTime()).isEqualTo(DeterministicZipWriter.FIXED_TIMESTAMP_MS);
				if (e.getName().equals("billing-api/mvnw")) {
					assertThat(e.getUnixMode() & 0777).isEqualTo(0755);
				}
				try (var in = zf.getInputStream(e)) {
					zipEntries.put(e.getName().substring("billing-api/".length()), in.readAllBytes());
				}
			}
		}
		assertThat(entryNames).isSorted();
		assertThat(zipEntries).containsKeys("pom.xml", "mvnw", "src/test/resources/application-test.yml");

		// 4. POST /api/v1/preview/file 与 ZIP 内容逐字节对比
		for (String path : List.of("pom.xml", "src/main/resources/application.yml",
				"src/test/resources/application-test.yml", "README.md")) {
			String fileReq = "{\"request\":" + requestJson + ",\"path\":\"" + path + "\"}";
			MvcResult fileRes = this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content(fileReq))
				.andExpect(status().isOk())
				.andReturn();
			JsonNode fn = this.jsonMapper.readTree(fileRes.getResponse().getContentAsString());
			assertThat(fn.path("truncated").asBoolean()).isFalse();
			assertThat(fn.path("content").asString())
				.isEqualTo(new String(zipEntries.get(path), StandardCharsets.UTF_8));
			assertThat(fn.path("sizeBytes").asLong()).isEqualTo(zipEntries.get(path).length);
		}
	}

	@Test
	@DisplayName("GET /starter.zip、form-urlencoded POST 均生效，不支持的 Content-Type 返回 415")
	void downloadMethodsAndMediaTypes() throws Exception {
		MvcResult getZip = this.mvc.perform(get("/starter.zip")
				.param("type", "starter-service")
				.param("artifactId", "demo-svc"))
			.andExpect(status().isOk())
			.andExpect(header().string("Content-Type", "application/zip"))
			.andReturn();
		assertThat(getZip.getResponse().getContentAsByteArray().length).isGreaterThan(1000);

		MvcResult formZip = this.mvc.perform(post("/starter.zip")
				.contentType(MediaType.APPLICATION_FORM_URLENCODED)
				.param("type", "starter-service")
				.param("artifactId", "demo-svc"))
			.andExpect(status().isOk())
			.andReturn();
		assertThat(sha256(formZip.getResponse().getContentAsByteArray()))
			.isEqualTo(sha256(getZip.getResponse().getContentAsByteArray()));

		this.mvc.perform(post("/starter.zip")
				.contentType(MediaType.TEXT_PLAIN)
				.content("type=starter-service"))
			.andExpect(status().isUnsupportedMediaType());
	}

	@Test
	@DisplayName("POST /api/v1/preview/file 拒绝路径穿越、不存在文件、二进制文件，并在 256KiB 处按 UTF-8 字符边界截断")
	void previewFileSafetyAndTruncation() throws Exception {
		String baseReq = "{\"projectType\":\"starter-service\"}";

		for (String badPath : List.of("../pom.xml", "/etc/passwd", "a//b", "src\\main\\pom.xml")) {
			this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":" + baseReq + ",\"path\":" + this.jsonMapper.writeValueAsString(badPath) + "}"))
				.andExpect(status().isBadRequest());
		}

		MvcResult notFound = this.mvc.perform(post("/api/v1/preview/file")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"request\":" + baseReq + ",\"path\":\"no/such/file.txt\"}"))
			.andExpect(status().isNotFound())
			.andReturn();
		assertThat(this.jsonMapper.readTree(notFound.getResponse().getContentAsString()).path("code").asString())
			.isEqualTo("FILE_NOT_FOUND");

		// 单元测试：二进制拒绝 + 多字节中文 UTF-8 安全截断
		VirtualProject vp = new VirtualProject("demo", "starter-service");
		vp.putBytes("logo.png", new byte[] { (byte) 0x89, 'P', 'N', 'G' }, false);
		vp.putBytes("raw.txt", new byte[] { 'a', 'b', 0x00, 'c' }, false);
		String hugeChinese = "中".repeat(100_000); // 300,000 bytes > 262,144
		vp.putText("huge.txt", hugeChinese);

		assertThatThrownBy(() -> FilePreviewReader.read(vp, "logo.png", 262_144))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> assertThat(((MugsunRequestException) ex).code())
				.isEqualTo(ErrorCode.BINARY_FILE_NOT_PREVIEWABLE));

		assertThatThrownBy(() -> FilePreviewReader.read(vp, "raw.txt", 262_144))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> assertThat(((MugsunRequestException) ex).code())
				.isEqualTo(ErrorCode.BINARY_FILE_NOT_PREVIEWABLE));

		var preview = FilePreviewReader.read(vp, "huge.txt", 262_144);
		assertThat(preview.truncated()).isTrue();
		assertThat(preview.sizeBytes()).isEqualTo(300_000L);
		assertThat(preview.content().getBytes(StandardCharsets.UTF_8).length).isLessThanOrEqualTo(262_144);
		assertThat(preview.content()).doesNotContain("\uFFFD");
	}

	private static String sha256(byte[] data) throws Exception {
		return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
	}

}
