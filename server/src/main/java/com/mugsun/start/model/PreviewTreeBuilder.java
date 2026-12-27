package com.mugsun.start.model;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 将 {@link VirtualProject} 转换为不可变预览树（{@code docs/api-contract.md} §4）：
 * 目录优先、同级 UTF-8 字典序升序、超限时按层广度优先折叠为 {@code childCount}。
 */
public final class PreviewTreeBuilder {

	static final Set<String> BINARY_EXTENSIONS = Set.of(
			".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".avif",
			".pdf", ".ttf", ".otf", ".woff", ".woff2", ".eot",
			".jar", ".class", ".zip", ".gz", ".tgz", ".tar", ".7z", ".rar",
			".exe", ".dll", ".so", ".dylib", ".wasm", ".xdb", ".p12", ".jks",
			".bin", ".dat", ".mp3", ".mp4", ".mov", ".pyc", ".o", ".a");

	private PreviewTreeBuilder() {
	}

	public record PreviewSnapshot(
			String root,
			String projectType,
			boolean truncated,
			List<Map<String, Object>> tree,
			List<String> keyFiles,
			int fileCount,
			int dirCount,
			long totalSizeBytes,
			long estimatedZipBytes,
			List<Map<String, Object>> warnings,
			Map<String, List<String>> nextSteps,
			String cliCommand,
			String curlCommand) {

		public PreviewSnapshot {
			tree = freezeList(tree);
			keyFiles = List.copyOf(keyFiles);
			warnings = freezeList(warnings);
		}

	}

	private static final class DirNode {

		final String name;

		final String path;

		final Map<String, DirNode> dirs = new LinkedHashMap<>();

		final List<FileItem> files = new ArrayList<>();

		DirNode(String name, String path) {
			this.name = name;
			this.path = path;
		}

	}

	private record FileItem(String name, String path, long size, boolean previewable, boolean keyFile,
			String language) {
	}

	public static PreviewSnapshot build(VirtualProject project, int maxNodes) {
		DirNode root = new DirNode("", "");
		Set<String> keyFileSet = project.keyFileSet();
		int fileCount = 0;
		long totalSize = 0;
		long estimatedZip = 0;

		for (VirtualFile vf : project.files()) {
			fileCount++;
			long sz = vf.size();
			totalSize += sz;
			boolean binary = isBinaryExtension(vf.path());
			estimatedZip += (binary ? Math.round(sz * 0.95) : Math.round(sz * 0.30)) + 90L;

			String[] parts = vf.path().split("/");
			DirNode cur = root;
			StringBuilder pathSoFar = new StringBuilder();
			for (int i = 0; i < parts.length - 1; i++) {
				String seg = parts[i];
				if (pathSoFar.length() > 0) {
					pathSoFar.append('/');
				}
				pathSoFar.append(seg);
				String dirPath = pathSoFar.toString();
				cur = cur.dirs.computeIfAbsent(seg, (k) -> new DirNode(seg, dirPath));
			}
			String fileName = parts[parts.length - 1];
			String lang = binary ? null : detectLanguage(vf.path());
			cur.files.add(new FileItem(fileName, vf.path(), sz, !binary, keyFileSet.contains(vf.path()), lang));
		}

		int dirCount = countDirs(root);
		int totalNodes = fileCount + dirCount;

		List<Map<String, Object>> topNodes = new ArrayList<>();
		Map<DirNode, Map<String, Object>> renderedDirs = new LinkedHashMap<>();
		Deque<DirNode> queue = new ArrayDeque<>();
		boolean truncated = false;
		int emitted = 0;

		// Top-level directories then files
		for (DirNode d : sortedDirs(root)) {
			Map<String, Object> node = dirMap(d);
			renderedDirs.put(d, node);
			topNodes.add(node);
			emitted++;
			queue.add(d);
		}
		for (FileItem f : sortedFiles(root)) {
			topNodes.add(fileMap(f));
			emitted++;
		}

		// Breadth-first expansion with maxNodes cap
		while (!queue.isEmpty()) {
			DirNode dir = queue.poll();
			Map<String, Object> node = renderedDirs.get(dir);
			int directChildren = dir.dirs.size() + dir.files.size();
			if (totalNodes > maxNodes && emitted + directChildren > maxNodes) {
				node.put("childCount", directChildren);
				truncated = truncated || directChildren > 0;
				continue;
			}
			List<Map<String, Object>> kids = new ArrayList<>(directChildren);
			for (DirNode sub : sortedDirs(dir)) {
				Map<String, Object> subMap = dirMap(sub);
				renderedDirs.put(sub, subMap);
				kids.add(subMap);
				emitted++;
				queue.add(sub);
			}
			for (FileItem f : sortedFiles(dir)) {
				kids.add(fileMap(f));
				emitted++;
			}
			node.put("children", kids);
		}

		List<Map<String, Object>> warningMaps = project.warnings().stream()
			.map(com.mugsun.start.request.GenerationWarning::toMap)
			.toList();

		return new PreviewSnapshot(
				project.root(),
				project.projectType(),
				truncated,
				topNodes,
				project.keyFiles(),
				fileCount,
				dirCount,
				totalSize,
				fileCount == 0 ? 0L : Math.max(256L, estimatedZip),
				warningMaps,
				project.nextSteps(),
				project.cliCommand(),
				project.curlCommand());
	}

