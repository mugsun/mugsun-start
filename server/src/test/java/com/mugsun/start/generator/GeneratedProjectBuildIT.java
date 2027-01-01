package com.mugsun.start.generator;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import com.mugsun.start.UpstreamGate;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceArchiveProvider;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Failsafe verify。只在受信任的本地快照上执行产物中的脚本。
 * 单独运行 #starter 无需上游仓库，其他用例使用与 mugsun-start 平级仓库的真实源码。
 */
@SpringBootTest(properties = "mugsun.start.sources.mode=local-dir")
class GeneratedProjectBuildIT {

	@Autowired
	private GenerateRequestValidator validator;

	@Autowired
	private ProjectGeneratorService generator;

	@Autowired
	private SourceArchiveProvider provider;

	@Autowired
	private CatalogRepository catalog;

	@Autowired
	private PcFrontendSlicer pcSlicer;

	@Autowired
	private JsonMapper json;

	@DynamicPropertySource
	static void configureLocalSources(DynamicPropertyRegistry registry) {
		UpstreamGate.configure(registry);
	}

	@TempDir
	Path root;

	@TempDir
	static Path pnpmTemp;

	@ParameterizedTest
	@CsvSource({ "billing,''", "billing,test", "billing,'web,test'", "billing,'mybatis,test'",
			"spring,", "spring-boot,", "spring--boot,", "billing,", "in-t," })
	void starter(String artifactId, String selection) throws Exception {
		var request = request("starter-service");
		request.setArtifactId(artifactId);
		if (selection != null) {
			request.setStarters(selection.isEmpty() ? List.of() : List.of(selection.split(",")));
		}
		export(request);
		maven(this.root, "starter " + artifactId + " [" + (selection == null ? "defaults" : selection) + "]", "test");
	}

	@ParameterizedTest
	@ValueSource(ints = { 0, 1, 2, 3, 4, 5, 6, 7 })
	void pc(int mask) throws Exception {
		UpstreamGate.requireUpstream("pc");
		var metadata = this.catalog.get();
		var modules = List.copyOf(metadata.modules().keySet());
		assertThat(modules).hasSize(3);
		var selected = new ArrayList<String>();
		for (int i = 0; i < modules.size(); i++) {
			if ((mask & (1 << i)) != 0) {
				selected.add(modules.get(i));
			}
		}
		var raw = request("fullstack");
		raw.setModules(selected);
		var resolved = this.validator.validateAndResolve(raw);
		// Exercise real PC sources and composite delivery files even on a PC-only checkout.
		SourceArchive pc = this.provider.snapshot(List.of("pc")).require("pc");
		var project = new VirtualProject(resolved.baseDir(), resolved.projectType().id());
		this.pcSlicer.sliceInto(resolved, pc, project, "frontend/");
		this.generator.addCompositeRootFiles(resolved, project, true, false);
		String pnpm = metadata.platform().pnpmVersion();
		var pkg = (ObjectNode) this.json.readTree(project.readText("frontend/package.json"));
		assertThat(pkg.path("packageManager").asString()).matches(
				java.util.regex.Pattern.quote("pnpm@" + pnpm) + "(?:" + PcFrontendSlicer.PNPM_INTEGRITY + ")?");
		assertThat(project.readText(".github/workflows/ci.yml"))
				.contains("version: " + pnpm + "\n", "pnpm install --frozen-lockfile");
		assertThat(project.readText("frontend/Dockerfile"))
				.containsPattern("pnpm@" + java.util.regex.Pattern.quote(pnpm) + "(?:\\s|$)")
				.contains("pnpm install --frozen-lockfile");
		String lock = project.readText("frontend/pnpm-lock.yaml");
		assertThat(lock).isNotBlank();
		PcFrontendSlicer.validateRootImporter(lock, pkg);
		var paths = project.files().stream().map(file -> file.path()).toList();
		assertThat(paths).noneMatch(path -> path.contains("/.pnpm-store/"));
		for (var mod : metadata.plannedPcModules()) {
			assertThat(paths).noneMatch(path -> path.startsWith("frontend/" + mod.pcModuleDir() + "/")
					|| path.startsWith("frontend/tests/unit/" + mod.id() + "/"));
		}
		for (var mod : metadata.modules().values()) {
			assertThat(paths.stream().anyMatch(path -> path.startsWith("frontend/" + mod.pcModuleDir() + "/")))
					.as(mod.id()).isEqualTo(selected.contains(mod.id()));
		}
		if (Boolean.getBoolean("mugsun.start.checkPnpm")) {
			writeProject(project);
			Path frontend = this.root.resolve("frontend");
			Path lockfile = frontend.resolve("pnpm-lock.yaml");
			byte[] original = Files.readAllBytes(lockfile);
			var install = List.of("pnpm", "install", "--frozen-lockfile", "--ignore-scripts", "--prefer-offline",
					"--store-dir=" + pnpmStore());
			run(frontend, "pc " + selected, install, 0);
			assertThat(frontend.resolve("node_modules")).isDirectory();
			assertThat(frontend.resolve("node_modules/.pnpm")).isDirectory();
			assertThat(Files.readAllBytes(lockfile)).isEqualTo(original);
			assertThat(frontend.resolve(".pnpm-store")).doesNotExist();
			if (mask == 0) {
				((ObjectNode) pkg.get("dependencies")).put("unrecorded-dependency", "1.0.0");
				Files.writeString(frontend.resolve("package.json"), this.json.writeValueAsString(pkg));
				assertThat(run(frontend, "pc manifest drift", install, 1)).contains("ERR_PNPM_OUTDATED_LOCKFILE");
			}
		}
	}

