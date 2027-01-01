package com.mugsun.start.generator;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import com.mugsun.start.TemplateFixtures;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.source.ArchiveExtractor;
import com.mugsun.start.source.SourceArchiveProvider;
import com.mugsun.start.source.SourceSnapshot;
import com.mugsun.start.web.MugsunRequestException;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.yaml.snakeyaml.Yaml;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
class ExportMatrixTests {

	private static final String CI = ".github/workflows/ci.yml";
	private static final String PC_PACKAGE = """
			{"packageManager":"pnpm@10.0.0+sha512.abc",
			 "dependencies":{"vue":"v1","cesium":"v1","@mugsun/track-web":"v1","@vue-flow/core":"v1"}}
			""";
	private static final String PC_DOCKER = """
			FROM node AS build
			ENV CI=true
			RUN npm install -g pnpm@11
			COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
			RUN if [ -n "$NPM_REGISTRY" ]; then pnpm install --frozen-lockfile --ignore-scripts; \\
			    else pnpm install --frozen-lockfile --ignore-scripts; fi
			COPY . .
			""";

	@TempDir
	Path tmp;

	@Autowired
	private CatalogRepository catalog;

	@Autowired
	private GenerateRequestValidator validator;

	@Autowired
	private ProjectGeneratorService generator;

	private final MugsunStartProperties props = new MugsunStartProperties();
	private SourceArchiveProvider provider;

	@BeforeEach
	void setup() throws IOException {
		Path boot = this.tmp.resolve("boot");
		TemplateFixtures.boot(boot);
		Files.writeString(boot.resolve("pom.xml"), "<project><modules></modules></project>");
		Files.writeString(boot.resolve(".dockerignore"), "stale");
		Files.createDirectories(boot.resolve("scripts"));
		Files.writeString(boot.resolve("scripts/pg-enable-log-partitions.sql"), "-- partitions");
		Files.writeString(boot.resolve("scripts/check-banned-dependencies.sh"), "# probe");
		Path ai = boot.resolve("mugsun-boot-ai/src/test/java/com/mugsun/boot/ai/SpringAiSurfaceGuardTest.java");
		Files.createDirectories(ai.getParent());
		Files.writeString(ai, """
				dirs.filter(d -> Files.isRegularFile(d.resolve("pom.xml")) && d.getFileName().toString().startsWith("mugsun-boot-"))
				assertThat(poms).hasSizeGreaterThan(4);
				""");
		Path pc = Files.createDirectories(this.tmp.resolve("pc"));
		Files.writeString(pc.resolve("package.json"), PC_PACKAGE);
		Files.writeString(pc.resolve("Dockerfile"), PC_DOCKER);
		Files.writeString(pc.resolve("pnpm-workspace.yaml"), "packages: []\n");
		this.props.getSources().getBoot().setLocalDir(boot.toString());
		this.props.getSources().getPc().setLocalDir(pc.toString());
		this.provider = new SourceArchiveProvider(this.props, this.catalog);
	}

	static Stream<Arguments> selections() {
		return Stream.of("", "gis", "track", "ai", "gis,track", "gis,ai", "track,ai", "gis,track,ai")
				.flatMap(modules -> Stream.of(true, false).flatMap(ci -> Stream.of(
						Arguments.of("backend", modules, ci, false),
						Arguments.of("fullstack", modules, ci, true),
						Arguments.of("fullstack", modules, ci, false))));
	}

