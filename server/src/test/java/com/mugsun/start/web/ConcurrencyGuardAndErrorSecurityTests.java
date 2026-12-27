package com.mugsun.start.web;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@TestPropertySource(properties = {
		"mugsun.start.preview.acquire-timeout=50ms",
		"mugsun.start.preview.retry-after-seconds=5"
})
class ConcurrencyGuardAndErrorSecurityTests {

	private static final Pattern CODE = Pattern.compile("\\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\\b");

	private static final Pattern TECHNICAL = Pattern.compile(
			"(Exception|Throwable|\\bError:|\\bat [\\w.$]+\\(|\\b(java|javax|jakarta|org|com|io)\\.[a-z]+\\.|"
					+ "\\$\\{|\\{\\d+\\}|\\bnull\\b|NullPointer|Caused by|/home/|/tmp/)");

	private static final Pattern CJK = Pattern.compile("\\p{IsHan}");

	@LocalServerPort
	private int port;

	@Autowired
	private WebApplicationContext wac;

	@Autowired
	private RequestIdFilter requestIdFilter;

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
	@DisplayName("并发名额占满时返回 429 RATE_LIMITED 与 Retry-After，且已缓存预览命中不受阻塞")
	void concurrencyGuardReturns429WithRetryAfter() throws Exception {
		// 先预热一条缓存
		String cachedBody = "{\"projectType\":\"starter-service\",\"artifactId\":\"cached-svc\"}";
		this.mvc.perform(post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content(cachedBody))
			.andExpect(status().isOk());

		int permits = this.guard.maxConcurrent();
		this.guard.permits().acquire(permits);
		try {
			// 已缓存预览直接命中，不占名额
			this.mvc.perform(post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content(cachedBody))
				.andExpect(status().isOk());

			// /api/v1/preview 同轮预热的关键文件直接命中文件缓存，不占名额
			this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":" + cachedBody + ",\"path\":\"pom.xml\"}"))
				.andExpect(status().isOk());

