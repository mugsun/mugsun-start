package com.mugsun.start.generator;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import com.mugsun.start.catalog.CatalogModels.Catalog;
import com.mugsun.start.catalog.CatalogModels.DatabaseSpec;
import com.mugsun.start.catalog.CatalogModels.DriverDependencySpec;
import com.mugsun.start.catalog.CatalogModels.PlatformInfo;
import com.mugsun.start.catalog.CatalogModels.StarterSpec;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.ResolvedGenerateRequest;
import org.springframework.stereotype.Component;

/**
 * 独立业务服务生成器（{@code projectType = "starter-service"}）：
 * 基于 Maven Central {@code com.mugsun:mugsun-bom:1.1.0} + Spring Boot 4.1.4，
 * 100% 内存确定性渲染，零外部源码依赖，生成产物离线 {@code mvn test} 直接全绿。
 */
@Component
public class StarterAppGenerator {

	private final CatalogRepository catalogRepository;

	private final MavenWrapperResources wrapperResources;

	public StarterAppGenerator(CatalogRepository catalogRepository, MavenWrapperResources wrapperResources) {
		this.catalogRepository = catalogRepository;
		this.wrapperResources = wrapperResources;
	}

	public void generate(ResolvedGenerateRequest req, VirtualProject project) {
		Catalog catalog = this.catalogRepository.get();
		PlatformInfo platform = catalog.platform();
		DatabaseSpec db = req.database();

		boolean hasWebStarter = req.hasStarter("web");
		boolean needsWebMvc = hasWebStarter || req.starters().stream()
			.map(catalog::starter)
			.anyMatch((s) -> s != null && s.requiresWeb());
		boolean hasMybatis = req.hasStarter("mybatis");
		boolean hasTestStarter = req.hasStarter("test");
		boolean needsTestH2 = hasMybatis || hasTestStarter;
		boolean hasCache = req.hasStarter("cache");
		boolean needsRedis = hasCache || req.hasStarter("lock") || req.hasStarter("mq");
		boolean hasCloud = req.hasStarter("cloud");
		boolean hasNacos = req.hasInfraService("nacos");

		String pkgPath = req.packageName().replace('.', '/');
		String appPrefix = toPascalCase(req.artifactId());
		String appClass = appPrefix + "Application";

		// 1. pom.xml
		project.putText("pom.xml", buildPomXml(req, catalog, platform, db, hasWebStarter, needsWebMvc, hasMybatis,
				needsTestH2));
		project.addKeyFile("pom.xml");

		// 2. Maven Wrapper（mvnw 保持 0755 可执行）
		project.putBytes("mvnw", this.wrapperResources.mvnw(), true);
		project.putBytes("mvnw.cmd", this.wrapperResources.mvnwCmd(), false);
		project.putBytes(".mvn/wrapper/maven-wrapper.properties", this.wrapperResources.properties(), false);

		// 3. .gitignore
		project.putText(".gitignore", buildGitignore());

		// 4. Java 源码
		String appJavaPath = "src/main/java/" + pkgPath + "/" + appClass + ".java";
		project.putText(appJavaPath, buildApplicationJava(req.packageName(), appClass));
		project.addKeyFile(appJavaPath);

		String dtoPath = "src/main/java/" + pkgPath + "/dto/GreetingResponse.java";
		project.putText(dtoPath, buildGreetingResponseJava(req.packageName()));

		String servicePath = "src/main/java/" + pkgPath + "/service/GreetingService.java";
		project.putText(servicePath, buildGreetingServiceJava(req.packageName(), req.artifactId()));

		if (needsWebMvc) {
			String controllerPath = "src/main/java/" + pkgPath + "/controller/GreetingController.java";
			project.putText(controllerPath, buildGreetingControllerJava(req.packageName(), hasWebStarter));
			project.addKeyFile(controllerPath);
		}

		// 5. 配置文件与可选 SQL 起步脚本
		project.putText("src/main/resources/application.yml",
				buildApplicationYml(req, db, needsWebMvc, hasMybatis, needsRedis, hasCloud));
		project.addKeyFile("src/main/resources/application.yml");

		if (hasMybatis && db != null) {
			project.putText("src/main/resources/db/migration/V1__init.sql", buildInitSql(req.artifactId(), db));
		}

		// 6. 测试配置与 @SpringBootTest 冒烟测试
		project.putText("src/test/resources/application-test.yml", buildTestApplicationYml(req, catalog));
		project.addKeyFile("src/test/resources/application-test.yml");

		String testPath = "src/test/java/" + pkgPath + "/" + appClass + "Tests.java";
		project.putText(testPath, buildApplicationTestsJava(req.packageName(), appClass, hasWebStarter));
		project.addKeyFile(testPath);

		// 7. 交付选项（docker-compose / Dockerfile / GitHub CI）
		boolean hasComposeTargets = hasLocalInfraContainers(req, db) || req.deliveryOptions().dockerfile();
		if (req.deliveryOptions().dockerCompose() && hasComposeTargets) {
			project.putText("docker-compose.yml", buildDockerCompose(req, db, hasMybatis, needsRedis, hasNacos));
			project.putText(".env.example", buildEnvExample(req, db, hasMybatis, needsRedis, hasNacos));
			project.putText("scripts/init-env.sh", BootPlatformSlicer.buildInitEnvScript(), true);
			project.addKeyFile("docker-compose.yml");
			if (!req.infraServices().isEmpty()) {
				project.addKeyFile(".env.example");
			}
		}
		if (req.deliveryOptions().dockerfile()) {
			project.putText("Dockerfile", buildDockerfile(req.artifactId()));
			project.putText(".dockerignore", "target/\n.git/\n*.log\n");
		}
		if (req.deliveryOptions().githubCi()) {
			project.putText(".github/workflows/ci.yml", buildCiYml());
		}

		// 8. README.md
		project.putText("README.md", buildReadme(req, catalog, db, hasMybatis, needsRedis, hasCloud, hasNacos));
		project.addKeyFile("README.md");
	}

