package com.mugsun.start.source;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;

import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.generator.ExportBaseline;
import com.mugsun.start.web.MugsunRequestException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * 多源上游源码归档提供者，统一支持 {@code local-dir} / {@code archive-dir} / {@code remote-url} 三种模式。
 * 源码缺失时优雅降级上报 {@code ready=false}，绝不阻塞启动，也不向调用方暴露本机路径或远端 URL。
 */
@Component
public class SourceArchiveProvider {

	private static final Logger log = LoggerFactory.getLogger(SourceArchiveProvider.class);

	/**
	 * 静态基础分片死文件过滤规则版本号：每次调整 {@code isBundleDeadFile} 须递增，
	 * 确保不可变分片 {@code rev} 自动滚动，杜绝 CDN/浏览器长期缓存命中旧分片。
	 */
	public static final String BUNDLE_RULES_VERSION = ExportBaseline.BUNDLE_RULES_VERSION;

	private static final List<String> REPOS = List.of("boot", "pc", "app");

	private static final Map<String, String> MARKER_FILES = Map.of(
			"boot", "pom.xml",
			"pc", "package.json",
			"app", "manifest.json");

	private final MugsunStartProperties properties;

	private final CatalogRepository catalogRepository;

	private final Map<String, ExtractedSnapshot> extractedCache = new ConcurrentHashMap<>();

	public SourceArchiveProvider(MugsunStartProperties properties, CatalogRepository catalogRepository) {
		this.properties = properties;
		this.catalogRepository = catalogRepository;
	}

	public SourceArchive getArchive(String repo) {
		return getArchive(repo, pinArchiveDirectory());
	}

	protected SourceArchive getArchive(String repo, Path archiveDirectory) {
		String version = this.catalogRepository.get().platform().repoVersion(repo);
		String mode = this.properties.getSources().getMode().toLowerCase(Locale.ROOT);
		SourceArchive archive = switch (mode) {
			case "local-dir", "local" -> resolveLocalDir(repo, version);
			case "archive-dir", "archive" -> resolveArchiveDir(repo, version, archiveDirectory);
			case "remote-url", "remote", "release" -> resolveRemoteUrl(repo, version);
			default -> {
				log.warn("未知源码模式 {}，按未就绪处理 repo={}", mode, repo);
				yield unavailable(repo, version, "local");
			}
		};
		if (archive.isReady() && !archive.immutable() && "app".equals(repo)) {
			try {
				if (!SourceFilter.validAppSkills(archive.listEntries())) {
					return unavailable(repo, version, archive.mode());
				}
			}
			catch (IOException | IllegalStateException ex) {
				return unavailable(repo, version, archive.mode());
			}
		}
		return archive;
	}

	public SourceArchive requireArchive(String repo) {
		SourceArchive archive = getArchive(repo);
		if (!archive.isReady()) {
			throw MugsunRequestException.templateUnavailable();
		}
		return archive;
	}

	public Map<String, Boolean> sourcesReady() {
		Map<String, Boolean> ready = new LinkedHashMap<>();
		Path directory = pinArchiveDirectory();
		for (String repo : REPOS) {
			ready.put(repo, getArchive(repo, directory).isReady());
		}
		return ready;
	}

	public String sourceMode() {
		String configured = this.properties.getSources().getMode().toLowerCase(Locale.ROOT);
		return switch (configured) {
			case "local-dir", "local" -> "local";
			case "archive-dir", "archive", "remote-url", "remote", "release" -> "release";
			default -> "local";
		};
	}

	/** 是否运行在不可变归档模式（{@code archive-dir} / {@code remote-url}） */
	public boolean isImmutableMode() {
		return "release".equals(sourceMode());
	}

	/** Local preview cache hits must not copy the entire working tree into memory. */
	public String lightweightRevision() {
		return lightweightRevision(REPOS);
	}

	public String lightweightRevision(List<String> repos) {
		return snapshot(repos, false).revision();
	}

