package com.mugsun.start.web;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermission;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;

import com.mugsun.start.TemplateFixtures;
import com.mugsun.start.generator.BootPlatformSlicer;
import com.mugsun.start.generator.ProjectGeneratorService;
import com.mugsun.start.model.VirtualFile;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.zip.StaticBundleService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
class InfraServicesAndComposeTests {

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
		writeFile(boot.resolve("docker-compose.yml"), "services:\n  stale:\n    image: old\n");
		writeFile(boot.resolve("docker/full/init.Dockerfile"), "FROM alpine\n");
		writeFile(boot.resolve("docker/postgres/00-init-db.sh"), "#!/bin/sh\n");
		writeFile(boot.resolve("deploy/observability/docker-compose.observability.yml"), """
				name: mugsun-boot-observability

				services:
				  grafana:
				    image: grafana/grafana:11.5.2
				    environment:
				      GF_SECURITY_ADMIN_PASSWORD: ${MUGSUN_GRAFANA_PASSWORD:?请设置 MUGSUN_GRAFANA_PASSWORD}
				    ports:
				      - "127.0.0.1:${MUGSUN_GRAFANA_PORT:-3000}:3000"
				""");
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

		registry.add("mugsun.start.sources.mode", () -> "local-dir");
		registry.add("mugsun.start.sources.boot.local-dir", boot::toString);
		registry.add("mugsun.start.sources.pc.local-dir", pc::toString);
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
	private ProjectGeneratorService generatorService;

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
	@DisplayName("infraServices 校验：拒绝未知服务、不适用形态、缺前置 Starter、关闭 dockerCompose 时的组合")
	void infraServicesValidationRules() throws Exception {
		// 1. 未知服务 -> 400 UNKNOWN_INFRA_SERVICE
		MvcResult unknown = this.mvc.perform(post("/api/v1/preview")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"projectType\":\"fullstack\",\"infraServices\":[\"kafka\"]}"))
			.andExpect(status().isBadRequest())
			.andReturn();
		JsonNode unkJson = this.jsonMapper.readTree(unknown.getResponse().getContentAsString());
		assertThat(unkJson.path("code").asString()).isEqualTo("UNKNOWN_INFRA_SERVICE");
		assertThat(unkJson.path("details").get(0).path("field").asString()).isEqualTo("infraServices");
		assertThat(unkJson.path("details").get(0).path("reason").asString()).isEqualTo("unknown");

		// 2. mobile-app 不支持 infraServices -> 400 OPTION_NOT_APPLICABLE
		assertOptionNotApplicable("{\"projectType\":\"mobile-app\",\"infraServices\":[\"minio\"]}");

		// 3. starter-service 不支持 minio -> 400 OPTION_NOT_APPLICABLE
		assertOptionNotApplicable("{\"projectType\":\"starter-service\",\"infraServices\":[\"minio\"]}");

		// 4. fullstack 不支持 nacos -> 400 OPTION_NOT_APPLICABLE
		assertOptionNotApplicable("{\"projectType\":\"fullstack\",\"infraServices\":[\"nacos\"]}");

		// 5. starter-service 未勾选 cloud Starter 时选 nacos -> 400 OPTION_NOT_APPLICABLE
		assertOptionNotApplicable("{\"projectType\":\"starter-service\",\"starters\":[\"web\"],\"infraServices\":[\"nacos\"]}");

