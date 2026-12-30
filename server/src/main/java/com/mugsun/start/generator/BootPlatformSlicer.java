package com.mugsun.start.generator;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.mugsun.start.catalog.CatalogModels.Catalog;
import com.mugsun.start.catalog.CatalogModels.DatabaseSpec;
import com.mugsun.start.catalog.CatalogModels.DriverDependencySpec;
import com.mugsun.start.catalog.CatalogModels.InfraServiceSpec;
import com.mugsun.start.catalog.CatalogModels.ModuleSpec;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceEntry;
import com.mugsun.start.web.MugsunRequestException;
import org.springframework.stereotype.Component;

/**
 * {@code mugsun-boot} 平台裁剪与参数化生成器（支撑 {@code backend} 与 {@code fullstack} 后端）：
 * <ul>
 * <li>按 {@code catalog.json} 精确裁剪未选可选模块目录、耦合测试文件与 Surefire execution；</li>
 * <li>重写根 {@code pom.xml} 与 {@code mugsun-boot-server/pom.xml}，彻底摆脱原 profile 单选限制；</li>
 * <li>新增 {@code <artifactId>-biz} 独立业务扩展模块，通过 {@code AutoConfiguration.imports} 自动装配；</li>
 * <li>按 7 大数据库方言生成 {@code mugsun-dialect.yml}（{@code on-profile: "!test"}）、{@code scripts/init-db.sh} 等；</li>
 * <li>严守不改 {@code com.mugsun.boot} 底层包名、不删 {@code db/migration*} 基线与增量迁移脚本的架构防线。</li>
 * </ul>
 */
@Component
public class BootPlatformSlicer {

	private static final Pattern MODULES_BLOCK = Pattern.compile("<modules>[\\s\\S]*?</modules>");

	private static final Pattern COMPOSE_TOP_LEVEL_NAME = Pattern.compile("(?m)^name:\\s*[^\\r\\n]*\\r?\\n?");

	private static final Set<String> UPSTREAM_META_FILES = Set.of(
			"AGENTS.md",
			"CLAUDE.md",
			"CHANGELOG.md",
			"README_EN.md",
			"CONTRIBUTING.md",
			".gitleaks.toml");

	/**
	 * 判断 {@code boot} 仓库内某相对路径是否属于第一档通用死文件（任何模块/方言/形态组合下均被剔除的上游研发垃圾）。
	 * <p>保留全部可选模块（{@code gis}/{@code track}/{@code ai}）、所有方言迁移、单测守卫文件与
	 * {@code docs/demo/readonly-endpoints.md}（三模块全选时保留）。
	 */
	public static boolean isBundleDeadFile(String rel) {
		if (rel == null || rel.isEmpty()) {
			return true;
		}
		if (rel.startsWith("scripts/") && !"scripts/check-banned-dependencies.sh".equals(rel)
				&& !"scripts/pg-enable-log-partitions.sql".equals(rel)) {
			return true;
		}
		if (rel.startsWith("docs/")
				&& !"docs/demo/sql/demo-accounts.sql".equals(rel)
				&& !"docs/demo/readonly-endpoints.md".equals(rel)) {
			return true;
		}
		if (rel.startsWith("deploy/demo/") || rel.startsWith(".github/")
				|| rel.startsWith("docker/full/") || rel.startsWith("docker/postgres/")) {
			return true;
		}
		return "docker-compose.demo.yml".equals(rel)
				|| "docker-compose.full.yml".equals(rel)
				|| UPSTREAM_META_FILES.contains(rel);
	}

	private static boolean startsWithAny(String path, List<String> prefixes) {
		for (String prefix : prefixes) {
			if (path.startsWith(prefix)) {
				return true;
			}
		}
		return false;
	}

	private final CatalogRepository catalogRepository;

	public BootPlatformSlicer(CatalogRepository catalogRepository) {
		this.catalogRepository = catalogRepository;
	}

	public void sliceInto(ResolvedGenerateRequest req, SourceArchive bootArchive, VirtualProject project,
			String prefix, boolean standaloneRoot) {
		Catalog catalog = this.catalogRepository.get();
		DatabaseSpec db = req.database();
		String bizArtifactId = req.artifactId() + "-biz";
		String bizPackage = req.effectiveBizPackage();

		// 1. 预计算未选模块目录前缀，装入上游文件时一步跳过通用死文件与未选模块，避免无效建树与删树
		List<String> excludedModuleDirs = new ArrayList<>();
		Set<String> removedExecutions = new LinkedHashSet<>();
		for (ModuleSpec mod : catalog.modules().values()) {
			if (!req.hasModule(mod.id())) {
				String dir = mod.bootModuleDir();
				excludedModuleDirs.add(dir.endsWith("/") ? dir : dir + "/");
				removedExecutions.addAll(mod.serverSurefireExecutionsRemove());
			}
		}

		for (SourceEntry entry : bootArchive.listEntries()) {
			String rel = entry.path();
			if (isBundleDeadFile(rel) || startsWithAny(rel, excludedModuleDirs)) {
				continue;
			}
			project.putSourceRef(prefix + rel, entry);
		}

		// 2. 按 catalog.json 裁剪 mugsun-boot-server 内强耦合测试文件
		for (ModuleSpec mod : catalog.modules().values()) {
			if (!req.hasModule(mod.id())) {
				for (String glob : mod.serverTestGlobs()) {
					project.removeByGlob(prefix + "mugsun-boot-server/", glob);
				}
			}
		}

		// 2.1 条件文档瘦身（三模块全选时保留 docs/demo/readonly-endpoints.md，否则剔除）
		if (!(req.hasModule("gis") && req.hasModule("track") && req.hasModule("ai"))) {
			project.remove(prefix + "docs/demo/readonly-endpoints.md");
		}

		// 3. 改写根 pom.xml（精确 <modules>：core + 所选模块 + <artifactId>-biz + server）
		List<String> modules = new ArrayList<>();
		modules.add("mugsun-boot-core");
		for (String id : req.modules()) {
			modules.add(catalog.module(id).bootModuleDir());
		}
		modules.add(bizArtifactId);
		modules.add("mugsun-boot-server");
		BootExportGuards.adapt(project, prefix, modules, req, standaloneRoot);

		String rootPomPath = prefix + "pom.xml";
		String rootPom = project.readText(rootPomPath);
		if (rootPom != null) {
			project.putText(rootPomPath, rewriteRootPom(rootPom, modules));
			project.addKeyFile(rootPomPath);
		}

		// 4. 新增 <artifactId>-biz 独立业务扩展模块（自定义 groupId / artifactId / bizPackage）
		addBizModule(project, prefix, catalog, req, bizArtifactId, bizPackage);

		// 5. 重写 mugsun-boot-server/pom.xml 为精确显式依赖（含 biz + 所选模块 + 所选方言驱动）
		String serverPomPath = prefix + "mugsun-boot-server/pom.xml";
		project.putText(serverPomPath,
				buildServerPom(catalog, req, db, bizArtifactId, removedExecutions));
		project.addKeyFile(serverPomPath);
		configureDockerfile(project, prefix, modules, req.deliveryOptions().dockerfile());

		// 6. 方言适配段（mugsun-dialect.yml + application.yml 引入 + application-local.yml.example）
		String dialectYmlPath = prefix + "mugsun-boot-server/src/main/resources/mugsun-dialect.yml";
		project.putText(dialectYmlPath, buildDialectYml(req, db));
		project.addKeyFile(dialectYmlPath);

		String coreAppYmlPath = prefix + "mugsun-boot-core/src/main/resources/application.yml";
		String coreAppYml = project.readText(coreAppYmlPath);
		if (coreAppYml != null) {
			project.putText(coreAppYmlPath, injectDialectImport(coreAppYml));
		}

		String localExamplePath = prefix + "config/application-local.yml.example";
		project.putText(localExamplePath, buildLocalExampleYml(req, db));

		// 7. openGauss / KingbaseES 手工建库初始化脚本（0755 可执行）
		if (db != null && db.initScriptRequired()) {
			String initScriptPath = prefix + "scripts/init-db.sh";
			project.putText(initScriptPath, buildInitDbScript(db), true);
			project.addKeyFile(initScriptPath);
		}

		// 7.5 若启用可观测套件，剥离上游 compose 顶层 name: 以便根 docker-compose.yml include 干净合并
		if (req.deliveryOptions().dockerCompose() && req.hasInfraService("observability")) {
			String obsComposePath = prefix + "deploy/observability/docker-compose.observability.yml";
			String obsCompose = project.readText(obsComposePath);
			if (obsCompose != null) {
				project.putText(obsComposePath, stripTopLevelComposeName(obsCompose));
			}
		}

		// 8. 清理上游自带的冗余编排/CI 文件并按 deliveryOptions 定制
		if (standaloneRoot) {
			project.remove(prefix + "docker-compose.demo.yml");
			project.remove(prefix + "docker-compose.full.yml");
			project.removeDirectory(prefix + ".github");

			if (req.deliveryOptions().dockerCompose()) {
				project.putText(prefix + "docker-compose.yml", buildBackendDockerCompose(req, db, prefix));
				project.putText(prefix + ".env.example", buildBackendEnvExample(req, db));
				addComposeInfraSupportFiles(req, db, project);
				project.addKeyFile(prefix + "docker-compose.yml");
				if (!req.infraServices().isEmpty()) {
					project.addKeyFile(prefix + ".env.example");
				}
			}
			else {
				project.remove(prefix + "docker-compose.yml");
			}

			if (req.deliveryOptions().githubCi()) {
				project.putText(prefix + ".github/workflows/ci.yml", buildBackendCiYml(bizArtifactId));
			}

			project.putText(prefix + "README.md", buildBackendReadme(req, catalog, db, bizArtifactId, bizPackage));
			project.addKeyFile(prefix + "README.md");
		}
		else {
			// 多仓模式（fullstack / backend+app）由根编排统一提供 docker-compose / CI / README，必须移除上游残留子目录 compose
			project.remove(prefix + "docker-compose.yml");
			project.removeDirectory(prefix + ".github");
		}
	}

