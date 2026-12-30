package com.mugsun.start.web;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.generator.ExportBaseline;
import com.mugsun.start.generator.ProjectGeneratorService;
import com.mugsun.start.generator.ProjectGeneratorService.BundleBinding;
import com.mugsun.start.model.VirtualFile;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestBinder;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.request.GenerationWarning;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceArchiveProvider;
import com.mugsun.start.source.SourceSnapshot;
import com.mugsun.start.zip.DeterministicZipWriter;
import com.mugsun.start.zip.DeterministicZipWriter.PreparedZip;
import com.mugsun.start.zip.StaticBundleService;
import com.mugsun.start.zip.StaticBundleService.BundleMeta;
import com.mugsun.start.zip.StaticBundleService.OverlayBundleSnapshot;
import com.mugsun.start.zip.StaticZipEntryCache;
import com.mugsun.start.zip.StaticZipEntryCache.CompressedEntry;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code POST /api/v1/generate/prepare} 轻量预检端点与 {@code GET|POST /starter.zip} 确定性流式 ZIP 下载端点：
 * <ul>
 * <li>构建信号量（{@code guard.withPermit}）仅包裹内存建树与动态条目压缩阶段（{@code <15 ms}）；</li>
 * <li>慢速网络写出移至独立下载流并发上限（{@code guard.withDownloadPermit}）内执行，彻底消除 4 并发全站 429 雪崩；</li>
 * <li>开写前输出精确 {@code Content-Length} 与 {@code Server-Timing: build;dur=<ms>}；</li>
 * <li>{@code GET /starter.zip?rev=<currentRev>} 支持不可变长期缓存（{@code public, max-age=86400, immutable}）、
 * {@code ETag} 与 {@code If-None-Match -> 304}。</li>
 * </ul>
 */
@RestController
public class StarterDownloadController {

	private static final String IMMUTABLE_CACHE_CONTROL = "public, max-age=86400, immutable";

	private final GenerateRequestValidator validator;

	private final ProjectGeneratorService generatorService;

	private final GenerationGuard guard;

	private final JsonMapper jsonMapper;

	private final CatalogRepository catalogRepository;

	private final SourceArchiveProvider sourceArchiveProvider;

	private final StaticZipEntryCache staticZipEntryCache;

	private final StaticBundleService staticBundleService;

	private final Cache<String, String> etagCache = Caffeine.newBuilder()
		.maximumSize(1024)
		.build();

	/**
	 * 不可变模式 / starter-service 下，把 {@code prepare} 刚生成的轻量 {@link PreparedZip}（仅引用共享静态预压缩条目）
	 * 短暂缓存 30 秒，供浏览器紧接着发起的 {@code GET /starter.zip?rev=...} 零重建直接流式写出。
	 */
	private final Cache<String, PreparedZip> preparedZipCache = Caffeine.newBuilder()
		.maximumSize(32)
		.expireAfterWrite(Duration.ofSeconds(30))
		.build();

	public StarterDownloadController(GenerateRequestValidator validator, ProjectGeneratorService generatorService,
			GenerationGuard guard, JsonMapper jsonMapper, CatalogRepository catalogRepository,
			SourceArchiveProvider sourceArchiveProvider, StaticZipEntryCache staticZipEntryCache,
			StaticBundleService staticBundleService) {
		this.validator = validator;
		this.generatorService = generatorService;
		this.guard = guard;
		this.jsonMapper = jsonMapper;
		this.catalogRepository = catalogRepository;
		this.sourceArchiveProvider = sourceArchiveProvider;
		this.staticZipEntryCache = staticZipEntryCache;
		this.staticBundleService = staticBundleService;
	}