	public static boolean isBinaryExtension(String path) {
		String lower = path.toLowerCase(Locale.ROOT);
		int dot = lower.lastIndexOf('.');
		int slash = lower.lastIndexOf('/');
		if (dot <= slash || dot < 0) {
			return false;
		}
		return BINARY_EXTENSIONS.contains(lower.substring(dot));
	}

	public static String detectLanguage(String path) {
		if (isBinaryExtension(path)) {
			return null;
		}
		String fileName = path.contains("/") ? path.substring(path.lastIndexOf('/') + 1) : path;
		String lower = fileName.toLowerCase(Locale.ROOT);
		if (lower.equals("dockerfile") || lower.startsWith("dockerfile.")) {
			return "dockerfile";
		}
		if (lower.equals("mvnw") || lower.endsWith(".sh") || lower.endsWith(".bash")) {
			return "bash";
		}
		if (lower.equals("mvnw.cmd") || lower.endsWith(".cmd") || lower.endsWith(".bat")) {
			return "plaintext";
		}
		if (lower.startsWith(".env")) {
			return "properties";
		}
		if (lower.endsWith(".java")) {
			return "java";
		}
		if (lower.endsWith(".xml") || lower.endsWith(".svg")) {
			return "xml";
		}
		if (lower.endsWith(".yml") || lower.endsWith(".yaml")) {
			return "yaml";
		}
		if (lower.endsWith(".json") || lower.endsWith(".json5") || lower.endsWith(".jsonc")) {
			return "json";
		}
		if (lower.endsWith(".ts") || lower.endsWith(".mts") || lower.endsWith(".cts") || lower.endsWith(".tsx")) {
			return "typescript";
		}
		if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs") || lower.endsWith(".jsx")) {
			return "javascript";
		}
		if (lower.endsWith(".vue") || lower.endsWith(".uvue")) {
			return "vue";
		}
		if (lower.endsWith(".sql")) {
			return "sql";
		}
		if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
			return "markdown";
		}
		if (lower.endsWith(".properties") || lower.endsWith(".ini") || lower.endsWith(".conf")) {
			return "properties";
		}
		if (lower.endsWith(".html") || lower.endsWith(".htm")) {
			return "html";
		}
		if (lower.endsWith(".css")) {
			return "css";
		}
		if (lower.endsWith(".scss") || lower.endsWith(".sass") || lower.endsWith(".less")) {
			return "scss";
		}
		if (lower.endsWith(".toml")) {
			return "toml";
		}
		return "plaintext";
	}

	private static int countDirs(DirNode node) {
		int count = node.dirs.size();
		for (DirNode sub : node.dirs.values()) {
			count += countDirs(sub);
		}
		return count;
	}

	private static List<DirNode> sortedDirs(DirNode node) {
		return node.dirs.values().stream()
			.sorted(Comparator.comparing((DirNode d) -> d.name))
			.toList();
	}

	private static List<FileItem> sortedFiles(DirNode node) {
		return node.files.stream()
			.sorted(Comparator.comparing(FileItem::name))
			.toList();
	}

	private static Map<String, Object> dirMap(DirNode d) {
		Map<String, Object> m = new LinkedHashMap<>();
		m.put("name", d.name);
		m.put("path", d.path);
		m.put("type", "dir");
		return m;
	}

	private static Map<String, Object> fileMap(FileItem f) {
		Map<String, Object> m = new LinkedHashMap<>();
		m.put("name", f.name());
		m.put("path", f.path());
		m.put("type", "file");
		m.put("size", f.size());
		m.put("previewable", f.previewable());
		m.put("keyFile", f.keyFile());
		m.put("language", f.language());
		return m;
	}

	@SuppressWarnings("unchecked")
	private static Object freeze(Object value) {
		if (value instanceof Map<?, ?> map) {
			Map<String, Object> copy = new LinkedHashMap<>();
			((Map<String, Object>) map).forEach((k, v) -> copy.put(k, freeze(v)));
			return Collections.unmodifiableMap(copy);
		}
		if (value instanceof List<?> list) {
			return freezeList((List<Map<String, Object>>) list);
		}
		return value;
	}

	@SuppressWarnings("unchecked")
	private static <T> List<T> freezeList(List<T> list) {
		List<T> copy = new ArrayList<>(list.size());
		for (T item : list) {
			copy.add((T) freeze(item));
		}
		return Collections.unmodifiableList(copy);
	}

}