			// 未缓存单文件预览 -> 429 + Retry-After
			MvcResult rFile = this.mvc.perform(post("/api/v1/preview/file")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":{\"projectType\":\"starter-service\",\"artifactId\":\"fresh-file-svc\"},\"path\":\"pom.xml\"}"))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string("Retry-After", "5"))
				.andReturn();
			JsonNode bFile = this.jsonMapper.readTree(rFile.getResponse().getContentAsString());
			assertThat(bFile.path("code").asString()).isEqualTo("RATE_LIMITED");
			assertThat(rFile.getResponse().getHeader(RequestIds.HEADER)).isNotBlank();

			// 未缓存预览 -> 429 + Retry-After
			MvcResult r1 = this.mvc.perform(post("/api/v1/preview")
					.contentType(MediaType.APPLICATION_JSON)
					.content("{\"projectType\":\"starter-service\",\"artifactId\":\"fresh-svc\"}"))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string("Retry-After", "5"))
				.andReturn();
			JsonNode b1 = this.jsonMapper.readTree(r1.getResponse().getContentAsString());
			assertThat(b1.path("code").asString()).isEqualTo("RATE_LIMITED");
			assertThat(r1.getResponse().getHeader(RequestIds.HEADER)).isNotBlank();

			// /starter.zip 同样受控 -> 429 + Retry-After
			this.mvc.perform(get("/starter.zip").param("type", "starter-service").param("artifactId", "zip-svc"))
				.andExpect(status().isTooManyRequests())
				.andExpect(header().string("Retry-After", "5"));
		}
		finally {
			this.guard.permits().release(permits);
		}
	}

	@ParameterizedTest(name = "lang={0}")
	@ValueSource(strings = { "zh", "en" })
	@DisplayName("所有错误出口的 message 与 details[].message 均为受控中英文书面文案，绝不泄漏技术细节或路径")
	void allErrorMessagesAreUserFacing(String lang) throws Exception {
		List<MockHttpServletRequestBuilder> scenarios = List.of(
				get("/starter.zip").param("type", "starter-service").param("groupId", "1Bad").param("artifactId", "Bad_Id"),
				get("/starter.zip").param("type", "starter-service").param("packageName", "com.class.demo"),
				post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"cloud\"}"),
				post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"backend\",\"modules\":[\"nope\"]}"),
				post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"starter-service\",\"starters\":[\"nope\"]}"),
				post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"starter-service\",\"infraServices\":[\"nope\"]}"),
				post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"starter-service\",\"infraServices\":[\"minio\"]}"),
				post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"starter-service\",\"modules\":[\"gis\"]}"),
				post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"backend\"}"),
				post("/api/v1/generate/prepare").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"fullstack\"}"),
				post("/api/v1/generate/prepare").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"starter-service\",\"packageName\":\"com.class.bad\"}"),
				post("/api/v1/generate/overlay").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"fullstack\"}"),
				post("/api/v1/generate/overlay").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":\"starter-service\",\"packageName\":\"com.class.bad\"}"),
				get("/api/v1/bundles/invalid/000000000000.zip"),
				get("/api/v1/bundles/boot/000000000000.zip"),
				get("/api/v1/bundles/boot/not-hex.zip"),
				post("/api/v1/preview").contentType(MediaType.APPLICATION_JSON).content("{\"projectType\":"),
				post("/api/v1/preview/file").contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":{\"projectType\":\"starter-service\"},\"path\":\"../secret\"}"),
				post("/api/v1/preview/file").contentType(MediaType.APPLICATION_JSON)
					.content("{\"request\":{\"projectType\":\"starter-service\"},\"path\":\"missing.txt\"}"),
				post("/starter.zip").contentType(MediaType.TEXT_PLAIN).content("raw"),
				delete("/api/v1/metadata"),
				get("/api/v1/does-not-exist"));

		List<String> checked = new ArrayList<>();
		for (MockHttpServletRequestBuilder req : scenarios) {
			MvcResult res = this.mvc.perform(req.header("Accept-Language", lang)).andReturn();
			int status = res.getResponse().getStatus();
			String where = res.getRequest().getMethod() + " " + res.getRequest().getRequestURI() + " [" + status + "]";
			assertThat(status).as(where).isGreaterThanOrEqualTo(400);
			assertThat(res.getResponse().getHeader(RequestIds.HEADER)).as(where).isNotBlank();

			JsonNode body = this.jsonMapper.readTree(res.getResponse().getContentAsString());
			assertThat(body.path("code").asString()).as(where).isNotBlank();
			assertThat(body.path("requestId").asString()).as(where).isNotBlank();
			assertThat(body.path("timestamp").asString()).as(where).isNotBlank();
			assertThat(body.path("details").isArray()).as(where).isTrue();

			List<String> msgs = new ArrayList<>();
			msgs.add(body.path("message").asString(""));
			body.path("details").forEach((d) -> msgs.add(d.path("message").asString("")));
			for (String m : msgs) {
				assertThat(m).as(where).isNotBlank();
				assertThat(CODE.matcher(m).find()).as(where + " 含错误码: " + m).isFalse();
				assertThat(TECHNICAL.matcher(m).find()).as(where + " 含技术信息: " + m).isFalse();
				if ("zh".equals(lang)) {
					assertThat(CJK.matcher(m).find()).as(where + " 应为中文: " + m).isTrue();
				}
				else {
					assertThat(CJK.matcher(m).find()).as(where + " 应为英文: " + m).isFalse();
				}
				checked.add(m);
			}
		}
		assertThat(checked.size()).isGreaterThanOrEqualTo(scenarios.size());
	}

	@Test
	@DisplayName("上游归档未就绪时 /api/v1/bundles 与 /api/v1/generate/overlay 均返回规范 503 TEMPLATE_UNAVAILABLE")
	void missingSourceArchivesReturn503TemplateUnavailable() throws Exception {
		MvcResult bundle503 = this.mvc.perform(get("/api/v1/bundles/boot/000000000000.zip"))
			.andExpect(status().isServiceUnavailable())
			.andReturn();
		assertThat(this.jsonMapper.readTree(bundle503.getResponse().getContentAsString()).path("code").asString())
			.isEqualTo("TEMPLATE_UNAVAILABLE");

		MvcResult overlay503 = this.mvc.perform(post("/api/v1/generate/overlay")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"projectType\":\"fullstack\"}"))
			.andExpect(status().isServiceUnavailable())
			.andReturn();
		assertThat(this.jsonMapper.readTree(overlay503.getResponse().getContentAsString()).path("code").asString())
			.isEqualTo("TEMPLATE_UNAVAILABLE");
	}

	@Test
	@DisplayName("Tomcat 容器层直接拒绝畸形请求时也输出统一 JSON 错误体与 X-Request-Id")
	void tomcatContainerRejectionReturnsUnifiedJson() throws Exception {
		try (Socket socket = new Socket("127.0.0.1", this.port)) {
			socket.setSoTimeout(3000);
			OutputStream out = socket.getOutputStream();
			out.write("GET /starter.zip?bad=[invalid HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n"
				.getBytes(StandardCharsets.US_ASCII));
			out.flush();

			StringBuilder raw = new StringBuilder();
			try (BufferedReader reader = new BufferedReader(
					new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8))) {
				String line;
				while ((line = reader.readLine()) != null) {
					raw.append(line).append('\n');
				}
			}
			String response = raw.toString();
			assertThat(response).contains("400");
			assertThat(response).containsIgnoringCase("application/json");
			assertThat(response).containsIgnoringCase("X-Request-Id:");
			assertThat(response).contains("\"code\":\"INVALID_PARAMETER\"");
			assertThat(response).doesNotContain("<html", "Apache Tomcat");
		}
	}

}