	private static String localMetadataDigest(SourceArchive archive) {
		try {
			MessageDigest md = MessageDigest.getInstance("SHA-256");
			for (SourceEntry entry : archive.listEntries()) {
				long mtimeNanos = 0L;
				if (entry instanceof SourceEntry.PathSourceEntry pathEntry) {
					try {
						var instant = Files.getLastModifiedTime(pathEntry.file()).toInstant();
						mtimeNanos = instant.getEpochSecond() * 1_000_000_000L + instant.getNano();
					}
					catch (IOException ignored) {
					}
				}
				String line = entry.path() + "\0" + (entry.executable() ? "1" : "0")
						+ "\0" + entry.size() + "\0" + mtimeNanos + "\n";
				md.update(line.getBytes(StandardCharsets.UTF_8));
			}
			return HexFormat.of().formatHex(md.digest());
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
	}

	/**
	 * 基于 {@code catalogVersion} 与当前已加载源归档摘要计算的 12 位小写 hex 快照版本号，
	 * 供 {@code POST /api/v1/generate/prepare} 与 {@code GET /starter.zip?rev=...} 长期不可变缓存校验。
	 */
	public String currentRevision() {
		return snapshot().revision();
	}

	public SourceSnapshot snapshot() {
		return snapshot(REPOS);
	}

	/** Resolve current once, before loading any archive or its sidecars. Empty sets need no filesystem access. */
	public SourceSnapshot snapshot(List<String> repos) {
		return snapshot(repos, true);
	}

	private SourceSnapshot snapshot(List<String> repos, boolean capture) {
		Path directory = repos.isEmpty() ? null : pinArchiveDirectory();
		return snapshot(repos, repo -> {
			SourceArchive archive = getArchive(repo, directory);
			return capture ? SourceSnapshot.capture(archive) : archive;
		}, capture);
	}

	private SourceSnapshot snapshot(List<String> repos, Function<String, SourceArchive> load, boolean captured) {
		Map<String, SourceArchive> archives = new LinkedHashMap<>();
		var catalog = this.catalogRepository.get();
		StringBuilder material = new StringBuilder(160);
		material.append("catalog=").append(catalog.catalogVersion())
			.append("|bundleRules=").append(BUNDLE_RULES_VERSION)
			.append("|core=").append(catalog.platform().mugsunCoreVersion());
		for (String repo : repos) {
			SourceArchive archive = load.apply(repo);
			archives.put(repo, archive);
			String digest = !captured && archive.isReady() && !archive.immutable()
					? localMetadataDigest(archive) : archive.contentDigest();
			material.append('|').append(repo).append('=')
				.append(archive.isReady() ? '1' : '0').append(':')
				.append(archive.mode()).append(':')
				.append(archive.version()).append(':')
				.append(digest).append(':').append(archive.provenance());
		}
		return new SourceSnapshot(archives, sha256Hex12(material.toString()));
	}

	/** Bundle URLs carry only repo and revision. Try the supported scopes, sharing one pinned generation. */
	public SourceArchive requireBundle(String repo, String revision) {
		Path directory = pinArchiveDirectory();
		Map<String, SourceArchive> loaded = new LinkedHashMap<>();
		Function<String, SourceArchive> load = id -> loaded.computeIfAbsent(id,
				key -> SourceSnapshot.capture(getArchive(key, directory)));
		if (!load.apply(repo).isReady()) {
			throw MugsunRequestException.templateUnavailable();
		}
		for (var scope : List.of(List.of(repo), List.of("boot", "pc"), List.of("boot", "app"), REPOS)) {
			if (scope.contains(repo)) {
				var sources = snapshot(scope, load, true);
				if (revision.equals(sources.revision())) {
					return sources.require(repo);
				}
			}
		}
		throw new MugsunRequestException(com.mugsun.start.web.ErrorCode.FILE_NOT_FOUND);
	}

	public Map<String, Map<String, Object>> healthSources() {
		Map<String, Map<String, Object>> out = new LinkedHashMap<>();
		Path directory = pinArchiveDirectory();
		for (String repo : REPOS) {
			SourceArchive archive = getArchive(repo, directory);
			Map<String, Object> item = new LinkedHashMap<>();
			item.put("ready", archive.isReady());
			item.put("version", archive.version());
			item.put("mode", archive.mode());
			if (archive.isReady()) {
				item.put("provenance", archive.provenance());
			}
			out.put(repo, item);
		}
		return out;
	}

	public boolean allSourcesReady() {
		Path directory = pinArchiveDirectory();
		return REPOS.stream().allMatch(repo -> getArchive(repo, directory).isReady());
	}

	private SourceArchive resolveLocalDir(String repo, String version) {
		String dir = this.properties.getSources().repo(repo).getLocalDir();
		if (dir == null || dir.isBlank()) {
			return unavailable(repo, version, "local");
		}
		Path root = Path.of(dir).toAbsolutePath().normalize();
		if (!hasMarker(root, repo)) {
			return unavailable(repo, version, "local");
		}
		String digest = localDirFingerprint(root, repo);
		return new DirectorySourceArchive(repo, version, "local", root, false, digest, SourceProvenance.local(digest));
	}

	private Path pinArchiveDirectory() {
		var sources = this.properties.getSources();
		String mode = sources.getMode();
		String configured = sources.getArchiveDir();
		if (!("archive-dir".equalsIgnoreCase(mode) || "archive".equalsIgnoreCase(mode))
				|| configured == null || configured.isBlank()) {
			return null;
		}
		Path root = Path.of(configured).toAbsolutePath().normalize();
		Path current = root.resolve("current");
		try {
			// A broken or unreadable link must never silently select stale flat archives.
			if (Files.notExists(current, java.nio.file.LinkOption.NOFOLLOW_LINKS)) {
				return root;
			}
			return Files.isSymbolicLink(current) ? current.toRealPath() : null;
		}
		catch (IOException ex) {
			return null;
		}
	}

	private SourceArchive resolveArchiveDir(String repo, String version, Path dir) {
		if (dir == null) {
			return unavailable(repo, version, "release");
		}
		Path tarGz = findArchiveFile(dir, repo, version);
		if (tarGz == null) {
			return unavailable(repo, version, "release");
		}
		try {
			String expectedSha = this.properties.getSources().repo(repo).getSha256();
			ExtractedSnapshot snapshot = ensureExtracted(repo, version, tarGz, expectedSha);
			if (!hasMarker(snapshot.directory(), repo)) {
				return unavailable(repo, version, "release");
			}
			return snapshot.archive();
		}
		catch (IOException ex) {
			log.warn("归档校验或解包失败 repo={}: {}", repo, ex.getMessage());
			return unavailable(repo, version, "release");
		}
	}

	private SourceArchive resolveRemoteUrl(String repo, String version) {
		MugsunStartProperties.RepoSource cfg = this.properties.getSources().repo(repo);
		String url = cfg.getUrl();
		if (url == null || url.isBlank()) {
			return unavailable(repo, version, "release");
		}
		try {
			Path cacheRoot = cacheRootDir();
			Files.createDirectories(cacheRoot);
			Path cachedArchive = cacheRoot.resolve("mugsun-" + repo + "-" + version + ".tar.gz");
			if (!Files.isRegularFile(cachedArchive)) {
				downloadArchive(url, cachedArchive);
			}
			ExtractedSnapshot snapshot = ensureExtracted(repo, version, cachedArchive, cfg.getSha256());
			if (!hasMarker(snapshot.directory(), repo)) {
				return unavailable(repo, version, "release");
			}
			return snapshot.archive();
		}
		catch (Exception ex) {
			log.warn("远程源码拉取失败 repo={}: {}", repo, ex.getMessage());
			return unavailable(repo, version, "release");
		}
	}

	private void downloadArchive(String url, Path destination) throws IOException, InterruptedException {
		URI uri = URI.create(url);
		String scheme = uri.getScheme();
		if (scheme == null || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))) {
			throw new IOException("Unsupported remote source scheme");
		}
		HttpClient client = HttpClient.newBuilder()
			.connectTimeout(this.properties.getSources().getConnectTimeout())
			.followRedirects(HttpClient.Redirect.NORMAL)
			.build();
		HttpRequest request = HttpRequest.newBuilder(uri)
			.timeout(this.properties.getSources().getReadTimeout())
			.GET()
			.build();
		HttpResponse<InputStream> response = client.send(request, HttpResponse.BodyHandlers.ofInputStream());
		if (response.statusCode() != 200) {
			throw new IOException("Remote source returned status " + response.statusCode());
		}
		Path temp = Files.createTempFile(destination.getParent(), ".download-", ".tmp");
		try (InputStream body = response.body()) {
			Files.copy(body, temp, StandardCopyOption.REPLACE_EXISTING);
			Files.move(temp, destination, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
		}
		catch (IOException ex) {
			Files.deleteIfExists(temp);
			throw ex;
		}
	}

