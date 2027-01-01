package com.mugsun.start.generator;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.stream.Stream;

import com.mugsun.start.TemplateFixtures;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceArchiveProvider;
import com.mugsun.start.web.MugsunRequestException;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

@SpringBootTest
class ValidationVectorTests {

	@Autowired
	private GenerateRequestValidator validator;

	@Autowired
	private CatalogRepository catalog;

	@Autowired
	private AppClientSlicer slicer;

	@Autowired
	private JsonMapper json;

	@Test
	void allAsciiControlsFailBeforeTrimmingOrDefaulting() {
		var raw = new GenerateRequest();
		raw.setProjectType("mobile-app");
		var app = new GenerateRequest.AppOptions();
		raw.setAppOptions(app);
		for (int code = 0; code <= 0x7f; code++) {
			if (code >= 0x20 && code < 0x7f) {
				continue;
			}
			String control = Character.toString(code);
			raw.setName(control + "Demo");
			raw.setDescription("A" + control + "B");
			app.setApiBaseUrl(control);
			app.setContactEmail("ops@example.test" + control);
			var error = catchThrowableOfType(MugsunRequestException.class, () -> this.validator.validateAndResolve(raw));
			assertThat(error).as("U+%04X", code).isNotNull();
			assertThat(error.problems()).extracting(problem -> problem.field())
					.contains("name", "description", "appOptions.apiBaseUrl", "appOptions.contactEmail");
		}
	}

	@TestFactory
	Stream<DynamicTest> sharedValidationVectors(@TempDir Path root) throws Exception {
		JsonNode corpus = this.json.readTree(Path.of("../catalog/validation-vectors.json").toFile());
		assertThat(corpus.path("schemaVersion").asInt()).isEqualTo(1);
		var cases = corpus.path("cases").valueStream().toList();
		assertThat(cases).isNotEmpty().extracting(entry -> entry.path("id").asString()).doesNotHaveDuplicates();
		TemplateFixtures.app(root);
		Files.writeString(root.resolve("manifest.json"), "{}");
		Files.createDirectories(root.resolve("config"));
		Files.writeString(root.resolve("config/env.ts"), """
				const PROD_CONFIG = {
				  apiBaseUrl: 'https://origin.example.test',
				  bootBaseUrl: 'https://origin.example.test',
				  restBaseUrl: 'https://origin.example.test/api'
				}
				""");
		Files.writeString(root.resolve("config/compliance.ts"), "shareBaseUrl: 'https://origin.example.test/share'");
		var props = new MugsunStartProperties();
		props.getSources().getApp().setLocalDir(root.toString());
		var app = new SourceArchiveProvider(props, this.catalog).snapshot(java.util.List.of("app")).require("app");
		return cases.stream().map(entry -> DynamicTest.dynamicTest(entry.path("id").asString(), () -> check(entry, app)));
	}

	private void check(JsonNode entry, SourceArchive app) {
		var raw = this.json.treeToValue(entry.get("request"), GenerateRequest.class);
		if (!entry.get("valid").asBoolean()) {
			var error = catchThrowableOfType(MugsunRequestException.class, () -> this.validator.validateAndResolve(raw));
			assertThat(error).isNotNull();
			assertThat(error.problems()).anyMatch(problem -> problem.field().equals(entry.get("field").asString())
					&& problem.reason().equals(entry.get("reason").asString()));
			return;
		}
		var resolved = this.validator.validateAndResolve(raw);
		var expected = entry.get("expected");
		var fields = this.json.valueToTree(resolved);
		for (String key : expected.propertyNames()) {
			if (!"restBaseUrl".equals(key)) {
				var source = resolved.needsApp() ? fields.path("appOptions") : fields;
				assertThat(source.path(key)).as(key).isEqualTo(expected.get(key));
			}
		}
		if (!resolved.needsApp()) {
			return;
		}
		var project = new VirtualProject(resolved.baseDir(), resolved.projectType().id());
		this.slicer.sliceInto(resolved, app, project, "", false);
		if (expected.has("appSlug")) {
			assertThat(this.json.readTree(project.readText("package.json")).path("name")).isEqualTo(expected.get("appSlug"));
			assertThat(resolved.artifactId()).isEqualTo(expected.get("appSlug").asString());
			assertThat(resolved.baseDir()).isEqualTo(resolved.artifactId());
		}
		if (expected.has("apiBaseUrl")) {
			String url = expected.get("apiBaseUrl").asString();
			String base = url.isEmpty() ? "https://origin.example.test" : url.replaceAll("/+$", "");
			assertThat(project.readText("config/env.ts")).contains("apiBaseUrl: '" + base + "'",
					"bootBaseUrl: '" + base + "'", "restBaseUrl: '" + expected.get("restBaseUrl").asString() + "'");
			assertThat(project.readText("config/compliance.ts")).contains("shareBaseUrl: '" + base + "/share'");
		}
	}
}