	private static String rewriteRootPom(String originalPom, List<String> modules) {
		StringBuilder modulesXml = new StringBuilder("<modules>\n");
		for (String module : modules) {
			modulesXml.append("\t\t<module>").append(StarterAppGenerator.xmlEscape(module)).append("</module>\n");
		}
		modulesXml.append("\t</modules>");
		return MODULES_BLOCK.matcher(originalPom).replaceFirst(Matcher.quoteReplacement(modulesXml.toString()));
	}

	// 保留上游固定基础镜像、镜像源参数、分层与非 root 运行阶段，只替换依赖仓库布局的构建段。
	private static void configureDockerfile(VirtualProject project, String prefix, List<String> modules, boolean enabled) {
		String path = prefix + "Dockerfile";
		if (!enabled) {
			project.remove(path);
			project.remove(path + ".dockerignore");
			return;
		}
		String docker = project.readText(path);
		String pom = project.readText(prefix + "pom.xml");
		if (docker == null || pom == null || MODULES_BLOCK.matcher(pom).results().count() != 1) {
			throw MugsunRequestException.templateUnavailable();
		}
		docker = docker.replace("\r\n", "\n");
		StringBuilder copy = new StringBuilder("COPY pom.xml ./\n");
		StringBuilder ignore = new StringBuilder("**\n!pom.xml\n");
		for (String module : modules) {
			if (!project.contains(prefix + module + "/pom.xml") || !pom.contains("<module>" + module + "</module>")) {
				throw MugsunRequestException.templateUnavailable();
			}
			copy.append("COPY ").append(module).append("/ ").append(module).append("/\n");
			ignore.append("!").append(module).append("/pom.xml\n!").append(module).append("/src/**\n");
		}
		String reactor = "-pl " + String.join(",", modules) + " -am";
		docker = docker.replaceFirst("(?ms)\\A((?:# syntax=[^\\n]*\\n)?).*?(?=^FROM )", "$1# docker build .\n")
			.replaceFirst("(?ms)(^WORKDIR /build\\n).*?(?=^RUN --mount=)", "$1ARG MAVEN_MIRROR_URL=\n" + copy)
			.replaceFirst("(?:-P\"\\$\\{MUGSUN_DB_PROFILES}\"\\s+)?-pl\\s+\\S+\\s+-am", reactor);

		// 限定为已知的两阶段布局。构建阶段的全部上下文 COPY 和实际 Maven 命令均须与反应堆一致。
		int runtime = docker.lastIndexOf("\nFROM ");
		String build = runtime < 0 ? "" : docker.substring(0, runtime);
		List<String> actualCopies = docker.lines().map(String::strip)
				.filter(line -> line.matches("(?i)COPY\\s+.*") && !line.startsWith("COPY --from=build ")).toList();
		String commands = build.replace("\\\n", " ").replaceAll("(?m)^\\s*#.*$", "");
		if (docker.lines().filter(line -> line.startsWith("FROM ")).count() != 2
				|| !build.matches("(?s).*?FROM [^\\n]+ AS build\\n.*")
				|| !build.contains("WORKDIR /build\nARG MAVEN_MIRROR_URL=\n" + copy + "RUN --mount=")
				|| !actualCopies.equals(copy.toString().lines().toList())
				|| !commands.matches("(?s).*\\bmvn\\s+[^;\\n]*" + Pattern.quote(reactor) + "\\s+package\\b.*")
				|| Pattern.compile("(?<!\\S)-pl\\s").matcher(commands).results().count() != 1
				|| commands.contains("MUGSUN_DB_PROFILES")
				|| !commands.contains("cp /build/mugsun-boot-server/target/mugsun-boot.jar /tmp/app.jar")
				|| !docker.substring(runtime).contains("\nCOPY --from=build ")) {
			throw MugsunRequestException.templateUnavailable();
		}
		project.putText(path, docker);
		project.putText(path + ".dockerignore", ignore.toString());
	}

	private void addBizModule(VirtualProject project, String prefix, Catalog catalog, ResolvedGenerateRequest req,
			String bizArtifactId, String bizPackage) {
		String bizRoot = prefix + bizArtifactId + "/";
		String pkgPath = bizPackage.replace('.', '/');
		String classPrefix = StarterAppGenerator.toPascalCase(req.artifactId());

		// biz pom.xml
		String bizPom = """
				<?xml version="1.0" encoding="UTF-8"?>
				<project xmlns="http://maven.apache.org/POM/4.0.0"
					xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
					xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
					<modelVersion>4.0.0</modelVersion>

					<parent>
						<groupId>com.mugsun</groupId>
						<artifactId>mugsun-boot</artifactId>
						<version>%s</version>
					</parent>

					<groupId>%s</groupId>
					<artifactId>%s</artifactId>
					<version>%s</version>
					<name>%s</name>
					<description>%s</description>

					<dependencies>
						<dependency>
							<groupId>com.mugsun</groupId>
							<artifactId>mugsun-boot-core</artifactId>
							<version>%s</version>
						</dependency>
						<dependency>
							<groupId>org.springframework.boot</groupId>
							<artifactId>spring-boot-starter-test</artifactId>
							<scope>test</scope>
						</dependency>
					</dependencies>
				</project>
				""".formatted(
				StarterAppGenerator.xmlEscape(catalog.platform().bootVersion()),
				StarterAppGenerator.xmlEscape(req.groupId()),
				StarterAppGenerator.xmlEscape(bizArtifactId),
				StarterAppGenerator.xmlEscape(req.version()),
				StarterAppGenerator.xmlEscape(bizArtifactId),
				StarterAppGenerator.xmlEscape(req.description()),
				StarterAppGenerator.xmlEscape(catalog.platform().bootVersion()));
		project.putText(bizRoot + "pom.xml", bizPom);
		project.addKeyFile(bizRoot + "pom.xml");

		// AutoConfiguration
		String autoCfgClass = classPrefix + "BizAutoConfiguration";
		String autoCfgPath = bizRoot + "src/main/java/" + pkgPath + "/" + autoCfgClass + ".java";
		project.putText(autoCfgPath, """
				package %s;

				import org.springframework.boot.autoconfigure.AutoConfiguration;
				import org.springframework.context.annotation.ComponentScan;

				/**
				 * 业务扩展模块自动装配入口：无需修改 {@code com.mugsun.boot.MugsunApplication}，
				 * 通过 {@code AutoConfiguration.imports} 自动扫描注册本模块全部组件。
				 */
				@AutoConfiguration
				@ComponentScan("%s")
				public class %s {
				}
				""".formatted(bizPackage, bizPackage, autoCfgClass));
		project.addKeyFile(autoCfgPath);

		// META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports
		String importsPath = bizRoot
				+ "src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports";
		project.putText(importsPath, bizPackage + "." + autoCfgClass + "\n");

		// DTO
		String dtoPath = bizRoot + "src/main/java/" + pkgPath + "/dto/BizInfoResponse.java";
		project.putText(dtoPath, """
				package %s.dto;

				import java.time.Instant;

				public record BizInfoResponse(String module, String message, Instant timestamp) {
				}
				""".formatted(bizPackage));

		// Controller（使用 com.mugsun.core.tool.api.R + Jackson 3）
		String ctrlClass = classPrefix + "BizController";
		String ctrlPath = bizRoot + "src/main/java/" + pkgPath + "/controller/" + ctrlClass + ".java";
		project.putText(ctrlPath, """
				package %s.controller;

				import java.time.Instant;

				import cn.dev33.satoken.annotation.SaCheckLogin;
				import com.mugsun.core.tool.api.R;
				import %s.dto.BizInfoResponse;
				import org.springframework.web.bind.annotation.GetMapping;
				import org.springframework.web.bind.annotation.RequestMapping;
				import org.springframework.web.bind.annotation.RestController;

				/**
				 * 业务扩展模块示例接口（默认要求登录后访问）。
				 */
				@RestController
				@RequestMapping("/biz/info")
				@SaCheckLogin
				public class %s {

					@GetMapping
					public R<BizInfoResponse> info() {
						return R.data(new BizInfoResponse("%s", "Business module ready", Instant.now()));
					}

				}
				""".formatted(bizPackage, bizPackage, ctrlClass, bizArtifactId));
		project.addKeyFile(ctrlPath);

		// Unit test（零外部容器、验证控制器响应、Jackson 3 序列化与 AutoConfiguration.imports 声明）
		String testClass = ctrlClass + "Test";
		String testPath = bizRoot + "src/test/java/" + pkgPath + "/controller/" + testClass + ".java";
		project.putText(testPath, """
				package %s.controller;

				import java.io.InputStream;
				import java.nio.charset.StandardCharsets;

				import com.mugsun.core.tool.api.R;
				import %s.dto.BizInfoResponse;
				import org.junit.jupiter.api.Test;
				import tools.jackson.databind.json.JsonMapper;

				import static org.assertj.core.api.Assertions.assertThat;

				class %s {

					private final JsonMapper jsonMapper = JsonMapper.builder().findAndAddModules().build();

					@Test
					void returnsUnifiedEnvelopeAndSerializesWithJackson3() {
						%s controller = new %s();
						R<BizInfoResponse> response = controller.info();
						assertThat(response.isSuccess()).isTrue();
						assertThat(response.getData().module()).isEqualTo("%s");

						String json = this.jsonMapper.writeValueAsString(response);
						assertThat(json).contains("\\"success\\":true").contains("%s");
					}

					@Test
					void registersAutoConfigurationImports() throws Exception {
						String resource = "META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports";
						try (InputStream in = getClass().getClassLoader().getResourceAsStream(resource)) {
							assertThat(in).isNotNull();
							String content = new String(in.readAllBytes(), StandardCharsets.UTF_8);
							assertThat(content).contains("%s.%s");
						}
					}

				}
				""".formatted(bizPackage, bizPackage, testClass, ctrlClass, ctrlClass, bizArtifactId, bizArtifactId,
				bizPackage, autoCfgClass));
	}

