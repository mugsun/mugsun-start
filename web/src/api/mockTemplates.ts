import type { GenerateRequest, Metadata } from './types'

type Coordinates = Required<Pick<GenerateRequest, 'groupId' | 'artifactId' | 'version' | 'name' | 'description'>>

function xmlEscape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

// The preview has no frontend lockfile. Match ProjectGeneratorService's non-frozen install.
export function renderCi(meta: Metadata, projectType: string, composite = false, fastTest = '') {
  const starter = projectType === 'starter-service'
  const standaloneBackend = !composite && !starter
  return [
    standaloneBackend ? 'name: Backend CI' : 'name: CI',
    '', 'on:', '  push:', '    branches: [ main ]', '  pull_request:', '', 'jobs:',
    composite ? '  backend:' : starter ? '  verify:' : '  build-and-test:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - uses: actions/setup-java@v4',
    '        with:',
    '          distribution: temurin',
    `          java-version: '${meta.platform.javaVersion}'`,
    '          cache: maven',
    starter ? '      - name: Build and Test' : '      - name: Compile and Fast Unit Tests',
    ...(composite ? ['        working-directory: backend'] : []),
    `        run: chmod +x mvnw && ${starter ? './mvnw -B verify' : fastTest}`,
    ...(projectType === 'fullstack' ? [
      '  frontend:',
      '    runs-on: ubuntu-latest',
      '    steps:',
      '      - uses: actions/checkout@v4',
      '      - uses: pnpm/action-setup@v4',
      '        with:',
      `          version: ${meta.platform.pnpmVersion}`,
      '      - uses: actions/setup-node@v4',
      '        with:',
      `          node-version: ${meta.platform.nodeVersion.match(/\d+/)?.[0]}`,
      '      - name: Install and Typecheck',
      '        working-directory: frontend',
      '        run: pnpm install --no-frozen-lockfile && pnpm typecheck'
    ] : []), ''
  ].join('\n')
}

// Keep the Java and Maven templates separate from ZIP path and delivery selection.
export function starterPom(req: Coordinates, meta: Metadata, dependencies: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
	xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
	xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
	<modelVersion>4.0.0</modelVersion>

	<parent>
		<groupId>org.springframework.boot</groupId>
		<artifactId>spring-boot-starter-parent</artifactId>
		<version>${meta.platform.springBootVersion}</version>
		<relativePath/>
	</parent>

	<groupId>${req.groupId}</groupId>
	<artifactId>${req.artifactId}</artifactId>
	<version>${req.version}</version>
	<name>${xmlEscape(req.name)}</name>
	<description>${xmlEscape(req.description)}</description>

	<properties>
		<java.version>${meta.platform.javaVersion}</java.version>
		<mugsun.version>${meta.platform.mugsunCoreVersion}</mugsun.version>
	</properties>

	<dependencyManagement>
		<dependencies>
			<dependency>
				<groupId>com.mugsun</groupId>
				<artifactId>mugsun-bom</artifactId>
				<version>\${mugsun.version}</version>
				<type>pom</type>
				<scope>import</scope>
			</dependency>
		</dependencies>
	</dependencyManagement>

	<dependencies>
${dependencies}
	</dependencies>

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
`
}

export function starterSources(pkg: string, appClass: string, artifactId: string, web: boolean) {
  const assertions = web ? `	@Autowired
	private JsonMapper jsonMapper;

	@Test
	void contextLoadsAndSerializesWithJackson3() {
		GreetingResponse response = this.greetingService.greet("Spring Boot 4");
		assertThat(response.message()).contains("Spring Boot 4");
		String json = this.jsonMapper.writeValueAsString(R.data(response));
		assertThat(json).contains("\\"success\\":true").contains("Spring Boot 4");
	}

` : `	@Test
	void contextLoads() {
		GreetingResponse response = this.greetingService.greet("Mugsun");
		assertThat(response.message()).contains("Mugsun");
	}

`
  return {
    app: `package ${pkg};

@org.springframework.boot.autoconfigure.SpringBootApplication
public class ${appClass} {

	public static void main(String[] args) {
		org.springframework.boot.SpringApplication.run(${appClass}.class, args);
	}

}
`,
    dto: `package ${pkg}.dto;

import java.time.Instant;

public record GreetingResponse(String service, String message, Instant timestamp) {
}
`,
    service: `package ${pkg}.service;

import java.time.Instant;

import ${pkg}.dto.GreetingResponse;
import org.springframework.stereotype.Service;

@Service
public class GreetingService {

	public GreetingResponse greet(String target) {
		String who = (target == null || target.isBlank()) ? "Mugsun" : target.trim();
		return new GreetingResponse("${artifactId}", "Hello, " + who + "!", Instant.now());
	}

}
`,
    controller: `package ${pkg}.controller;

${web ? 'import com.mugsun.core.tool.api.R;\n' : ''}import ${pkg}.dto.GreetingResponse;
import ${pkg}.service.GreetingService;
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
	public ${web ? 'R<GreetingResponse>' : 'GreetingResponse'} hello(@RequestParam(defaultValue = "Mugsun") String name) {
		return ${web ? 'R.data(this.greetingService.greet(name))' : 'this.greetingService.greet(name)'};
	}

}
`,
    tests: `package ${pkg};

${web ? 'import com.mugsun.core.tool.api.R;\n' : ''}import ${pkg}.dto.GreetingResponse;
import ${pkg}.service.GreetingService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
${web ? 'import tools.jackson.databind.json.JsonMapper;\n' : ''}
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
class ${appClass}Tests {