	// Probe outside the checkout and the export. pnpm reports a versioned path, but --store-dir takes its parent.
	private static Path pnpmStore() throws IOException, InterruptedException {
		Path fallback = pnpmTemp.resolve("store");
		var query = new ProcessBuilder("pnpm", "store", "path").directory(pnpmTemp.toFile())
				.redirectError(ProcessBuilder.Redirect.DISCARD);
		query.environment().put("CI", "true");
		var process = query.start();
		if (!process.waitFor(30, TimeUnit.SECONDS)) {
			process.destroyForcibly();
			return fallback;
		}
		try (var reader = process.inputReader()) {
			String path = reader.readLine();
			if (process.exitValue() != 0 || path == null) {
				return fallback;
			}
			Path store = Path.of(path).normalize();
			if (!store.isAbsolute() || store.getFileName() == null || !store.getFileName().toString().matches("v\\d+")) {
				return fallback;
			}
			Path existing = store;
			while (existing != null && Files.notExists(existing)) {
				existing = existing.getParent();
			}
			if (existing == null || existing.toRealPath().startsWith(Path.of("..").toRealPath())) {
				return fallback;
			}
			// A sandbox can deny writes even when the directory's permission bits allow them.
			Files.delete(Files.createTempFile(existing, "pnpm-write-", ".tmp"));
			return store.getParent();
		}
		catch (IOException ex) {
			return fallback;
		}
	}

	@ParameterizedTest
	@ValueSource(strings = { "default", "gis", "track", "ai", "full", "no-ci", "fullstack" })
	void backend(String scenario) throws Exception {
		boolean composite = scenario.equals("fullstack");
		var request = request(composite ? "fullstack" : "backend");
		request.setModules(switch (scenario) {
			case "full" -> List.of("gis", "track", "ai");
			case "gis", "track", "ai" -> List.of(scenario);
			default -> List.of();
		});
		request.getDeliveryOptions().setGithubCi(!scenario.equals("no-ci"));
		export(request);
		maven(composite ? this.root.resolve("backend") : this.root, "backend " + scenario,
				"-pl", "billing-biz,mugsun-boot-server", "-am", "-Pfast", "test");
	}

	@ParameterizedTest
	@ValueSource(strings = { "mobile-app", "backend", "fullstack" })
	void mobile(String type) throws Exception {
		boolean paired = !type.equals("mobile-app");
		var request = request(type);
		if (paired) {
			request.setIncludeApp(true);
			request.setModules(type.equals("backend") ? List.of() : List.of("track", "ai"));
		}
		export(request);
		Path app = paired ? this.root.resolve("mobile") : this.root;
		run(app, type, List.of("npm", "run", "check:all"), 0);
		if (paired) {
			Files.move(this.root.resolve("backend"), this.root.resolve("mugsun-boot"));
			run(app, type + " missing backend", List.of("npm", "run", "check:boot"), 1);
		}
	}