	private String buildServerPom(Catalog catalog, ResolvedGenerateRequest req, DatabaseSpec db,
			String bizArtifactId, Set<String> removedExecutions) {
		StringBuilder deps = new StringBuilder();
		// 核心与用户业务扩展模块
		appendDep(deps, "com.mugsun", "mugsun-boot-core", null, null, null);
		appendDep(deps, req.groupId(), bizArtifactId, req.version(), null, null);

		// 显式写入所选可选模块（支持任意多选组合如 gis+ai）
		for (String modId : req.modules()) {
			ModuleSpec mod = catalog.module(modId);
			if (mod != null) {
				appendDep(deps, "com.mugsun", mod.bootArtifactId(), null, null, null);
			}
		}

		// 显式写入所选数据库方言驱动与 Flyway 适配器（PG 驱动已在 mugsun-boot-core 中）
		if (db != null) {
			for (DriverDependencySpec drv : db.driverDependencies()) {
				if ("org.postgresql".equals(drv.groupId()) && "postgresql".equals(drv.artifactId())) {
					continue;
				}
				if ("org.flywaydb".equals(drv.groupId()) && "flyway-database-postgresql".equals(drv.artifactId())) {
					continue;
				}
				if ("flyway".equals(drv.purpose()) && !db.flywayEnabled()) {
					continue;
				}
				appendDep(deps, drv.groupId(), drv.artifactId(), drv.version(), null,
						"compile".equals(drv.scope()) ? null : drv.scope());
			}
		}

		// 装配壳测试依赖
		appendDep(deps, "org.springframework.boot", "spring-boot-starter-test", null, null, "test");
		appendDep(deps, "com.mugsun", "mugsun-boot-core", null, "test-jar", "test");
		appendDep(deps, "org.springframework.boot", "spring-boot-resttestclient", null, null, "test");
		appendDep(deps, "org.springframework.boot", "spring-boot-starter-restclient", null, null, "test");
		appendDep(deps, "org.testcontainers", "testcontainers-junit-jupiter", null, null, "test");
		appendDep(deps, "org.testcontainers", "testcontainers-postgresql", null, null, "test");
		appendDep(deps, "com.icegreen", "greenmail", null, null, "test");

		StringBuilder executions = new StringBuilder();
		executions.append("""
									<execution>
										<id>default-test</id>
										<configuration>
											<excludes>
												<exclude>**/DemoAccountsApiTest.java</exclude>
												<exclude>**/AiDisabledApiTest.java</exclude>
											</excludes>
											<environmentVariables>
												<MUGSUN_AI_MCP_SERVER>true</MUGSUN_AI_MCP_SERVER>
												<SPRING_AI_MCP_SERVER_ENABLED>true</SPRING_AI_MCP_SERVER_ENABLED>
											</environmentVariables>
										</configuration>
									</execution>
				""");
		if (!removedExecutions.contains("ai-disabled-it") && req.hasModule("ai")) {
			executions.append("""
									<execution>
										<id>ai-disabled-it</id>
										<goals>
											<goal>test</goal>
										</goals>
										<configuration>
											<includes>
												<include>**/AiDisabledApiTest.java</include>
											</includes>
											<environmentVariables>
												<MUGSUN_AI_MCP_SERVER>true</MUGSUN_AI_MCP_SERVER>
												<SPRING_AI_MCP_SERVER_ENABLED>true</SPRING_AI_MCP_SERVER_ENABLED>
											</environmentVariables>
										</configuration>
									</execution>
					""");
		}
		if (!removedExecutions.contains("demo-accounts-it") && req.hasModule("track") && req.hasModule("ai")) {
			executions.append("""
									<execution>
										<id>demo-accounts-it</id>
										<goals>
											<goal>test</goal>
										</goals>
										<configuration>
											<includes>
												<include>**/DemoAccountsApiTest.java</include>
											</includes>
											<environmentVariables>
												<MUGSUN_TEST_USE_SERVICES>${demo.it.use.services}</MUGSUN_TEST_USE_SERVICES>
											</environmentVariables>
										</configuration>
									</execution>
					""");
		}

		List<String> includedNames = new ArrayList<>();
		includedNames.add("core");
		includedNames.add(bizArtifactId);
		includedNames.addAll(req.modules());
		String desc = "Mugsun 定制装配壳（模块：" + String.join("+", includedNames)
				+ "；方言：" + (db != null ? db.id() : "postgresql") + "）";

		return """
				<?xml version="1.0" encoding="UTF-8"?>
				<project xmlns="http://maven.apache.org/POM/4.0.0"
					xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
					xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
					<modelVersion>4.0.0</modelVersion>
					<parent>
						<groupId>com.mugsun</groupId>
						<artifactId>mugsun-boot</artifactId>
						<version>%s</version>
					</parent>

					<properties>
						<demo.it.use.services>false</demo.it.use.services>
					</properties>
					<artifactId>mugsun-boot-server</artifactId>
					<name>mugsun-boot-server</name>
					<description>%s</description>

					<dependencies>
				%s\t</dependencies>

					<build>
						<finalName>mugsun-boot</finalName>
						<plugins>
							<plugin>
								<groupId>org.apache.maven.plugins</groupId>
								<artifactId>maven-surefire-plugin</artifactId>
								<executions>
				%s\t\t\t\t</executions>
							</plugin>
							<plugin>
								<groupId>org.apache.maven.plugins</groupId>
								<artifactId>maven-jar-plugin</artifactId>
								<configuration>
									<forceCreation>true</forceCreation>
								</configuration>
							</plugin>
							<plugin>
								<groupId>org.springframework.boot</groupId>
								<artifactId>spring-boot-maven-plugin</artifactId>
								<configuration>
									<mainClass>com.mugsun.boot.MugsunApplication</mainClass>
									<skip>false</skip>
									<workingDirectory>${maven.multiModuleProjectDirectory}</workingDirectory>
									<profiles>
										<profile>dev</profile>
									</profiles>
								</configuration>
							</plugin>
						</plugins>
					</build>
				</project>
				""".formatted(
				StarterAppGenerator.xmlEscape(catalog.platform().bootVersion()),
				StarterAppGenerator.xmlEscape(desc),
				deps.toString(),
				executions.toString());
	}

