package com.mugsun.start.request;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import com.mugsun.start.web.ErrorCode;
import com.mugsun.start.web.FieldProblem;
import com.mugsun.start.web.MugsunRequestException;
import jakarta.servlet.http.HttpServletRequest;

/**
 * 将 Query / Form 参数绑定到 {@link GenerateRequest}（严格遵循 {@code docs/api-contract.md} §3.2 映射表）。
 */
public final class GenerateRequestBinder {

	private GenerateRequestBinder() {
	}

	public static GenerateRequest bind(HttpServletRequest httpRequest) {
		Map<String, String[]> params = httpRequest.getParameterMap();
		GenerateRequest req = new GenerateRequest();
		req.setProjectType(first(params, "projectType"));
		req.setType(first(params, "type"));
		req.setGroupId(first(params, "groupId"));
		req.setArtifactId(first(params, "artifactId"));
		req.setName(first(params, "name"));
		req.setDescription(first(params, "description"));
		req.setPackageName(first(params, "packageName"));
		req.setBizPackage(first(params, "bizPackage"));
		req.setVersion(first(params, "version"));
		req.setBaseDir(first(params, "baseDir"));
		req.setDatabase(first(params, "database"));
		req.setDb(first(params, "db"));
		req.setModules(listParam(params, "modules"));
		req.setStarters(listParam(params, "starters"));
		req.setIncludeApp(boolParam(params, "includeApp"));

		GenerateRequest.AppOptions app = new GenerateRequest.AppOptions();
		boolean hasApp = false;
		hasApp |= setIfPresent(params, "appName", app::setAppName);
		hasApp |= setIfPresent(params, "appSlug", app::setAppSlug);
		hasApp |= setIfPresent(params, "adapter", app::setAdapter);
		hasApp |= setIfPresent(params, "apiBaseUrl", app::setApiBaseUrl);
		hasApp |= setIfPresent(params, "wxAppId", app::setWxAppId);
		hasApp |= setIfPresent(params, "harmonyBundleName", app::setHarmonyBundleName);
		hasApp |= setIfPresent(params, "dcloudAppId", app::setDcloudAppId);
		hasApp |= setIfPresent(params, "companyName", app::setCompanyName);
		hasApp |= setIfPresent(params, "icpNumber", app::setIcpNumber);
		hasApp |= setIfPresent(params, "contactEmail", app::setContactEmail);
		Boolean cleanDemo = boolParam(params, "cleanDemo");
		if (cleanDemo != null) {
			app.setCleanDemo(cleanDemo);
			hasApp = true;
		}
		if (hasApp) {
			req.setAppOptions(app);
		}

		GenerateRequest.DeliveryOptions delivery = new GenerateRequest.DeliveryOptions();
		boolean hasDelivery = false;
		Boolean dockerCompose = boolParam(params, "dockerCompose");
		if (dockerCompose != null) {
			delivery.setDockerCompose(dockerCompose);
			hasDelivery = true;
		}
		Boolean dockerfile = boolParam(params, "dockerfile");
		if (dockerfile != null) {
			delivery.setDockerfile(dockerfile);
			hasDelivery = true;
		}
		Boolean githubCi = boolParam(params, "githubCi");
		if (githubCi != null) {
			delivery.setGithubCi(githubCi);
			hasDelivery = true;
		}
		if (hasDelivery) {
			req.setDeliveryOptions(delivery);
		}
		return req;
	}

	private static boolean setIfPresent(Map<String, String[]> params, String key,
			java.util.function.Consumer<String> setter) {
		String val = first(params, key);
		if (val != null) {
			setter.accept(val);
			return true;
		}
		return false;
	}

	private static String first(Map<String, String[]> params, String key) {
		String[] values = params.get(key);
		if (values == null || values.length == 0) {
			return null;
		}
		return values[0];
	}

	private static List<String> listParam(Map<String, String[]> params, String key) {
		String[] values = params.get(key);
		if (values == null) {
			return null;
		}
		List<String> result = new ArrayList<>();
		for (String raw : values) {
			if (raw == null || raw.isBlank()) {
				continue;
			}
			for (String item : raw.split(",")) {
				String trimmed = item.trim();
				if (!trimmed.isEmpty()) {
					result.add(trimmed);
				}
			}
		}
		return result;
	}

	private static Boolean boolParam(Map<String, String[]> params, String key) {
		String raw = first(params, key);
		if (raw == null || raw.isBlank()) {
			return null;
		}
		String v = raw.trim().toLowerCase(Locale.ROOT);
		if ("true".equals(v) || "1".equals(v)) {
			return Boolean.TRUE;
		}
		if ("false".equals(v) || "0".equals(v)) {
			return Boolean.FALSE;
		}
		throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER,
				List.of(new FieldProblem(key, "invalid")));
	}

}