	@PostMapping(path = "/api/v1/generate/prepare", consumes = MediaType.APPLICATION_JSON_VALUE,
			produces = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<Map<String, Object>> prepare(HttpServletRequest httpRequest,
			@RequestBody(required = false) GenerateRequest body) throws IOException {
		long startNanos = System.nanoTime();
		ResolvedGenerateRequest resolved = this.validator.validateAndResolve(body);

		PreparedArtifact artifact = this.guard.withPermit(() -> {
			if (ProjectGeneratorService.bundleBindings(resolved).isEmpty()) {
				String rev = this.sourceArchiveProvider.lightweightRevision(List.of());
				VirtualProject project = this.generatorService.generate(resolved,
						new SourceSnapshot(Map.of(), rev));
				PreparedZip zip = DeterministicZipWriter.prepare(project, this.staticZipEntryCache);
				return new PreparedArtifact(project, zip, rev);
			}
			if (this.sourceArchiveProvider.isImmutableMode()) {
				SourceSnapshot sources = this.sourceArchiveProvider.snapshot();
				VirtualProject project = this.generatorService.generate(resolved, sources);
				PreparedZip zip = DeterministicZipWriter.prepare(project, this.staticZipEntryCache);
				return new PreparedArtifact(project, zip, sources.revision());
			}
			SourceSnapshot sources = this.generatorService.snapshot(resolved);
			VirtualProject project = this.generatorService.generate(resolved, sources);
			PreparedZip zip = DeterministicZipWriter.prepare(project, this.staticZipEntryCache);
			return new PreparedArtifact(project, zip, this.sourceArchiveProvider.lightweightRevision());
		});

		String rev = artifact.rev();
		if (isEtagCacheable(resolved)) {
			this.preparedZipCache.put(rev + "|" + resolved.cacheKey(), artifact.zip());
		}
		String downloadUrl = this.generatorService.buildCanonicalDownloadUrl(resolved, rev);
		String filename = resolved.baseDir() + ".zip";
		long sizeBytes = artifact.zip().exactContentLength();
		if (sizeBytes < 0) {
			sizeBytes = measureZipBytes(artifact.zip());
		}

		List<Map<String, Object>> warnings = artifact.project().warnings().stream()
			.map(GenerationWarning::toMap)
			.toList();

		Map<String, Object> payload = new LinkedHashMap<>();
		payload.put("requestId", ErrorResponses.requestId(httpRequest));
		payload.put("downloadUrl", downloadUrl);
		payload.put("filename", filename);
		payload.put("sizeBytes", sizeBytes);
		payload.put("fileCount", artifact.zip().fileCount());
		payload.put("rev", rev);
		payload.put("warnings", warnings);
		payload.put("nextSteps", artifact.project().nextSteps());
		payload.put("cliCommand", artifact.project().cliCommand());
		payload.put("curlCommand", artifact.project().curlCommand());

		long elapsedNanos = System.nanoTime() - startNanos;
		return ResponseEntity.ok()
			.contentType(ErrorResponses.JSON_UTF8)
			.header(HttpHeaders.CACHE_CONTROL, "no-store")
			.header("Server-Timing", formatServerTiming(elapsedNanos))
			.body(payload);
	}

	@PostMapping(path = "/api/v1/generate/overlay", consumes = MediaType.APPLICATION_JSON_VALUE,
			produces = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<Map<String, Object>> overlay(HttpServletRequest httpRequest,
			@RequestBody(required = false) GenerateRequest body) throws IOException {
		long startNanos = System.nanoTime();
		ResolvedGenerateRequest resolved = this.validator.validateAndResolve(body);

		OverlayArtifact artifact = this.guard.withPermit(() -> buildOverlayArtifact(resolved));
		if (isEtagCacheable(resolved)) {
			this.preparedZipCache.put(artifact.rev() + "|" + resolved.cacheKey(), artifact.zip());
		}

		List<Map<String, Object>> warnings = artifact.project().warnings().stream()
			.map(GenerationWarning::toMap)
			.toList();

		Map<String, Object> payload = new LinkedHashMap<>();
		payload.put("requestId", ErrorResponses.requestId(httpRequest));
		payload.put("filename", resolved.baseDir() + ".zip");
		payload.put("rootDir", artifact.project().root());
		payload.put("rev", artifact.rev());
		payload.put("fallbackDownloadUrl",
				this.generatorService.buildCanonicalDownloadUrl(resolved, artifact.rev()));
		payload.put("sizeBytes", artifact.sizeBytes());
		payload.put("fileCount", artifact.project().files().size());
		payload.put("warnings", warnings);
		payload.put("nextSteps", artifact.project().nextSteps());
		payload.put("cliCommand", artifact.project().cliCommand());
		payload.put("curlCommand", artifact.project().curlCommand());
		payload.put("bundles", artifact.bundles());
		payload.put("keepEntries", artifact.keepEntries());
		payload.put("overlayFiles", artifact.overlayFiles());

		long elapsedNanos = System.nanoTime() - startNanos;
		return ResponseEntity.ok()
			.contentType(ErrorResponses.JSON_UTF8)
			.header(HttpHeaders.CACHE_CONTROL, "no-store")
			.header("Server-Timing", formatServerTiming(elapsedNanos))
			.body(payload);
	}

	private OverlayArtifact buildOverlayArtifact(ResolvedGenerateRequest resolved) throws IOException {
		SourceSnapshot sources = this.sourceArchiveProvider.snapshot();
		VirtualProject project = this.generatorService.generate(resolved, sources);
		String rev = sources.revision();
		List<BundleBinding> bindings = ProjectGeneratorService.bundleBindings(resolved);

		Map<String, BundleBinding> bindingByRepo = new LinkedHashMap<>();
		Map<String, BundleMeta> metaByRepo = new LinkedHashMap<>();
		Map<String, Map<String, CompressedEntry>> ephemeralByRepo = new LinkedHashMap<>();
		Map<String, List<String>> keepEntries = new LinkedHashMap<>();

		for (BundleBinding binding : bindings) {
			SourceArchive archive = sources.require(binding.repo());
			OverlayBundleSnapshot snapshot = this.staticBundleService.inspectForOverlay(archive);
			ExportBaseline.bind(project, binding.dirPrefix(), snapshot.meta().entries());
			bindingByRepo.put(binding.repo(), binding);
			metaByRepo.put(binding.repo(), snapshot.meta());
			keepEntries.put(binding.repo(), new ArrayList<>());
			if (snapshot.ephemeralCompressed() != null) {
				ephemeralByRepo.put(binding.repo(), snapshot.ephemeralCompressed());
			}
		}

		PreparedZip zip = DeterministicZipWriter.prepare(project, this.staticZipEntryCache,
				ephemeralByRepo.isEmpty() ? null : ephemeralByRepo);
		long sizeBytes = zip.measureLength();

		List<Map<String, Object>> overlayFiles = new ArrayList<>();
		Base64.Encoder b64 = Base64.getEncoder();

		for (VirtualFile file : project.files()) {
			if (file instanceof VirtualFile.SourceRefFile ref) {
				String repo = ref.entry().repo();
				BundleBinding binding = (repo != null) ? bindingByRepo.get(repo) : null;
				BundleMeta meta = (repo != null) ? metaByRepo.get(repo) : null;
				String rel = ref.entry().path();
				if (binding != null && meta != null
						&& file.path().equals(binding.dirPrefix() + rel)
						&& file.executable() == ref.entry().executable()
						&& meta.entryPaths().contains(rel)) {
					keepEntries.get(repo).add(rel);
					continue;
				}
			}
			Map<String, Object> ov = new LinkedHashMap<>();
			ov.put("path", file.path());
			ov.put("contentBase64", b64.encodeToString(file.readBytes()));
			ov.put("executable", file.executable());
			overlayFiles.add(ov);
		}

		List<Map<String, Object>> bundles = new ArrayList<>(bindings.size());
		for (BundleBinding binding : bindings) {
			BundleMeta meta = metaByRepo.get(binding.repo());
			Map<String, Object> item = new LinkedHashMap<>();
			item.put("id", binding.repo());
			item.put("url", "/api/v1/bundles/" + binding.repo() + "/" + rev + ".zip");
			item.put("sha256", meta.sha256());
			item.put("sizeBytes", meta.exactSizeBytes());
			item.put("prefix", binding.prefix());
			bundles.add(item);
		}

		return new OverlayArtifact(project, zip, rev, sizeBytes, bundles, keepEntries, overlayFiles);
	}

	@GetMapping("/starter.zip")
	public void downloadGet(HttpServletRequest request, HttpServletResponse response) throws IOException {
		String requestedRev = request.getParameter("rev");
		GenerateRequest raw = GenerateRequestBinder.bind(request);
		boolean starterOnly = "starter-service".equals(raw.getProjectType());
		SourceSnapshot sources = null;
		String currentRev = null;
		if (requestedRev != null && !requestedRev.isBlank()) {
			if (starterOnly) {
				currentRev = this.sourceArchiveProvider.lightweightRevision(List.of());
			}
			else if (!this.sourceArchiveProvider.isImmutableMode()) {
				currentRev = this.sourceArchiveProvider.lightweightRevision();
			}
			else {
				sources = this.sourceArchiveProvider.snapshot();
				currentRev = sources.revision();
			}
		}
		boolean validRev = currentRev != null && requestedRev.equals(currentRev);

		if (validRev && raw.getDescription() == null) {
			// 带有效 rev 的规范化可缓存下载链接必须完全独立于 Accept-Language，确保与 prepare 字节一致且对 CDN/ESA 缓存安全
			raw.setDescription(this.catalogRepository.get().defaults().description().zh());
		}
		streamZip(raw, request, response, validRev, currentRev, sources);
	}

	@PostMapping("/starter.zip")
	public void downloadPost(HttpServletRequest request, HttpServletResponse response) throws IOException {
		String contentTypeHeader = request.getContentType();
		if (contentTypeHeader == null || contentTypeHeader.isBlank()) {
			throw new MugsunRequestException(ErrorCode.UNSUPPORTED_MEDIA_TYPE);
		}
		MediaType mediaType;
		try {
			mediaType = MediaType.parseMediaType(contentTypeHeader);
		}
		catch (IllegalArgumentException ex) {
			throw new MugsunRequestException(ErrorCode.UNSUPPORTED_MEDIA_TYPE);
		}

		GenerateRequest raw;
		if (MediaType.APPLICATION_JSON.isCompatibleWith(mediaType)) {
			byte[] bytes = request.getInputStream().readAllBytes();
			if (bytes.length == 0) {
				raw = new GenerateRequest();
			}
			else {
				try {
					raw = this.jsonMapper.readValue(bytes, GenerateRequest.class);
				}
				catch (JacksonException ex) {
					throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER,
							List.of(new FieldProblem("body", "invalid")));
				}
			}
		}
		else if (MediaType.APPLICATION_FORM_URLENCODED.isCompatibleWith(mediaType)) {
			raw = GenerateRequestBinder.bind(request);
		}
		else {
			throw new MugsunRequestException(ErrorCode.UNSUPPORTED_MEDIA_TYPE);
		}

		streamZip(raw, request, response, false, null, null);
	}

	private void streamZip(GenerateRequest raw, HttpServletRequest request, HttpServletResponse response,
			boolean validRev, String currentRev, SourceSnapshot sources) throws IOException {
		long buildStartNanos = System.nanoTime();
		ResolvedGenerateRequest resolved = this.validator.validateAndResolve(raw);

		boolean cacheableEtag = validRev && isEtagCacheable(resolved);
		String etagKey = cacheableEtag ? (currentRev + "|" + resolved.cacheKey()) : null;
		String ifNoneMatch = validRev ? request.getHeader(HttpHeaders.IF_NONE_MATCH) : null;

		if (cacheableEtag && ifNoneMatch != null && !ifNoneMatch.isBlank()) {
			String cachedEtag = this.etagCache.getIfPresent(etagKey);
			if (cachedEtag != null && etagMatches(ifNoneMatch, cachedEtag)) {
				writeNotModified(response, cachedEtag, System.nanoTime() - buildStartNanos);
				return;
			}
		}

		this.guard.withDownloadPermit(() -> {
			// 1. 内存建树 + 动态条目压缩（<15 ms）：若刚经 prepare 预热且为不可变快照则零重建命中，否则在 buildPermit 内构建并立即释放
			PreparedZip prepared = cacheableEtag ? this.preparedZipCache.getIfPresent(etagKey) : null;
			if (prepared == null) {
				prepared = this.guard.withPermit(() -> {
					VirtualProject project = sources == null ? this.generatorService.generate(resolved)
							: this.generatorService.generate(resolved, sources);
					return DeterministicZipWriter.prepare(project, this.staticZipEntryCache);
				});
				if (cacheableEtag) {
					this.preparedZipCache.put(etagKey, prepared);
				}
			}

			String etag = null;
			if (validRev) {
				if (cacheableEtag) {
					etag = this.etagCache.getIfPresent(etagKey);
				}
				if (etag == null) {
					etag = "\"" + prepared.sha256Hex() + "\"";
					if (cacheableEtag) {
						this.etagCache.put(etagKey, etag);
					}
				}
				long buildNanos = System.nanoTime() - buildStartNanos;
				if (etagMatches(ifNoneMatch, etag)) {
					writeNotModified(response, etag, buildNanos);
					return null;
				}
				writeZipResponse(response, resolved, prepared, true, etag, buildNanos);
			}
			else {
				long buildNanos = System.nanoTime() - buildStartNanos;
				writeZipResponse(response, resolved, prepared, false, null, buildNanos);
			}
			return null;
		});
	}

	private void writeZipResponse(HttpServletResponse response, ResolvedGenerateRequest resolved, PreparedZip prepared,
			boolean immutableCache, String etag, long buildNanos) throws IOException {
		String fileName = resolved.baseDir() + ".zip";
		String encodedName = URLEncoder.encode(fileName, StandardCharsets.UTF_8).replace("+", "%20");

		response.setStatus(HttpServletResponse.SC_OK);
		response.setContentType("application/zip");
		if (prepared.exactContentLength() >= 0) {
			response.setContentLengthLong(prepared.exactContentLength());
		}
		response.setHeader(HttpHeaders.CONTENT_DISPOSITION,
				"attachment; filename=\"" + fileName + "\"; filename*=UTF-8''" + encodedName);
		if (immutableCache && etag != null) {
			response.setHeader(HttpHeaders.CACHE_CONTROL, IMMUTABLE_CACHE_CONTROL);
			response.setHeader(HttpHeaders.ETAG, etag);
		}
		else {
			response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
		}
		response.setHeader("Server-Timing", formatServerTiming(buildNanos));
		response.setHeader("X-Content-Type-Options", "nosniff");

		// 2. 慢速网络流写出（零 Deflate CPU，位于 buildPermit 之外，仅占宽松 downloadPermit）
		prepared.writeTo(response.getOutputStream());
		response.flushBuffer();
	}

	private static void writeNotModified(HttpServletResponse response, String etag, long buildNanos)
			throws IOException {
		response.setStatus(HttpServletResponse.SC_NOT_MODIFIED);
		response.setHeader(HttpHeaders.ETAG, etag);
		response.setHeader(HttpHeaders.CACHE_CONTROL, IMMUTABLE_CACHE_CONTROL);
		response.setHeader("Server-Timing", formatServerTiming(buildNanos));
		response.setHeader("X-Content-Type-Options", "nosniff");
		response.flushBuffer();
	}

	private boolean isEtagCacheable(ResolvedGenerateRequest resolved) {
		return "starter-service".equals(resolved.projectType().id()) || this.sourceArchiveProvider.isImmutableMode();
	}

	private static long measureZipBytes(PreparedZip zip) throws IOException {
		long[] total = new long[1];
		zip.writeTo(new java.io.OutputStream() {
			@Override
			public void write(int b) {
				total[0]++;
			}

			@Override
			public void write(byte[] b, int off, int len) {
				total[0] += len;
			}
		});
		return total[0];
	}

	static String formatServerTiming(long elapsedNanos) {
		double ms = Math.max(0.0, elapsedNanos / 1_000_000.0);
		return String.format(Locale.ROOT, "build;dur=%.1f", ms);
	}

	static boolean etagMatches(String ifNoneMatch, String currentEtag) {
		if (ifNoneMatch == null || ifNoneMatch.isBlank()) {
			return false;
		}
		String normalized = stripWeak(currentEtag);
		for (String part : ifNoneMatch.split(",")) {
			String token = part.trim();
			if ("*".equals(token) || normalized.equals(stripWeak(token))) {
				return true;
			}
		}
		return false;
	}

	private static String stripWeak(String tag) {
		String t = tag.trim();
		if (t.startsWith("W/") || t.startsWith("w/")) {
			t = t.substring(2).trim();
		}
		return t;
	}

	private record PreparedArtifact(VirtualProject project, PreparedZip zip, String rev) {
	}

	private record OverlayArtifact(
			VirtualProject project,
			PreparedZip zip,
			String rev,
			long sizeBytes,
			List<Map<String, Object>> bundles,
			Map<String, List<String>> keepEntries,
			List<Map<String, Object>> overlayFiles) {
	}

}