	private static void appendDep(StringBuilder sb, String groupId, String artifactId, String version, String type,
			String scope) {
		sb.append("\t\t<dependency>\n");
		sb.append("\t\t\t<groupId>").append(StarterAppGenerator.xmlEscape(groupId)).append("</groupId>\n");
		sb.append("\t\t\t<artifactId>").append(StarterAppGenerator.xmlEscape(artifactId)).append("</artifactId>\n");
		if (version != null && !version.isBlank()) {
			sb.append("\t\t\t<version>").append(StarterAppGenerator.xmlEscape(version)).append("</version>\n");
		}
		if (type != null && !type.isBlank()) {
			sb.append("\t\t\t<type>").append(StarterAppGenerator.xmlEscape(type)).append("</type>\n");
		}
		if (scope != null && !scope.isBlank()) {
			sb.append("\t\t\t<scope>").append(StarterAppGenerator.xmlEscape(scope)).append("</scope>\n");
		}
		sb.append("\t\t</dependency>\n");
	}

	private static String injectDialectImport(String applicationYml) {
		if (applicationYml.contains("mugsun-dialect.yml")) {
			return applicationYml;
		}
		String marker = "- optional:file:./config/application-local.yml";
		if (applicationYml.contains(marker)) {
			return applicationYml.replace(marker,
					"- optional:classpath:mugsun-dialect.yml\n      " + marker);
		}
		return applicationYml;
	}

	private static String buildDialectYml(ResolvedGenerateRequest req, DatabaseSpec db) {
		if (db == null) {
			return "";
		}
		String jdbcUrl = db.defaultJdbcUrl()
			.replace("{host}", "${MUGSUN_DB_HOST:localhost}")
			.replace("{port}", "${MUGSUN_DB_PORT:" + db.defaultPort() + "}")
			.replace("{dbName}", "${MUGSUN_DB_NAME:mugsun}")
			.replace("{dbSchema}", "${MUGSUN_DB_SCHEMA:MUGSUN}");

		StringBuilder sb = new StringBuilder();
		sb.append("# 由 mugsun-start 自动生成的数据库方言与运行期适配配置（测试 profile 自动跳过以兼容 Testcontainers）\n");
		sb.append("spring:\n");
		sb.append("  config:\n");
		sb.append("    activate:\n");
		sb.append("      on-profile: \"!test\"\n");
		sb.append("  application:\n");
		sb.append("    name: ").append(req.artifactId()).append('\n');
		sb.append("  flyway:\n");
		sb.append("    enabled: ").append(db.flywayEnabled()).append('\n');
		sb.append("    locations: ").append(db.flywayLocations()).append('\n');
		sb.append("\nmybatis-flex:\n");
		sb.append("  datasource:\n");
		sb.append("    primary:\n");
		sb.append("      url: ${MUGSUN_DB_URL:").append(jdbcUrl).append("}\n");

		boolean needsMugsunBlock = "kingbase".equals(db.id())
				|| (req.hasModule("track") && !db.trackSupported());
		if (needsMugsunBlock) {
			sb.append("\nmugsun:\n");
			if ("kingbase".equals(db.id())) {
				sb.append("  db:\n");
				sb.append("    default-schema: ${MUGSUN_DB_SCHEMA:public}\n");
			}
			if (req.hasModule("track") && !db.trackSupported()) {
				sb.append("  # 所选方言不直接支持埋点库：默认关闭埋点采集；如需启用请通过 TRACK_JDBC_URL 指向独立 PG/MySQL 实例\n");
				sb.append("  track:\n");
				sb.append("    enabled: ${MUGSUN_TRACK_ENABLED:false}\n");
			}
		}

		// Doc 2：仅在勾选本地第三方容器时输出，且严格限定 !test & !prod，杜绝开发态配置泄漏到生产环境
		if (!req.infraServices().isEmpty()) {
			boolean hasMinio = req.hasInfraService("minio");
			boolean hasPowerJob = req.hasInfraService("powerjob");
			boolean hasObservability = req.hasInfraService("observability");
			boolean hasMailpit = req.hasInfraService("mailpit");

			sb.append("\n---\n");
			sb.append("# 本地开发第三方容器联动配置（仅在非 test 且非 prod profile 下生效，绝不泄漏至生产环境）\n");
			sb.append("spring:\n");
			sb.append("  config:\n");
			sb.append("    activate:\n");
			sb.append("      on-profile: \"!test & !prod\"\n");
			if (hasMailpit) {
				sb.append("  mail:\n");
				sb.append("    host: ${SMTP_HOST:127.0.0.1}\n");
				sb.append("    port: ${SMTP_PORT:1025}\n");
				sb.append("    username: ${SMTP_USERNAME:dev@mugsun.local}\n");
				sb.append("    password: ${SMTP_PASSWORD:mailpit-dev}\n");
			}
			if (hasPowerJob) {
				sb.append("\npowerjob:\n");
				sb.append("  worker:\n");
				sb.append("    enabled: ${POWERJOB_ENABLED:true}\n");
				sb.append("    app-name: ${POWERJOB_APP_NAME:").append(req.artifactId()).append("}\n");
				sb.append("    server-address: ${POWERJOB_SERVER:${POWERJOB_SERVER_ADDRESS:127.0.0.1:7700}}\n");
				sb.append("    # 本地开发开启延迟建连，避免未在 PowerJob UI 登记应用前阻塞后端启动\n");
				sb.append("    allow-lazy-connect-server: ${POWERJOB_LAZY_CONNECT:true}\n");
			}
			if (hasMinio || hasObservability) {
				sb.append("\nmugsun:\n");
				if (hasMinio) {
					sb.append("  oss:\n");
					sb.append("    outbound:\n");
					sb.append("      # 仅本地开发放行本机 RustFS/MinIO 探测，保持默认本地存储平台不变\n");
					sb.append("      allow-hosts:\n");
					sb.append("        - localhost\n");
					sb.append("        - 127.0.0.1\n");
					sb.append("        - minio\n");
					sb.append("        - rustfs\n");
				}
				if (hasObservability) {
					sb.append("  log:\n");
					sb.append("    format: ${MUGSUN_LOG_FORMAT:json}\n");
					sb.append("  trace:\n");
					sb.append("    otlp:\n");
					sb.append("      enabled: ${MUGSUN_OTLP_ENABLED:true}\n");
					sb.append("      endpoint: ${MUGSUN_OTLP_ENDPOINT:http://127.0.0.1:4318/v1/traces}\n");
				}
			}
		}
		return sb.toString();
	}

	private static String buildLocalExampleYml(ResolvedGenerateRequest req, DatabaseSpec db) {
		String dialectName = (db != null) ? db.name().zh() : "PostgreSQL";
		return """
				# 本机开发覆盖示例（复制为 config/application-local.yml 生效，已加入 .gitignore，切勿提交密钥）
				# 当前定制工程：%s（方言：%s）
				springdoc:
				  api-docs:
				    enabled: true
				  swagger-ui:
				    enabled: true
				mugsun:
				  captcha:
				    show-code: true
				  sms:
				    show-code: true
				  web:
				    front-url: ${MUGSUN_FRONT_URL:http://localhost:3006}
				""".formatted(req.artifactId(), dialectName);
	}

