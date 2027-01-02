package com.mugsun.start.web;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Pattern;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
class CatalogAndMetadataApiTests {

	private static final Pattern ULID = Pattern.compile("^[0-9A-HJKMNP-TV-Z]{26}$");

	private static final Pattern ETAG_32_HEX = Pattern.compile("^\"[0-9a-f]{32}\"$");

	@Autowired
	private WebApplicationContext wac;

	@Autowired
	private RequestIdFilter requestIdFilter;

	@Autowired
	private JsonMapper jsonMapper;

	@Autowired
	private GenerationGuard guard;

	private MockMvc mvc;

	@BeforeEach
	void setUp() {
		this.mvc = MockMvcBuilders.webAppContextSetup(this.wac)
			.addFilters(this.requestIdFilter)
			.build();
	}

	@Test
	@DisplayName("GET /api/v1/metadata 返回完整单一真源、强 ETag、Cache-Control 与 ULID，并支持 304")
	void metadataAndEtag304() throws Exception {
		MvcResult first = this.mvc.perform(get("/api/v1/metadata"))
			.andExpect(status().isOk())
			.andExpect(header().string("Content-Type", "application/json;charset=UTF-8"))
			.andExpect(header().string("Cache-Control", "max-age=300, public"))
			.andReturn();

		String requestId = first.getResponse().getHeader(RequestIds.HEADER);
		String etag = first.getResponse().getHeader("ETag");
		assertThat(requestId).matches(ULID);
		assertThat(etag).matches(ETAG_32_HEX);

		JsonNode body = this.jsonMapper.readTree(first.getResponse().getContentAsString());
		assertThat(body.path("schemaVersion").asString()).isEqualTo("1.0.0");
		assertThat(body.path("catalogVersion").asString()).isEqualTo("2.0.0");
		assertThat(body.path("sourceMode").asString()).isEqualTo("local");
		assertThat(body.path("sourcesReady").path("boot").asBoolean()).isFalse();
		assertThat(body.path("platform").path("javaVersion").asString()).isEqualTo("25");
		assertThat(body.path("platform").path("mugsunCoreVersion").asString()).isEqualTo("2.0.0");
		assertThat(body.path("platform").path("springBootVersion").asString()).isEqualTo("4.1.4");
		assertThat(body.path("platform").path("jacksonVersion").asString()).isEqualTo("3.1.9");
		assertThat(body.path("projectTypes").size()).isEqualTo(5);
		assertThat(body.path("modules").size()).isEqualTo(3);
		assertThat(body.path("databases").size()).isEqualTo(7);
		var ids = new java.util.HashSet<String>();
		for (JsonNode db : body.path("databases")) {
			String id = db.path("id").asString();
			ids.add(id);
			boolean pg = "postgresql".equals(id);
			boolean local = pg || "mysql".equals(id);
			boolean manual = "kingbase".equals(id) || "opengauss".equals(id);
			boolean plugin = "dameng".equals(id);
			assertThat(db.path("xinchuang").isBoolean()).isTrue();
			assertThat(db.path("xinchuang").asBoolean()).as(id).isEqualTo(manual || plugin);
			assertThat(db.path("localDocker").isBoolean()).isTrue();
			assertThat(db.path("localDocker").asBoolean()).as(id).isEqualTo(local);
			assertThat(db.path("flywayMode").asString()).as(id)
					.isEqualTo(manual ? "manual" : plugin ? "plugin" : "auto");
			JsonNode support = db.path("featureSupport");
			assertThat(support.path("gis").asString()).as(id).isEqualTo(pg ? "native" : "fallback");
			assertThat(support.path("aiVector").asString()).as(id).isEqualTo(pg ? "native" : "fallback");
			assertThat(support.path("track").asString()).as(id).isEqualTo(local ? "native" : "external_required");
			assertThat(support.path("demoMode").asString()).as(id).isEqualTo(pg ? "native" : "unsupported");
		}
		assertThat(ids).containsExactlyInAnyOrder("postgresql", "mysql", "dameng", "opengauss",
				"kingbase", "oracle", "sqlserver");
		assertThat(body.path("starters").size()).isEqualTo(17);
		assertThat(body.path("infraServices").size()).isEqualTo(5);
		assertThat(body.path("appOptions").path("fields").size()).isEqualTo(11);
		assertThat(body.path("deliveryOptions").size()).isEqualTo(3);

		// 命中精确 ETag -> 304
		MvcResult notModified = this.mvc.perform(get("/api/v1/metadata").header("If-None-Match", etag))
			.andExpect(status().isNotModified())
			.andExpect(header().string("ETag", etag))
			.andExpect(header().string("Cache-Control", "max-age=300, public"))
			.andReturn();
		assertThat(notModified.getResponse().getContentAsByteArray()).isEmpty();
		assertThat(notModified.getResponse().getHeader(RequestIds.HEADER)).matches(ULID);

		// 命中弱 ETag -> 304
		this.mvc.perform(get("/api/v1/metadata").header("If-None-Match", "W/" + etag))
			.andExpect(status().isNotModified());
	}

