package com.mugsun.start.request;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 非阻塞警告条目（{@code docs/api-contract.md} §3.4）。
 */
public record GenerationWarning(String code, String severity, String field, Map<String, String> message) {

	public static GenerationWarning of(String code, String severity, String field, String zh, String en) {
		Map<String, String> msg = new LinkedHashMap<>();
		msg.put("zh", zh);
		msg.put("en", en);
		return new GenerationWarning(code, severity, field, Map.copyOf(msg));
	}

	public Map<String, Object> toMap() {
		Map<String, Object> out = new LinkedHashMap<>();
		out.put("code", this.code);
		out.put("severity", this.severity);
		out.put("field", this.field);
		out.put("message", this.message);
		return out;
	}

}