	/** 判断 starter-service 的 docker-compose.yml 是否包含真实本地基础设施容器（数据库 / Redis / Nacos） */
	public static boolean hasLocalInfraContainers(ResolvedGenerateRequest req, DatabaseSpec db) {
		boolean hasDbContainer = req.hasStarter("mybatis") && db != null
				&& ("postgresql".equals(db.id()) || "mysql".equals(db.id()));
		boolean needsRedis = req.hasStarter("cache") || req.hasStarter("lock") || req.hasStarter("mq");
		return hasDbContainer || needsRedis || req.hasInfraService("nacos");
	}

	private String buildPomXml(ResolvedGenerateRequest req, Catalog catalog, PlatformInfo platform, DatabaseSpec db,
			boolean hasWebStarter, boolean needsWebMvc, boolean hasMybatis, boolean needsTestH2) {
		StringBuilder deps = new StringBuilder();

		if (req.starters().isEmpty()) {
			appendDep(deps, "com.mugsun", "mugsun-core-tool", null, null);
		}
		boolean hasCompileStarter = false;
		for (String starterId : req.starters()) {
			StarterSpec spec = catalog.starter(starterId);
			if (spec != null) {
				boolean compile = spec.scope() == null || "compile".equals(spec.scope());
				hasCompileStarter |= compile;
				appendDep(deps, spec.groupId(), spec.artifactId(), null, compile ? null : spec.scope());
			}
		}
		if (needsWebMvc && !hasWebStarter) {
			appendDep(deps, "org.springframework.boot", "spring-boot-starter-webmvc", null, null);
		}
		else if (!hasCompileStarter) {
			appendDep(deps, "org.springframework.boot", "spring-boot-starter", null, null);
		}

		if (hasMybatis && db != null) {
			if (db.flywayEnabled()) {
				appendDep(deps, "org.springframework.boot", "spring-boot-starter-flyway", null, null);
			}
			for (DriverDependencySpec drv : db.driverDependencies()) {
				if ("flyway".equals(drv.purpose()) && !db.flywayEnabled()) {
					continue;
				}
				appendDep(deps, drv.groupId(), drv.artifactId(), drv.version(),
						"compile".equals(drv.scope()) ? null : drv.scope());
			}
		}

		appendDep(deps, "org.springframework.boot", "spring-boot-starter-test", null, "test");
		if (needsTestH2) {
			appendDep(deps, "com.h2database", "h2", null, "test");
		}

		return """
				<?xml version="1.0" encoding="UTF-8"?>
				<project xmlns="http://maven.apache.org/POM/4.0.0"
					xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
					xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
					<modelVersion>4.0.0</modelVersion>

					<parent>
						<groupId>org.springframework.boot</groupId>
						<artifactId>spring-boot-starter-parent</artifactId>
						<version>%s</version>
						<relativePath/>
					</parent>

					<groupId>%s</groupId>
					<artifactId>%s</artifactId>
					<version>%s</version>
					<name>%s</name>
					<description>%s</description>

					<properties>
						<java.version>%s</java.version>
						<mugsun.version>%s</mugsun.version>
					</properties>

					<dependencyManagement>
						<dependencies>
							<dependency>
								<groupId>com.mugsun</groupId>
								<artifactId>mugsun-bom</artifactId>
								<version>${mugsun.version}</version>
								<type>pom</type>
								<scope>import</scope>
							</dependency>
						</dependencies>
					</dependencyManagement>

					<dependencies>
				%s\t</dependencies>

					<build>
						<plugins>
							<plugin>
								<groupId>org.springframework.boot</groupId>
								<artifactId>spring-boot-maven-plugin</artifactId>
							</plugin>
							<!-- Jackson 3 全量守卫：禁止直接或传递引入 Jackson 2 自动装配桥接包 -->
							<plugin>
								<groupId>org.apache.maven.plugins</groupId>
								<artifactId>maven-enforcer-plugin</artifactId>
								<executions>
									<execution>
										<id>ban-jackson2-autoconfigure</id>
										<goals>
											<goal>enforce</goal>
										</goals>
										<configuration>
											<rules>
												<bannedDependencies>
													<searchTransitive>true</searchTransitive>
													<excludes>
														<exclude>org.springframework.boot:spring-boot-jackson2</exclude>
														<exclude>org.springframework.boot:spring-boot-starter-jackson2</exclude>
													</excludes>
													<message>JACKSON3-ONLY: 禁止引入 spring-boot-jackson2 / spring-boot-starter-jackson2。</message>
												</bannedDependencies>
											</rules>
											<fail>true</fail>
										</configuration>
									</execution>
								</executions>
							</plugin>
						</plugins>
					</build>
				</project>
				""".formatted(
				xmlEscape(platform.springBootVersion()),
				xmlEscape(req.groupId()),
				xmlEscape(req.artifactId()),
				xmlEscape(req.version()),
				xmlEscape(req.name()),
				xmlEscape(req.description()),
				xmlEscape(platform.javaVersion()),
				xmlEscape(platform.mugsunCoreVersion()),
				deps.toString());
	}

