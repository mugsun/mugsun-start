package com.mugsun.start;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

import org.junit.jupiter.api.Assumptions;
import org.springframework.test.context.DynamicPropertyRegistry;

/** Shared by Surefire parity checks and Failsafe generated builds. */
public final class UpstreamGate {

	private UpstreamGate() {
	}

	public static Path directory(String repo) {
		Path cwd = Path.of("").toAbsolutePath();
		Path project = Files.isDirectory(cwd.resolve("catalog")) ? cwd : cwd.getParent();
		String root = System.getProperty("mugsun.start.upstreamRoot", project.getParent().toString());
		return Path.of(root).resolve("mugsun-" + repo).toAbsolutePath().normalize();
	}

	public static void configure(DynamicPropertyRegistry registry) {
		for (String repo : new String[] { "boot", "pc", "app" }) {
			registry.add("mugsun.start.sources." + repo + ".local-dir", () -> directory(repo).toString());
		}
	}

	public static void requireUpstream(String... repos) {
		var missing = Arrays.stream(repos).filter(repo -> !Files.isDirectory(directory(repo))).toList();
		if (missing.isEmpty()) {
			return;
		}
		String message = "Missing upstream repositories: " + missing;
		if (Boolean.getBoolean("mugsun.start.requireUpstream")) {
			throw new AssertionError(message);
		}
		Assumptions.abort(message);
	}
}
