package com.mugsun.start.web;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import com.mugsun.start.config.WebConfig;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.context.MessageSource;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;

/**
 * 统一错误响应构造器（{@code docs/api-contract.md} §8）：
 * {@code {code, message, requestId, timestamp, details[{field, reason, message}]}}。
 * 所有面向用户的文案均来自受控中英文资源束，绝不泄漏异常类名、堆栈、文件路径或机器码。
 */
@Component
public class ErrorResponses {

	public static final MediaType JSON_UTF8 = new MediaType(MediaType.APPLICATION_JSON, StandardCharsets.UTF_8);

	public static final long DEFAULT_RETRY_AFTER_SECONDS = 5L;

	private final MessageSource messages;

	public ErrorResponses(MessageSource messages) {
		this.messages = messages;
	}

	public Map<String, Object> body(ErrorCode code, List<FieldProblem> problems, Object[] args, String requestId) {
		return buildBody(effectiveLocale(), code, problems, args, requestId);
	}

	public Map<String, Object> body(HttpServletRequest request, ErrorCode code, List<FieldProblem> problems,
			Object[] args, String requestId) {
		Locale locale = (request != null) ? WebConfig.resolveAcceptLanguage(request) : effectiveLocale();
		return buildBody(locale, code, problems, args, requestId);
	}

	private Map<String, Object> buildBody(Locale locale, ErrorCode code, List<FieldProblem> problems, Object[] args,
			String requestId) {
		List<FieldProblem> safeProblems = (problems == null) ? List.of() : problems;
		List<Map<String, Object>> details = safeProblems.stream().map((p) -> detail(p, locale)).toList();

		String message;
		if (code == ErrorCode.INVALID_PARAMETER && details.size() == 1) {
			message = (String) details.get(0).get("message");
		}
		else {
			Object[] msgArgs = (args != null) ? args : new Object[] { joined(safeProblems) };
			message = this.messages.getMessage("error." + code.name(), msgArgs, null, locale);
			if (message == null || message.isBlank()) {
				message = this.messages.getMessage(
						code.status().is5xxServerError() ? "error.INTERNAL_ERROR" : "detail.invalid",
						null, locale);
			}
		}

		Map<String, Object> body = new LinkedHashMap<>();
		body.put("code", code.name());
		body.put("message", message);
		body.put("requestId", requestId);
		body.put("timestamp", Instant.now().truncatedTo(ChronoUnit.SECONDS).toString());
		body.put("details", details);
		return body;
	}

	public static Long retryAfter(ErrorCode code, Long retryAfterSeconds) {
		if (code != ErrorCode.RATE_LIMITED) {
			return retryAfterSeconds;
		}
		return (retryAfterSeconds != null) ? Math.max(1L, retryAfterSeconds) : DEFAULT_RETRY_AFTER_SECONDS;
	}

	public ResponseEntity<Object> entity(HttpServletRequest request, MugsunRequestException ex) {
		return entity(request, ex.code(), ex.problems(), null, ex.retryAfterSeconds());
	}

	public ResponseEntity<Object> entity(HttpServletRequest request, ErrorCode code, List<FieldProblem> problems,
			Object[] args, Long retryAfterSeconds) {
		ResponseEntity.BodyBuilder builder = ResponseEntity.status(code.status())
			.contentType(JSON_UTF8);
		Long retry = retryAfter(code, retryAfterSeconds);
		if (retry != null) {
			builder.header(HttpHeaders.RETRY_AFTER, Long.toString(retry));
			if (args == null || args.length == 0) {
				args = new Object[] { retry.toString() };
			}
		}
		String reqId = ensureRequestId(request);
		builder.header(RequestIds.HEADER, reqId);
		return builder.body(body(request, code, problems, args, reqId));
	}

	public static ErrorCode codeFor(int status) {
		return switch (status) {
			case 404 -> ErrorCode.NOT_FOUND;
			case 405 -> ErrorCode.METHOD_NOT_ALLOWED;
			case 406 -> ErrorCode.NOT_ACCEPTABLE;
			case 415 -> ErrorCode.UNSUPPORTED_MEDIA_TYPE;
			case 429 -> ErrorCode.RATE_LIMITED;
			case 503 -> ErrorCode.TEMPLATE_UNAVAILABLE;
			default -> (status >= 500) ? ErrorCode.INTERNAL_ERROR : ErrorCode.INVALID_PARAMETER;
		};
	}

	public ResponseEntity<Object> forStatus(HttpServletRequest request, int status) {
		ErrorCode code = codeFor(status);
		List<FieldProblem> problems = (code == ErrorCode.INVALID_PARAMETER)
				? List.of(new FieldProblem("request", "invalid")) : List.of();
		Object[] args = (code == ErrorCode.INVALID_PARAMETER) ? null : new Object[0];
		ResponseEntity.BodyBuilder builder = ResponseEntity.status(status).contentType(JSON_UTF8);
		Long retry = retryAfter(code, null);
		if (retry != null) {
			args = new Object[] { retry.toString() };
			builder.header(HttpHeaders.RETRY_AFTER, Long.toString(retry));
		}
		String reqId = ensureRequestId(request);
		builder.header(RequestIds.HEADER, reqId);
		return builder.body(body(request, code, problems, args, reqId));
	}

	public static String requestId(HttpServletRequest request) {
		Object id = (request != null) ? request.getAttribute(RequestIds.ATTRIBUTE) : null;
		return (id != null) ? id.toString() : null;
	}

	private static String ensureRequestId(HttpServletRequest request) {
		String id = requestId(request);
		if (id != null) {
			return id;
		}
		id = RequestIds.ulid();
		if (request != null) {
			request.setAttribute(RequestIds.ATTRIBUTE, id);
		}
		return id;
	}

	private static Locale effectiveLocale() {
		Locale locale = LocaleContextHolder.getLocale();
		if (locale != null && "en".equalsIgnoreCase(locale.getLanguage())) {
			return Locale.ENGLISH;
		}
		return Locale.SIMPLIFIED_CHINESE;
	}

	private Map<String, Object> detail(FieldProblem p, Locale locale) {
		String specific = "detail." + p.field() + "." + p.reason();
		String generic = "detail." + p.reason();
		String message = this.messages.getMessage(specific, p.args(), null, locale);
		if (message == null) {
			message = this.messages.getMessage(generic, p.args(), null, locale);
		}
		if (message == null) {
			message = this.messages.getMessage("detail.invalid", null, locale);
		}
		Map<String, Object> d = new LinkedHashMap<>();
		d.put("field", p.field());
		d.put("reason", p.reason());
		d.put("message", message);
		return d;
	}

	private static String joined(List<FieldProblem> problems) {
		return String.join(", ", problems.stream()
			.map((p) -> (p.args() != null && p.args().length > 0) ? String.valueOf(p.args()[0]) : p.field())
			.distinct()
			.toList());
	}

}