	private static void appendDep(StringBuilder sb, String groupId, String artifactId, String version, String scope) {
		sb.append("\t\t<dependency>\n");
		sb.append("\t\t\t<groupId>").append(xmlEscape(groupId)).append("</groupId>\n");
		sb.append("\t\t\t<artifactId>").append(xmlEscape(artifactId)).append("</artifactId>\n");
		if (version != null && !version.isBlank()) {
			sb.append("\t\t\t<version>").append(xmlEscape(version)).append("</version>\n");
		}
		if (scope != null && !scope.isBlank()) {
			sb.append("\t\t\t<scope>").append(xmlEscape(scope)).append("</scope>\n");
		}
		sb.append("\t\t</dependency>\n");
	}

	private static String buildApplicationJava(String packageName, String appClass) {
		return """
				package %s;

				import org.springframework.boot.SpringApplication;
				import org.springframework.boot.autoconfigure.SpringBootApplication;

				@SpringBootApplication
				public class %s {

					public static void main(String[] args) {
						SpringApplication.run(%s.class, args);
					}

				}
				""".formatted(packageName, appClass, appClass);
	}

	private static String buildGreetingResponseJava(String packageName) {
		return """
				package %s.dto;

				import java.time.Instant;

				public record GreetingResponse(String service, String message, Instant timestamp) {
				}
				""".formatted(packageName);
	}