	@Autowired
	private GreetingService greetingService;

${assertions}}
`
  }
}

export function serverPom(meta: Metadata, bizMod: string, modules: string[], database: string, dependencies: string) {
  const excluded = new Set(meta.modules.filter((m) => !modules.includes(m.id)).flatMap((m) => m.serverSurefireExecutionsRemove ?? []))
  const executions: string[] = []
  if (modules.includes('ai') && !excluded.has('ai-disabled-it')) executions.push(`					<execution>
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
`)
  if (modules.includes('ai') && modules.includes('track') && !excluded.has('demo-accounts-it')) executions.push(`					<execution>
						<id>demo-accounts-it</id>
						<goals>
							<goal>test</goal>
						</goals>
						<configuration>
							<includes>
								<include>**/DemoAccountsApiTest.java</include>
							</includes>
							<environmentVariables>
								<MUGSUN_TEST_USE_SERVICES>\${demo.it.use.services}</MUGSUN_TEST_USE_SERVICES>
							</environmentVariables>
						</configuration>
					</execution>
`)
  return `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
	xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
	xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
	<modelVersion>4.0.0</modelVersion>
	<parent>
		<groupId>com.mugsun</groupId>
		<artifactId>mugsun-boot</artifactId>
		<version>${meta.platform.bootVersion}</version>
	</parent>

	<properties>
		<demo.it.use.services>false</demo.it.use.services>
	</properties>
	<artifactId>mugsun-boot-server</artifactId>
	<name>mugsun-boot-server</name>
	<description>Mugsun 定制装配壳（模块：${['core', bizMod, ...modules].join('+')}；方言：${database}）</description>

	<dependencies>
${dependencies}
	</dependencies>

	<build>
		<finalName>mugsun-boot</finalName>
		<plugins>
			<plugin>
				<groupId>org.apache.maven.plugins</groupId>
				<artifactId>maven-surefire-plugin</artifactId>
				<executions>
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
${executions.join('')}				</executions>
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
					<workingDirectory>\${maven.multiModuleProjectDirectory}</workingDirectory>
					<profiles>
						<profile>dev</profile>
					</profiles>
				</configuration>
			</plugin>
		</plugins>
	</build>
</project>
`
}

export function businessSources(req: Coordinates, meta: Metadata, pkg: string, bizMod: string, cls: string, auto: string) {
  return {
    pom: `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
	xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
	xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
	<modelVersion>4.0.0</modelVersion>

	<parent>
		<groupId>com.mugsun</groupId>
		<artifactId>mugsun-boot</artifactId>
		<version>${meta.platform.bootVersion}</version>
	</parent>

	<groupId>${req.groupId}</groupId>
	<artifactId>${bizMod}</artifactId>
	<version>${req.version}</version>
	<name>${bizMod}</name>
	<description>${xmlEscape(req.description)}</description>

	<dependencies>
		<dependency>
			<groupId>com.mugsun</groupId>
			<artifactId>mugsun-boot-core</artifactId>
			<version>${meta.platform.bootVersion}</version>
		</dependency>
		<dependency>
			<groupId>org.springframework.boot</groupId>
			<artifactId>spring-boot-starter-test</artifactId>
			<scope>test</scope>
		</dependency>
	</dependencies>
</project>
`,
    configuration: `package ${pkg};

import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.context.annotation.ComponentScan;

/**
 * 业务扩展模块自动装配入口：无需修改 {@code com.mugsun.boot.MugsunApplication}，
 * 通过 {@code AutoConfiguration.imports} 自动扫描注册本模块全部组件。
 */
@AutoConfiguration
@ComponentScan("${pkg}")
public class ${auto} {
}
`,
    dto: `package ${pkg}.dto;

import java.time.Instant;

public record BizInfoResponse(String module, String message, Instant timestamp) {
}
`,
    controller: `package ${pkg}.controller;

import java.time.Instant;

import cn.dev33.satoken.annotation.SaCheckLogin;
import com.mugsun.core.tool.api.R;
import ${pkg}.dto.BizInfoResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 业务扩展模块示例接口（默认要求登录后访问）。
 */
@RestController
@RequestMapping("/biz/info")
@SaCheckLogin
public class ${cls} {

	@GetMapping
	public R<BizInfoResponse> info() {
		return R.data(new BizInfoResponse("${bizMod}", "Business module ready", Instant.now()));
	}

}
`,
    tests: `package ${pkg}.controller;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;

import com.mugsun.core.tool.api.R;
import ${pkg}.dto.BizInfoResponse;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

class ${cls}Test {

	private final JsonMapper jsonMapper = JsonMapper.builder().findAndAddModules().build();

	@Test
	void returnsUnifiedEnvelopeAndSerializesWithJackson3() {
		${cls} controller = new ${cls}();
		R<BizInfoResponse> response = controller.info();
		assertThat(response.isSuccess()).isTrue();
		assertThat(response.getData().module()).isEqualTo("${bizMod}");

		String json = this.jsonMapper.writeValueAsString(response);
		assertThat(json).contains("\\"success\\":true").contains("${bizMod}");
	}

	@Test
	void registersAutoConfigurationImports() throws Exception {
		String resource = "META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports";
		try (InputStream in = getClass().getClassLoader().getResourceAsStream(resource)) {
			assertThat(in).isNotNull();
			String content = new String(in.readAllBytes(), StandardCharsets.UTF_8);
			assertThat(content).contains("${pkg}.${auto}");
		}
	}

}
`
  }
}