	@ParameterizedTest(name = "{0} [{1}] ci={2} pcLock={3}")
	@MethodSource("selections")
	void pomDockerAndFastTestsUseTheSameReactor(String type, String selection, boolean ci, boolean locked)
			throws Exception {
		boolean combined = type.equals("fullstack");
		List<String> modules = selection.isEmpty() ? List.of() : List.of(selection.split(","));
		boolean full = modules.size() == this.catalog.get().modules().size();
		if (locked) {
			Files.writeString(this.tmp.resolve("pc/pnpm-lock.yaml"), TemplateFixtures.lock(PC_PACKAGE));
		}
		var raw = new GenerateRequest();
		raw.setArtifactId("billing");
		raw.setProjectType(type);
		if (!modules.isEmpty()) {
			raw.setModules(modules);
		}
		var delivery = new GenerateRequest.DeliveryOptions();
		delivery.setGithubCi(ci);
		raw.setDeliveryOptions(delivery);
		var request = this.validator.validateAndResolve(raw);
		var snapshot = this.provider.snapshot(combined ? List.of("boot", "pc") : List.of("boot"));
		var project = this.generator.generate(request, snapshot);
		var expected = new ArrayList<>(List.of("mugsun-boot-core"));
		modules.forEach(id -> expected.add(this.catalog.get().module(id).bootModuleDir()));
		expected.addAll(List.of("billing-biz", "mugsun-boot-server"));
		assertBackend(project, combined ? "backend/" : "", expected);
		assertInstructions(project, combined, ci, locked);
		if (combined) {
			assertFrontend(project, locked, full);
			String pnpm = this.catalog.get().platform().pnpmVersion();
			if (ci) {
				assertThat(project.readText(CI)).contains("version: " + pnpm + "\n");
			}
			assertThat(project.readText("frontend/package.json")).contains("\"pnpm@" + pnpm + "\"").doesNotContain("sha512.abc");
			assertThat(project.warnings().stream().filter(w -> "PC_LOCKFILE_MISSING".equals(w.code())))
					.hasSize(locked ? 0 : 1);
			assertThat(project.readText("README.md").contains("PC_LOCKFILE_MISSING")).isEqualTo(!locked);
		}
	}

	private static void assertBackend(VirtualProject project, String prefix, List<String> expected) {
		String pom = project.readText(prefix + "pom.xml");
		assertThat(Pattern.compile("<module>([^<]+)</module>").matcher(pom).results()
				.map(m -> m.group(1))).containsExactlyElementsOf(expected);
		String docker = project.readText(prefix + "Dockerfile");
		var copies = new ArrayList<>(List.of("COPY pom.xml ./"));
		var ignore = new ArrayList<>(List.of("**", "!pom.xml"));
		for (String module : expected) {
			copies.add("COPY " + module + "/ " + module + "/");
			ignore.add("!" + module + "/pom.xml");
			ignore.add("!" + module + "/src/**");
			assertThat(project.contains(prefix + module + "/pom.xml")).isTrue();
		}
		assertThat(docker.lines().filter(line -> line.startsWith("COPY ") && !line.contains("--from=")))
				.containsExactlyElementsOf(copies);
		assertThat(docker).contains("-pl " + String.join(",", expected) + " -am package")
				.doesNotContain("COPY mugsun-boot/");
		for (String file : List.of(".dockerignore", "Dockerfile.dockerignore")) {
			assertThat(project.readText(prefix + file).lines()).containsExactlyElementsOf(ignore);
		}
		assertThat(project.readText(prefix + "scripts/pg-enable-log-partitions.sql")).isEqualTo("-- partitions");
		String ai = project.readText(prefix
				+ "mugsun-boot-ai/src/test/java/com/mugsun/boot/ai/SpringAiSurfaceGuardTest.java");
		if (expected.contains("mugsun-boot-ai")) {
			assertThat(ai).contains("containsExactlyInAnyOrder(root.resolve(\"pom.xml\")")
					.doesNotContain("hasSizeGreaterThan(4)", "startsWith(\"mugsun-boot-\")");
			for (String module : expected) {
				assertThat(ai).contains("root.resolve(\"" + module + "/pom.xml\")");
			}
		}
		else {
			assertThat(ai).isNull();
		}
	}

	private static void assertInstructions(VirtualProject project, boolean combined, boolean ci, boolean locked) {
		String fast = "./mvnw -B -pl billing-biz,mugsun-boot-server -am -Pfast test";
		assertThat(project.readText("README.md")).contains((combined ? "cd backend && " : "") + fast,
				combined ? "docker build backend" : "docker build .");
		assertThat(project.contains(CI)).isEqualTo(ci);
		assertThat(project.contains("backend/" + CI)).isFalse();
		if (ci) {
			String workflow = project.readText(CI);
			assertThat(workflow).contains(fast);
			assertThat(workflow.contains("working-directory: backend")).isEqualTo(combined);
			Map<?, ?> parsed = new Yaml().load(workflow);
			assertThat(((Map<?, ?>) parsed.get("jobs")).containsKey("frontend")).isEqualTo(combined);
			if (combined) {
				assertThat(workflow.contains("frontend/pnpm-lock.yaml")).isEqualTo(locked);
				assertThat(workflow).contains(locked ? "pnpm install --frozen-lockfile"
						: "pnpm install --no-frozen-lockfile");
			}
		}
	}

