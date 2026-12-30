package com.mugsun.start.generator;

import java.util.List;
import java.util.function.UnaryOperator;

import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.web.MugsunRequestException;

/** 只收窄上游守卫的原仓布局断言，保留扫描器、反例测试和所有已交付模块的强断言。 */
final class BootExportGuards {

	private BootExportGuards() {
	}

	static void adapt(VirtualProject project, String prefix, List<String> modules, ResolvedGenerateRequest req,
			boolean standalone) {
		String tests = prefix + "mugsun-boot-core/src/test/java/com/mugsun/boot/";
		String declared = "\"" + String.join("\", \"", modules) + "\"";
		edit(project, tests + "arch/RepoCleanliness", s -> s.replaceFirst(
				"\\.contains\\(\"mugsun-boot-core\", [^;]+\\);", ".containsExactlyInAnyOrder(" + declared + ");"));
		// 避免合法的 mugsun-boot-*-biz 被前缀扫描器当成平台模块。保留任意新模块的扫描和反例测试。
		String biz = req.artifactId() + "-biz";
		if (biz.startsWith("mugsun-boot-")) {
			edit(project, tests + "arch/ModuleSwitch", source -> {
				String anchor = "NON_MODULES = java.util.Set.of(";
				if (!source.contains(anchor)) {
					throw MugsunRequestException.templateUnavailable();
				}
				return source.replace(anchor, anchor + "\"" + biz + "\", ");
			});
		}
		// core 与可选模块拥有平台 Bean。biz 与 server 不属于上游平台源码扫描清单。
		adaptPlatform(project, tests, modules.subList(0, modules.size() - 2), req.hasModule("ai"),
				req.hasModule("track"), standalone, req.deliveryOptions().githubCi());
	}

	static void adaptPlatform(VirtualProject project, String tests, List<String> modules, boolean ai, boolean track,
			boolean standalone, boolean ci) {
		String platform = "\"" + String.join("\", \"", modules) + "\"";
		edit(project, tests + "arch/SpringComponentConstructor", s -> s.replaceFirst(
				"for \\(String module : MODULES\\)", "for (String module : List.of(" + platform + "))"));
		edit(project, tests + "arch/ModuleSwitch", s -> s.replaceFirst(
				"(?s)(EXPECTED = Map\\.of\\(.*?\\));",
				"$1.entrySet().stream().filter(e -> java.util.Set.of(" + platform + ").contains(e.getKey().split(\"/\")[0]))"
						+ ".collect(java.util.stream.Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));")
				.replace("containsAllEntriesOf(EXPECTED)", "isEqualTo(EXPECTED)"));

		if (!ai) {
			edit(project, tests + "security/CredentialRandomness", s -> s.replaceAll(
					",\\s*\"mugsun-boot-ai/[^\"]+\"", ""));
			edit(project, tests + "arch/SpiContract", s -> s.replaceFirst(
					"(?s)String mcpFilter = Files\\.readString\\(.*?assertThat\\(mcpFilter\\)[^\\n]*", ""));
		}
		if (!track) {
			// TrackDsAspect 随 Track 一同裁掉，核心五个切面仍须全部命中。
			edit(project, tests + "arch/AspectPointcutScope", s -> s.replace(
					"isGreaterThanOrEqualTo(6)", "isGreaterThanOrEqualTo(5)"));
			// SingleBaselineMigrationGuardTest 在最新 mugsun-boot 已原生解析 pom.xml <modules> 与目录存在性自适应，
			// 严禁对新版源码做脆弱正则改写；仅兼容未含 hasTrackModule 的历史 1.0/1.1 归档。
			edit(project, tests + "db/SingleBaselineMigration", BootExportGuards::legacySingleBaseline);
			for (String guard : List.of("DbaPerfIndexMigration", "SqlReservedWord",
					"V19TenantAuditChainMigration")) {
				edit(project, tests + "db/" + guard, BootExportGuards::coreMigrations);
			}
		}
		edit(project, tests + "arch/NoEnforcerSkip", s -> enforcer(s, standalone, ci));
	}

	private static String legacySingleBaseline(String source) {
		if (source.contains("hasTrackModule(")) {
			return source;
		}
		return source.replace("Files.isDirectory(dir.resolve(\"mugsun-boot-track\"))",
						"Files.isRegularFile(dir.resolve(\"pom.xml\"))")
				.replace("verifyAll(findRepoRoot())", "verifyAll(findRepoRoot(), false)")
				.replace("verifyAll(Path root) throws IOException {", """
						verifyAll(Path root) throws IOException {
								return verifyAll(root, true);
							}

							static List<String> verifyAll(Path root, boolean includeTrack) throws IOException {""")
				.replace("checkDialectGroup(root, TRACK_DIRS,", "if (includeTrack) checkDialectGroup(root, TRACK_DIRS,");
	}

	private static String coreMigrations(String source) {
		// 反例在临时目录仍构造完整 Track 数据。仅生产目录的校验选择主库方言。
		return source.replace("Files.isDirectory(dir.resolve(\"mugsun-boot-track\"))",
						"Files.isRegularFile(dir.resolve(\"pom.xml\"))")
				.replaceFirst("(?ms)^\\t@Test\\R\\t@DisplayName\\([^\\n]+\\)\\R\\tvoid trackDialectsHaveValidT5PerfIndexes\\(\\).*?^\\t}\\R", "")
				.replaceFirst("(?ms)^\\t\\tfor \\(String (?:dir|relDir) : TRACK_DIRS\\).*?^\\t\\t}\\R", "");
	}

	private static String enforcer(String source, boolean standalone, boolean ci) {
		String workflow = "root.resolve(\".github/workflows/ci.yml\")";
		if (!ci) {
			return source.replace(workflow + ", ", "").replace("模块 pom、CI 工作流与探针脚本", "模块 pom 与探针脚本");
		}
		if (standalone) {
			return source;
		}
		// 单独扫描组合根工作流，不遍历同级 frontend/mobile，也不放宽 backend 脚本的探针限制。
		return source.replace(workflow, "root.getParent().resolve(\".github/workflows/ci.yml\")")
				.replaceFirst("List<String> hits = scan\\(root, scanned\\);",
						"List<String> hits = scan(root, scanned);\n\t\thits.addAll(scan(root.getParent(), scanned, true));")
				.replace("static List<String> scan(Path root, List<Path> scanned) throws IOException {", """
						static List<String> scan(Path root, List<Path> scanned) throws IOException {
								return scan(root, scanned, false);
							}

							static List<String> scan(Path root, List<Path> scanned, boolean ciOnly) throws IOException {""")
				.replace("Files.walkFileTree(root,", "Files.walkFileTree(ciOnly ? root.resolve(\".github/workflows\") : root,");
	}

	private static void edit(VirtualProject project, String name, UnaryOperator<String> rewrite) {
		String path = name + "GuardTest.java";
		String source = project.readText(path);
		if (source != null) {
			String updated = rewrite.apply(source);
			if (!updated.equals(source)) {
				project.putText(path, updated);
			}
		}
	}

}
