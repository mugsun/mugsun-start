package com.mugsun.start.source;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 源码目录/归档过滤规则：彻底排除开发垃圾、构建产物、本机 gitignored 敏感配置与证书私钥，
 * 并统一判定 POSIX 可执行位。
 */
public final class SourceFilter {

	private static final Set<String> EXCLUDED_DIRS = Set.of(
			".git",
			"target",
			"node_modules",
			"dist",
			"dist-ssr",
			"logs",
			".idea",
			".vscode",
			"unpackage",
			"test-results",
			"e2e-report",
			"e2e-ui-report",
			"artifacts",
			"__pycache__",
			".husky",
			".gradle",
			".cache",
			".turbo",
			".nuxt",
			".output",
			"coverage",
			".codex",
			".impeccable",
			".gemini",
			".agents",
			".hvigor",
			"oh_modules",
			".vapor",
			".mugsun",
			".stryker-tmp");

	private static final Set<String> EXCLUDED_FILENAMES = Set.of(
			".DS_Store",
			"Thumbs.db",
			".jqwik-database",
			".auto-import.json",
			".cursorrules",
			".patrol-report.json",
			"application-local.yml");

	private static final Set<String> SECRET_EXTENSIONS = Set.of(
			".p12", ".pem", ".p8", ".crt", ".key", ".pfx", ".cer", ".der",
			".jks", ".keystore", ".p7b", ".csr");

	private static final Set<String> ALLOWED_ENV_FILES = Set.of(
			".env.example",
			".env.development",
			".env.production");

	private static final Set<String> SENSITIVE_EXACT_OR_SUFFIX_PATHS = Set.of(
			"harmony-configs/build-profile.json5",
			"harmony-configs/AppScope/app.json5",
			"config/application-local.yml",
			"config/env.local.ts",
			"config/env.local.json",
			".hbuilderx/launch.json");

	private static final Pattern UNI_PAY_REAL_CONFIG = Pattern.compile(
			"(^|.*/)uni-config-center/uni-pay/config\\.(js|ts|json)$", Pattern.CASE_INSENSITIVE);

	private static final Pattern LAB_LOCAL_CONFIG = Pattern.compile(
			"(^|.*/)config/application-[^/]+-lab\\.yml$", Pattern.CASE_INSENSITIVE);

	private SourceFilter() {
	}

	public static boolean isExcludedDirectory(String name) {
		return EXCLUDED_DIRS.contains(name);
	}

	public static boolean isExcludedPath(String posixPath) {
		return isExcludedPath("", posixPath);
	}

	/**
	 * 按仓库上下文判断是否应排除指定 POSIX 相对路径。
	 * <p>{@code pc} 仓库根部 {@code .env} 为 git 跟踪的公共 Vite 特性开关模板，允许保留；
	 * 其余仓库根部及所有子目录（如 {@code docker/.env}）中的 {@code .env} 均视为本机私钥文件强制排除。
	 */
	public static boolean isExcludedPath(String repo, String posixPath) {
		if (posixPath == null || posixPath.isBlank()) {
			return true;
		}
		String[] segments = posixPath.split("/");
		for (int i = 0; i < segments.length; i++) {
			String seg = segments[i];
			if (seg.isEmpty() || ".".equals(seg) || "..".equals(seg)) {
				return true;
			}
			if (i < segments.length - 1 && EXCLUDED_DIRS.contains(seg)) {
				return true;
			}
		}

		String fileName = segments[segments.length - 1];
		if (EXCLUDED_FILENAMES.contains(fileName)) {
			return true;
		}

		String lower = fileName.toLowerCase(Locale.ROOT);
		if (lower.endsWith(".log") || lower.endsWith(".tmp") || lower.endsWith(".swp") || lower.endsWith(".local")) {
			return true;
		}

		// 证书与私钥文件后缀（大小写不敏感）
		int dot = lower.lastIndexOf('.');
		if (dot >= 0 && SECRET_EXTENSIONS.contains(lower.substring(dot))) {
			return true;
		}

		// .env / .env.* 规则：放行 .env.example / .env.development / .env.production；
		// 仅 pc 根 .env 为 Vite 公共配置放行，其余根与子目录 .env 及 .env.* 全部排除
		if (".env".equals(lower)) {
			boolean isPcRootEnv = "pc".equals(repo) && segments.length == 1;
			if (!isPcRootEnv) {
				return true;
			}
		}
		else if (lower.startsWith(".env.")) {
			if (!ALLOWED_ENV_FILES.contains(lower)) {
				return true;
			}
		}

		// 本机 gitignored 签名配置、本地环境覆盖与支付实盘配置
		for (String sensitive : SENSITIVE_EXACT_OR_SUFFIX_PATHS) {
			if (posixPath.equals(sensitive) || posixPath.endsWith("/" + sensitive)) {
				return true;
			}
		}
		if (UNI_PAY_REAL_CONFIG.matcher(posixPath).matches() || LAB_LOCAL_CONFIG.matcher(posixPath).matches()) {
			return true;
		}

		return false;
	}

	public static boolean isExecutable(String posixPath, Path diskFile) {
		if (isScriptExecutablePath(posixPath)) {
			return true;
		}
		return diskFile != null && Files.isExecutable(diskFile) && !isNonExecutableByExtension(posixPath);
	}

	public static boolean isScriptExecutablePath(String posixPath) {
		String name = posixPath.contains("/") ? posixPath.substring(posixPath.lastIndexOf('/') + 1) : posixPath;
		if ("mvnw".equals(name) || "gradlew".equals(name) || name.endsWith(".sh")) {
			return true;
		}
		return posixPath.startsWith("scripts/") && name.endsWith(".mjs");
	}

	private static boolean isNonExecutableByExtension(String posixPath) {
		String lower = posixPath.toLowerCase(Locale.ROOT);
		return lower.endsWith(".java") || lower.endsWith(".xml") || lower.endsWith(".json")
				|| lower.endsWith(".yml") || lower.endsWith(".yaml") || lower.endsWith(".md")
				|| lower.endsWith(".ts") || lower.endsWith(".vue") || lower.endsWith(".html")
				|| lower.endsWith(".css") || lower.endsWith(".scss") || lower.endsWith(".sql")
				|| lower.endsWith(".properties") || lower.endsWith(".txt") || lower.endsWith(".env");
	}

}
