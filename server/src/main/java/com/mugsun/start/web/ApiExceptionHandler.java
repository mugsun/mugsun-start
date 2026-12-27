package com.mugsun.start.web;

import java.util.List;

import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * 最高优先级全局异常拦截器（优先于 {@code mugsun-starter-web} 的默认处理，确保严格输出契约 §8 JSON 错误体）。
 */
@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
public class ApiExceptionHandler {

	private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

	private final ErrorResponses errors;

	public ApiExceptionHandler(ErrorResponses errors) {
		this.errors = errors;
	}

	@ExceptionHandler(MugsunRequestException.class)
	public ResponseEntity<Object> handleMugsun(HttpServletRequest request, MugsunRequestException ex) {
		return this.errors.entity(request, ex);
	}

	@ExceptionHandler(HttpMessageNotReadableException.class)
	public ResponseEntity<Object> handleUnreadable(HttpServletRequest request, HttpMessageNotReadableException ex) {
		log.info("请求体无法解析 requestId={} {} {}", ErrorResponses.requestId(request), request.getMethod(),
				request.getRequestURI());
		return this.errors.entity(request, ErrorCode.INVALID_PARAMETER,
				List.of(new FieldProblem("body", "invalid")), null, null);
	}

	@ExceptionHandler(Exception.class)
	public ResponseEntity<Object> handleUnexpected(HttpServletRequest request, Exception ex) {
		if (ex instanceof ErrorResponse framework) {
			int status = framework.getStatusCode().value();
			if (status >= 500) {
				log.error("INTERNAL_ERROR requestId={} {} {}", ErrorResponses.requestId(request), request.getMethod(),
						request.getRequestURI(), ex);
			}
			return this.errors.forStatus(request, status);
		}
		boolean generation = isGenerationPath(request.getRequestURI());
		ErrorCode code = generation ? ErrorCode.GENERATION_FAILED : ErrorCode.INTERNAL_ERROR;
		log.error("{} requestId={} {} {}", code, ErrorResponses.requestId(request), request.getMethod(),
				request.getRequestURI(), ex);
		return this.errors.entity(request, code, List.of(), new Object[0], null);
	}

	static boolean isGenerationPath(String uri) {
		return uri != null && (uri.startsWith("/starter.")
				|| uri.startsWith("/api/v1/preview")
				|| uri.startsWith("/api/v1/generate/")
				|| uri.startsWith("/api/v1/bundles/"));
	}

}