	private void assertFrontend(VirtualProject project, boolean locked, boolean full) {
		assertThat(project.contains("frontend/pnpm-lock.yaml")).isEqualTo(locked);
		String pc = project.readText("frontend/Dockerfile");
		assertThat(pc).contains("COPY package.json " + (locked ? "pnpm-lock.yaml " : "")
				+ "pnpm-workspace.yaml ./");
		assertThat(pc.contains("pnpm-lock.yaml")).isEqualTo(locked);
		assertThat(pc.lines().filter(line -> line.contains("pnpm install "))).hasSize(2)
				.allMatch(line -> line.contains((locked ? "--frozen" : "--no-frozen") + "-lockfile --ignore-scripts"));
		String pinned = "pnpm@" + this.catalog.get().platform().pnpmVersion();
		assertThat(pc).contains("npm install -g " + pinned + "\n");
		if (full && locked) {
			assertThat(project.readText("frontend/pnpm-lock.yaml")).isEqualTo(TemplateFixtures.lock(PC_PACKAGE));
			assertThat(pc).isEqualTo(PC_DOCKER.replace("pnpm@11", pinned));
		}
	}

	@Test
	void frozenInstallFollowsScopedAliasesPeersAndTransitiveEdges() throws Exception {
		String pkg = """
				{"dependencies":{"widget":"npm:@example/ui@1.0.0"}}
				""";
		String lock = """
				lockfileVersion: '9.0'
				importers:
				  .:
				    dependencies:
				      widget:
				        specifier: 'npm:@example/ui@1.0.0'
				        version: '@example/ui@1.0.0(vue@3.0.0)'
				packages:
				  '@example/ui@1.0.0':
				    resolution: {tarball: 'https://registry.example.test/ui.tgz'}
				  vue@3.0.0:
				    resolution: {tarball: 'https://registry.example.test/vue.tgz'}
				snapshots:
				  '@example/ui@1.0.0(vue@3.0.0)':
				    dependencies: {vue: 3.0.0}
				  vue@3.0.0: {}
				""";
		Files.writeString(this.tmp.resolve("pc/package.json"), pkg);
		Files.writeString(this.tmp.resolve("pc/Dockerfile"), TemplateFixtures.PC_DOCKER
				.replace("RUN corepack enable && corepack prepare pnpm@11 --activate\n", ""));
		Path path = this.tmp.resolve("pc/pnpm-lock.yaml");
		Files.writeString(path, lock);
		var raw = new GenerateRequest();
		raw.setProjectType("fullstack");
		var resolved = this.validator.validateAndResolve(raw);
		var result = this.generator.generate(resolved, this.provider.snapshot(List.of("boot", "pc")));
		assertThat(result.readText("frontend/pnpm-lock.yaml")).isEqualTo(lock);
		assertThat(result.readText("frontend/Dockerfile"))
				.contains("RUN npm install --global pnpm@" + this.catalog.get().platform().pnpmVersion() + "\n");
		for (String bad : List.of(lock.replace("vue@3.0.0: {}", "vue@3.0.1: {}"),
				lock.replace("version: '@example/ui@1.0.0(vue@3.0.0)'", "version: 'vue@3.0.0'"),
				lock.replace("version: '@example/ui@1.0.0(vue@3.0.0)'", "version: '@example/ui@1.0.0'"))) {
			Files.writeString(path, bad);
			assertThatThrownBy(() -> this.generator.generate(resolved, this.provider.snapshot(List.of("boot", "pc"))))
					.isInstanceOf(MugsunRequestException.class).hasMessage("TEMPLATE_UNAVAILABLE");
		}
	}

