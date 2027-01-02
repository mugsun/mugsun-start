package com.mugsun.start.web;

import java.util.List;
import java.util.regex.Pattern;

import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.generator.ProjectGeneratorService;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.request.ResolvedGenerateRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
class RequestValidationAndWarningsTests {

	@Autowired
	private WebApplicationContext wac;

	@Autowired
	private RequestIdFilter requestIdFilter;

	@Autowired
	private GenerateRequestValidator validator;

	@Autowired
	private JsonMapper jsonMapper;

	@Autowired
	private CatalogRepository catalogRepository;

	@Autowired
	private ProjectGeneratorService generator;

	private MockMvc mvc;

	@BeforeEach
	void setUp() {
		this.mvc = MockMvcBuilders.webAppContextSetup(this.wac)
			.addFilters(this.requestIdFilter)
			.build();
	}

	@Test
	@DisplayName("planned 形态 cloud 返回 400 UNSUPPORTED_OPTION (comingSoon)")
	void plannedProjectTypeReturnsComingSoon() throws Exception {
		MvcResult res = this.mvc.perform(post("/api/v1/preview")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"projectType\":\"cloud\"}"))
			.andExpect(status().isBadRequest())
			.andReturn();
		JsonNode body = this.jsonMapper.readTree(res.getResponse().getContentAsString());
		assertThat(body.path("code").asString()).isEqualTo("UNSUPPORTED_OPTION");
		assertThat(body.path("details").get(0).path("field").asString()).isEqualTo("projectType");
		assertThat(body.path("details").get(0).path("reason").asString()).isEqualTo("comingSoon");
	}

	@Test
	@DisplayName("projectType/type 与 database/db 别名冲突返回 ambiguous")
	void aliasAmbiguityRejected() throws Exception {
		MvcResult r1 = this.mvc.perform(get("/api/v1/preview")
				.param("projectType", "starter-service")
				.param("type", "backend"))
			.andExpect(status().isBadRequest())
			.andReturn();
		JsonNode b1 = this.jsonMapper.readTree(r1.getResponse().getContentAsString());
		assertThat(b1.path("code").asString()).isEqualTo("INVALID_PARAMETER");
		assertThat(b1.path("details").get(0).path("reason").asString()).isEqualTo("ambiguous");

		MvcResult r2 = this.mvc.perform(get("/api/v1/preview")
				.param("type", "starter-service")
				.param("database", "postgresql")
				.param("db", "mysql"))
			.andExpect(status().isBadRequest())
			.andReturn();
		JsonNode b2 = this.jsonMapper.readTree(r2.getResponse().getContentAsString());
		assertThat(b2.path("details").get(0).path("field").asString()).isEqualTo("database");
		assertThat(b2.path("details").get(0).path("reason").asString()).isEqualTo("ambiguous");
	}

	@Test
	void rejectsProhibitedPackageRootsWithoutChangingLegalSegments() throws Exception {
		for (String type : List.of("starter-service", "backend", "fullstack")) {
			for (String field : List.of("packageName", "bizPackage", "groupId")) {
				for (String root : List.of("java", "java.lang", "java.billing")) {
					boolean english = root.equals("java");
					var response = this.mvc.perform(post("/starter.zip").contentType(MediaType.APPLICATION_JSON)
							.header("Accept-Language", english ? "en" : "zh")
							.content("""
									{"projectType":"%s","artifactId":"billing","%s":"%s"}
									""".formatted(type, field, root)))
						.andExpect(status().isBadRequest()).andReturn().getResponse();
					var error = this.jsonMapper.readTree(response.getContentAsString());
					assertThat(error.path("code").asString()).isEqualTo("INVALID_PARAMETER");
					var detail = error.path("details").get(0);
					assertThat(detail.path("field").asString()).isEqualTo(field.equals("bizPackage") ? field : "packageName");
					assertThat(detail.path("reason").asString()).isEqualTo("prohibitedRootPackage");
					assertThat(detail.path("message").asString()).contains("java", english ? "root package" : "根包名");
				}
			}
			for (String pkg : List.of("com.java.billing", "com.example.billing", "javax.billing")) {
				var raw = new GenerateRequest();
				raw.setProjectType(type);
				raw.setPackageName(pkg);
				assertThat(this.validator.validateAndResolve(raw).effectiveBizPackage()).isEqualTo(pkg);
				raw.setBizPackage(pkg);
				assertThat(this.validator.validateAndResolve(raw).bizPackage()).isEqualTo(pkg);
			}
		}
	}

	@ParameterizedTest
	@CsvSource({ "spring,SpringApplication", "spring-boot,SpringBootApplication", "spring--boot,SpringBootApplication",
			"billing,BillingApplication", "in-t,InTApplication" })
	void generatedEntryPointAndTestNamesMatchEvenWhenSpringTypesShareTheName(String artifact, String name) {
		for (var starters : List.of(List.<String>of(), List.of("web", "test"))) {
			var raw = new GenerateRequest();
			raw.setProjectType("starter-service");
			raw.setArtifactId(artifact);
			raw.setStarters(starters);
			raw.setGroupId("com.acme");
			var resolved = this.validator.validateAndResolve(raw);
			var project = this.generator.generate(resolved);
			String path = resolved.packageName().replace('.', '/') + "/" + name;
			assertThat(project.readText("src/main/java/" + path + ".java"))
					.contains("public class " + name, "@org.springframework.boot.autoconfigure.SpringBootApplication",
							"org.springframework.boot.SpringApplication.run(" + name + ".class, args)")
					.doesNotContain("import ");
			String test = project.readText("src/test/java/" + path + "Tests.java");
			assertThat(test).contains("@SpringBootTest", "class " + name + "Tests");
			var imports = Pattern.compile("(?m)^import (?:static )?[\\w.]+\\.(\\w+);$").matcher(test)
					.results().map(match -> match.group(1)).toList();
			assertThat(imports).hasSize(starters.isEmpty() ? 7 : 9).doesNotHaveDuplicates()
					.doesNotContain(name, name + "Tests", "SpringApplication", "SpringBootApplication");
			String body = test.substring(test.indexOf("@SpringBootTest"));
			for (String symbol : imports) {
				assertThat(body).as("unused import %s", symbol).containsPattern("\\b" + symbol + "\\b");
			}
		}
	}

	@Test
	void rejectsDerivedKeywordForEveryJavaProject() throws Exception {
		for (String type : List.of("starter-service", "backend", "fullstack")) {
			for (String artifact : List.of("class", "int", "shop-api")) {
				String group = artifact.equals("shop-api") ? "com.class" : "com.acme";
				var response = this.mvc.perform(post("/starter.zip").contentType(MediaType.APPLICATION_JSON)
						.content("""
								{"projectType":"%s","groupId":"%s","artifactId":"%s"}
								""".formatted(type, group, artifact)))
					.andExpect(status().isBadRequest()).andReturn().getResponse();
				JsonNode error = this.jsonMapper.readTree(response.getContentAsString());
				assertThat(error.path("code").asString()).isEqualTo("INVALID_PARAMETER");
				JsonNode detail = error.path("details").get(0);
				assertThat(detail.path("field").asString()).isEqualTo("packageName");
				assertThat(detail.path("reason").asString()).isEqualTo("keyword");
			}
			var valid = new GenerateRequest();
			valid.setProjectType(type);
			valid.setGroupId("com.acme");
			valid.setArtifactId("in-t");
			assertThat(this.validator.validateAndResolve(valid).packageName()).isEqualTo("com.acme.in_t");
		}
	}

	@Test
	void respectsJavaPackageOverridesAndSkipsMobile() {
		GenerateRequest raw = new GenerateRequest();
		raw.setProjectType("backend");
		raw.setGroupId("com.acme");
		raw.setArtifactId("shop-admin");
		raw.setPackageName("  ");
		assertThat(this.validator.validateAndResolve(raw).effectiveBizPackage()).isEqualTo("com.acme.shop_admin");
		raw.setArtifactId("class");
		raw.setPackageName("com.acme.shop");
		assertThat(this.validator.validateAndResolve(raw).effectiveBizPackage()).isEqualTo("com.acme.shop");
		raw.setBizPackage("com.acme.orders");
		assertThat(this.validator.validateAndResolve(raw).effectiveBizPackage()).isEqualTo("com.acme.orders");
		raw.setProjectType("mobile-app");
		raw.setPackageName("com.acme.class");
		raw.setBizPackage(null);
		assertThat(this.validator.validateAndResolve(raw).artifactId()).isEqualTo("class");
	}

	@Test
	void blankVersionUsesCatalogDefaultInPomAndCommands() {
		String version = this.catalogRepository.get().defaults().version();
		GenerateRequest raw = new GenerateRequest();
		raw.setProjectType("starter-service");
		for (String blank : List.of("", "   ", "\u3000")) {
			raw.setVersion(blank);
			var resolved = this.validator.validateAndResolve(raw);
			assertThat(resolved.version()).isEqualTo(version);
			var project = this.generator.generate(resolved);
			assertThat(project.readText("pom.xml")).contains("<version>" + version + "</version>")
				.doesNotContain("<version></version>");
			assertThat(project.cliCommand()).doesNotContain("--version-str");
			assertThat(project.curlCommand()).doesNotContain("version=");
		}
	}

	@Test
	@DisplayName("Java 25 关键字检查覆盖显式 packageName、自动推导 packageName 与 bizPackage")
	void java25KeywordCheck() {
		// 显式关键字
		GenerateRequest r1 = new GenerateRequest();
		r1.setProjectType("starter-service");
		r1.setPackageName("com.acme.class.app");
		assertThatThrownBy(() -> this.validator.validateAndResolve(r1))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> {
				MugsunRequestException mre = (MugsunRequestException) ex;
				assertThat(mre.code()).isEqualTo(ErrorCode.INVALID_PARAMETER);
				assertThat(mre.problems().get(0).reason()).isEqualTo("keyword");
			});

		// 自动推导 class -> 拒绝
		GenerateRequest r2 = new GenerateRequest();
		r2.setProjectType("starter-service");
		r2.setGroupId("com.acme");
		r2.setArtifactId("class");
		assertThatThrownBy(() -> this.validator.validateAndResolve(r2))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> assertThat(((MugsunRequestException) ex).problems().get(0).reason()).isEqualTo("keyword"));

		// 自动推导 in-t -> com.acme.in_t -> 通过
		GenerateRequest r3 = new GenerateRequest();
		r3.setProjectType("starter-service");
		r3.setGroupId("com.acme");
		r3.setArtifactId("in-t");
		ResolvedGenerateRequest ok = this.validator.validateAndResolve(r3);
		assertThat(ok.packageName()).isEqualTo("com.acme.in_t");

		// bizPackage 含保留字面量 null -> 拒绝
		GenerateRequest r4 = new GenerateRequest();
		r4.setProjectType("backend");
		r4.setBizPackage("com.acme.null");
		assertThatThrownBy(() -> this.validator.validateAndResolve(r4))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> {
				MugsunRequestException mre = (MugsunRequestException) ex;
				assertThat(mre.problems().get(0).field()).isEqualTo("bizPackage");
				assertThat(mre.problems().get(0).reason()).isEqualTo("keyword");
			});
	}

	@Test
	@DisplayName("baseDir 目录穿越、未知模块/Starter、不适用选项与 appOptions 规则均严格拦截")
	void securityAndOptionRules() {
		// baseDir 穿越
		for (String badDir : List.of("../evil", "a/b", "a\\b", ".hidden", "foo..bar")) {
			GenerateRequest r = new GenerateRequest();
			r.setProjectType("starter-service");
			r.setBaseDir(badDir);
			assertThatThrownBy(() -> this.validator.validateAndResolve(r))
				.isInstanceOf(MugsunRequestException.class)
				.satisfies((ex) -> assertThat(((MugsunRequestException) ex).problems().get(0).reason())
					.isEqualTo("invalidPath"));
		}

		// modules 不适用于 starter-service
		GenerateRequest modNotApp = new GenerateRequest();
		modNotApp.setProjectType("starter-service");
		modNotApp.setModules(List.of("gis"));
		assertThatThrownBy(() -> this.validator.validateAndResolve(modNotApp))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> assertThat(((MugsunRequestException) ex).code()).isEqualTo(ErrorCode.OPTION_NOT_APPLICABLE));

		// 未知模块 -> UNKNOWN_MODULE
		GenerateRequest unknownMod = new GenerateRequest();
		unknownMod.setProjectType("backend");
		unknownMod.setModules(List.of("nope"));
		assertThatThrownBy(() -> this.validator.validateAndResolve(unknownMod))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> assertThat(((MugsunRequestException) ex).code()).isEqualTo(ErrorCode.UNKNOWN_MODULE));

		// 未知 starter -> UNKNOWN_STARTER
		GenerateRequest unknownStarter = new GenerateRequest();
		unknownStarter.setProjectType("starter-service");
		unknownStarter.setStarters(List.of("nonexistent"));
		assertThatThrownBy(() -> this.validator.validateAndResolve(unknownStarter))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> assertThat(((MugsunRequestException) ex).code()).isEqualTo(ErrorCode.UNKNOWN_STARTER));

		// harmonyBundleName 禁止 com.example.* 前缀
		GenerateRequest badHarmony = new GenerateRequest();
		badHarmony.setProjectType("mobile-app");
		GenerateRequest.AppOptions app = new GenerateRequest.AppOptions();
		app.setHarmonyBundleName("com.example.shop");
		badHarmony.setAppOptions(app);
		assertThatThrownBy(() -> this.validator.validateAndResolve(badHarmony))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> {
				MugsunRequestException mre = (MugsunRequestException) ex;
				assertThat(mre.problems().get(0).field()).isEqualTo("appOptions.harmonyBundleName");
				assertThat(mre.problems().get(0).reason()).isEqualTo("forbiddenPrefix");
			});

		// apiBaseUrl 禁止内嵌凭据
		GenerateRequest badUrl = new GenerateRequest();
		badUrl.setProjectType("mobile-app");
		GenerateRequest.AppOptions app2 = new GenerateRequest.AppOptions();
		app2.setApiBaseUrl("https://admin:secret@api.acme.com");
		badUrl.setAppOptions(app2);
		assertThatThrownBy(() -> this.validator.validateAndResolve(badUrl))
			.isInstanceOf(MugsunRequestException.class)
			.satisfies((ex) -> assertThat(((MugsunRequestException) ex).problems().get(0).field())
				.isEqualTo("appOptions.apiBaseUrl"));
	}

	@Test
	@DisplayName("GIS 和 AI 仅对选中且降级的模块发出一条双语告警")
	void extensionWarningsMatchSelectedModules() {
		for (String type : List.of("backend", "fullstack")) {
			for (String db : List.of("postgresql", "mysql", "dameng", "opengauss", "kingbase", "oracle", "sqlserver")) {
				for (var modules : List.of(List.<String>of(), List.of("gis"), List.of("ai"), List.of("gis", "ai"))) {
					GenerateRequest request = new GenerateRequest();
					request.setProjectType(type);
					request.setDatabase(db);
					request.setModules(modules);
					var warnings = this.validator.validateAndResolve(request).warnings().stream()
							.filter(w -> "DIALECT_EXTENSION_FALLBACK".equals(w.code())).toList();
					boolean fallback = !"postgresql".equals(db) && !modules.isEmpty();
					assertThat(warnings).as("%s %s %s", type, db, modules).hasSize(fallback ? 1 : 0);
					if (fallback) {
						var message = warnings.getFirst().message();
						for (String locale : List.of("zh", "en")) {
							String text = message.get(locale);
							assertThat(text.contains("GIS")).isEqualTo(modules.contains("gis"));
							assertThat(text.contains("PostGIS MVT")).isEqualTo(modules.contains("gis"));
							assertThat(text.contains("AI")).isEqualTo(modules.contains("ai"));
							assertThat(text.contains("pgvector")).isEqualTo(modules.contains("ai"));
						}
					}
				}
			}
		}
	}

	@Test
	@DisplayName("非阻塞警告准确覆盖全部 6 条规则")
	void allSixWarningsTriggeredAccurately() {
		// 1-3: opengauss + [gis, track, ai] -> TRACK_UNSUPPORTED_DATABASE + FLYWAY_MANUAL_INIT_REQUIRED + DIALECT_EXTENSION_FALLBACK
		GenerateRequest platformReq = new GenerateRequest();
		platformReq.setProjectType("backend");
		platformReq.setDatabase("opengauss");
		platformReq.setModules(List.of("gis", "track", "ai"));
		ResolvedGenerateRequest r1 = this.validator.validateAndResolve(platformReq);
		assertThat(r1.warnings()).extracting((w) -> w.code()).containsExactlyInAnyOrder(
				"TRACK_UNSUPPORTED_DATABASE",
				"FLYWAY_MANUAL_INIT_REQUIRED",
				"DIALECT_EXTENSION_FALLBACK");

		// 4-6: starter-service + [mybatis, cache, cloud] -> STARTER_DATABASE_TEST_H2 + STARTER_REDIS_DEV_FALLBACK + STARTER_CLOUD_OFFLINE_TEST
		GenerateRequest starterReq = new GenerateRequest();
		starterReq.setProjectType("starter-service");
		starterReq.setStarters(List.of("web", "mybatis", "cache", "cloud"));
		ResolvedGenerateRequest r2 = this.validator.validateAndResolve(starterReq);
		assertThat(r2.warnings()).extracting((w) -> w.code()).containsExactlyInAnyOrder(
				"STARTER_DATABASE_TEST_H2",
				"STARTER_REDIS_DEV_FALLBACK",
				"STARTER_CLOUD_OFFLINE_TEST");
	}

}
