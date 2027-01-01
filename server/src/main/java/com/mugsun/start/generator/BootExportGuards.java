package com.mugsun.start.generator;

import java.util.List;
import java.util.function.UnaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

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
		if (req.hasModule("ai")) {
			// 上游只扫描 mugsun-boot-* 且要求至少五个 POM。独选 AI 时也必须覆盖业务模块。
			String aiTests = prefix + "mugsun-boot-ai/src/test/java/com/mugsun/boot/ai/";
			edit(project, aiTests + "SpringAiSurface", source -> aiSurface(source, modules));
		}
		// 避免合法的 mugsun-boot-*-biz 被前缀扫描器当成平台模块。保留任意新模块的扫描和反例测试。
		String biz = req.artifactId() + "-biz";
		// core 与可选模块拥有平台 Bean。biz 与 server 不属于上游平台源码扫描清单。
		adaptPlatform(project, tests, modules.subList(0, modules.size() - 2), req.hasModule("ai"),
				req.hasModule("track"), standalone, req.deliveryOptions().githubCi(), biz);
	}

	static void adaptPlatform(VirtualProject project, String tests, List<String> modules, boolean ai, boolean track,
			boolean standalone, boolean ci, String biz) {
		// 嵌套泛型调用会令 AssertJ 在 Predicate 重载间歧义。先推导树类型，保留原相等断言。
		editFile(project, tests + "log/AuditMaskTest.java", s -> s.replace(
				"assertThat(FieldMaskContext.maskedRead(() -> om.valueToTree(user))).isEqualTo(masked);",
				"var maskedTree = FieldMaskContext.maskedRead(() -> om.valueToTree(user));\n"
						+ "\t\t\tassertThat(maskedTree).isEqualTo(masked);"));
		String platform = "\"" + String.join("\", \"", modules) + "\"";
		edit(project, tests + "arch/SpringComponentConstructor", s -> s.replaceFirst(
				"for \\(String module : MODULES\\)", "for (String module : List.of(" + platform + "))"));
		edit(project, tests + "arch/ModuleSwitch", source -> {
			String updated = together(source,
					new Change("(" + anchor("EXPECTED = Map.of(") + "[^;]*?\\))\\s*;", 1,
							"$1.entrySet().stream().filter(e -> java.util.Set.of(" + platform + ").contains(e.getKey().split(\"/\")[0]))"
									+ ".collect(java.util.stream.Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));"),
					once("containsAllEntriesOf(EXPECTED)", "isEqualTo(EXPECTED)"));
			String nonModules = "NON_MODULES = java.util.Set.of(";
			return biz.startsWith("mugsun-boot-")
					? together(updated, once(nonModules, nonModules + "\"" + biz + "\", ")) : updated;
		});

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
			// 2.0.0+ 的 SQL AST 守卫由 SqlAstMigrationHelper 统一读取主库与埋点库迁移；裁掉 Track 时收窄至 6 个主库方言。
			editFile(project, tests + "db/SqlAstMigrationHelper.java",
					s -> together(s, once("for (boolean track : List.of(false, true))",
							"for (boolean track : List.of(false))")));
			edit(project, tests + "db/SqlAstMigration",
					s -> together(s, once("assertThat(baselines).hasSize(8);",
							"assertThat(baselines).hasSize(6);")));
			for (String guard : List.of("DbaPerfIndexMigration", "SqlReservedWord",
					"V19TenantAuditChainMigration")) {
				edit(project, tests + "db/" + guard, source -> coreMigrations(source, guard));
			}
		}
		edit(project, tests + "arch/NoEnforcerSkip", s -> enforcer(s, standalone, ci));
	}

	private static String legacySingleBaseline(String source) {
		if (Pattern.compile(anchor("hasTrackModule(")).matcher(source).find()) {
			return source;
		}
		return together(source,
				once("Files.isDirectory(dir.resolve(\"mugsun-boot-track\"))", "Files.isRegularFile(dir.resolve(\"pom.xml\"))"),
				once("verifyAll(findRepoRoot())", "verifyAll(findRepoRoot(), false)"),
				once("verifyAll(Path root) throws IOException {", """
						verifyAll(Path root) throws IOException {
								return verifyAll(root, true);
							}

							static List<String> verifyAll(Path root, boolean includeTrack) throws IOException {"""),
				once("checkDialectGroup(root, TRACK_DIRS,", "if (includeTrack) checkDialectGroup(root, TRACK_DIRS,"));
	}

	private static String coreMigrations(String source, String guard) {
		// 2.0.0+ 的 SqlReservedWordGuardTest 改为直接消费 SqlAstMigrationHelper.migrations()，由上方 Helper 收窄。
		if ("SqlReservedWord".equals(guard) && source.contains("SqlAstMigrationHelper")) {
			return source;
		}
		// 反例在临时目录仍构造完整 Track 数据。仅生产目录的校验选择主库方言。
		Change root = once("Files.isDirectory(dir.resolve(\"mugsun-boot-track\"))",
				"Files.isRegularFile(dir.resolve(\"pom.xml\"))");
		// V19 只校验主库，部分快照仅在向上查找仓库根目录时引用 Track。
		if ("V19TenantAuditChainMigration".equals(guard) && !source.contains("TRACK_DIRS")) {
			return together(source, root);
		}
		String block = "DbaPerfIndexMigration".equals(guard)
				? "@Test\\s+@DisplayName\\s*\\([^\\n]+\\)\\s+void\\s+trackDialectsHaveValidT5PerfIndexes\\s*\\(\\s*\\)"
				: "for\\s*\\(\\s*String\\s+(?:dir|relDir)\\s*:\\s*TRACK_DIRS\\s*\\)";
		return together(source, root,
				new Change("(?ms)^(\\h*)" + block + "[^;{}]*\\{.*?^\\1}\\h*(?:\\R|\\z)", 1, ""));
	}

	private static String enforcer(String source, boolean standalone, boolean ci) {
		String workflow = "root.resolve(\".github/workflows/ci.yml\")";
		if (!ci) {
			String path = anchor(workflow);
			return together(source, new Change(path + "\\s*,\\s*|,\\s*" + path + "(?=\\s*\\))", 1, ""))
					.replace("模块 pom、CI 工作流与探针脚本", "模块 pom 与探针脚本");
		}
		if (standalone) {
			return source;
		}
		// 单独扫描组合根工作流，不遍历同级 frontend/mobile，也不放宽 backend 脚本的探针限制。
		// 反例测试也调用同一个 scan，仅给真实仓库检查追加组合根工作流。
		String repoScan = "(" + anchor("void noPomSkipsEnforcer()") + "[^{;]*\\{[^{}]*?"
				+ anchor("List<String> hits = scan(root, scanned);") + ")";
		return together(source,
				once(workflow, "root.getParent().resolve(\".github/workflows/ci.yml\")"),
				new Change(repoScan, 1, "$1\n\t\thits.addAll(scan(root.getParent(), scanned, true));"),
				once("static List<String> scan(Path root, List<Path> scanned) throws IOException {", """
						static List<String> scan(Path root, List<Path> scanned) throws IOException {
								return scan(root, scanned, false);
							}

							static List<String> scan(Path root, List<Path> scanned, boolean ciOnly) throws IOException {"""),
				once("Files.walkFileTree(root,", "Files.walkFileTree(ciOnly ? root.resolve(\".github/workflows\") : root,"));
	}

	// 优先跳过注释、文本块和字面量，避免已注释的旧断言掩盖真实源码漂移。
	private static final Pattern AI_TOKENS = Pattern.compile(
			"(?s:/\\*.*?\\*/|\"\"\".*?\"\"\")|//[^\\r\\n]*|\"(?:\\\\.|[^\"\\\\])*+\"|'(?:\\\\.|[^'\\\\])*+'"
					+ "|(?<filter>" + anchor("&& d.getFileName().toString().startsWith(\"mugsun-boot-\")") + ")"
					+ "|(?<count>(?<![\\w$.])" + anchor("assertThat(poms).hasSizeGreaterThan(4);") + ")");

	private static String aiSurface(String source, List<String> modules) {
		String expected = "assertThat(poms).containsExactlyInAnyOrder(root.resolve(\"pom.xml\"), "
				+ modules.stream().map(name -> "root.resolve(\"" + name + "/pom.xml\")")
						.collect(Collectors.joining(", ")) + ");";
		Matcher tokens = AI_TOKENS.matcher(source);
		var result = new StringBuilder();
		int filters = 0;
		int counts = 0;
		while (tokens.find()) {
			if (tokens.start("filter") >= 0) {
				filters++;
				tokens.appendReplacement(result, "");
			}
			else if (tokens.start("count") >= 0) {
				counts++;
				tokens.appendReplacement(result, Matcher.quoteReplacement(expected));
			}
		}
		if (filters != 1 || counts != 1) {
			throw MugsunRequestException.templateUnavailable();
		}
		return tokens.appendTail(result).toString();
	}

	private record Change(String regex, int expected, String replacement) {
	}

	// 锚点只允许 Java 词法单元之间的空白变化，字符串字面量必须完整匹配。
	private static String anchor(String snippet) {
		return Pattern.compile("\"[^\"]*\"|\\w+|&&|\\S").matcher(snippet).results()
				.map(token -> Pattern.quote(token.group())).collect(Collectors.joining("\\s*"));
	}

	private static Change once(String snippet, String replacement) {
		return new Change(anchor(snippet), 1, Matcher.quoteReplacement(replacement));
	}

	/** 所有锚点均按原文计数，失败时 editFile 不会提交任何中间结果。 */
	private static String together(String source, Change... changes) {
		var patterns = new java.util.ArrayList<Pattern>();
		for (Change change : changes) {
			Pattern pattern = Pattern.compile(change.regex());
			if (pattern.matcher(source).results().limit(change.expected() + 1L).count() != change.expected()) {
				throw MugsunRequestException.templateUnavailable();
			}
			patterns.add(pattern);
		}
		String result = source;
		for (int i = 0; i < changes.length; i++) {
			result = patterns.get(i).matcher(result).replaceAll(changes[i].replacement());
		}
		return result;
	}

	private static void edit(VirtualProject project, String name, UnaryOperator<String> rewrite) {
		editFile(project, name + "GuardTest.java", rewrite);
	}

	private static void editFile(VirtualProject project, String path, UnaryOperator<String> rewrite) {
		String source = project.readText(path);
		if (source != null) {
			String updated = rewrite.apply(source);
			if (!updated.equals(source)) {
				project.putText(path, updated);
			}
		}
	}

}