	private static String buildInitDbScript(DatabaseSpec db) {
		if ("opengauss".equals(db.id())) {
			return """
					#!/usr/bin/env bash
					set -euo pipefail
					# openGauss 6 数据库初始化脚本（建库须指定 DBCOMPATIBILITY 'PG'）
					# 按版本号顺序依次执行目录内 V1__baseline.sql、V18__dba_perf_indexes.sql、V19__tenant_audit_chain.sql
					# 及后续 Vn__*.sql（自动跳过不存在的脚本，兼容 1.0.0 单基线归档与最新增量迁移）
					DB_HOST="${MUGSUN_DB_HOST:-127.0.0.1}"
					DB_PORT="${MUGSUN_DB_PORT:-5432}"
					DB_NAME="${MUGSUN_DB_NAME:-mugsun}"
					DB_USER="${MUGSUN_DB_USERNAME:-mugsun}"
					SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
					MIGRATION_DIR="${SCRIPT_DIR}/../mugsun-boot-core/src/main/resources/db/migration-og"

					if [ ! -f "${MIGRATION_DIR}/V1__baseline.sql" ]; then
					  echo "Missing baseline migration: ${MIGRATION_DIR}/V1__baseline.sql" >&2
					  exit 1
					fi

					echo "Initializing openGauss database ${DB_NAME} on ${DB_HOST}:${DB_PORT} ..."
					APPLIED=0
					while IFS= read -r name; do
					  [ -n "${name}" ] || continue
					  echo "Applying ${name} ..."
					  gsql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -1 -v ON_ERROR_STOP=1 -f "${MIGRATION_DIR}/${name}"
					  APPLIED=$((APPLIED + 1))
					done <<EOF
					$(
					  for f in "${MIGRATION_DIR}"/V*__*.sql; do
					    [ -f "${f}" ] || continue
					    base="${f##*/}"
					    ver="${base#V}"
					    ver="${ver%%__*}"
					    case "${ver}" in
					      ''|*[!0-9]*) continue ;;
					    esac
					    printf '%s\\t%s\\n' "${ver}" "${base}"
					  done | LC_ALL=C sort -t "$(printf '\\t')" -k1,1n -k2,2 | cut -f2-
					)
					EOF
					echo "Done (${APPLIED} migration script(s) applied)."
					""";
		}
		return """
				#!/usr/bin/env bash
				set -euo pipefail
				# 人大金仓 KingbaseES 9 数据库初始化脚本（须运行在 DB_MODE=pg 模式）
				# 按版本号顺序依次执行目录内 V1__baseline.sql、V18__dba_perf_indexes.sql、V19__tenant_audit_chain.sql
				# 及后续 Vn__*.sql（自动跳过不存在的脚本，兼容 1.0.0 单基线归档与最新增量迁移）
				DB_HOST="${MUGSUN_DB_HOST:-127.0.0.1}"
				DB_PORT="${MUGSUN_DB_PORT:-54321}"
				DB_NAME="${MUGSUN_DB_NAME:-mugsun}"
				DB_USER="${MUGSUN_DB_USERNAME:-system}"
				SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
				MIGRATION_DIR="${SCRIPT_DIR}/../mugsun-boot-core/src/main/resources/db/migration"

				if [ ! -f "${MIGRATION_DIR}/V1__baseline.sql" ]; then
				  echo "Missing baseline migration: ${MIGRATION_DIR}/V1__baseline.sql" >&2
				  exit 1
				fi

				echo "Initializing KingbaseES database ${DB_NAME} on ${DB_HOST}:${DB_PORT} ..."
				APPLIED=0
				while IFS= read -r name; do
				  [ -n "${name}" ] || continue
				  echo "Applying ${name} ..."
				  ksql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -v ON_ERROR_STOP=1 -f "${MIGRATION_DIR}/${name}"
				  APPLIED=$((APPLIED + 1))
				done <<EOF
				$(
				  for f in "${MIGRATION_DIR}"/V*__*.sql; do
				    [ -f "${f}" ] || continue
				    base="${f##*/}"
				    ver="${base#V}"
				    ver="${ver%%__*}"
				    case "${ver}" in
				      ''|*[!0-9]*) continue ;;
				    esac
				    printf '%s\\t%s\\n' "${ver}" "${base}"
				  done | LC_ALL=C sort -t "$(printf '\\t')" -k1,1n -k2,2 | cut -f2-
				)
				EOF
				echo "Done (${APPLIED} migration script(s) applied)."
				""";
	}

	public static String stripTopLevelComposeName(String composeYaml) {
		if (composeYaml == null) {
			return null;
		}
		return COMPOSE_TOP_LEVEL_NAME.matcher(composeYaml).replaceFirst("");
	}

	/**
	 * 写出与根 {@code docker-compose.yml} 配套的可执行初始化脚本：
	 * <ul>
	 * <li>{@code scripts/init-env.sh}（0755）：幂等复制 {@code .env.example} 并为空白密钥生成本机强随机值；</li>
	 * <li>PostgreSQL：{@code docker/postgres/init-db.sql} + {@code docker/postgres/00-init-db.sh}（0755）；</li>
	 * <li>MySQL + {@code track}：{@code docker/mysql/01-init-track.sh}（0755）。</li>
	 * </ul>
	 */
	public static void addComposeInfraSupportFiles(ResolvedGenerateRequest req, DatabaseSpec db,
			VirtualProject project) {
		project.putText("scripts/init-env.sh", buildInitEnvScript(), true);
		if (db != null && "postgresql".equals(db.id())) {
			project.putText("docker/postgres/init-db.sql", buildPostgresInitSql(req.hasModule("track")));
			project.putText("docker/postgres/00-init-db.sh", buildPostgresInitSh(), true);
		}
		else if (db != null && "mysql".equals(db.id()) && req.hasModule("track")) {
			project.putText("docker/mysql/01-init-track.sh", buildMysqlTrackInitSh(), true);
		}
	}

	public static String buildInitEnvScript() {
		return """
				#!/usr/bin/env bash
				# 幂等初始化本地 .env 密钥文件：若 .env 不存在则从 .env.example 复制，
				# 仅为空白口令/密钥项生成本机强随机值，已填写的项原样保留。
				set -euo pipefail

				SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
				ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
				ENV_EXAMPLE="${ROOT_DIR}/.env.example"
				ENV_FILE="${ROOT_DIR}/.env"

				if [ ! -f "${ENV_EXAMPLE}" ]; then
				  echo "Missing ${ENV_EXAMPLE}" >&2
				  exit 1
				fi

				# 提前以当前用户身份创建应用日志目录，防止 Docker 挂卷（如 Grafana Alloy）自动以 root:root 建目录
				if [ -d "${ROOT_DIR}/backend" ]; then
				  mkdir -p "${ROOT_DIR}/backend/logs"
				elif [ -f "${ROOT_DIR}/pom.xml" ]; then
				  mkdir -p "${ROOT_DIR}/logs"
				fi

				if [ ! -f "${ENV_FILE}" ]; then
				  cp "${ENV_EXAMPLE}" "${ENV_FILE}"
				fi

				rand_hex() {
				  local bytes="$1"
				  if command -v openssl >/dev/null 2>&1; then
				    openssl rand -hex "${bytes}"
				  elif command -v python3 >/dev/null 2>&1; then
				    python3 -c "import secrets; print(secrets.token_hex(${bytes}))"
				  else
				    od -An -tx1 -N "${bytes}" /dev/urandom | tr -d ' \\t\\r\\n'
				    printf '\\n'
				  fi
				}

				rand_b64_32() {
				  if command -v openssl >/dev/null 2>&1; then
				    openssl rand -base64 32 | tr -d '\\r\\n'
				  elif command -v python3 >/dev/null 2>&1; then
				    python3 -c "import base64, secrets; print(base64.b64encode(secrets.token_bytes(32)).decode())"
				  else
				    head -c 32 /dev/urandom | base64 | tr -d '\\r\\n'
				  fi
				}

				CR="$(printf '\\r')"
				TMP_FILE="$(mktemp "${ENV_FILE}.tmp.XXXXXX")"
				trap 'rm -f "${TMP_FILE}"' EXIT
				FILLED=""
				MUGSUN_REDIS_PW=""

				while IFS= read -r line || [ -n "${line}" ]; do
				  line="${line%"${CR}"}"
				  case "${line}" in
				    MUGSUN_API_KEY=)
				      val="$(rand_hex 16)"
				      printf 'MUGSUN_API_KEY=%s\\n' "${val}" >> "${TMP_FILE}"
				      FILLED="${FILLED} MUGSUN_API_KEY"
				      ;;
				    NACOS_AUTH_TOKEN=)
				      val="$(rand_b64_32)"
				      printf 'NACOS_AUTH_TOKEN=%s\\n' "${val}" >> "${TMP_FILE}"
				      FILLED="${FILLED} NACOS_AUTH_TOKEN"
				      ;;
				    NACOS_AUTH_IDENTITY_KEY=)
				      printf 'NACOS_AUTH_IDENTITY_KEY=mugsun_dev_id\\n' >> "${TMP_FILE}"
				      FILLED="${FILLED} NACOS_AUTH_IDENTITY_KEY"
				      ;;
				    MUGSUN_REDIS_PASSWORD=)
				      MUGSUN_REDIS_PW="$(rand_hex 12)"
				      printf 'MUGSUN_REDIS_PASSWORD=%s\\n' "${MUGSUN_REDIS_PW}" >> "${TMP_FILE}"
				      FILLED="${FILLED} MUGSUN_REDIS_PASSWORD"
				      ;;
				    MUGSUN_REDIS_PASSWORD=*)
				      MUGSUN_REDIS_PW="${line#MUGSUN_REDIS_PASSWORD=}"
				      printf '%s\\n' "${line}" >> "${TMP_FILE}"
				      ;;
				    REDIS_PASSWORD=)
				      if [ -n "${MUGSUN_REDIS_PW}" ]; then
				        val="${MUGSUN_REDIS_PW}"
				      else
				        val="$(rand_hex 12)"
				      fi
				      printf 'REDIS_PASSWORD=%s\\n' "${val}" >> "${TMP_FILE}"
				      FILLED="${FILLED} REDIS_PASSWORD"
				      ;;
				    MUGSUN_DB_PASSWORD=|MUGSUN_POSTGRES_SUPER_PASSWORD=|MUGSUN_DB_ROOT_PASSWORD=|MUGSUN_MINIO_ROOT_PASSWORD=|MUGSUN_GRAFANA_PASSWORD=|POWERJOB_OPENAPI_PASSWORD=|DB_PASSWORD=|DB_ROOT_PASSWORD=|NACOS_AUTH_IDENTITY_VALUE=)
				      key="${line%=}"
				      val="$(rand_hex 12)"
				      printf '%s=%s\\n' "${key}" "${val}" >> "${TMP_FILE}"
				      FILLED="${FILLED} ${key}"
				      ;;
				    *)
				      printf '%s\\n' "${line}" >> "${TMP_FILE}"
				      ;;
				  esac
				done < "${ENV_FILE}"

				mv "${TMP_FILE}" "${ENV_FILE}"
				chmod 600 "${ENV_FILE}"
				trap - EXIT

				if [ -n "${FILLED}" ]; then
				  echo "Initialized local secrets in .env:${FILLED}"
				else
				  echo ".env already initialized (existing secrets preserved)."
				fi
				""";
	}