	private ExtractedSnapshot ensureExtracted(String repo, String version, Path archiveFile, String expectedSha)
			throws IOException {
		SourceProvenance provenance = SourceProvenance.read(archiveFile, repo, version,
				this.catalogRepository.get().catalogVersion(), expectedSha,
				this.properties.getSources().repo(repo).getTrustedRelease());
		var attrs = Files.readAttributes(archiveFile, BasicFileAttributes.class);
		String key = repo + "|" + archiveFile.toAbsolutePath() + "|" + attrs.fileKey()
				+ "|" + attrs.lastModifiedTime() + "|" + attrs.size() + "|" + expectedSha
				+ "|" + provenance;
		Path checksum = Path.of(archiveFile + ".sha256");
		String expected = expectedSha;
		if (expected.isEmpty() && Files.isRegularFile(checksum)) {
			expected = Files.readString(checksum).trim().split("\\s+")[0];
		}
		if (!expected.isEmpty() && !expected.equalsIgnoreCase(provenance.sha256())) {
			throw new IOException("Source checksum mismatch");
		}
		ExtractedSnapshot existing = this.extractedCache.get(key);
		if (existing != null && Files.isDirectory(existing.directory()) && hasMarker(existing.directory(), repo)) {
			return existing;
		}
		synchronized (this) {
			existing = this.extractedCache.get(key);
			if (existing != null && Files.isDirectory(existing.directory()) && hasMarker(existing.directory(), repo)) {
				return existing;
			}
			Path cacheRoot = cacheRootDir();
			Files.createDirectories(cacheRoot);
			// 文件名可能被原子切换。复制一次，摘要、顶层目录探测和解包只读取同一个私有副本。
			Path input = Files.createTempFile(cacheRoot, ".archive-", ".tar.gz");
			String fullSha256 = provenance.sha256();
			Path targetDir = cacheRoot.resolve("extracted-" + repo + "-" + version + "-" + fullSha256 + "-" + BUNDLE_RULES_VERSION);
			try {
				Files.copy(archiveFile, input, StandardCopyOption.REPLACE_EXISTING);
				if (!fullSha256.equals(ArchiveExtractor.sha256Hex(input))) {
					throw new IOException("Source archive SHA-256 mismatch");
				}
				if (!hasMarker(targetDir, repo)) {
					Path staging = Files.createTempDirectory(cacheRoot, ".staging-" + repo + "-");
					try {
						ArchiveExtractor.extractTarGz(input, staging, repo);
						if (!hasMarker(staging, repo)) {
							throw new IOException("Incomplete source archive");
						}
						if (Files.exists(targetDir)) {
							deleteRecursively(targetDir);
						}
						Files.move(staging, targetDir, StandardCopyOption.REPLACE_EXISTING);
					}
					finally {
						deleteRecursively(staging);
					}
				}
			}
			finally {
				Files.deleteIfExists(input);
			}
			DirectorySourceArchive archive = new DirectorySourceArchive(repo, version, "release", targetDir, true,
					fullSha256, provenance);
			if ("app".equals(repo) && !SourceFilter.validAppSkills(archive.listEntries())) {
				throw new IOException("Incomplete or inconsistent App skills in archive");
			}
			ExtractedSnapshot snapshot = new ExtractedSnapshot(targetDir, archive);
			this.extractedCache.put(key, snapshot);
			return snapshot;
		}
	}