	private static String buildGreetingServiceJava(String packageName, String artifactId) {
		return """
				package %s.service;

				import java.time.Instant;

				import %s.dto.GreetingResponse;
				import org.springframework.stereotype.Service;

				@Service
				public class GreetingService {

					public GreetingResponse greet(String target) {
						String who = (target == null || target.isBlank()) ? "Mugsun" : target.trim();
						return new GreetingResponse("%s", "Hello, " + who + "!", Instant.now());
					}

				}
				""".formatted(packageName, packageName, escapeJava(artifactId));
	}

	private static String buildGreetingControllerJava(String packageName, boolean hasWebStarter) {
		if (hasWebStarter) {
			return """
					package %s.controller;

					import com.mugsun.core.tool.api.R;
					import %s.dto.GreetingResponse;
					import %s.service.GreetingService;
					import org.springframework.web.bind.annotation.GetMapping;
					import org.springframework.web.bind.annotation.RequestMapping;
					import org.springframework.web.bind.annotation.RequestParam;
					import org.springframework.web.bind.annotation.RestController;

					@RestController
					@RequestMapping("/api")
					public class GreetingController {

						private final GreetingService greetingService;

						public GreetingController(GreetingService greetingService) {
							this.greetingService = greetingService;
						}

						@GetMapping("/hello")
						public R<GreetingResponse> hello(@RequestParam(defaultValue = "Mugsun") String name) {
							return R.data(this.greetingService.greet(name));
						}

					}
					""".formatted(packageName, packageName, packageName);
		}
		return """
				package %s.controller;

				import %s.dto.GreetingResponse;
				import %s.service.GreetingService;
				import org.springframework.web.bind.annotation.GetMapping;
				import org.springframework.web.bind.annotation.RequestMapping;
				import org.springframework.web.bind.annotation.RequestParam;
				import org.springframework.web.bind.annotation.RestController;

				@RestController
				@RequestMapping("/api")
				public class GreetingController {

					private final GreetingService greetingService;

					public GreetingController(GreetingService greetingService) {
						this.greetingService = greetingService;
					}

					@GetMapping("/hello")
					public GreetingResponse hello(@RequestParam(defaultValue = "Mugsun") String name) {
						return this.greetingService.greet(name);
					}

				}
				""".formatted(packageName, packageName, packageName);
	}

	private static String buildApplicationYml(ResolvedGenerateRequest req, DatabaseSpec db, boolean needsWebMvc,
			boolean hasMybatis, boolean hasCache, boolean hasCloud) {
		StringBuilder sb = new StringBuilder();
		if (needsWebMvc) {
			sb.append("""
					server:
					  port: ${SERVER_PORT:8080}
					  shutdown: graceful

					""");
		}
		sb.append("spring:\n");
		sb.append("  application:\n");
		sb.append("    name: ").append(req.artifactId()).append('\n');
		sb.append("  threads:\n");
		sb.append("    virtual:\n");
		sb.append("      enabled: true\n");

		if (hasMybatis && db != null) {
			String jdbcExpr = resolveJdbcUrlPlaceholder(db, req.artifactId().replace('-', '_'));
			sb.append("  datasource:\n");
			sb.append("    url: ${DB_URL:").append(jdbcExpr).append("}\n");
			sb.append("    username: ${DB_USERNAME:mugsun}\n");
			sb.append("    password: ${DB_PASSWORD:}\n");
			sb.append("  flyway:\n");
			sb.append("    enabled: ").append(db.flywayEnabled()).append('\n');
			sb.append("    locations: classpath:db/migration\n");
			sb.append("    baseline-on-migrate: true\n");
		}

		if (hasCache) {
			sb.append("  data:\n");
			sb.append("    redis:\n");
			sb.append("      host: ${REDIS_HOST:localhost}\n");
			sb.append("      port: ${REDIS_PORT:6379}\n");
			sb.append("      password: ${REDIS_PASSWORD:}\n");
		}

		if (hasCloud) {
			sb.append("  cloud:\n");
			sb.append("    nacos:\n");
			sb.append("      discovery:\n");
			sb.append("        server-addr: ${NACOS_SERVER_ADDR:127.0.0.1:8848}\n");
		}

		if (req.hasStarter("web")) {
			sb.append("""

					mugsun:
					  crypto:
					    # 生产环境请通过环境变量 MUGSUN_API_KEY 注入 32 位十六进制 SM4 密钥
					    api-key: ${MUGSUN_API_KEY:}
					""");
		}
		return sb.toString();
	}

