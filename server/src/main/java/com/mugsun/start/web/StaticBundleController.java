package com.mugsun.start.web;

import java.io.IOException;
import java.util.List;

import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceArchiveProvider;
import com.mugsun.start.zip.StaticBundleService;
import com.mugsun.start.zip.StaticBundleService.BundleMeta;
import com.mugsun.start.zip.StaticBundleService.BundleStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * 静态基础分片下载端点：{@code GET /api/v1/bundles/{repo}/{rev}.zip}。
 * <ul>
 * <li>仅白名单放行 {@code boot} / {@code pc} / {@code app}，非法仓库返回 400；</li>
 * <li>严格校验 12 位小写 hex 修订号与当前归档 {@code rev} 一致，过期或不匹配返回 404 防缓存脏包；</li>
 * <li>直接复用 {@code StaticZipEntryCache} 零重压流式输出，支持 {@code immutable} 1 年强缓存、
 * {@code ETag} 与 {@code If-None-Match -> 304}；</li>
 * <li>慢速网络写出仅占用独立 {@code guard.withDownloadPermit}，绝不占用 4 并发构建锁。</li>
 * </ul>
 */
@RestController
public class StaticBundleController {

	public static final String BUNDLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

	private final SourceArchiveProvider sourceArchiveProvider;

	private final StaticBundleService staticBundleService;

	private final GenerationGuard guard;

	public StaticBundleController(SourceArchiveProvider sourceArchiveProvider, StaticBundleService staticBundleService,
			GenerationGuard guard) {
		this.sourceArchiveProvider = sourceArchiveProvider;
		this.staticBundleService = staticBundleService;
		this.guard = guard;
	}

	@GetMapping("/api/v1/bundles/{repo}/{rev}.zip")
	public void downloadBundle(@PathVariable String repo, @PathVariable String rev,
			HttpServletRequest request, HttpServletResponse response) throws IOException {
		long startNanos = System.nanoTime();

		if (!StaticBundleService.isSupportedRepo(repo)) {
			throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER,
					List.of(new FieldProblem("repo", "unsupported")));
		}
		if (!StaticBundleService.isValidRevFormat(rev)) {
			throw new MugsunRequestException(ErrorCode.FILE_NOT_FOUND);
		}

		SourceArchive archive = this.sourceArchiveProvider.requireArchive(repo);
		String currentRev = this.sourceArchiveProvider.currentRevision();
		if (!rev.equals(currentRev)) {
			throw new MugsunRequestException(ErrorCode.FILE_NOT_FOUND);
		}

		String ifNoneMatch = request.getHeader(HttpHeaders.IF_NONE_MATCH);
		if (archive.immutable() && ifNoneMatch != null && !ifNoneMatch.isBlank()) {
			BundleMeta cachedMeta = this.staticBundleService.getCachedMeta(archive);
			if (cachedMeta != null) {
				String cachedEtag = "\"" + cachedMeta.sha256() + "\"";
				if (StarterDownloadController.etagMatches(ifNoneMatch, cachedEtag)) {
					writeNotModified(response, cachedEtag, System.nanoTime() - startNanos);
					return;
				}
			}
		}

		this.guard.withDownloadPermit(() -> {
			BundleStream stream = this.staticBundleService.openStream(archive);
			String etag = "\"" + stream.meta().sha256() + "\"";
			long buildNanos = System.nanoTime() - startNanos;
			if (StarterDownloadController.etagMatches(ifNoneMatch, etag)) {
				writeNotModified(response, etag, buildNanos);
				return null;
			}
			writeBundleResponse(response, stream, etag, buildNanos);
			return null;
		});
	}

	private static void writeBundleResponse(HttpServletResponse response, BundleStream stream, String etag,
			long buildNanos) throws IOException {
		response.setStatus(HttpServletResponse.SC_OK);
		response.setContentType("application/zip");
		if (stream.meta().exactSizeBytes() >= 0) {
			response.setContentLengthLong(stream.meta().exactSizeBytes());
		}
		response.setHeader(HttpHeaders.CACHE_CONTROL, BUNDLE_CACHE_CONTROL);
		response.setHeader(HttpHeaders.ETAG, etag);
		response.setHeader("Server-Timing", StarterDownloadController.formatServerTiming(buildNanos));
		response.setHeader("X-Content-Type-Options", "nosniff");

		stream.zip().writeTo(response.getOutputStream());
		response.flushBuffer();
	}

	private static void writeNotModified(HttpServletResponse response, String etag, long buildNanos)
			throws IOException {
		response.setStatus(HttpServletResponse.SC_NOT_MODIFIED);
		response.setHeader(HttpHeaders.ETAG, etag);
		response.setHeader(HttpHeaders.CACHE_CONTROL, BUNDLE_CACHE_CONTROL);
		response.setHeader("Server-Timing", StarterDownloadController.formatServerTiming(buildNanos));
		response.setHeader("X-Content-Type-Options", "nosniff");
		response.flushBuffer();
	}

}