	private static String localDirFingerprint(Path root, String repo) {
		try {
			Path gitDir = resolveGitDir(root);
			if (gitDir != null && Files.isRegularFile(gitDir.resolve("HEAD"))) {
				String refLine = Files.readString(gitDir.resolve("HEAD"), StandardCharsets.UTF_8).trim();
				if (refLine.startsWith("ref:")) {
					String refPath = refLine.substring(4).trim();
					Path commonDir = resolveGitCommonDir(gitDir);
					Path refFile = gitDir.resolve(refPath);
					if (!Files.isRegularFile(refFile)) {
						refFile = commonDir.resolve(refPath);
					}
					if (Files.isRegularFile(refFile)) {
						return Files.readString(refFile, StandardCharsets.UTF_8).trim();
					}
					String packed = readPackedRef(commonDir.resolve("packed-refs"), refPath);
					if (packed != null) {
						return packed;
					}
				}
				return refLine;
			}
			String marker = MARKER_FILES.get(repo);
			Path markerPath = (marker != null) ? root.resolve(marker) : root;
			long mtime = Files.getLastModifiedTime(markerPath).toMillis();
			long size = Files.isRegularFile(markerPath) ? Files.size(markerPath) : 0L;
			return root.toString() + "|" + mtime + "|" + size;
		}
		catch (IOException ex) {
			return root.toString();
		}
	}