	@ParameterizedTest
	@ValueSource(booleans = { false, true })
	void releasedPcArchiveAlwaysRequiresALock(boolean allModules) throws Exception {
		var raw = new GenerateRequest();
		raw.setProjectType("fullstack");
		raw.setModules(allModules ? List.of("gis", "track", "ai") : List.of());
		var boot = this.provider.requireArchive("boot");
		var sources = this.props.getSources();
		sources.setMode("archive-dir");
		sources.setArchiveDir(this.tmp.toString());
		sources.setCacheDir(this.tmp.resolve("cache").toString());
		Path tar = this.tmp.resolve("mugsun-pc.tar.gz");
		var files = new java.util.LinkedHashMap<>(Map.of("package.json", PC_PACKAGE,
				"Dockerfile", PC_DOCKER, "pnpm-workspace.yaml", "packages: []\n"));
		String valid = TemplateFixtures.lock(PC_PACKAGE);
		files.put(".pnpm-store/v1/cache", "v1");
		for (String lock : List.of("", "packages: {}\nsnapshots: {}", valid,
				valid.replace("  'vue@1.0.0':\n", "  'other@1.0.0':\n"),
				valid.replace("  'vue@1.0.0': {}", "  'other@1.0.0': {}"),
				valid.substring(0, valid.indexOf("packages:")) + "packages: {}\nsnapshots: {}\n")) {
			if (!lock.isEmpty()) {
				files.put("pnpm-lock.yaml", lock);
			}
			TemplateFixtures.createTarGz(tar, "pc/", files);
			sources.getPc().setSha256(ArchiveExtractor.sha256Hex(tar));
			var pc = this.provider.requireArchive("pc");
			assertThat(pc.mode()).isEqualTo("release");
			var snapshot = new SourceSnapshot(Map.of("boot", boot, "pc", pc), "v1");
			var resolved = this.validator.validateAndResolve(raw);
			assertThat(pc.listEntries()).noneMatch(e -> e.path().startsWith(".pnpm-store/"));
			if (lock.equals(valid)) {
				var project = this.generator.generate(resolved, snapshot);
				String pnpm = this.catalog.get().platform().pnpmVersion();
				assertThat(project.readText("frontend/Dockerfile"))
						.contains("pnpm install --frozen-lockfile", "npm install -g pnpm@" + pnpm + "\n");
				assertThat(project.readText("frontend/package.json")).contains("\"pnpm@" + pnpm + "\"");
				assertThat(project.readText(CI)).contains("version: " + pnpm + "\n");
			}
			else {
				assertThatThrownBy(() -> this.generator.generate(resolved, snapshot))
						.isInstanceOf(MugsunRequestException.class).hasMessage("TEMPLATE_UNAVAILABLE");
			}
		}
	}

	private VirtualProject backend(boolean docker) {
		var raw = new GenerateRequest();
		raw.setArtifactId("billing");
		raw.setProjectType("backend");
		raw.setModules(List.of("ai"));
		var options = new GenerateRequest.DeliveryOptions();
		options.setDockerfile(docker);
		raw.setDeliveryOptions(options);
		return this.generator.generate(this.validator.validateAndResolve(raw), this.provider.snapshot(List.of("boot")));
	}