	private static String buildTestApplicationYml(ResolvedGenerateRequest req, Catalog catalog) {
		Map<String, String> flat = new LinkedHashMap<>();
		for (String starterId : req.starters()) {
			StarterSpec spec = catalog.starter(starterId);
			if (spec != null && spec.testProperties() != null) {
				flat.putAll(spec.testProperties());
			}
		}
		// 统一保证测试期不依赖外部 DB/Flyway
		if (req.hasStarter("mybatis") || req.hasStarter("test")) {
			flat.putIfAbsent("spring.flyway.enabled", "false");
		}
		if (flat.isEmpty()) {
			return "# 测试环境默认配置\nspring:\n  main:\n    banner-mode: off\n";
		}
		Map<String, Object> nested = nestProperties(flat);
		StringBuilder sb = new StringBuilder("# 离线测试配置（自动按所选 Starter 聚合生成，确保 mvn test 零外部依赖绿灯）\n");
		renderYaml(sb, nested, 0);
		return sb.toString();
	}

	@SuppressWarnings("unchecked")
	private static Map<String, Object> nestProperties(Map<String, String> flat) {
		Map<String, Object> root = new LinkedHashMap<>();
		for (Map.Entry<String, String> e : flat.entrySet()) {
			String[] parts = e.getKey().split("\\.");
			Map<String, Object> cur = root;
			for (int i = 0; i < parts.length - 1; i++) {
				cur = (Map<String, Object>) cur.computeIfAbsent(parts[i], (k) -> new LinkedHashMap<String, Object>());
			}
			cur.put(parts[parts.length - 1], e.getValue());
		}
		return root;
	}

	@SuppressWarnings("unchecked")
	private static void renderYaml(StringBuilder sb, Map<String, Object> map, int indent) {
		String pad = "  ".repeat(indent);
		for (Map.Entry<String, Object> e : map.entrySet()) {
			sb.append(pad).append(e.getKey()).append(':');
			Object val = e.getValue();
			if (val instanceof Map<?, ?> sub) {
				sb.append('\n');
				renderYaml(sb, (Map<String, Object>) sub, indent + 1);
			}
			else {
				String s = String.valueOf(val);
				if ("true".equals(s) || "false".equals(s)) {
					sb.append(' ').append(s).append('\n');
				}
				else {
					sb.append(" \"").append(s.replace("\\", "\\\\").replace("\"", "\\\"")).append("\"\n");
				}
			}
		}
	}

	private static String buildApplicationTestsJava(String packageName, String appClass, boolean hasWebStarter) {
		if (hasWebStarter) {
			return """
					package %s;

					import com.mugsun.core.tool.api.R;
					import %s.dto.GreetingResponse;
					import %s.service.GreetingService;
					import org.junit.jupiter.api.Test;
					import org.springframework.beans.factory.annotation.Autowired;
					import org.springframework.boot.test.context.SpringBootTest;
					import org.springframework.test.context.ActiveProfiles;
					import tools.jackson.databind.json.JsonMapper;

					import static org.assertj.core.api.Assertions.assertThat;

					@SpringBootTest
					@ActiveProfiles("test")
					class %sTests {

						@Autowired
						private GreetingService greetingService;

						@Autowired
						private JsonMapper jsonMapper;

						@Test
						void contextLoadsAndSerializesWithJackson3() {
							GreetingResponse response = this.greetingService.greet("Spring Boot 4");
							assertThat(response.message()).contains("Spring Boot 4");
							String json = this.jsonMapper.writeValueAsString(R.data(response));
							assertThat(json).contains("\\"success\\":true").contains("Spring Boot 4");
						}

					}
					""".formatted(packageName, packageName, packageName, appClass);
		}
		return """
				package %s;

				import %s.dto.GreetingResponse;
				import %s.service.GreetingService;
				import org.junit.jupiter.api.Test;
				import org.springframework.beans.factory.annotation.Autowired;
				import org.springframework.boot.test.context.SpringBootTest;
				import org.springframework.test.context.ActiveProfiles;

				import static org.assertj.core.api.Assertions.assertThat;

				@SpringBootTest
				@ActiveProfiles("test")
				class %sTests {

					@Autowired
					private GreetingService greetingService;

					@Test
					void contextLoads() {
						GreetingResponse response = this.greetingService.greet("Mugsun");
						assertThat(response.message()).contains("Mugsun");
					}

				}
				""".formatted(packageName, packageName, packageName, appClass);
	}

