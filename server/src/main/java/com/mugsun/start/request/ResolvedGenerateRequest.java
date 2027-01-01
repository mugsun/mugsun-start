package com.mugsun.start.request;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import com.mugsun.start.catalog.CatalogModels.DatabaseSpec;
import com.mugsun.start.catalog.CatalogModels.ProjectTypeSpec;

/**
 * 经过全量默认值补齐与严格校验后的不可变生成请求。
 */
public record ResolvedGenerateRequest(
		ProjectTypeSpec projectType,
		String groupId,
		String artifactId,
		String name,
		String description,
		String packageName,
		String bizPackage,
		String version,
		String baseDir,
		DatabaseSpec database,
		List<String> modules,
		List<String> starters,
		List<String> infraServices,
		boolean includeApp,
		ResolvedAppOptions appOptions,
		ResolvedDeliveryOptions deliveryOptions,
		List<GenerationWarning> warnings) {

	public record ResolvedAppOptions(
			String appName,
			String appSlug,
			String adapter,
			String apiBaseUrl,
			String wxAppId,
			String harmonyBundleName,
			String dcloudAppId,
			String companyName,
			String icpNumber,
			String contactEmail,
			boolean cleanDemo) {
	}

	public record ResolvedDeliveryOptions(
			boolean dockerCompose,
			boolean dockerfile,
			boolean githubCi) {
	}

	public boolean hasModule(String id) {
		return this.modules.contains(id);
	}

	public boolean hasStarter(String id) {
		return this.starters.contains(id);
	}

	public boolean hasInfraService(String id) {
		return this.infraServices.contains(id);
	}

	public boolean needsApp() {
		return "mobile-app".equals(this.projectType.id()) || this.includeApp;
	}

	static String derivePackageName(String groupId, String artifactId) {
		String g = groupId == null ? "" : groupId.trim();
		String a = artifactId == null ? "" : artifactId.trim().replace('-', '_').toLowerCase(Locale.ROOT);
		if (g.isEmpty()) {
			return a;
		}
		if (a.isEmpty()) {
			return g;
		}
		return g + "." + a;
	}

	public boolean hasCustomPackageName() {
		return !this.packageName.equals(derivePackageName(this.groupId, this.artifactId));
	}

	/** 供 `<artifactId>-biz` 模块使用的有效业务扩展包名 */
	public String effectiveBizPackage() {
		return (this.bizPackage != null && !this.bizPackage.isBlank()) ? this.bizPackage : this.packageName;
	}

	/** 规范化缓存键（长度前缀防碰撞） */
	public String cacheKey() {
		List<String> parts = new ArrayList<>();
		parts.add(this.projectType.id());
		parts.add(this.groupId);
		parts.add(this.artifactId);
		parts.add(this.name);
		parts.add(this.description);
		parts.add(this.packageName);
		parts.add(this.bizPackage);
		parts.add(this.version);
		parts.add(this.baseDir);
		parts.add(this.database != null ? this.database.id() : "");
		parts.add(String.join(",", this.modules));
		parts.add(String.join(",", this.starters));
		parts.add(String.join(",", this.infraServices));
		parts.add(Boolean.toString(this.includeApp));
		if (needsApp()) {
			parts.add(this.appOptions.appName());
			parts.add(this.appOptions.appSlug());
			parts.add(this.appOptions.adapter());
			parts.add(this.appOptions.apiBaseUrl());
			parts.add(this.appOptions.wxAppId());
			parts.add(this.appOptions.harmonyBundleName());
			parts.add(this.appOptions.dcloudAppId());
			parts.add(this.appOptions.companyName());
			parts.add(this.appOptions.icpNumber());
			parts.add(this.appOptions.contactEmail());
			parts.add(Boolean.toString(this.appOptions.cleanDemo()));
		}
		parts.add(Boolean.toString(this.deliveryOptions.dockerCompose()));
		parts.add(Boolean.toString(this.deliveryOptions.dockerfile()));
		parts.add(Boolean.toString(this.deliveryOptions.githubCi()));
		StringBuilder sb = new StringBuilder();
		for (String p : parts) {
			String v = (p == null) ? "\u0000" : p;
			sb.append(v.length()).append(':').append(v).append('|');
		}
		return sb.toString();
	}

}