	private static String buildPostgresInitSql(boolean includeTrackDb) {
		StringBuilder sb = new StringBuilder();
		sb.append("-- Mugsun 首次部署数据库初始化（PostgreSQL，幂等，由 00-init-db.sh 经 psql -v 安全注入 db_pass）\n");
		sb.append("SELECT format('CREATE USER mugsun WITH PASSWORD %L', :'db_pass')\n");
		sb.append("WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mugsun')\\gexec\n\n");
		sb.append("SELECT 'CREATE DATABASE mugsun OWNER mugsun'\n");
		sb.append("WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'mugsun')\\gexec\n");
		if (includeTrackDb) {
			sb.append("SELECT 'CREATE DATABASE mugsun_track OWNER mugsun'\n");
			sb.append("WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'mugsun_track')\\gexec\n");
		}
		sb.append("\nALTER USER mugsun CREATEDB;\n");
		return sb.toString();
	}

	private static String buildPostgresInitSh() {
		return """
				#!/usr/bin/env bash
				# Mugsun 数据库初始化（仅 PostgreSQL 容器首次启动、数据卷为空时执行）
				set -euo pipefail

				: "${MUGSUN_DB_PASSWORD:?必须设置 MUGSUN_DB_PASSWORD（应用账号 mugsun 的密码）}"

				psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \\
				  -v db_pass="$MUGSUN_DB_PASSWORD" -f /initdb/init-db.sql

				psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname mugsun \\
				  -c "CREATE EXTENSION IF NOT EXISTS postgis"

				psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname mugsun \\
				  -c "CREATE EXTENSION IF NOT EXISTS vector"

				echo ">> mugsun 数据库初始化完成（含 PostGIS 与 pgvector）"
				""";
	}

	private static String buildMysqlTrackInitSh() {
		return """
				#!/usr/bin/env bash
				# 为埋点模块预建 mugsun_track 数据库并授予应用账号权限（仅首次空卷初始化执行）
				set -euo pipefail

				APP_USER="${MYSQL_USER:-mugsun}"
				case "${APP_USER}" in
				  ''|*[!A-Za-z0-9_.-]*)
				    echo "Invalid MYSQL_USER: ${APP_USER}" >&2
				    exit 1
				    ;;
				esac

				MYSQL_PWD="${MYSQL_ROOT_PASSWORD}" mysql -u root <<-EOSQL
				  CREATE DATABASE IF NOT EXISTS \\`mugsun_track\\`
				    DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
				  GRANT ALL PRIVILEGES ON \\`mugsun_track\\`.* TO '${APP_USER}'@'%';
				  FLUSH PRIVILEGES;
				EOSQL
				""";
	}