	private static String buildInitSql(String artifactId, DatabaseSpec db) {
		return """
				-- %s 初始表结构占位脚本（方言：%s）
				-- 请按实际业务需求在此新增建表语句。
				""".formatted(artifactId, db.id());
	}

	private static String buildDockerCompose(ResolvedGenerateRequest req, DatabaseSpec db, boolean hasMybatis,
			boolean needsRedis, boolean hasNacos) {
		StringBuilder sb = new StringBuilder();
		sb.append("# ").append(req.name())
			.append(" 本地开发依赖编排（端口仅绑定 127.0.0.1；首次启动请先执行 ./scripts/init-env.sh）\n");
		sb.append("services:\n");
		boolean anyService = false;
		if (hasMybatis && db != null && "postgresql".equals(db.id())) {
			anyService = true;
			sb.append("""
					  postgres:
					    image: postgres:16-alpine
					    environment:
					      POSTGRES_DB: ${DB_NAME:-mugsun}
					      POSTGRES_USER: ${DB_USERNAME:-mugsun}
					      POSTGRES_PASSWORD: ${DB_PASSWORD:?请设置 DB_PASSWORD}
					    ports:
					      - "127.0.0.1:${DB_PORT:-5432}:5432"
					    volumes:
					      - pg-data:/var/lib/postgresql/data
					    healthcheck:
					      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER:-mugsun}"]
					      interval: 5s
					      timeout: 5s
					      retries: 10
					""");
		}
		else if (hasMybatis && db != null && "mysql".equals(db.id())) {
			anyService = true;
			sb.append("""
					  mysql:
					    image: mysql:8.4
					    environment:
					      MYSQL_DATABASE: ${DB_NAME:-mugsun}
					      MYSQL_USER: ${DB_USERNAME:-mugsun}
					      MYSQL_PASSWORD: ${DB_PASSWORD:?请设置 DB_PASSWORD}
					      MYSQL_ROOT_PASSWORD: ${DB_ROOT_PASSWORD:?请设置 DB_ROOT_PASSWORD}
					    ports:
					      - "127.0.0.1:${DB_PORT:-3306}:3306"
					    volumes:
					      - mysql-data:/var/lib/mysql
					    healthcheck:
					      test: ["CMD", "mysqladmin", "ping", "-h", "localhost"]
					      interval: 5s
					      timeout: 5s
					      retries: 15
					""");
		}
		if (needsRedis) {
			anyService = true;
			sb.append("""
					  redis:
					    image: redis:7-alpine
					    command: ["redis-server", "--requirepass", "${REDIS_PASSWORD:?请设置 REDIS_PASSWORD}"]
					    environment:
					      REDIS_PASSWORD: ${REDIS_PASSWORD:?请设置 REDIS_PASSWORD}
					    ports:
					      - "127.0.0.1:${REDIS_PORT:-6379}:6379"
					    healthcheck:
					      test: ["CMD-SHELL", "REDISCLI_AUTH=\\"$$REDIS_PASSWORD\\" redis-cli ping | grep -q PONG"]
					      interval: 5s
					      timeout: 3s
					      retries: 10
					""");
		}
		if (hasNacos) {
			anyService = true;
			sb.append("""
					  nacos:
					    image: ${MUGSUN_NACOS_IMAGE:-nacos/nacos-server:v3.0.3}
					    environment:
					      MODE: standalone
					      NACOS_AUTH_TOKEN: ${NACOS_AUTH_TOKEN:?请先执行 ./scripts/init-env.sh 生成 32 字节 Base64 密钥}
					      NACOS_AUTH_IDENTITY_KEY: ${NACOS_AUTH_IDENTITY_KEY:?请设置 NACOS_AUTH_IDENTITY_KEY}
					      NACOS_AUTH_IDENTITY_VALUE: ${NACOS_AUTH_IDENTITY_VALUE:?请设置 NACOS_AUTH_IDENTITY_VALUE}
					      JVM_XMS: 256m
					      JVM_XMX: 512m
					      JVM_XMN: 128m
					    ports:
					      - "127.0.0.1:${NACOS_PORT:-8848}:8848"
					      - "127.0.0.1:${NACOS_GRPC_PORT:-9848}:9848"
					      - "127.0.0.1:${NACOS_CONSOLE_PORT:-8849}:8080"
					    volumes:
					      - nacos-data:/home/nacos/data
					    healthcheck:
					      test: ["CMD-SHELL", "curl -fsS -m 3 -o /dev/null http://127.0.0.1:8848/nacos/v3/admin/core/state/readiness"]
					      interval: 5s
					      timeout: 5s
					      start_period: 40s
					      retries: 20
					""");
		}
		if (!anyService) {
			sb.append("""
					  app:
					    build: .
					    ports:
					      - "127.0.0.1:${SERVER_PORT:-8080}:8080"
					    environment:
					      MUGSUN_API_KEY: ${MUGSUN_API_KEY:-}
					""");
		}
		List<String> volumes = new ArrayList<>();
		if (hasMybatis && db != null && "postgresql".equals(db.id())) {
			volumes.add("pg-data");
		}
		else if (hasMybatis && db != null && "mysql".equals(db.id())) {
			volumes.add("mysql-data");
		}
		if (hasNacos) {
			volumes.add("nacos-data");
		}
		if (!volumes.isEmpty()) {
			sb.append("\nvolumes:\n");
			for (String v : volumes) {
				sb.append("  ").append(v).append(":\n");
			}
		}
		return sb.toString();
	}

