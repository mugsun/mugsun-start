package com.mugsun.start.web;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;

import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.source.SourceArchiveProvider;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code GET /api/v1/metadata}：原样暴露 {@code catalog/catalog.json} 单一真源并附加运行期源码状态，
 * 支持 32 位十六进制 SHA-256 前缀 {@code ETag} 与 {@code 304 Not Modified}。
 */
@RestController
@RequestMapping("/api/v1/metadata")
public class MetadataController {

	private static final CacheControl CACHE_CONTROL = CacheControl.maxAge(java.time.Duration.ofSeconds(300))
		.cachePublic();

	private final CatalogRepository catalogRepository;

	private final SourceArchiveProvider sourceArchiveProvider;

	private final JsonMapper jsonMapper;

	public MetadataController(CatalogRepository catalogRepository, SourceArchiveProvider sourceArchiveProvider,
			JsonMapper jsonMapper) {
		this.catalogRepository = catalogRepository;
		this.sourceArchiveProvider = sourceArchiveProvider;
		this.jsonMapper = jsonMapper;
	}

	@GetMapping
	public ResponseEntity<byte[]> metadata(
			@RequestHeader(value = HttpHeaders.IF_NONE_MATCH, required = false) String ifNoneMatch) {
		Map<String, Object> raw = this.catalogRepository.get().rawDocument();
		Map<String, Object> payload = new LinkedHashMap<>();

		// 按契约顺序：schemaVersion、catalogVersion、sourceMode、sourcesReady，随后透传 catalog 全字段
		putIfPresent(payload, raw, "schemaVersion");
		putIfPresent(payload, raw, "catalogVersion");
		payload.put("sourceMode", this.sourceArchiveProvider.sourceMode());
		payload.put("sourcesReady", this.sourceArchiveProvider.sourcesReady());
		raw.forEach(payload::putIfAbsent);

		byte[] bytes = this.jsonMapper.writeValueAsBytes(payload);
		String etag = "\"" + sha256Prefix32(bytes) + "\"";

		if (etagMatches(ifNoneMatch, etag)) {
			return ResponseEntity.status(HttpStatus.NOT_MODIFIED)
				.eTag(etag)
				.cacheControl(CACHE_CONTROL)
				.build();
		}

		return ResponseEntity.ok()
			.contentType(ErrorResponses.JSON_UTF8)
			.eTag(etag)
			.cacheControl(CACHE_CONTROL)
			.body(bytes);
	}

	private static void putIfPresent(Map<String, Object> target, Map<String, Object> source, String key) {
		if (source.containsKey(key)) {
			target.put(key, source.get(key));
		}
	}

	private static String sha256Prefix32(byte[] data) {
		try {
			byte[] digest = MessageDigest.getInstance("SHA-256").digest(data);
			return HexFormat.of().formatHex(digest).substring(0, 32);
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
	}

	private static boolean etagMatches(String ifNoneMatch, String currentEtag) {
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

}