	@Test
	@DisplayName("GET /healthz 诚实上报降级态、不泄漏路径、不占用并发信号量")
	void healthzDegradedAndBypassesGuard() throws Exception {
		int permits = this.guard.maxConcurrent();
		this.guard.permits().acquire(permits);
		try {
			MvcResult res = this.mvc.perform(get("/healthz"))
				.andExpect(status().isOk())
				.andReturn();
			String json = res.getResponse().getContentAsString();
			assertThat(json).doesNotContain("/home/", "C:\\", "file:");
			JsonNode body = this.jsonMapper.readTree(json);
			assertThat(body.path("status").asString()).isEqualTo("DEGRADED");
			assertThat(body.path("catalogVersion").asString()).isEqualTo("2.0.0");
			assertThat(body.path("mugsunCoreVersion").asString()).isEqualTo("2.0.0");
			assertThat(body.path("sources").path("boot").path("ready").asBoolean()).isFalse();
			assertThat(res.getResponse().getHeader(RequestIds.HEADER)).matches(ULID);
		}
		finally {
			this.guard.permits().release(permits);
		}
	}

	@Test
	@DisplayName("CORS 预检允许默认本地前端 :3093 并暴露契约响应头")
	void corsExposesContractHeaders() throws Exception {
		this.mvc.perform(options("/api/v1/metadata")
				.header("Origin", "http://localhost:3093")
				.header("Access-Control-Request-Method", "GET"))
			.andExpect(status().isOk())
			.andExpect(header().string("Access-Control-Allow-Origin", "http://localhost:3093"))
			.andExpect(header().string("Access-Control-Expose-Headers",
					org.hamcrest.Matchers.allOf(
							org.hamcrest.Matchers.containsString("Content-Disposition"),
							org.hamcrest.Matchers.containsString("ETag"),
							org.hamcrest.Matchers.containsString("X-Request-Id"),
							org.hamcrest.Matchers.containsString("Retry-After"))));
	}

	@Test
	@DisplayName("架构硬守卫：server/src 内严禁出现 com.fasterxml.jackson 或 io.spring.initializr 引用")
	void noForbiddenJackson2OrInitializrInServerSources() throws Exception {
		Path srcDir = Path.of("src");
		try (var stream = Files.walk(srcDir)) {
			var javaFiles = stream.filter((p) -> p.toString().endsWith(".java")).toList();
			assertThat(javaFiles).isNotEmpty();
			for (Path file : javaFiles) {
				if (file.getFileName().toString().equals("CatalogAndMetadataApiTests.java")) {
					continue;
				}
				String content = Files.readString(file);
				assertThat(content).as(file.toString()).doesNotContain("com.fasterxml.jackson.");
				assertThat(content).as(file.toString()).doesNotContain("io.spring.initializr.");
			}
		}
	}

}
