package com.mugsun.start;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import tools.jackson.databind.json.JsonMapper;

/** 与生成器输入契约相符的最小测试模板，不依赖同级仓库。 */
public final class TemplateFixtures {

	public static final String BOOT_DOCKER = """
			FROM maven AS build
			WORKDIR /build
			COPY mugsun-boot/pom.xml ./
			COPY mugsun-boot/mugsun-boot-track/ mugsun-boot-track/
			RUN --mount=type=cache,target=/root/.m2 mvn -pl mugsun-boot-server -am package; cp /build/mugsun-boot-server/target/mugsun-boot.jar /tmp/app.jar
			FROM runtime
			COPY --from=build /tmp/app.jar /app/
			""";

	public static final String PC_DOCKER = """
			FROM node AS build
			COPY package.json pnpm-lock.yaml ./
			RUN pnpm install --frozen-lockfile
			""";

	public static final String APP_PACKAGE = """
			{"name":"mugsun-app","version":"1.0.0","scripts":{
			  "check:boot":"node scripts/check-boot-contract.mjs",
			  "check:all":"node scripts/check-boot-contract.mjs && node scripts/check-skills.mjs"}}
			""";

	public static final String APP_CONTRACT = """
			import fs from 'node:fs'
			import path from 'node:path'
			const rootDir = process.cwd()
			const boot = path.resolve(rootDir, '../mugsun-boot/mugsun-boot-core/')
			const strict = process.argv.includes('--strict')
			function extractCoreBootEndpoints(rootDir) {
				const file = 'core/adapter/mugsun-boot.ts'
				const calls = [{ file: 'core/hooks/useDict.ts' }, { file: 'core/hooks/useDict.ts' }, { file: 'config/env.ts' }]
				if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').trim()) calls.push({ file })
				return calls
			}
			function check() {
				const adapterCalls = extractCoreBootEndpoints(rootDir)
				return { ok: true, matched: adapterCalls.length }
			}
			const res = check()
			if (!res.ok) process.exit(1)
			""";

	private TemplateFixtures() {
	}

	public static void boot(Path root) throws IOException {
		Files.createDirectories(root);
		Files.writeString(root.resolve("Dockerfile"), BOOT_DOCKER);
		for (String module : List.of("core", "gis", "track", "ai")) {
			Path pom = root.resolve("mugsun-boot-" + module + "/pom.xml");
			if (!Files.exists(pom)) {
				Files.createDirectories(pom.getParent());
				Files.writeString(pom, "<project/>");
			}
		}
	}

	public static String lock(String pkg) {
		var root = JsonMapper.builder().build().readTree(pkg);
		StringBuilder lock = new StringBuilder("lockfileVersion: '9.0'\nimporters:\n  .:\n");
		for (String group : List.of("dependencies", "devDependencies")) {
			if (root.has(group)) {
				lock.append("    ").append(group).append(":\n");
				root.path(group).properties().forEach(dep -> lock.append("      '").append(dep.getKey())
						.append("':\n        specifier: '").append(dep.getValue().asString())
						.append("'\n        version: '1.0.0'\n"));
			}
		}
		return lock.append("packages: {}\nsnapshots: {}\n").toString();
	}

	public static void pc(Path root) throws IOException {
		Files.writeString(root.resolve("Dockerfile"), PC_DOCKER);
		Files.writeString(root.resolve("pnpm-lock.yaml"), lock(Files.readString(root.resolve("package.json"))));
	}

	public static Map<String, String> skills() throws IOException {
		Map<String, String> files = new LinkedHashMap<>();
		try (var in = TemplateFixtures.class.getResourceAsStream("/app-skills.txt")) {
			for (String name : new String(in.readAllBytes(), StandardCharsets.UTF_8).lines().toList()) {
				files.put(".agents/skills/" + name + "/SKILL.md", name);
				files.put(".hbuilderx/uni-agent/skills/" + name + "/SKILL.md", name);
			}
		}
		return files;
	}

	public static void app(Path root) throws IOException {
		for (var file : skills().entrySet()) {
			Path path = root.resolve(file.getKey());
			Files.createDirectories(path.getParent());
			Files.writeString(path, file.getValue());
		}
		Files.createDirectories(root.resolve("scripts"));
		Files.writeString(root.resolve("package.json"), APP_PACKAGE);
		Files.writeString(root.resolve("scripts/check-boot-contract.mjs"), APP_CONTRACT);
	}
}