		// 6. 关闭 dockerCompose 时选 infraServices -> 400 OPTION_NOT_APPLICABLE
		assertOptionNotApplicable("{\"projectType\":\"fullstack\",\"infraServices\":[\"minio\"],\"deliveryOptions\":{\"dockerCompose\":false}}");
	}

	@Test
	@DisplayName("fullstack 启用全部 4 项本地容器：生成有效 Compose/两段式 dialect/PG 初始化脚本/init-env.sh，并清理残留 backend compose")
	void fullstackAllInfraServicesAndGeneratorBugFixes(@TempDir Path workDir) throws Exception {
		String body = """
				{
					"projectType": "fullstack",
					"groupId": "com.acme",
					"artifactId": "acme-ops",
					"database": "postgresql",
					"modules": ["track"],
					"infraServices": ["mailpit", "minio", "observability", "powerjob"]
				}
				""";

		// 1. POST /api/v1/preview 校验 summary、keyFiles、warnings、cliCommand
		MvcResult previewRes = this.mvc.perform(post("/api/v1/preview")
				.contentType(MediaType.APPLICATION_JSON)
				.content(body))
			.andExpect(status().isOk())
			.andReturn();
		JsonNode preview = this.jsonMapper.readTree(previewRes.getResponse().getContentAsString());
		// 保持 catalog 确定性顺序
		assertThat(preview.path("summary").path("infraServices").toString())
			.isEqualTo("[\"minio\",\"powerjob\",\"observability\",\"mailpit\"]");
		assertThat(preview.path("cliCommand").asString()).contains("--infra minio,powerjob,observability,mailpit");
		assertThat(preview.path("curlCommand").asString()).contains("infraServices=minio%2Cpowerjob%2Cobservability%2Cmailpit");
		assertThat(preview.path("keyFiles").toString()).contains(".env.example").contains("docker-compose.yml");

		List<String> warningCodes = new java.util.ArrayList<>();
		preview.path("warnings").forEach((w) -> warningCodes.add(w.path("code").asString()));
		assertThat(warningCodes).contains("POWERJOB_APP_INIT_REQUIRED", "MINIO_ADMIN_ENABLE_REQUIRED",
				"OBSERVABILITY_MEMORY_NOTICE");

		// 2. prepare -> GET downloadUrl 与 POST /starter.zip 100% 字节一致
		MvcResult prepRes = this.mvc.perform(post("/api/v1/generate/prepare")
				.contentType(MediaType.APPLICATION_JSON)
				.content(body))
			.andExpect(status().isOk())
			.andReturn();
		String downloadUrl = this.jsonMapper.readTree(prepRes.getResponse().getContentAsString())
			.path("downloadUrl").asString();
		assertThat(downloadUrl).contains("infraServices=minio%2Cpowerjob%2Cobservability%2Cmailpit");

		byte[] getZip = this.mvc.perform(get(URI.create(downloadUrl)))
			.andExpect(status().isOk())
			.andReturn().getResponse().getContentAsByteArray();
		byte[] postZip = this.mvc.perform(post("/starter.zip")
				.contentType(MediaType.APPLICATION_JSON)
				.content(body))
			.andExpect(status().isOk())
			.andReturn().getResponse().getContentAsByteArray();
		assertThat(sha256(getZip)).isEqualTo(sha256(postZip));

		// 3. 检查生成虚拟工程的全部文件与权限
		GenerateRequest raw = this.jsonMapper.readValue(body, GenerateRequest.class);
		ResolvedGenerateRequest resolved = this.validator.validateAndResolve(raw);
		VirtualProject project = this.generatorService.generate(resolved);

		// Bug 2 修复：多仓模式绝不残留 backend/docker-compose.yml、backend/docker/full/*、backend/docker/postgres/*
		assertThat(project.contains("backend/docker-compose.yml")).isFalse();
		assertThat(project.contains("backend/docker/full/init.Dockerfile")).isFalse();
		assertThat(project.contains("backend/docker/postgres/00-init-db.sh")).isFalse();
		assertThat(StaticBundleService.isBundleDeadFile("boot", "docker/full/init.Dockerfile")).isTrue();
		assertThat(StaticBundleService.isBundleDeadFile("boot", "docker/postgres/00-init-db.sh")).isTrue();

		// Bug 1a 修复：根 docker/postgres/init-db.sql + 00-init-db.sh (0755) 使用安全 psql -v + format(%L)
		assertThat(project.contains("docker/postgres/init-db.sql")).isTrue();
		assertThat(project.contains("docker/postgres/00-init-db.sh")).isTrue();
		assertThat(project.get("docker/postgres/00-init-db.sh").executable()).isTrue();
		assertThat(project.readText("docker/postgres/init-db.sql"))
			.contains("format('CREATE USER mugsun WITH PASSWORD %L', :'db_pass')")
			.contains("CREATE DATABASE mugsun OWNER mugsun")
			.contains("CREATE DATABASE mugsun_track OWNER mugsun");
		assertThat(project.readText("docker/postgres/00-init-db.sh"))
			.contains("-v db_pass=\"$MUGSUN_DB_PASSWORD\"")
			.doesNotContain("sed ");

		// Observability compose 剥离顶层 name: 以兼容 include:
		String obsCompose = project.readText("backend/deploy/observability/docker-compose.observability.yml");
		assertThat(obsCompose).doesNotContain("name: mugsun-boot-observability");

		// 根 docker-compose.yml 含 include + postgres mounts + redis env + minio/minio-init + powerjob + mailpit
		String compose = project.readText("docker-compose.yml");
		assertThat(compose)
			.contains("include:")
			.contains("path: backend/deploy/observability/docker-compose.observability.yml")
			.contains("./docker/postgres/init-db.sql:/initdb/init-db.sql:ro")
			.contains("./docker/postgres/00-init-db.sh:/docker-entrypoint-initdb.d/00-init-db.sh:ro")
			.contains("pg_isready -U postgres -d mugsun")
			.contains("MUGSUN_REDIS_PASSWORD: ${MUGSUN_REDIS_PASSWORD:?")
			.contains("rustfs/rustfs:1.1.0")
			.contains("--aws-sigv4")
			.contains("-K -")
			.doesNotContain("--user")
			.contains("powerjob/powerjob-server:5.1.0")
			.contains("${MUGSUN_POWERJOB_AKKA_PORT:-10086}:10086")
			.contains("${MUGSUN_POWERJOB_HTTP_PORT:-10010}:10010")
			.contains("axllent/mailpit:v1.24")
			.contains("MP_SMTP_AUTH_ACCEPT_ANY: \"1\"")
			.contains("minio-data:")
			.contains("powerjob-data:");

		// 两段式 mugsun-dialect.yml：Doc 1 (!test) + Doc 2 (!test & !prod) 零 prod 泄漏
		String dialectYml = project.readText("backend/mugsun-boot-server/src/main/resources/mugsun-dialect.yml");
		assertThat(dialectYml)
			.contains("on-profile: \"!test\"")
			.contains("\n---\n")
			.contains("on-profile: \"!test & !prod\"")
			.contains("allow-hosts:")
			.contains("- 127.0.0.1")
			.contains("- rustfs")
			.contains("app-name: ${POWERJOB_APP_NAME:acme-ops}")
			.contains("allow-lazy-connect-server: ${POWERJOB_LAZY_CONNECT:true}")
			.contains("format: ${MUGSUN_LOG_FORMAT:json}")
			.contains("enabled: ${MUGSUN_OTLP_ENABLED:true}")
			.contains("host: ${SMTP_HOST:127.0.0.1}")
			.contains("password: ${SMTP_PASSWORD:mailpit-dev}")
			.doesNotContain("dromara:")
			.doesNotContain("x-file-storage:");
		assertThat(dialectYml.lines().filter((l) -> !l.trim().startsWith("#")).toList())
			.noneMatch((l) -> l.contains("default-platform:"));

		// 4. 真实执行 scripts/init-env.sh 验证幂等性、0600 权限与非空随机口令，并验证 docker compose config
		assertThat(project.get("scripts/init-env.sh").executable()).isTrue();
		assertThat(project.readText("scripts/init-env.sh"))
			.contains("od -An -tx1")
			.doesNotContain("tr -dc 'a-f0-9'");
		materializeProject(project, workDir);
		runBash(workDir, "bash", "-n", "scripts/init-env.sh");
		runBash(workDir, "bash", "-n", "docker/postgres/00-init-db.sh");
		runBash(workDir, "bash", "scripts/init-env.sh");

		Path envFile = workDir.resolve(".env");
		assertThat(Files.isRegularFile(envFile)).isTrue();
		assertThat(Files.isDirectory(workDir.resolve("backend/logs"))).isTrue();
		Set<PosixFilePermission> perms = Files.getPosixFilePermissions(envFile);
		assertThat(perms).containsExactlyInAnyOrder(PosixFilePermission.OWNER_READ, PosixFilePermission.OWNER_WRITE);

		Map<String, String> env1 = parseEnv(envFile);
		for (String secretKey : List.of("MUGSUN_DB_PASSWORD", "MUGSUN_POSTGRES_SUPER_PASSWORD",
				"MUGSUN_REDIS_PASSWORD", "REDIS_PASSWORD", "MUGSUN_MINIO_ROOT_PASSWORD", "MUGSUN_GRAFANA_PASSWORD",
				"POWERJOB_OPENAPI_PASSWORD")) {
			assertThat(env1.get(secretKey)).as(secretKey).hasSizeGreaterThanOrEqualTo(24);
		}
		assertThat(env1.get("REDIS_PASSWORD")).isEqualTo(env1.get("MUGSUN_REDIS_PASSWORD"));
		assertThat(env1.get("REDIS_DB")).isEqualTo("3");
		assertThat(env1.get("POWERJOB_APP_NAME")).isEqualTo("acme-ops");

		// 二次执行 scripts/init-env.sh：完全幂等，保留已有口令
		runBash(workDir, "bash", "scripts/init-env.sh");
		assertThat(parseEnv(envFile)).isEqualTo(env1);

		// 已有自定义 MUGSUN_REDIS_PASSWORD 且 REDIS_PASSWORD 留空时，精确镜像同一口令
		String customEnv = Files.readString(envFile, StandardCharsets.UTF_8)
			.replace("MUGSUN_REDIS_PASSWORD=" + env1.get("MUGSUN_REDIS_PASSWORD"),
					"MUGSUN_REDIS_PASSWORD=custom-redis-secret-01")
			.replace("REDIS_PASSWORD=" + env1.get("REDIS_PASSWORD"), "REDIS_PASSWORD=");
		Files.writeString(envFile, customEnv, StandardCharsets.UTF_8);
		runBash(workDir, "bash", "scripts/init-env.sh");
		Map<String, String> mirrored = parseEnv(envFile);
		assertThat(mirrored.get("MUGSUN_REDIS_PASSWORD")).isEqualTo("custom-redis-secret-01");
		assertThat(mirrored.get("REDIS_PASSWORD")).isEqualTo("custom-redis-secret-01");

		// Windows CRLF 换行符（\r\n）的 .env.example 仍能准确填充全部空白密钥且不残留 \r
		String crlfExample = Files.readString(workDir.resolve(".env.example"), StandardCharsets.UTF_8)
			.replace("\r\n", "\n")
			.replace("\n", "\r\n");
		Files.writeString(workDir.resolve(".env.example"), crlfExample, StandardCharsets.UTF_8);
		Files.delete(envFile);
		runBash(workDir, "bash", "scripts/init-env.sh");
		String rawCrlfOut = Files.readString(envFile, StandardCharsets.UTF_8);
		assertThat(rawCrlfOut).doesNotContain("\r");
		Map<String, String> crlfEnv = parseEnv(envFile);
		assertThat(crlfEnv.get("MUGSUN_DB_PASSWORD")).hasSizeGreaterThanOrEqualTo(24);
		assertThat(crlfEnv.get("MUGSUN_REDIS_PASSWORD")).hasSizeGreaterThanOrEqualTo(24);
		assertThat(crlfEnv.get("REDIS_PASSWORD")).isEqualTo(crlfEnv.get("MUGSUN_REDIS_PASSWORD"));

		// 若本机安装了 docker compose，直接实跑 docker compose config 验证生成 YAML（含 include）100% 合法
		if (isDockerComposeAvailable()) {
			String configOut = runBash(workDir, "docker", "compose", "config");
			assertThat(configOut).contains("postgres:").contains("redis:").contains("minio:")
				.contains("powerjob-server:").contains("mailpit:").contains("grafana:");
		}
	}

	@Test
	@DisplayName("默认不选 infraServices 时 mugsun-dialect.yml 保持单段 !test 且不输出本地容器配置，MySQL+track 附带 01-init-track.sh")
	void defaultWithoutInfraServicesAndMysqlTrackInitScript(@TempDir Path workDir) throws Exception {
		GenerateRequest req = new GenerateRequest();
		req.setProjectType("backend");
		req.setArtifactId("mysql-track-app");
		req.setDatabase("mysql");
		req.setModules(List.of("track"));

		VirtualProject project = this.generatorService.generate(this.validator.validateAndResolve(req));

		String dialectYml = project.readText("mugsun-boot-server/src/main/resources/mugsun-dialect.yml");
		assertThat(dialectYml).contains("on-profile: \"!test\"").doesNotContain("!test & !prod").doesNotContain("\n---\n");

		assertThat(project.contains("docker/mysql/01-init-track.sh")).isTrue();
		assertThat(project.get("docker/mysql/01-init-track.sh").executable()).isTrue();
		assertThat(project.readText("docker/mysql/01-init-track.sh"))
			.contains("MYSQL_PWD=\"${MYSQL_ROOT_PASSWORD}\" mysql -u root")
			.contains("Invalid MYSQL_USER")
			.doesNotContain("-p\"${MYSQL_ROOT_PASSWORD}\"");
		assertThat(project.readText("docker-compose.yml"))
			.contains("./docker/mysql/01-init-track.sh:/docker-entrypoint-initdb.d/01-init-track.sh:ro")
			.doesNotContain("minio:")
			.doesNotContain("powerjob-server:");
		assertThat(project.keyFiles()).doesNotContain(".env.example");

		materializeProject(project, workDir);
		runBash(workDir, "bash", "-n", "docker/mysql/01-init-track.sh");
		runBash(workDir, "bash", "scripts/init-env.sh");
		assertThat(Files.isDirectory(workDir.resolve("logs"))).isTrue();
		Map<String, String> backendEnv = parseEnv(workDir.resolve(".env"));
		assertThat(backendEnv.get("REDIS_PASSWORD"))
			.isNotBlank()
			.isEqualTo(backendEnv.get("MUGSUN_REDIS_PASSWORD"));
		assertThat(backendEnv.get("REDIS_DB")).isEqualTo("3");
		if (isDockerComposeAvailable()) {
			String configOut = runBash(workDir, "docker", "compose", "config");
			assertThat(configOut).contains("mysql:").contains("redis:");
		}
	}

	@Test
	@DisplayName("starter-service：lock/mq 触发 Redis、修复 DB_NAME:- 与 DB_ROOT_PASSWORD、cloud+nacos 生成 Nacos 3 与 32 字节 Base64 密钥")
	void starterServiceLockMqRedisAndCloudNacos(@TempDir Path workDir) throws Exception {
		// 1. 选 lock（不选 cache）+ mysql + cloud + nacos
		GenerateRequest req = new GenerateRequest();
		req.setProjectType("starter-service");
		req.setGroupId("com.acme");
		req.setArtifactId("order-cloud");
		req.setDatabase("mysql");
		req.setStarters(List.of("web", "mybatis", "lock", "cloud"));
		req.setInfraServices(List.of("nacos"));

		VirtualProject project = this.generatorService.generate(this.validator.validateAndResolve(req));

		assertThat(project.readText("src/main/resources/application.yml"))
			.contains("redis:")
			.contains("nacos:");
		assertThat(project.readText("docker-compose.yml"))
			.contains("MYSQL_DATABASE: ${DB_NAME:-mugsun}")
			.contains("MYSQL_USER: ${DB_USERNAME:-mugsun}")
			.contains("redis:7-alpine")
			.contains("REDIS_PASSWORD: ${REDIS_PASSWORD:?")
			.contains("nacos/nacos-server:v3.0.3")
			.contains("127.0.0.1:${NACOS_CONSOLE_PORT:-8849}:8080")
			.contains("nacos-data:");
		assertThat(project.readText(".env.example"))
			.contains("DB_ROOT_PASSWORD=")
			.contains("REDIS_PASSWORD=")
			.contains("NACOS_AUTH_TOKEN=")
			.contains("NACOS_AUTH_IDENTITY_KEY=")
			.contains("NACOS_AUTH_IDENTITY_VALUE=");
		assertThat(project.keyFiles()).contains(".env.example", "docker-compose.yml");
		assertThat(project.nextSteps().get("zh")).contains("./scripts/init-env.sh && docker compose up -d");

		// 实跑 scripts/init-env.sh 验证 NACOS_AUTH_TOKEN 为严格 32 字节 Base64、MUGSUN_API_KEY 为 32 位 hex
		materializeProject(project, workDir);
		runBash(workDir, "bash", "scripts/init-env.sh");
		Map<String, String> env = parseEnv(workDir.resolve(".env"));
		byte[] decodedNacosToken = Base64.getDecoder().decode(env.get("NACOS_AUTH_TOKEN"));
		assertThat(decodedNacosToken).hasSize(32);
		assertThat(env.get("MUGSUN_API_KEY")).matches("^[0-9a-f]{32}$");
		assertThat(env.get("DB_ROOT_PASSWORD")).hasSizeGreaterThanOrEqualTo(24);
		assertThat(env.get("REDIS_PASSWORD")).hasSizeGreaterThanOrEqualTo(24);
		assertThat(env).doesNotContainKey("MUGSUN_REDIS_PASSWORD");

		if (isDockerComposeAvailable()) {
			String configOut = runBash(workDir, "docker", "compose", "config");
			assertThat(configOut).contains("mysql:").contains("redis:").contains("nacos:");
		}

		// 2. 单独选 mq（不选 cache/lock）也触发 Redis
		GenerateRequest mqReq = new GenerateRequest();
		mqReq.setProjectType("starter-service");
		mqReq.setArtifactId("mq-worker");
		mqReq.setStarters(List.of("mq"));
		VirtualProject mqProject = this.generatorService.generate(this.validator.validateAndResolve(mqReq));
		assertThat(mqProject.readText("src/main/resources/application.yml")).contains("redis:");
		assertThat(mqProject.readText("docker-compose.yml")).contains("redis:7-alpine");

		// 3. 无本地容器需求且 dockerfile=false 时不输出失效的 build: . compose
		GenerateRequest noDockerReq = new GenerateRequest();
		noDockerReq.setProjectType("starter-service");
		noDockerReq.setArtifactId("pure-web");
		noDockerReq.setStarters(List.of("web"));
		GenerateRequest.DeliveryOptions deliv = new GenerateRequest.DeliveryOptions();
		deliv.setDockerCompose(true);
		deliv.setDockerfile(false);
		noDockerReq.setDeliveryOptions(deliv);
		VirtualProject pureWeb = this.generatorService.generate(this.validator.validateAndResolve(noDockerReq));
		assertThat(pureWeb.contains("Dockerfile")).isFalse();
		assertThat(pureWeb.contains("docker-compose.yml")).isFalse();
		assertThat(pureWeb.contains(".env.example")).isFalse();
		assertThat(pureWeb.contains("scripts/init-env.sh")).isFalse();

		// 4. 外部方言（如 dameng）与 dockerCompose=false 的 README 如实描述基础设施
		GenerateRequest dmReq = new GenerateRequest();
		dmReq.setProjectType("fullstack");
		dmReq.setArtifactId("dm-suite");
		dmReq.setDatabase("dameng");
		VirtualProject dmProj = this.generatorService.generate(this.validator.validateAndResolve(dmReq));
		assertThat(dmProj.readText("README.md"))
			.contains("仅包含 Redis")
			.contains("达梦 DM8")
			.doesNotContain("默认基础设施（DB + Redis）")
			.doesNotContain("仅包含默认数据库（PG/MySQL）与 Redis");

		GenerateRequest noComposeReq = new GenerateRequest();
		noComposeReq.setProjectType("backend");
		noComposeReq.setArtifactId("no-compose-api");
		noComposeReq.setDatabase("postgresql");
		GenerateRequest.DeliveryOptions noCompDeliv = new GenerateRequest.DeliveryOptions();
		noCompDeliv.setDockerCompose(false);
		noComposeReq.setDeliveryOptions(noCompDeliv);
		VirtualProject noCompProj = this.generatorService.generate(this.validator.validateAndResolve(noComposeReq));
		assertThat(noCompProj.readText("README.md"))
			.contains("未生成 Docker Compose")
			.doesNotContain("默认基础设施（DB + Redis）");
	}

	private void assertOptionNotApplicable(String json) throws Exception {
		MvcResult res = this.mvc.perform(post("/api/v1/preview")
				.contentType(MediaType.APPLICATION_JSON)
				.content(json))
			.andExpect(status().isBadRequest())
			.andReturn();
		JsonNode err = this.jsonMapper.readTree(res.getResponse().getContentAsString());
		assertThat(err.path("code").asString()).as(json).isEqualTo("OPTION_NOT_APPLICABLE");
		assertThat(err.path("details").get(0).path("field").asString()).isEqualTo("infraServices");
		assertThat(err.path("details").get(0).path("reason").asString()).isEqualTo("notApplicable");
	}

	private static void materializeProject(VirtualProject project, Path targetDir) throws IOException {
		for (VirtualFile vf : project.files()) {
			Path p = targetDir.resolve(vf.path());
			Files.createDirectories(p.getParent());
			Files.write(p, vf.readBytes());
			if (vf.executable()) {
				p.toFile().setExecutable(true);
			}
		}
	}

	private static Map<String, String> parseEnv(Path envFile) throws IOException {
		Map<String, String> map = new LinkedHashMap<>();
		for (String line : Files.readAllLines(envFile, StandardCharsets.UTF_8)) {
			String trimmed = line.trim();
			if (trimmed.isEmpty() || trimmed.startsWith("#")) {
				continue;
			}
			int eq = trimmed.indexOf('=');
			if (eq > 0) {
				map.put(trimmed.substring(0, eq), trimmed.substring(eq + 1));
			}
		}
		return map;
	}

	private static boolean isDockerComposeAvailable() {
		try {
			Process p = new ProcessBuilder("docker", "compose", "version").redirectErrorStream(true).start();
			return p.waitFor(5, TimeUnit.SECONDS) && p.exitValue() == 0;
		}
		catch (Exception ex) {
			return false;
		}
	}

	private static String runBash(Path cwd, String... command) throws Exception {
		Process p = new ProcessBuilder(command)
			.directory(cwd.toFile())
			.redirectErrorStream(true)
			.start();
		String out = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
		assertThat(p.waitFor(20, TimeUnit.SECONDS)).as("timeout: " + String.join(" ", command)).isTrue();
		assertThat(p.exitValue()).as(String.join(" ", command) + "\n" + out).isZero();
		return out;
	}

	private static void writeFile(Path path, String content) throws IOException {
		Files.createDirectories(path.getParent());
		Files.writeString(path, content, StandardCharsets.UTF_8);
	}

	private static String sha256(byte[] data) throws Exception {
		return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
	}

}
