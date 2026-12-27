package com.mugsun.start.web;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SpaStaticHostingTests {

	@TempDir
	static Path staticRoot;

	@DynamicPropertySource
	static void configureStaticDir(DynamicPropertyRegistry registry) throws Exception {
		Files.writeString(staticRoot.resolve("index.html"), "<!doctype html><div id='app'>MUGSUN-SPA</div>",
				StandardCharsets.UTF_8);
		Files.createDirectories(staticRoot.resolve("assets"));
		Files.writeString(staticRoot.resolve("assets/app.js"), "console.log('mugsun');", StandardCharsets.UTF_8);
		registry.add("mugsun.start.static-dir", () -> staticRoot.toString());
	}

	@LocalServerPort
	private int port;

	private final HttpClient client = HttpClient.newHttpClient();

	@Test
	@DisplayName("MUGSUN_START_STATIC_DIR 托管根路径、静态资源与 SPA 路由回落，但不劫持 /api/** 404")
	void servesStaticAssetsAndSpaFallbackWithoutHijackingApi() throws Exception {
		HttpResponse<String> root = get("/");
		assertThat(root.statusCode()).isEqualTo(200);
		assertThat(root.body()).contains("MUGSUN-SPA");

		HttpResponse<String> js = get("/assets/app.js");
		assertThat(js.statusCode()).isEqualTo(200);
		assertThat(js.body()).isEqualTo("console.log('mugsun');");

		HttpResponse<String> spaRoute = get("/wizard/fullstack");
		assertThat(spaRoute.statusCode()).isEqualTo(200);
		assertThat(spaRoute.body()).contains("MUGSUN-SPA");

		HttpResponse<String> api404 = get("/api/v1/missing-endpoint");
		assertThat(api404.statusCode()).isEqualTo(404);
		assertThat(api404.body()).contains("\"code\":\"NOT_FOUND\"");
	}

	private HttpResponse<String> get(String path) throws Exception {
		HttpRequest req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + this.port + path)).GET().build();
		return this.client.send(req, HttpResponse.BodyHandlers.ofString());
	}

}