	private static GenerateRequest request(String type) {
		var request = new GenerateRequest();
		request.setProjectType(type);
		request.setArtifactId("billing");
		var delivery = new GenerateRequest.DeliveryOptions();
		delivery.setDockerCompose(false);
		request.setDeliveryOptions(delivery);
		return request;
	}

	private void export(GenerateRequest request) throws IOException {
		var resolved = this.validator.validateAndResolve(request);
		var bindings = ProjectGeneratorService.bundleBindings(resolved);
		if (!bindings.isEmpty()) {
			UpstreamGate.requireUpstream(bindings.stream().map(ProjectGeneratorService.BundleBinding::repo)
					.toArray(String[]::new));
		}
		writeProject(this.generator.generate(resolved));
	}

	private void writeProject(VirtualProject project) throws IOException {
		for (var file : project.files()) {
			Path path = this.root.resolve(file.path()).normalize();
			assertThat(path.startsWith(this.root)).isTrue();
			Files.createDirectories(path.getParent());
			try (var in = file.openStream()) {
				Files.copy(in, path);
			}
			if (file.executable()) {
				assertThat(path.toFile().setExecutable(true)).isTrue();
			}
		}
	}

	private void maven(Path dir, String name, String... goals) throws Exception {
		var command = new ArrayList<>(List.of("./mvnw", "-B", "-ntp"));
		for (String key : List.of("http.proxyHost", "http.proxyPort", "https.proxyHost", "https.proxyPort")) {
			String value = System.getProperty(key);
			if (value != null) {
				command.add("-D" + key + "=" + value);
			}
		}
		command.addAll(List.of(goals));
		run(dir, name, command, 0);
	}

	private String run(Path dir, String name, List<String> command, int expected) throws Exception {
		var builder = new ProcessBuilder(command).directory(dir.toFile()).redirectErrorStream(true);
		builder.environment().put("JAVA_HOME", System.getProperty("java.home"));
		if ("pnpm".equals(command.getFirst())) {
			builder.environment().put("CI", "true");
			builder.environment().put("XDG_CACHE_HOME", pnpmTemp.resolve("cache").toString());
			builder.environment().put("XDG_DATA_HOME", pnpmTemp.resolve("data").toString());
			builder.environment().put("XDG_STATE_HOME", pnpmTemp.resolve("state").toString());
		}
		if ("./mvnw".equals(command.getFirst())) {
			// Captcha rendering runs in forked test JVMs, including on macOS without a window server.
			builder.environment().merge("JAVA_TOOL_OPTIONS", "-Djava.awt.headless=true",
					(existing, flag) -> existing + " " + flag);
		}
		var process = builder.start();
		var output = new StringBuilder();
		var drain = Thread.startVirtualThread(() -> {
			try (var reader = process.inputReader()) {
				for (String line; (line = reader.readLine()) != null;) {
					if (line.matches("\\[INFO] Tests run: \\d+, Failures: \\d+, Errors: \\d+, Skipped: \\d+"
							+ "|# (tests|pass|fail) \\d+|check-(skills|boot-contract) OK: .*")) {
						System.out.println("Generated " + name + " " + line);
					}
					if (output.length() < 1400 && (line.startsWith("[ERROR] ") || line.startsWith("not ok ")
							|| line.contains("ERR_PNPM_") || line.contains("ELIFECYCLE") || line.contains("ERROR")
							|| line.contains(" FAILED:") || line.startsWith("check-boot-contract FAIL:")
							|| line.startsWith("  - Boot inventory ") || line.startsWith("  - Cloud inventory ")
							|| line.startsWith("SyntaxError: ") || line.startsWith("Error: "))) {
						output.append(line).append('\n');
					}
				}
			}
			catch (IOException ex) {
				output.append(ex.getClass().getSimpleName());
			}
		});
		if (!process.waitFor(15, TimeUnit.MINUTES)) {
			process.descendants().forEach(ProcessHandle::destroyForcibly);
			process.destroyForcibly();
			throw new AssertionError(name + " timed out");
		}
		drain.join();
		assertThat(process.exitValue()).as("%s%n%s", name, output).isEqualTo(expected);
		return output.toString();
	}
}