	private static String buildEnvExample(ResolvedGenerateRequest req, DatabaseSpec db, boolean hasMybatis,
			boolean needsRedis, boolean hasNacos) {
		StringBuilder sb = new StringBuilder("# 首次启动可执行 ./scripts/init-env.sh 自动生成 .env 与本机随机口令（切勿提交真实密钥）\n");
		sb.append("SERVER_PORT=8080\n");
		if (req.hasStarter("web")) {
			sb.append("MUGSUN_API_KEY=\n");
		}
		if (hasMybatis && db != null) {
			sb.append("DB_HOST=localhost\n");
			sb.append("DB_PORT=").append(db.defaultPort()).append('\n');
			sb.append("DB_NAME=").append(req.artifactId().replace('-', '_')).append('\n');
			sb.append("DB_USERNAME=mugsun\n");
			sb.append("DB_PASSWORD=\n");
			if ("mysql".equals(db.id())) {
				sb.append("DB_ROOT_PASSWORD=\n");
			}
		}
		if (needsRedis) {
			sb.append("REDIS_HOST=localhost\n");
			sb.append("REDIS_PORT=6379\n");
			sb.append("REDIS_PASSWORD=\n");
		}
		if (hasNacos) {
			sb.append("\n# Nacos 3 注册与配置中心（API :8848 / gRPC :9848 / 控制台 :8849）\n");
			sb.append("NACOS_SERVER_ADDR=127.0.0.1:8848\n");
			sb.append("NACOS_AUTH_TOKEN=\n");
			sb.append("NACOS_AUTH_IDENTITY_KEY=\n");
			sb.append("NACOS_AUTH_IDENTITY_VALUE=\n");
		}
		return sb.toString();
	}

	private static String buildDockerfile(String artifactId) {
		return """
				FROM eclipse-temurin:21-jdk-alpine AS build
				WORKDIR /workspace
				COPY .mvn .mvn
				COPY mvnw pom.xml ./
				RUN chmod +x mvnw && ./mvnw -B dependency:go-offline
				COPY src src
				RUN ./mvnw -B package -DskipTests

				FROM eclipse-temurin:21-jre-alpine
				WORKDIR /app
				RUN addgroup -S app && adduser -S app -G app
				COPY --from=build /workspace/target/*.jar app.jar
				USER app
				EXPOSE 8080
				ENTRYPOINT ["java", "-jar", "/app/app.jar"]
				""";
	}

	private static String buildCiYml() {
		return """
				name: CI

				on:
				  push:
				    branches: [ main ]
				  pull_request:

				jobs:
				  verify:
				    runs-on: ubuntu-latest
				    steps:
				      - uses: actions/checkout@v4
				      - uses: actions/setup-java@v4
				        with:
				          distribution: temurin
				          java-version: '21'
				          cache: maven
				      - name: Build and Test
				        run: chmod +x mvnw && ./mvnw -B verify
				""";
	}