	public static String buildBackendDockerCompose(ResolvedGenerateRequest req, DatabaseSpec db,
			String backendPrefix) {
		String prefix = (backendPrefix == null) ? "" : backendPrefix;
		boolean hasMinio = req.hasInfraService("minio");
		boolean hasPowerJob = req.hasInfraService("powerjob");
		boolean hasObservability = req.hasInfraService("observability");
		boolean hasMailpit = req.hasInfraService("mailpit");

		StringBuilder sb = new StringBuilder();
		sb.append("# ").append(req.name())
			.append(" 本地开发基础设施（所有端口仅绑定 127.0.0.1；首次启动请先执行 ./scripts/init-env.sh）\n");
		if (hasObservability) {
			sb.append("include:\n");
			sb.append("  - path: ").append(prefix).append("deploy/observability/docker-compose.observability.yml\n");
			sb.append("    env_file:\n");
			sb.append("      - .env\n\n");
		}
		sb.append("services:\n");
		if (db != null && "postgresql".equals(db.id())) {
			sb.append("""
					  postgres:
					    image: ${MUGSUN_PG_IMAGE:-ghcr.io/mugsun/postgis-pgvector:16-3.4}
					    container_name: %s-pg
					    environment:
					      POSTGRES_USER: postgres
					      POSTGRES_PASSWORD: ${MUGSUN_POSTGRES_SUPER_PASSWORD:?请设置 MUGSUN_POSTGRES_SUPER_PASSWORD}
					      MUGSUN_DB_PASSWORD: ${MUGSUN_DB_PASSWORD:?请设置 MUGSUN_DB_PASSWORD}
					    ports:
					      - "127.0.0.1:${MUGSUN_DB_PORT:-5432}:5432"
					    volumes:
					      - pg-data:/var/lib/postgresql/data
					      - ./docker/postgres/init-db.sql:/initdb/init-db.sql:ro
					      - ./docker/postgres/00-init-db.sh:/docker-entrypoint-initdb.d/00-init-db.sh:ro
					    healthcheck:
					      test: ["CMD-SHELL", "pg_isready -U postgres -d mugsun"]
					      interval: 5s
					      timeout: 5s
					      retries: 15
					""".formatted(req.artifactId()));
		}
		else if (db != null && "mysql".equals(db.id())) {
			sb.append("""
					  mysql:
					    image: mysql:8.4
					    container_name: %s-mysql
					    command: ["--character-set-server=utf8mb4", "--collation-server=utf8mb4_unicode_ci"]
					    environment:
					      MYSQL_DATABASE: ${MUGSUN_DB_NAME:-mugsun}
					      MYSQL_USER: ${MUGSUN_DB_USERNAME:-mugsun}
					      MYSQL_PASSWORD: ${MUGSUN_DB_PASSWORD:?请设置 MUGSUN_DB_PASSWORD}
					      MYSQL_ROOT_PASSWORD: ${MUGSUN_DB_ROOT_PASSWORD:?请设置 MUGSUN_DB_ROOT_PASSWORD}
					    ports:
					      - "127.0.0.1:${MUGSUN_DB_PORT:-3306}:3306"
					    volumes:
					      - mysql-data:/var/lib/mysql
					""".formatted(req.artifactId()));
			if (req.hasModule("track")) {
				sb.append("      - ./docker/mysql/01-init-track.sh:/docker-entrypoint-initdb.d/01-init-track.sh:ro\n");
			}
			sb.append("""
					    healthcheck:
					      test: ["CMD", "mysqladmin", "ping", "-h", "localhost"]
					      interval: 5s
					      timeout: 5s
					      retries: 15
					""");
		}
		else if (db != null) {
			sb.append("  # 当前所选数据库为 ").append(db.name().zh())
				.append("，请准备外部数据库实例并通过 MUGSUN_DB_URL / MUGSUN_DB_USERNAME / MUGSUN_DB_PASSWORD 接入。\n");
		}
		sb.append("""
				  redis:
				    image: redis:7-alpine
				    container_name: %s-redis
				    command: ["redis-server", "--requirepass", "${MUGSUN_REDIS_PASSWORD:?请设置 MUGSUN_REDIS_PASSWORD}"]
				    environment:
				      MUGSUN_REDIS_PASSWORD: ${MUGSUN_REDIS_PASSWORD:?请设置 MUGSUN_REDIS_PASSWORD}
				    ports:
				      - "127.0.0.1:${MUGSUN_REDIS_PORT:-6379}:6379"
				    healthcheck:
				      test: ["CMD-SHELL", "REDISCLI_AUTH=\\"$$MUGSUN_REDIS_PASSWORD\\" redis-cli ping | grep -q PONG"]
				      interval: 5s
				      timeout: 3s
				      retries: 10
				""".formatted(req.artifactId()));

		if (hasMinio) {
			sb.append("""

					  minio:
					    # Apache 2.0 RustFS（S3v4 / MinIO 协议兼容，原生支持 amd64/arm64）
					    image: ${MUGSUN_OSS_IMAGE:-rustfs/rustfs:1.1.0}
					    container_name: %s-minio
					    command: ["/data"]
					    environment:
					      RUSTFS_ACCESS_KEY: ${MUGSUN_MINIO_ROOT_USER:-mugsunadmin}
					      RUSTFS_SECRET_KEY: ${MUGSUN_MINIO_ROOT_PASSWORD:?请设置 MUGSUN_MINIO_ROOT_PASSWORD}
					      RUSTFS_CONSOLE_ENABLE: "true"
					      RUSTFS_CONSOLE_ADDRESS: ":9001"
					    ports:
					      - "127.0.0.1:${MUGSUN_MINIO_API_PORT:-9000}:9000"
					      - "127.0.0.1:${MUGSUN_MINIO_CONSOLE_PORT:-9001}:9001"
					    volumes:
					      - minio-data:/data
					    healthcheck:
					      test: ["CMD-SHELL", "curl -fsS http://127.0.0.1:9000/health || exit 1"]
					      interval: 5s
					      timeout: 5s
					      retries: 15

					  minio-init:
					    image: ${MUGSUN_OSS_IMAGE:-rustfs/rustfs:1.1.0}
					    depends_on:
					      minio:
					        condition: service_healthy
					    environment:
					      MUGSUN_MINIO_ROOT_USER: ${MUGSUN_MINIO_ROOT_USER:-mugsunadmin}
					      MUGSUN_MINIO_ROOT_PASSWORD: ${MUGSUN_MINIO_ROOT_PASSWORD:?请设置 MUGSUN_MINIO_ROOT_PASSWORD}
					      MUGSUN_MINIO_BUCKET: ${MUGSUN_MINIO_BUCKET:-mugsun}
					    entrypoint: ["/bin/sh", "-c"]
					    command:
					      - |
					        code="$$(printf 'user = "%%s:%%s"\\n' "$$MUGSUN_MINIO_ROOT_USER" "$$MUGSUN_MINIO_ROOT_PASSWORD" | curl -sS -o /dev/null -w '%%{http_code}' -K - -X PUT --aws-sigv4 'aws:amz:us-east-1:s3' "http://minio:9000/$$MUGSUN_MINIO_BUCKET")"
					        [ "$$code" = "200" ] || [ "$$code" = "409" ]
					    restart: "no"
					""".formatted(req.artifactId()));
		}

		if (hasPowerJob) {
			sb.append("""

					  powerjob-server:
					    # 单机 H2 持久化开发模式（无需额外部署 MySQL，支持任意主库方言）
					    image: ${MUGSUN_POWERJOB_IMAGE:-powerjob/powerjob-server:5.1.0}
					    container_name: %s-powerjob
					    environment:
					      TZ: ${MUGSUN_TZ:-Asia/Shanghai}
					      JVMOPTIONS: "-Xms256m -Xmx512m"
					      PARAMS: "--spring.profiles.active=product --spring.datasource.core.driver-class-name=org.h2.Driver --spring.datasource.core.jdbc-url=jdbc:h2:file:/root/powerjob/server/h2/powerjob_server_db;DB_CLOSE_DELAY=-1 --spring.datasource.core.username=sa --spring.datasource.core.password= --oms.mongodb.enable=false"
					    ports:
					      - "127.0.0.1:${MUGSUN_POWERJOB_PORT:-7700}:7700"
					      - "127.0.0.1:${MUGSUN_POWERJOB_AKKA_PORT:-10086}:10086"
					      - "127.0.0.1:${MUGSUN_POWERJOB_HTTP_PORT:-10010}:10010"
					    volumes:
					      - powerjob-data:/root/powerjob/server
					    healthcheck:
					      test: ["CMD-SHELL", "curl -fsS -o /dev/null http://127.0.0.1:7700/"]
					      interval: 10s
					      timeout: 5s
					      start_period: 40s
					      retries: 15
					""".formatted(req.artifactId()));
		}

		if (hasMailpit) {
			sb.append("""

					  mailpit:
					    image: ${MUGSUN_MAILPIT_IMAGE:-axllent/mailpit:v1.24}
					    container_name: %s-mailpit
					    environment:
					      MP_SMTP_AUTH_ACCEPT_ANY: "1"
					      MP_SMTP_AUTH_ALLOW_INSECURE: "1"
					    ports:
					      - "127.0.0.1:${MUGSUN_MAILPIT_UI_PORT:-8025}:8025"
					      - "127.0.0.1:${MUGSUN_MAILPIT_SMTP_PORT:-1025}:1025"
					    healthcheck:
					      test: ["CMD-SHELL", "wget -q --spider http://127.0.0.1:8025/livez || exit 1"]
					      interval: 5s
					      timeout: 3s
					      retries: 10
					""".formatted(req.artifactId()));
		}

		List<String> volumes = new ArrayList<>();
		if (db != null && "postgresql".equals(db.id())) {
			volumes.add("pg-data");
		}
		else if (db != null && "mysql".equals(db.id())) {
			volumes.add("mysql-data");
		}
		if (hasMinio) {
			volumes.add("minio-data");
		}
		if (hasPowerJob) {
			volumes.add("powerjob-data");
		}
		if (!volumes.isEmpty()) {
			sb.append("\nvolumes:\n");
			for (String v : volumes) {
				sb.append("  ").append(v).append(":\n");
			}
		}
		return sb.toString();
	}

	public static String buildBackendEnvExample(ResolvedGenerateRequest req, DatabaseSpec db) {
		StringBuilder sb = new StringBuilder("# 首次启动可执行 ./scripts/init-env.sh 自动生成 .env 与本机随机口令（切勿提交真实密码）\n");
		if (db != null) {
			sb.append("MUGSUN_DB_HOST=localhost\n");
			sb.append("MUGSUN_DB_PORT=").append(db.defaultPort()).append('\n');
			sb.append("MUGSUN_DB_NAME=mugsun\n");
			sb.append("MUGSUN_DB_USERNAME=mugsun\n");
			sb.append("MUGSUN_DB_PASSWORD=\n");
			if ("postgresql".equals(db.id())) {
				sb.append("MUGSUN_POSTGRES_SUPER_PASSWORD=\n");
			}
			else if ("mysql".equals(db.id())) {
				sb.append("MUGSUN_DB_ROOT_PASSWORD=\n");
			}
			else if ("dameng".equals(db.id()) || "kingbase".equals(db.id())) {
				sb.append("MUGSUN_DB_SCHEMA=").append("dameng".equals(db.id()) ? "MUGSUN" : "public").append('\n');
			}
		}
		sb.append("MUGSUN_REDIS_HOST=localhost\n");
		sb.append("MUGSUN_REDIS_PORT=6379\n");
		sb.append("MUGSUN_REDIS_PASSWORD=\n");
		sb.append("# 供 JetCache 早期启动读取（scripts/init-env.sh 自动与 MUGSUN_REDIS_PASSWORD 同步）\n");
		sb.append("REDIS_PASSWORD=\n");
		sb.append("REDIS_DB=3\n");

		if (req.hasInfraService("minio")) {
			sb.append("\n# RustFS 本地对象存储（S3 / MinIO 兼容；API :9000 / 控制台 :9001/rustfs/console/index.html）\n");
			sb.append("MUGSUN_MINIO_ROOT_USER=mugsunadmin\n");
			sb.append("MUGSUN_MINIO_ROOT_PASSWORD=\n");
			sb.append("MUGSUN_MINIO_BUCKET=mugsun\n");
		}
		if (req.hasInfraService("powerjob")) {
			sb.append("\n# PowerJob 5 本地调度服务（控制台 :7700）\n");
			sb.append("POWERJOB_ENABLED=true\n");
			sb.append("POWERJOB_SERVER=127.0.0.1:7700\n");
			sb.append("POWERJOB_APP_NAME=").append(req.artifactId()).append('\n');
			sb.append("POWERJOB_OPENAPI_PASSWORD=\n");
		}
		if (req.hasInfraService("observability")) {
			sb.append("\n# 全栈可观测套件（Grafana :3000 / Prometheus :9090 / Tempo :4318 / Loki :3100）\n");
			sb.append("MUGSUN_GRAFANA_USER=admin\n");
			sb.append("MUGSUN_GRAFANA_PASSWORD=\n");
			sb.append("MUGSUN_OTLP_ENABLED=true\n");
			sb.append("MUGSUN_OTLP_ENDPOINT=http://127.0.0.1:4318/v1/traces\n");
			sb.append("MUGSUN_LOG_FORMAT=json\n");
		}
		if (req.hasInfraService("mailpit")) {
			sb.append("\n# Mailpit 本地邮件调试（Web 收件箱 :8025 / SMTP :1025）\n");
			sb.append("SMTP_HOST=127.0.0.1\n");
			sb.append("SMTP_PORT=1025\n");
			sb.append("SMTP_USERNAME=dev@mugsun.local\n");
			sb.append("SMTP_PASSWORD=mailpit-dev\n");
		}
		return sb.toString();
	}

