package com.mugsun.start.web;

import java.util.List;

import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.request.ResolvedGenerateRequest;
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
	@DisplayName("Java 21 关键字检查覆盖显式 packageName、自动推导 packageName 与 bizPackage")
	void java21KeywordCheck() {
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
