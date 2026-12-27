package com.mugsun.start.web;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;

import com.mugsun.start.generator.ProjectGeneratorService;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestBinder;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.zip.DeterministicZipWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code GET /starter.zip} 与 {@code POST /starter.zip} 确定性流式 ZIP 下载端点（{@code docs/api-contract.md} §6）。
 */
@RestController
public class StarterDownloadController {

	private final GenerateRequestValidator validator;

	private final ProjectGeneratorService generatorService;

	private final GenerationGuard guard;

	private final JsonMapper jsonMapper;

	public StarterDownloadController(GenerateRequestValidator validator, ProjectGeneratorService generatorService,
			GenerationGuard guard, JsonMapper jsonMapper) {
		this.validator = validator;
		this.generatorService = generatorService;
		this.guard = guard;
		this.jsonMapper = jsonMapper;
	}

	@GetMapping("/starter.zip")
	public void downloadGet(HttpServletRequest request, HttpServletResponse response) throws IOException {
		GenerateRequest raw = GenerateRequestBinder.bind(request);
		streamZip(raw, response);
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

		streamZip(raw, response);
	}

	private void streamZip(GenerateRequest raw, HttpServletResponse response) throws IOException {
		ResolvedGenerateRequest resolved = this.validator.validateAndResolve(raw);

		this.guard.withPermit(() -> {
			VirtualProject project = this.generatorService.generate(resolved);
			String fileName = resolved.baseDir() + ".zip";
			String encodedName = URLEncoder.encode(fileName, StandardCharsets.UTF_8).replace("+", "%20");

			response.setStatus(HttpServletResponse.SC_OK);
			response.setContentType("application/zip");
			response.setHeader(HttpHeaders.CONTENT_DISPOSITION,
					"attachment; filename=\"" + fileName + "\"; filename*=UTF-8''" + encodedName);
			response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
			response.setHeader("X-Content-Type-Options", "nosniff");

			DeterministicZipWriter.write(project, response.getOutputStream());
			response.flushBuffer();
			return null;
		});
	}

}
