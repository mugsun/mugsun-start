package com.mugsun.start.web;

import java.util.LinkedHashMap;
import java.util.Map;

import com.mugsun.start.catalog.CatalogModels.Catalog;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.source.SourceArchiveProvider;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * {@code GET /healthz}：公开健康与源码源就绪探针，不占用并发信号量。
 */
@RestController
public class HealthController {

	private final CatalogRepository catalogRepository;

	private final SourceArchiveProvider sourceArchiveProvider;

	public HealthController(CatalogRepository catalogRepository, SourceArchiveProvider sourceArchiveProvider) {
		this.catalogRepository = catalogRepository;
		this.sourceArchiveProvider = sourceArchiveProvider;
	}

	@GetMapping("/healthz")
	public ResponseEntity<Map<String, Object>> healthz() {
		if (!this.catalogRepository.isLoaded()) {
			Map<String, Object> down = new LinkedHashMap<>();
			down.put("status", "DOWN");
			return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
				.contentType(ErrorResponses.JSON_UTF8)
				.body(down);
		}
		Catalog catalog = this.catalogRepository.get();
		var sources = this.sourceArchiveProvider.healthSources();
		boolean allReady = sources.values().stream().allMatch(item -> Boolean.TRUE.equals(item.get("ready")));

		Map<String, Object> body = new LinkedHashMap<>();
		body.put("status", allReady ? "UP" : "DEGRADED");
		body.put("catalogVersion", catalog.catalogVersion());
		body.put("mugsunCoreVersion", catalog.platform().mugsunCoreVersion());
		body.put("sourceMode", this.sourceArchiveProvider.sourceMode());
		body.put("sources", sources);

		return ResponseEntity.ok()
			.contentType(ErrorResponses.JSON_UTF8)
			.body(body);
	}

}