	@ParameterizedTest
	@ValueSource(booleans = { true, false })
	void validatesReactorIndependentlyOfDocker(boolean docker) throws Exception {
		Path pom = this.tmp.resolve("boot/pom.xml");
		String valid = """
				<project xmlns="http://maven.apache.org/POM/4.0.0">
				  <!-- <modules><module>ghost</module></modules> -->
				  <modules
				      data-fixture="v1" >
				    <module> mugsun-boot-track </module>
				  </modules>
				  <build><plugins><plugin><configuration><modules>other</modules></configuration></plugin></plugins></build>
				</project>
				""";
		Files.writeString(pom, valid);
		var project = backend(docker);
		assertThat(project.contains("Dockerfile")).isEqualTo(docker);
		assertThat(project.readText("pom.xml"))
				.contains("<module>mugsun-boot-core</module>", "<module>mugsun-boot-ai</module>",
						"<module>billing-biz</module>", "<module>mugsun-boot-server</module>", "<modules>other</modules>")
				.doesNotContain("mugsun-boot-track");
		for (String bad : List.of("<project/>", "<project><modules>", "<project><modules/><modules/></project>",
				"<project><profile><modules/></profile></project>", "<project><modules>invalid</modules></project>",
				"<project><modules><module>unknown</module></modules></project>",
				"<project><modules/><profiles><profile><modules><module>mugsun-boot-gis</module></modules></profile></profiles></project>",
				"<!DOCTYPE project [<!ENTITY a 'v1'>]><project><modules/>&a;</project>")) {
			Files.writeString(pom, bad);
			assertThatThrownBy(() -> backend(docker)).as(bad)
					.isInstanceOf(MugsunRequestException.class).hasMessage("TEMPLATE_UNAVAILABLE");
		}
		Files.writeString(pom, valid);
		Files.delete(this.tmp.resolve("boot/mugsun-boot-ai/pom.xml"));
		assertThatThrownBy(() -> backend(docker)).isInstanceOf(MugsunRequestException.class)
				.hasMessage("TEMPLATE_UNAVAILABLE");
	}

	@Test
	void whitespaceCannotBypassMissingOrUnprunedModuleChecks() throws Exception {
		Path pom = this.tmp.resolve("boot/pom.xml");
		Files.writeString(pom, "<project><modules ><module>mugsun-boot-track</module></modules></project>");
		var project = backend(false);
		assertThat(project.readText("pom.xml")).doesNotContain("mugsun-boot-track");
		assertThat(project.contains("Dockerfile")).isFalse();
		project.putText("mugsun-boot-track/pom.xml", "<project/>");
		assertThatThrownBy(() -> BootReactor.rewrite(project, "",
				List.of("mugsun-boot-core", "mugsun-boot-ai", "billing-biz", "mugsun-boot-server"),
				List.of("mugsun-boot-track/")))
				.isInstanceOf(MugsunRequestException.class).hasMessage("TEMPLATE_UNAVAILABLE");
		Files.writeString(pom, "<project><modules >");
		assertThatThrownBy(() -> backend(false)).isInstanceOf(MugsunRequestException.class)
				.hasMessage("TEMPLATE_UNAVAILABLE");
		Files.writeString(pom, "<project><modules ><module>mugsun-boot-core</module></modules></project>");
		Files.delete(this.tmp.resolve("boot/mugsun-boot-core/pom.xml"));
		assertThatThrownBy(() -> backend(false)).isInstanceOf(MugsunRequestException.class)
				.hasMessage("TEMPLATE_UNAVAILABLE");
	}

	@Test
	void dialectImportKeepsInlineCommentWhenReplacingValue() {
		var cases = Map.of(
				"other.yml # keep defaults", List.of("# keep defaults"),
				"# keep key\n      - other.yml", List.of("# keep key"),
				"[other.yml] # keep flow", List.of("# keep flow"),
				"# keep key\n      [other.yml] # keep flow", List.of("# keep key", "# keep flow"));
		cases.forEach((source, comments) -> {
			String output = DialectImports.inject("spring:\n  config:\n    import: " + source + "\n");
			comments.forEach(comment -> assertThat(output).as(source).containsOnlyOnce(comment));
			assertThat(DialectImports.inject(output)).as(source).isEqualTo(output);
		});
	}