	private static Path resolveGitDir(Path root) throws IOException {
		Path dotGit = root.resolve(".git");
		if (Files.isDirectory(dotGit)) {
			return dotGit;
		}
		if (Files.isRegularFile(dotGit)) {
			String line = Files.readString(dotGit, StandardCharsets.UTF_8).trim();
			if (line.startsWith("gitdir:")) {
				Path target = Path.of(line.substring("gitdir:".length()).trim());
				Path resolved = target.isAbsolute() ? target.normalize() : root.resolve(target).normalize();
				return Files.isDirectory(resolved) ? resolved : null;
			}
		}
		return null;
	}

	private static Path resolveGitCommonDir(Path gitDir) throws IOException {
		Path commondirFile = gitDir.resolve("commondir");
		if (Files.isRegularFile(commondirFile)) {
			String rel = Files.readString(commondirFile, StandardCharsets.UTF_8).trim();
			if (!rel.isEmpty()) {
				Path target = Path.of(rel);
				return target.isAbsolute() ? target.normalize() : gitDir.resolve(target).normalize();
			}
		}
		return gitDir;
	}

	private static String readPackedRef(Path packedRefs, String refPath) throws IOException {
		if (!Files.isRegularFile(packedRefs)) {
			return null;
		}
		for (String line : Files.readAllLines(packedRefs, StandardCharsets.UTF_8)) {
			String trimmed = line.trim();
			if (trimmed.isEmpty() || trimmed.startsWith("#") || trimmed.startsWith("^")) {
				continue;
			}
			int sp = trimmed.indexOf(' ');
			if (sp > 0 && refPath.equals(trimmed.substring(sp + 1).trim())) {
				return trimmed.substring(0, sp).trim();
			}
		}
		return null;
	}

