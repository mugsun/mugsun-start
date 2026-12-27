package com.mugsun.start.web;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
class StaticSpaHeadersTests {

	@TempDir
	static Path staticRoot;

	@DynamicPropertySource
	static void configureStaticDir(DynamicPropertyRegistry registry) throws IOException {
		Files.writeString(staticRoot.resolve("index.html"), "<!doctype html><title>Mugsun Start</title>",
				StandardCharsets.UTF_8);
		Path assets = staticRoot.resolve("assets");
		Files.createDirectories(assets);
		Files.writeString(assets.resolve("index-abc123.js"), "console.log('ok');", StandardCharsets.UTF_8);
		registry.add("mugsun.start.static-dir", staticRoot::toString);
	}

	@Autowired
	private WebApplicationContext wac;

	@Autowired
	private RequestIdFilter requestIdFilter;

	@Autowired
	private SecurityHeadersFilter securityHeadersFilter;

	private MockMvc mvc;

	@BeforeEach
	void setUp() {
		this.mvc = MockMvcBuilders.webAppContextSetup(this.wac)
			.addFilters(this.requestIdFilter, this.securityHeadersFilter)
			.build();
	}

	@Test
	@DisplayName("单容器 SPA：index.html 与回退路由带 Cache-Control: no-cache，/assets/** 带 1 年 immutable 缓存，且全部附带安全头")
	void spaIndexAndHashedAssetsEmitExpectedCacheAndSecurityHeaders() throws Exception {
		// 1. 直接访问 /index.html 与 SPA 回退路由 -> no-cache + 安全头
		MvcResult index = this.mvc.perform(get("/index.html"))
			.andExpect(status().isOk())
			.andReturn();
		assertThat(index.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-cache");
		assertThat(index.getResponse().getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
		assertThat(index.getResponse().getHeader("X-Frame-Options")).isEqualTo("DENY");
		assertThat(index.getResponse().getHeader("Referrer-Policy")).isEqualTo("strict-origin-when-cross-origin");

		MvcResult spaFallback = this.mvc.perform(get("/studio/preview"))
			.andExpect(status().isOk())
			.andReturn();
		assertThat(spaFallback.getResponse().getContentAsString()).contains("Mugsun Start");
		assertThat(spaFallback.getResponse().getHeader(HttpHeaders.CACHE_CONTROL)).contains("no-cache");

		// 2. 内容哈希资产 /assets/** -> 1 年 public immutable + 安全头
		MvcResult asset = this.mvc.perform(get("/assets/index-abc123.js"))
			.andExpect(status().isOk())
			.andReturn();
		assertThat(asset.getResponse().getHeader(HttpHeaders.CACHE_CONTROL))
			.contains("max-age=31536000")
			.contains("public")
			.contains("immutable");
		assertThat(asset.getResponse().getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
		assertThat(asset.getResponse().getHeader("X-Frame-Options")).isEqualTo("DENY");

		// 3. 缺失 /assets/** 资产返回 404 而非回退到 index.html
		this.mvc.perform(get("/assets/missing-999.js"))
			.andExpect(status().isNotFound());
	}

}
