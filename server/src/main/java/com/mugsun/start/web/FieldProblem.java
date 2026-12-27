package com.mugsun.start.web;

/**
 * 错误体 {@code details[]} 中的字段级校验问题。
 */
public record FieldProblem(String field, String reason, Object... args) {

	public FieldProblem(String field, String reason) {
		this(field, reason, new Object[0]);
	}

}
