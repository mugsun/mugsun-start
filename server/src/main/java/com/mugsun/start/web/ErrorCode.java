package com.mugsun.start.web;

import org.springframework.http.HttpStatus;

/**
 * 统一错误码枚举（{@code docs/api-contract.md} §8.2）。
 */
public enum ErrorCode {

	INVALID_PARAMETER(HttpStatus.BAD_REQUEST),
	UNSUPPORTED_OPTION(HttpStatus.BAD_REQUEST),
	UNKNOWN_MODULE(HttpStatus.BAD_REQUEST),
	UNKNOWN_STARTER(HttpStatus.BAD_REQUEST),
	UNKNOWN_INFRA_SERVICE(HttpStatus.BAD_REQUEST),
	OPTION_NOT_APPLICABLE(HttpStatus.BAD_REQUEST),
	BINARY_FILE_NOT_PREVIEWABLE(HttpStatus.BAD_REQUEST),
	NOT_FOUND(HttpStatus.NOT_FOUND),
	FILE_NOT_FOUND(HttpStatus.NOT_FOUND),
	METHOD_NOT_ALLOWED(HttpStatus.METHOD_NOT_ALLOWED),
	NOT_ACCEPTABLE(HttpStatus.NOT_ACCEPTABLE),
	UNSUPPORTED_MEDIA_TYPE(HttpStatus.UNSUPPORTED_MEDIA_TYPE),
	RATE_LIMITED(HttpStatus.TOO_MANY_REQUESTS),
	GENERATION_FAILED(HttpStatus.INTERNAL_SERVER_ERROR),
	INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR),
	TEMPLATE_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE);

	private final HttpStatus status;

	ErrorCode(HttpStatus status) {
		this.status = status;
	}

	public HttpStatus status() {
		return this.status;
	}

}