	private static String sha256Hex12(String input) {
		try {
			byte[] digest = MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
			return HexFormat.of().formatHex(digest).substring(0, 12);
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
	}

	private record ExtractedSnapshot(Path directory, DirectorySourceArchive archive) {
	}

	private Path cacheRootDir() {
		String configured = this.properties.getSources().getCacheDir();
		if (configured != null && !configured.isBlank()) {
			return Path.of(configured).toAbsolutePath().normalize();
		}
		return Path.of(System.getProperty("java.io.tmpdir"), "mugsun-start-sources-cache");
	}

	private static Path findArchiveFile(Path dir, String repo, String version) {
		if (!Files.isDirectory(dir)) {
			return null;
		}
		String[] candidates = {
				"mugsun-" + repo + "-" + version + ".tar.gz",
				"mugsun-" + repo + "-" + version + ".tgz",
				"mugsun-" + repo + ".tar.gz"
		};
		for (String name : candidates) {
			Path p = dir.resolve(name);
			if (Files.isRegularFile(p)) {
				return p;
			}
		}
		return null;
	}

	private static boolean hasMarker(Path root, String repo) {
		String marker = MARKER_FILES.get(repo);
		return Files.isDirectory(root) && marker != null && Files.isRegularFile(root.resolve(marker));
	}

	private static void deleteRecursively(Path dir) {
		if (!Files.exists(dir)) {
			return;
		}
		try (var stream = Files.walk(dir)) {
			stream.sorted(Comparator.reverseOrder()).forEach((p) -> {
				try {
					Files.deleteIfExists(p);
				}
				catch (IOException ignored) {
				}
			});
		}
		catch (IOException ignored) {
		}
	}

	private static SourceArchive unavailable(String repo, String version, String mode) {
		return new SourceArchive() {
			@Override
			public String repo() {
				return repo;
			}

			@Override
			public String version() {
				return version;
			}

			@Override
			public String mode() {
				return mode;
			}

			@Override
			public boolean isReady() {
				return false;
			}

			@Override
			public List<SourceEntry> listEntries() {
				return List.of();
			}
		};
	}

	private static final class DirectorySourceArchive implements SourceArchive {

		private final String repo;

		private final String version;

		private final String mode;

		private final Path root;

		private final boolean immutable;

		private final String contentDigest;

		private final SourceProvenance provenance;

		private final String archiveId;

		private volatile List<SourceEntry> cachedEntries;

		DirectorySourceArchive(String repo, String version, String mode, Path root, boolean immutable,
				String contentDigest, SourceProvenance provenance) {
			this.provenance = provenance;
			this.repo = repo;
			this.version = version;
			this.mode = mode;
			this.root = root;
			this.immutable = immutable;
			this.contentDigest = contentDigest == null ? "" : contentDigest;
			this.archiveId = immutable ? (repo + ":" + this.contentDigest) : null;
		}

		@Override
		public String repo() {
			return this.repo;
		}

		@Override
		public String version() {
			return this.version;
		}

		@Override
		public String mode() {
			return this.mode;
		}

		@Override
		public boolean isReady() {
			return true;
		}

		@Override
		public boolean immutable() {
			return this.immutable;
		}

		@Override
		public SourceProvenance provenance() {
			return this.provenance;
		}

		@Override
		public String contentDigest() {
			return this.contentDigest;
		}

		@Override
		public List<SourceEntry> listEntries() {
			if (!this.immutable) {
				return scanEntries();
			}
			List<SourceEntry> existing = this.cachedEntries;
			if (existing != null) {
				return existing;
			}
			synchronized (this) {
				existing = this.cachedEntries;
				if (existing == null) {
					existing = List.copyOf(scanEntries());
					this.cachedEntries = existing;
				}
				return existing;
			}
		}

		private List<SourceEntry> scanEntries() {
			List<SourceEntry> entries = new ArrayList<>();
			try {
				Files.walkFileTree(this.root, new SimpleFileVisitor<>() {
					@Override
					public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attrs) {
						if (!dir.equals(DirectorySourceArchive.this.root)) {
							if (attrs.isSymbolicLink()) {
								return FileVisitResult.SKIP_SUBTREE;
							}
							String name = dir.getFileName().toString();
							String rel = DirectorySourceArchive.this.root.relativize(dir).toString().replace('\\', '/');
							if ((rel.startsWith(".agents/") || rel.startsWith(".hbuilderx/uni-agent/")
									|| SourceFilter.isExcludedDirectory(name))
									&& !SourceFilter.isAppAllowedDirectory(DirectorySourceArchive.this.repo, rel)) {
								return FileVisitResult.SKIP_SUBTREE;
							}
						}
						return FileVisitResult.CONTINUE;
					}

					@Override
					public FileVisitResult visitFile(Path file, BasicFileAttributes attrs) {
						if (attrs.isSymbolicLink() || !attrs.isRegularFile()) {
							return FileVisitResult.CONTINUE;
						}
						String rel = DirectorySourceArchive.this.root.relativize(file).toString().replace('\\', '/');
						if (SourceFilter.isExcludedPath(DirectorySourceArchive.this.repo, rel)) {
							return FileVisitResult.CONTINUE;
						}
						boolean exec = SourceFilter.isExecutable(rel, file);
						entries.add(new SourceEntry.PathSourceEntry(rel, file, attrs.size(), exec,
								DirectorySourceArchive.this.archiveId, DirectorySourceArchive.this.repo));
						return FileVisitResult.CONTINUE;
					}
				});
			}
			catch (IOException ex) {
				throw new IllegalStateException("Failed to traverse source archive " + this.repo, ex);
			}
			entries.sort(Comparator.comparing(SourceEntry::path));
			return entries;
		}

	}

}
