package com.mugsun.start.web;

import java.util.List;

/**
 * 可直接映射为契约统一错误响应体的受控异常。
 */
public class MugsunRequestException extends RuntimeException {

	private final ErrorCode code;

	private final List<FieldProblem> problems;

	private final Long retryAfterSeconds;

	public MugsunRequestException(ErrorCode code, List<FieldProblem> problems, Long retryAfterSeconds) {
		super(code.name());
		this.code = code;
		this.problems = problems == null ? List.of() : List.copyOf(problems);
		this.retryAfterSeconds = retryAfterSeconds;
	}

	public MugsunRequestException(ErrorCode code, List<FieldProblem> problems) {
		this(code, problems, null);
	}

	public MugsunRequestException(ErrorCode code) {
		this(code, List.of(), null);
	}

	public static MugsunRequestException rateLimited(long retryAfterSeconds) {
		return new MugsunRequestException(ErrorCode.RATE_LIMITED, List.of(), Math.max(1L, retryAfterSeconds));
	}

	public static MugsunRequestException templateUnavailable() {
		return new MugsunRequestException(ErrorCode.TEMPLATE_UNAVAILABLE, List.of(), null);
	}

	public ErrorCode code() {
		return this.code;
	}

	public List<FieldProblem> problems() {
		return this.problems;
	}

	public Long retryAfterSeconds() {
		return this.retryAfterSeconds;
	}

}