	@Test
	void dialectImportIsRealOrderedAndIdempotent() throws Exception {
		String resource = "mugsun-boot-core/src/main/resources/application.yml";
		Path app = this.tmp.resolve("boot").resolve(resource);
		Files.createDirectories(app.getParent());
		String dialect = "optional:classpath:mugsun-dialect.yml";
		String local = "optional:file:./config/application-local.yml";
		for (String source : List.of("", "# mugsun-dialect.yml\n", "# mugsun-dialect.yml\nother: value\n",
				"spring:\n", "spring: {config: {}}", "spring:\n  application:\n    name: v1",
				"spring:\n  config:\n    import: \"other.yml," + local + "\" # mugsun-dialect.yml",
				"spring:\n  config:\n    import: []", "spring:\n  config:\n    import: 'other.yml," + local + "'",
				"spring: {config: {import: [\"other.yml\", '" + local + "']}}",
				"spring:\n  config:\n    import:\n      - other.yml\n      - '" + local + "'\n      - " + dialect,
				"spring:\n  config:\n    import: ['" + dialect + "', '" + dialect + "']",
				"message: mugsun-dialect.yml\n---\nspring:\n  config:\n    activate:\n      on-profile: test\n")) {
			Files.writeString(app, source);
			String output = backend(false).readText(resource);
			List<Object> docs = new ArrayList<>();
			new Yaml().loadAll(output).forEach(docs::add);
			var spring = (Map<?, ?>) ((Map<?, ?>) docs.getFirst()).get("spring");
			var config = (Map<?, ?>) spring.get("config");
			assertThat(config.get("import")).as(source).isEqualTo(source.contains("other.yml")
					? List.of("other.yml", dialect, local) : List.of(dialect));
			assertThat(docs).hasSize(source.contains("---") ? 2 : 1);
			assertThat(DialectImports.inject(output)).as(source).isEqualTo(output);
		}
		Map<?, ?> flat = new Yaml().load(DialectImports.inject("spring.config.import: '" + local + "'"));
		assertThat(flat.get("spring.config.import")).isEqualTo(List.of(dialect, local));
		assertThat(flat.containsKey("spring")).isFalse();
		for (String bad : List.of("spring: [", "spring: invalid", "spring: {config: {import: {invalid: v1}}}",
				"spring.config.import: []\nspring: {config: {import: []}}",
				"spring:\n  config:\n    import: []\n    import: []")) {
			Files.writeString(app, bad);
			assertThatThrownBy(() -> backend(false)).isInstanceOf(MugsunRequestException.class)
					.hasMessage("TEMPLATE_UNAVAILABLE");
		}
	}

	@Test
	void trackGuardChangesRequireBothRootDetectionAndScan() throws Exception {
		Path guards = this.tmp.resolve("boot/mugsun-boot-core/src/test/java/com/mugsun/boot/db");
		Files.createDirectories(guards);
		for (String guard : List.of("DbaPerfIndexMigration", "SqlReservedWord", "V19TenantAuditChainMigration")) {
			String block = guard.startsWith("Dba")
					? "  @Test\n  @DisplayName(\"v1\")\n  void trackDialectsHaveValidT5PerfIndexes()"
					: "  for\t(String dir : TRACK_DIRS)";
			Path file = guards.resolve(guard + "GuardTest.java");
			String root = "Files.isDirectory(dir.resolve(\"mugsun-boot-track\"))\n";
			String scan = block + " {\n    verifyTrack();\n  }\n";
			Files.writeString(file, root + scan + "verifyCore();");
			String path = this.tmp.resolve("boot").relativize(file).toString();
			assertThat(backend(false).readText(path)).contains("verifyCore();", "Files.isRegularFile").doesNotContain("verifyTrack");
			if (guard.startsWith("V19")) {
				Files.writeString(file, root + "verifyCore();");
				assertThat(backend(false).readText(path)).contains("Files.isRegularFile", "verifyCore();");
			}
			for (String bad : List.of(root + "List<String> TRACK_DIRS = List.of();", scan, root + scan + scan)) {
				Files.writeString(file, bad);
				assertThatThrownBy(() -> backend(false)).isInstanceOf(MugsunRequestException.class)
						.hasMessage("TEMPLATE_UNAVAILABLE");
			}
			Files.delete(file);
		}
	}

