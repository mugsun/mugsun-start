package com.mugsun.start.model;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import java.util.regex.Pattern;

import com.mugsun.start.request.GenerationWarning;
import com.mugsun.start.source.SourceEntry;

/**
 * 统一虚拟工程模型：同时支撑 {@code /api/v1/preview}、{@code /api/v1/preview/file} 与 {@code /starter.zip}，
 * 保证在线预览内容与 ZIP 内文件 100% 字节一致。
 */
public final class VirtualProject {

	private static final Map<String, Pattern> GLOB_PATTERN_CACHE = new ConcurrentHashMap<>();

	private final String root;

	private final String projectType;

	private final TreeMap<String, VirtualFile> files = new TreeMap<>();

	private final Set<String> keyFiles = new LinkedHashSet<>();

	private List<GenerationWarning> warnings = List.of();

	private Map<String, List<String>> nextSteps = Map.of("zh", List.of(), "en", List.of());

	private String cliCommand = "";

	private String curlCommand = "";

	public VirtualProject(String root, String projectType) {
		this.root = root;
		this.projectType = projectType;
	}

	public String root() {
		return this.root;
	}

	public String projectType() {
		return this.projectType;
	}

	public void putText(String path, String content) {
		putText(path, content, false);
	}

	public void putText(String path, String content, boolean executable) {
		String clean = normalizePath(path);
		byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
		this.files.put(clean, new VirtualFile.MemoryFile(clean, bytes, executable));
	}

	public void putBytes(String path, byte[] bytes, boolean executable) {
		String clean = normalizePath(path);
		this.files.put(clean, new VirtualFile.MemoryFile(clean, bytes, executable));
	}

	public void putSourceRef(String path, SourceEntry entry) {
		String clean = normalizePath(path);
		this.files.put(clean, new VirtualFile.SourceRefFile(clean, entry, entry.executable()));
	}

	public VirtualFile get(String path) {
		return this.files.get(path);
	}

	public boolean contains(String path) {
		return this.files.containsKey(path);
	}

	public String readText(String path) {
		VirtualFile file = this.files.get(path);
		if (file == null) {
			return null;
		}
		try {
			return file.readUtf8();
		}
		catch (IOException ex) {
			throw new UncheckedIOException("Failed to read virtual file: " + path, ex);
		}
	}

	public void remove(String path) {
		this.files.remove(path);
		this.keyFiles.remove(path);
	}

	public void removeDirectory(String dirPrefix) {
		String normalized = dirPrefix.endsWith("/") ? dirPrefix : dirPrefix + "/";
		this.files.subMap(normalized, true, prefixUpperBound(normalized), false).clear();
		this.keyFiles.removeIf((p) -> p.startsWith(normalized));
	}

	/**
	 * 删除指定目录下所有文件，但精确保留 {@code keepPaths} 中的守卫文件。
	 */
	public void removeDirectoryExcept(String dirPrefix, Set<String> keepPaths) {
		String normalized = dirPrefix.endsWith("/") ? dirPrefix : dirPrefix + "/";
		Set<String> keep = (keepPaths == null) ? Set.of() : keepPaths;
		this.files.subMap(normalized, true, prefixUpperBound(normalized), false)
			.keySet()
			.removeIf((p) -> !keep.contains(p));
		this.keyFiles.removeIf((p) -> p.startsWith(normalized) && !keep.contains(p));
	}

	/**
	 * 按自定义谓词批量删除文件，避免简单前后缀过滤反复编译正则。
	 */
	public void removeIf(Predicate<String> predicate) {
		this.files.keySet().removeIf(predicate);
		this.keyFiles.removeIf(predicate);
	}

	/**
	 * 按 POSIX glob 规则删除匹配文件（支持 {@code **}、{@code *}、{@code ?}）。
	 */
	public void removeByGlob(String basePrefix, String glob) {
		String prefix = (basePrefix == null) ? "" : basePrefix;
		String fullGlob = prefix.isEmpty() ? glob : prefix + glob;
		Pattern pattern = GLOB_PATTERN_CACHE.computeIfAbsent(fullGlob, VirtualProject::globToRegex);
		if (!prefix.isEmpty()) {
			this.files.subMap(prefix, true, prefixUpperBound(prefix), false)
				.keySet()
				.removeIf((p) -> pattern.matcher(p).matches());
		}
		else {
			this.files.keySet().removeIf((p) -> pattern.matcher(p).matches());
		}
		this.keyFiles.removeIf((p) -> pattern.matcher(p).matches());
	}

	private static String prefixUpperBound(String prefix) {
		int last = prefix.length() - 1;
		return prefix.substring(0, last) + (char) (prefix.charAt(last) + 1);
	}

	public Collection<VirtualFile> files() {
		return Collections.unmodifiableCollection(this.files.values());
	}

	public void addKeyFile(String path) {
		String clean = normalizePath(path);
		if (this.files.containsKey(clean)) {
			this.keyFiles.add(clean);
		}
	}

	public List<String> keyFiles() {
		List<String> valid = new ArrayList<>();
		for (String k : this.keyFiles) {
			if (this.files.containsKey(k)) {
				valid.add(k);
			}
		}
		return List.copyOf(valid);
	}

	public Set<String> keyFileSet() {
		return Set.copyOf(keyFiles());
	}

	public List<GenerationWarning> warnings() {
		return this.warnings;
	}

	public void setWarnings(List<GenerationWarning> warnings) {
		this.warnings = warnings == null ? List.of() : List.copyOf(warnings);
	}

	public Map<String, List<String>> nextSteps() {
		return this.nextSteps;
	}

	public void setNextSteps(List<String> zh, List<String> en) {
		Map<String, List<String>> map = new java.util.LinkedHashMap<>();
		map.put("zh", List.copyOf(zh));
		map.put("en", List.copyOf(en));
		this.nextSteps = Collections.unmodifiableMap(map);
	}

	public String cliCommand() {
		return this.cliCommand;
	}

	public void setCliCommand(String cliCommand) {
		this.cliCommand = cliCommand == null ? "" : cliCommand;
	}

	public String curlCommand() {
		return this.curlCommand;
	}

	public void setCurlCommand(String curlCommand) {
		this.curlCommand = curlCommand == null ? "" : curlCommand;
	}

	private static String normalizePath(String path) {
		String p = path.replace('\\', '/');
		while (p.startsWith("/")) {
			p = p.substring(1);
		}
		if (p.isEmpty() || p.contains("..") || p.indexOf('\0') >= 0) {
			throw new IllegalArgumentException("Unsafe virtual file path: " + path);
		}
		return p;
	}

	static Pattern globToRegex(String glob) {
		StringBuilder sb = new StringBuilder("^");
		int i = 0;
		while (i < glob.length()) {
			char c = glob.charAt(i);
			if (c == '*') {
				if (i + 1 < glob.length() && glob.charAt(i + 1) == '*') {
					sb.append(".*");
					i += 2;
					if (i < glob.length() && glob.charAt(i) == '/') {
						sb.append("(?:.*/)?");
						i++;
					}
					continue;
				}
				sb.append("[^/]*");
			}
			else if (c == '?') {
				sb.append("[^/]");
			}
			else if ("\\.[]{}()+-^$|".indexOf(c) >= 0) {
				sb.append('\\').append(c);
			}
			else {
				sb.append(c);
			}
			i++;
		}
		sb.append('$');
		return Pattern.compile(sb.toString());
	}

}