	public static boolean isContainerizedDatabase(DatabaseSpec db) {
		return db != null && ("postgresql".equals(db.id()) || "mysql".equals(db.id()));
	}

	public static String describeLocalInfraSummary(ResolvedGenerateRequest req, DatabaseSpec db) {
		if (!req.deliveryOptions().dockerCompose()) {
			return "未生成 Docker Compose（需自行准备数据库与 Redis）";
		}
		if (!req.infraServices().isEmpty()) {
			String selected = String.join(", ", req.infraServices());
			if (db != null && !isContainerizedDatabase(db)) {
				return selected + " + Redis（" + db.name().zh() + " 需外部实例）";
			}
			return selected;
		}
		if (isContainerizedDatabase(db)) {
			return "默认基础设施（" + db.name().zh() + " + Redis）";
		}
		String dbName = (db != null) ? db.name().zh() : "外部数据库";
		return "仅 Redis（" + dbName + " 需外部实例）";
	}

	public static void appendInfraReadmeSection(StringBuilder sb, ResolvedGenerateRequest req, Catalog catalog) {
		DatabaseSpec db = req.database();
		sb.append("\n## 本地服务与第三方集成说明\n\n");
		if (!req.deliveryOptions().dockerCompose()) {
			sb.append("- **当前未生成 Docker Compose 文件**：请自行准备数据库与 Redis 等外部基础设施；")
				.append("对象存储默认使用本地磁盘，PowerJob Worker 默认关闭。\n");
		}
		else if (req.infraServices().isEmpty()) {
			if (isContainerizedDatabase(db)) {
				sb.append("- **当前 Docker Compose 服务**：仅包含默认数据库（").append(db.name().zh())
					.append("）与 Redis；对象存储默认使用本地磁盘，PowerJob Worker 默认关闭。\n");
			}
			else {
				String dbName = (db != null) ? db.name().zh() : "目标数据库";
				sb.append("- **当前 Docker Compose 服务**：仅包含 Redis（").append(dbName)
					.append(" 请准备外部实例并在 `.env` 配置连接信息）；对象存储默认使用本地磁盘，PowerJob Worker 默认关闭。\n");
			}
		}
		else {
			if (db != null && !isContainerizedDatabase(db)) {
				sb.append("- **数据库说明**：Docker Compose 不内置 ").append(db.name().zh())
					.append(" 容器，仅启动 Redis 与下表所选服务；请在 `.env` 中配置外部数据库地址与凭据。\n\n");
			}
			sb.append("| 本地容器服务 | 控制台 / 访问地址 | 说明 |\n");
			sb.append("| --- | --- | --- |\n");
			for (String id : req.infraServices()) {
				InfraServiceSpec spec = catalog.infraService(id);
				if (spec == null) {
					continue;
				}
				String note = spec.consoleNote().zh();
				if ("powerjob".equals(id)) {
					note = "首次访问或在管理台「任务服务」登记应用 `" + req.artifactId() + "`；本地开发已开启延迟建连";
				}
				sb.append("| ").append(spec.name().zh())
					.append(" | `").append(spec.consoleUrl()).append("` | ")
					.append(note).append(" |\n");
			}
		}
		sb.append("\n> **说明**：短信（SMS4J）、云对象存储（阿里云/腾讯云/华为云/七牛/RustFS/S3）、社交登录（JustAuth）")
			.append("与外部大模型 API 均已内置 Java 适配代码，无需额外部署容器，按需在管理台配置凭据即可启用。\n");
	}

	private static String buildBackendCiYml(String bizArtifactId) {
		return """
				name: Backend CI

				on:
				  push:
				    branches: [ main ]
				  pull_request:

				jobs:
				  build-and-test:
				    runs-on: ubuntu-latest
				    steps:
				      - uses: actions/checkout@v4
				      - uses: actions/setup-java@v4
				        with:
				          distribution: temurin
				          java-version: '21'
				          cache: maven
				      - name: Compile and Fast Unit Tests
				        run: chmod +x mvnw && ./mvnw -B -pl %s,mugsun-boot-server -am -Pfast test
				""".formatted(bizArtifactId);
	}

	private static String buildBackendReadme(ResolvedGenerateRequest req, Catalog catalog, DatabaseSpec db,
			String bizArtifactId, String bizPackage) {
		StringBuilder sb = new StringBuilder();
		sb.append("# ").append(req.name()).append("\n\n");
		sb.append(req.description()).append("\n\n");
		sb.append("## 工程结构与定制参数\n\n");
		sb.append("- **业务扩展模块**：`").append(bizArtifactId).append("`（`").append(req.groupId()).append(':')
			.append(bizArtifactId).append(':').append(req.version()).append("`，扫描包 `").append(bizPackage)
			.append("`）\n");
		sb.append("- **数据库方言**：").append(db != null ? db.name().zh() : "PostgreSQL").append('\n');
		sb.append("- **已选可选模块**：").append(req.modules().isEmpty() ? "仅核心基座（core）"
				: String.join(", ", req.modules())).append('\n');
		sb.append("- **本地容器服务**：").append(describeLocalInfraSummary(req, db)).append('\n');
		sb.append("- **底层框架版本**：`mugsun-boot` ").append(catalog.platform().bootVersion())
			.append("（JDK ").append(catalog.platform().javaVersion())
			.append(" / Spring Boot ").append(catalog.platform().springBootVersion()).append("）\n\n");
		sb.append("## 快速验证\n\n```bash\n");
		if (req.deliveryOptions().dockerCompose()) {
			sb.append("./scripts/init-env.sh && docker compose up -d\n");
		}
		if (db != null && db.initScriptRequired()) {
			String initEnv = req.deliveryOptions().dockerCompose() ? "set -a && source .env && set +a && " : "";
			sb.append("# 首次启动前请先执行方言基线初始化脚本\n").append(initEnv).append("./scripts/init-db.sh\n\n");
		}
		sb.append("./mvnw -B -pl ").append(bizArtifactId).append(",mugsun-boot-server -am -Pfast test\n");
		if (req.deliveryOptions().dockerfile()) {
			sb.append("# 构建后端镜像\ndocker build .\n");
		}
		if (req.deliveryOptions().dockerCompose()) {
			sb.append("set -a && source .env && set +a && ./mvnw -pl mugsun-boot-server -am spring-boot:run\n```\n");
		}
		else {
			sb.append("./mvnw -pl mugsun-boot-server -am spring-boot:run\n```\n");
		}
		appendInfraReadmeSection(sb, req, catalog);
		if (!req.warnings().isEmpty()) {
			sb.append("\n## 重要提示\n\n");
			for (var w : req.warnings()) {
				sb.append("- **").append(w.code()).append("**：").append(w.message().get("zh")).append('\n');
			}
		}
		return sb.toString();
	}

}