	@Test
	void aiGuardRequiresBothUniqueAnchorsBeforeWriting() throws Exception {
		String guard = "mugsun-boot-ai/src/test/java/com/mugsun/boot/ai/SpringAiSurfaceGuardTest.java";
		String filter = " &&\t d . getFileName( )\n.toString().startsWith( \"mugsun-boot-\" )";
		String count = "assertThat ( poms )\t.\nhasSizeGreaterThan ( 4 ) ;";
		Files.writeString(this.tmp.resolve("boot").resolve(guard), "dirs.filter(d -> ok" + filter + ")\n" + count);
		assertThat(backend(false).readText(guard)).contains("containsExactlyInAnyOrder", "billing-biz/pom.xml")
				.doesNotContain("startsWith", "hasSizeGreaterThan");
		var raw = new GenerateRequest();
		raw.setProjectType("backend");
		raw.setArtifactId("billing");
		raw.setModules(List.of("ai"));
		var request = this.validator.validateAndResolve(raw);
		for (String bad : List.of("unrecognized", filter, count, filter + filter + count, filter + count + count,
				filter + "/*" + count + "*/", filter + "other" + count, filter + count.replace("4", "5"),
				"/*" + filter + "*/" + count, filter + "//assertThat(poms).hasSizeGreaterThan(4);")) {
			var project = new VirtualProject("billing", "backend");
			project.putText(guard, bad);
			assertThatThrownBy(() -> BootExportGuards.adapt(project, "",
					List.of("mugsun-boot-core", "mugsun-boot-ai", "billing-biz", "mugsun-boot-server"), request, true))
					.isInstanceOf(MugsunRequestException.class).hasMessage("TEMPLATE_UNAVAILABLE");
			assertThat(project.readText(guard)).isEqualTo(bad);
		}
	}

	@ParameterizedTest
	@ValueSource(strings = { "local-dir", "archive-dir", "remote-url" })
	void mobileSkillsSurviveAllLayouts(String mode) throws Exception {
		Files.writeString(this.tmp.resolve("pc/pnpm-lock.yaml"), TemplateFixtures.lock(PC_PACKAGE));
		var base = this.provider.snapshot(List.of("boot", "pc"));
		var files = TemplateFixtures.skills();
		files.put("manifest.json", "{}");
		files.put("package.json", TemplateFixtures.APP_PACKAGE);
		files.put("scripts/check-boot-contract.mjs", TemplateFixtures.APP_CONTRACT);
		files.put("scripts/check-skills.mjs", "// skills");
		files.put(".agents/skills/extra/SKILL.md", "extra");
		files.put(".hbuilderx/uni-agent/skills/extra/SKILL.md", "extra");
		Path local = this.tmp.resolve("app");
		for (var entry : files.entrySet()) {
			Path path = local.resolve(entry.getKey());
			Files.createDirectories(path.getParent());
			Files.writeString(path, entry.getValue());
		}
		Path tar = this.tmp.resolve("mugsun-app.tar.gz");
		TemplateFixtures.createTarGz(tar, "app/", files);
		var sources = this.props.getSources();
		sources.setMode(mode);
		sources.getApp().setLocalDir(local.toString());
		sources.setArchiveDir(this.tmp.toString());
		sources.setCacheDir(this.tmp.resolve("cache").toString());
		sources.getApp().setSha256(ArchiveExtractor.sha256Hex(tar));
		HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/app", exchange -> {
			try (exchange) {
				exchange.sendResponseHeaders(200, Files.size(tar));
				Files.copy(tar, exchange.getResponseBody());
			}
		});
		server.start();
		try {
			sources.getApp().setUrl("http://127.0.0.1:" + server.getAddress().getPort() + "/app");
			var snapshot = new SourceSnapshot(Map.of("boot", base.require("boot"), "pc", base.require("pc"),
					"app", this.provider.snapshot(List.of("app")).require("app")), "v1");
			for (String type : List.of("mobile-app", "backend", "fullstack")) {
				boolean paired = !type.equals("mobile-app");
				String prefix = paired ? "mobile/" : "";
				var raw = new GenerateRequest();
				raw.setProjectType(type);
				raw.setIncludeApp(paired);
				var project = this.generator.generate(this.validator.validateAndResolve(raw), snapshot);
				for (var skill : TemplateFixtures.skills().entrySet()) {
					assertThat(project.readText(prefix + skill.getKey())).isEqualTo(skill.getValue());
				}
				assertThat(project.files()).noneMatch(file -> file.path().contains("/skills/extra/"));
				assertThat(project.readText(prefix + "package.json")).contains("node scripts/check-skills.mjs");
				String contract = project.readText(prefix + "scripts/check-boot-contract.mjs");
				assertThat(contract).contains(paired ? "../backend/" : "../mugsun-boot/");
				assertThat(project.contains("backend/pom.xml")).isEqualTo(paired);
			}
		}
		finally {
			server.stop(0);
		}
	}
}
