package com.mugsun.start.web;

import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.webmvc.error.ErrorController;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 接管 Spring Boot 4 {@code /error} 分派，统一返回契约 §8 错误 JSON 与 {@code X-Request-Id}。
 */
@RestController
@RequestMapping("${server.error.path:${error.path:/error}}")
public class MugsunErrorController implements ErrorController {

	private static final Logger log = LoggerFactory.getLogger(MugsunErrorController.class);

	private final ErrorResponses errors;

	public MugsunErrorController(ErrorResponses errors) {
		this.errors = errors;
	}

	@RequestMapping
	public ResponseEntity<Object> error(HttpServletRequest request, HttpServletResponse response) {
		String id = ErrorResponses.requestId(request);
		if (id == null) {
			id = RequestIds.ulid();
			request.setAttribute(RequestIds.ATTRIBUTE, id);
		}
		if (!response.containsHeader(RequestIds.HEADER)) {
			response.setHeader(RequestIds.HEADER, id);
		}
		int status = status(request);
		if (status >= 500) {
			Object ex = request.getAttribute(RequestDispatcher.ERROR_EXCEPTION);
			log.error("INTERNAL_ERROR requestId={} {}", id, request.getAttribute(RequestDispatcher.ERROR_REQUEST_URI),
					(ex instanceof Throwable t) ? t : null);
		}
		else {
			log.info("错误分派 requestId={} status={} uri={}", id, status,
					request.getAttribute(RequestDispatcher.ERROR_REQUEST_URI));
		}
		return this.errors.forStatus(request, status);
	}

	private static int status(HttpServletRequest request) {
		Object code = request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE);
		if (code instanceof Integer i && i >= 400 && i <= 599) {
			return i;
		}
		return 404;
	}

}