	private static String buildGitignore() {
		return """
				target/
				.idea/
				*.iml
				.vscode/
				.env
				.env.local
				logs/
				*.log
				.DS_Store
				""";
	}

	private static String buildReadme(ResolvedGenerateRequest req, Catalog catalog, DatabaseSpec db,
			boolean hasMybatis, boolean needsRedis, boolean hasCloud, boolean hasNacos) {
		StringBuilder sb = new StringBuilder();
		sb.append("# ").append(req.name()).append("\n\n");
		sb.append(req.description()).append("\n\n");
		sb.append("## 工程信息\n\n");
		sb.append("- **坐标**：`").append(req.groupId()).append(':').append(req.artifactId()).append(':')
			.append(req.version()).append("`\n");
		sb.append("- **基础包名**：`").append(req.packageName()).append("`\n");
		sb.append("- **技术栈**：JDK ").append(catalog.platform().javaVersion())
			.append(" + Spring Boot ").append(catalog.platform().springBootVersion())
			.append(" + `com.mugsun:mugsun-bom:").append(catalog.platform().mugsunCoreVersion())
			.append("` + Jackson 3 (`tools.jackson.*`)\n");
		if (!req.starters().isEmpty()) {
			sb.append("- **已选 Starters**：")
				.append(String.join(", ", req.starters().stream().map((s) -> "`mugsun-starter-" + s + "`").toList()))
				.append('\n');
		}
		if (hasMybatis && db != null) {
			sb.append("- **目标数据库方言**：").append(db.name().zh()).append('\n');
		}
		if (hasNacos) {
			sb.append("- **本地容器服务**：Nacos 3（API `127.0.0.1:8848` / 控制台 `http://127.0.0.1:8849`）\n");
		}
		sb.append("\n## 快速开始\n\n```bash\n");
		boolean hasComposeInfra = req.deliveryOptions().dockerCompose() && hasLocalInfraContainers(req, db);
		if (hasComposeInfra) {
			sb.append("./scripts/init-env.sh && docker compose up -d\n");
		}
		sb.append("./mvnw -B test\n");
		if (hasComposeInfra) {
			sb.append("set -a && source .env && set +a && ./mvnw spring-boot:run\n```\n");
		}
		else {
			sb.append("./mvnw spring-boot:run\n```\n");
		}
		if (!req.warnings().isEmpty()) {
			sb.append("\n## 配置提示\n\n");
			for (var w : req.warnings()) {
				sb.append("- **").append(w.code()).append("**：").append(w.message().get("zh")).append('\n');
			}
		}
		if (needsRedis || hasCloud) {
			sb.append("\n> 生产部署前请按 `application.yml` 注入对应外部基础设施环境变量。\n");
		}
		return sb.toString();
	}

	static String resolveJdbcUrlPlaceholder(DatabaseSpec db, String dbName) {
		return db.defaultJdbcUrl()
			.replace("{host}", "${DB_HOST:localhost}")
			.replace("{port}", "${DB_PORT:" + db.defaultPort() + "}")
			.replace("{dbName}", "${DB_NAME:" + dbName + "}")
			.replace("{dbSchema}", "${DB_SCHEMA:" + dbName.toUpperCase(Locale.ROOT) + "}");
	}

	static String toPascalCase(String slug) {
		List<String> words = new ArrayList<>();
		for (String part : slug.split("[^A-Za-z0-9]+")) {
			if (!part.isEmpty()) {
				words.add(Character.toUpperCase(part.charAt(0)) + part.substring(1).toLowerCase(Locale.ROOT));
			}
		}
		String joined = String.join("", words);
		if (joined.isEmpty() || Character.isDigit(joined.charAt(0))) {
			return "App" + joined;
		}
		return joined;
	}

	static String xmlEscape(String s) {
		if (s == null) {
			return "";
		}
		return s.replace("&", "&amp;")
			.replace("<", "&lt;")
			.replace(">", "&gt;")
			.replace("\"", "&quot;")
			.replace("'", "&apos;");
	}

	private static String escapeJava(String s) {
		return s.replace("\\", "\\\\").replace("\"", "\\\"");
	}

}
