package com.mugsun.start.web;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.generator.ProjectGeneratorService;
import com.mugsun.start.model.FilePreviewReader;
import com.mugsun.start.model.FilePreviewReader.FilePreview;
import com.mugsun.start.model.PreviewTreeBuilder;
import com.mugsun.start.model.PreviewTreeBuilder.PreviewSnapshot;
import com.mugsun.start.model.VirtualFile;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestBinder;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.request.ResolvedGenerateRequest;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 工程目录树预览与单文件内容在线阅读端点（{@code docs/api-contract.md} §4 & §5）。
 */
@RestController
@RequestMapping("/api/v1/preview")
public class PreviewController {

	private final GenerateRequestValidator validator;

	private final ProjectGeneratorService generatorService;

	private final GenerationGuard guard;

	private final MugsunStartProperties properties;

	public PreviewController(GenerateRequestValidator validator, ProjectGeneratorService generatorService,
			GenerationGuard guard, MugsunStartProperties properties) {
		this.validator = validator;
		this.generatorService = generatorService;
		this.guard = guard;
		this.properties = properties;
	}

	@PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<Map<String, Object>> previewPost(HttpServletRequest httpRequest,
			@RequestBody(required = false) GenerateRequest body) {
		return buildPreviewResponse(httpRequest, body);
	}

	@GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<Map<String, Object>> previewGet(HttpServletRequest httpRequest) {
		GenerateRequest bound = GenerateRequestBinder.bind(httpRequest);
		return buildPreviewResponse(httpRequest, bound);
	}

	@PostMapping(path = "/file", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<Map<String, Object>> previewFile(HttpServletRequest httpRequest,
			@RequestBody(required = false) FilePreviewRequest body) throws IOException {
		if (body == null || body.getRequest() == null) {
			throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER,
					List.of(new FieldProblem("request", "required")));
		}
		String safePath = FilePreviewReader.validatePath(body.getPath());
		ResolvedGenerateRequest resolved = this.validator.validateAndResolve(body.getRequest());

		var inputs = this.generatorService.previewSources(resolved);
		String cacheKey = inputs.revision() + "|" + resolved.cacheKey();
		FilePreview preview = this.guard.getPreviewFile(cacheKey, safePath, () -> {
			var sources = inputs.load().get();
			VirtualProject project = this.generatorService.generate(resolved, sources);
			return FilePreviewReader.read(project, safePath, this.properties.getPreview().getMaxFileBytes());
		});

		Map<String, Object> response = new LinkedHashMap<>();
		response.put("requestId", ErrorResponses.requestId(httpRequest));
		response.put("path", preview.path());
		response.put("language", preview.language());
		response.put("content", preview.content());
		response.put("truncated", preview.truncated());
		response.put("sizeBytes", preview.sizeBytes());

		return ResponseEntity.ok()
			.contentType(ErrorResponses.JSON_UTF8)
			.body(response);
	}

	private ResponseEntity<Map<String, Object>> buildPreviewResponse(HttpServletRequest httpRequest,
			GenerateRequest raw) {
		ResolvedGenerateRequest resolved = this.validator.validateAndResolve(raw);
		int maxNodes = this.properties.getPreview().getMaxNodes();
		int maxFileBytes = this.properties.getPreview().getMaxFileBytes();
		var inputs = this.generatorService.previewSources(resolved);
		String cacheKey = inputs.revision() + "|" + resolved.cacheKey();

		PreviewSnapshot snapshot = this.guard.getPreview(cacheKey, () -> {
			var sources = inputs.load().get();
			VirtualProject project = this.generatorService.generate(resolved, sources);
			PreviewSnapshot built = PreviewTreeBuilder.build(project, maxNodes);
			prewarmKeyFiles(cacheKey, project, built.keyFiles(), maxFileBytes);
			return built;
		});

		Map<String, Object> summary = new LinkedHashMap<>();
		summary.put("fileCount", snapshot.fileCount());
		summary.put("dirCount", snapshot.dirCount());
		summary.put("totalSizeBytes", snapshot.totalSizeBytes());
		summary.put("estimatedZipBytes", snapshot.estimatedZipBytes());
		summary.put("projectType", resolved.projectType().id());
		summary.put("database", resolved.database() != null ? resolved.database().id() : null);
		summary.put("modules", resolved.modules());
		summary.put("starters", resolved.starters());
		summary.put("infraServices", resolved.infraServices());
		summary.put("includeApp", resolved.includeApp());

		Map<String, Object> payload = new LinkedHashMap<>();
		payload.put("requestId", ErrorResponses.requestId(httpRequest));
		payload.put("root", snapshot.root());
		payload.put("projectType", snapshot.projectType());
		payload.put("truncated", snapshot.truncated());
		payload.put("tree", snapshot.tree());
		payload.put("keyFiles", snapshot.keyFiles());
		payload.put("summary", summary);
		payload.put("warnings", snapshot.warnings());
		payload.put("nextSteps", snapshot.nextSteps());
		payload.put("cliCommand", snapshot.cliCommand());
		payload.put("curlCommand", snapshot.curlCommand());

		return ResponseEntity.ok()
			.contentType(ErrorResponses.JSON_UTF8)
			.body(payload);
	}

	private void prewarmKeyFiles(String cacheKey, VirtualProject project, List<String> keyFiles, int maxFileBytes) {
		for (String keyPath : keyFiles) {
			VirtualFile file = project.get(keyPath);
			if (file == null || file.size() > maxFileBytes) {
				continue;
			}
			try {
				FilePreview preview = FilePreviewReader.read(project, keyPath, maxFileBytes);
				if (!preview.truncated()) {
					this.guard.putPreviewFile(cacheKey, preview.path(), preview);
				}
			}
			catch (MugsunRequestException | IOException ignored) {
				// 跳过二进制、非法路径或不可读取的关键文件，绝不阻塞 /api/v1/preview 主响应
			}
		}
	}

	public static class FilePreviewRequest {

		private GenerateRequest request;

		private String path;

		public GenerateRequest getRequest() {
			return this.request;
		}

		public void setRequest(GenerateRequest request) {
			this.request = request;
		}

		public String getPath() {
			return this.path;
		}

		public void setPath(String path) {
			this.path = path;
		}

	}

}
