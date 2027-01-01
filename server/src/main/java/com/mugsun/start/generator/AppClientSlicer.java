package com.mugsun.start.generator;

import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.UnaryOperator;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.mugsun.start.model.VirtualFile;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.AppApiUrl;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.request.ResolvedGenerateRequest.ResolvedAppOptions;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceEntry;
import com.mugsun.start.web.MugsunRequestException;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * {@code mugsun-app} 移动端裁剪与预初始化器：
 * 100% 对齐 {@code mugsun-app/scripts/init-app.mjs} 全部替换规则
 * （{@code manifest.json}、{@code pages.json}、{@code index.html}、{@code package.json}、
 * {@code core/hooks/useDeepLink.ts}、{@code harmony-configs/AppScope/app.json5}、
 * {@code config/env.ts} 环境隔离块、{@code config/compliance.ts}）。
 */
@Component
public class AppClientSlicer {

	// 只缓存不可变归档的图标，每份约 280 KiB，避免每次预览重复缩放。
	private static final Cache<String, Map<Integer, byte[]>> ICONS = Caffeine.newBuilder().maximumSize(4).build();

	private static final Set<String> DEMO_HOSTS = Set.of(
			"docs.mugsun.com", "mugsun.com", "github.com", "doc.dcloud.net.cn");

	private static final Pattern GLOBAL_STYLE_TITLE = Pattern.compile(
			"(\"globalStyle\"\\s*:\\s*\\{[\\s\\S]*?\"navigationBarTitleText\"\\s*:\\s*)\"[^\"]*\"");

	private static final Pattern HTML_TITLE = Pattern.compile("<title>[^<]*</title>");

	private static final Pattern CUSTOM_SCHEME_RE = Pattern.compile(
			"const CUSTOM_SCHEME_RE\\s*=\\s*/\\^\\(\\?:[^)]+\\):\\\\/\\\\/\\(\\.\\*\\)\\$/i");

	private static final Pattern ALLOWED_WEBVIEW_HOSTS = Pattern.compile(
			"allowedWebviewHosts:\\s*\\[([\\s\\S]*?)\\]");

	private static final Pattern SINGLE_QUOTED_ITEM = Pattern.compile("'([^']+)'");

	private final JsonMapper jsonMapper;

	public AppClientSlicer(JsonMapper jsonMapper) {
		this.jsonMapper = jsonMapper;
	}

	public void sliceInto(ResolvedGenerateRequest req, SourceArchive appArchive, VirtualProject project,
			String prefix, boolean pairedWithBackend) {
		for (SourceEntry entry : appArchive.listEntries()) {
			project.putSourceRef(prefix + entry.path(), entry);
		}
		if (!prefix.isEmpty()) {
			project.removeDirectory(prefix + ".github");
		}

		ResolvedAppOptions opts = req.appOptions();
		String appName = opts.appName();
		String slug = opts.appSlug();
		String storagePrefix = slug.isEmpty() ? "" : slug.replace('-', '_') + "_";
		String scheme = slug.isEmpty() ? "" : slug.replace("-", "");
		String adapter = opts.adapter();
		URI prodUrl = opts.apiBaseUrl().isEmpty() ? null : AppApiUrl.parse(opts.apiBaseUrl());

		// 1. manifest.json (JSONC safe)
		String manifestPath = prefix + "manifest.json";
		String manifestRaw = project.readText(manifestPath);
		if (manifestRaw != null && (!appName.isEmpty() || !opts.dcloudAppId().isEmpty() || !opts.wxAppId().isEmpty())) {
			JsonNode parsed = parseJsonc(manifestRaw);
			if (parsed instanceof ObjectNode obj) {
				if (!appName.isEmpty()) {
					obj.put("name", appName);
				}
				if (!opts.dcloudAppId().isEmpty()) {
					obj.put("appid", opts.dcloudAppId());
				}
				if (!opts.wxAppId().isEmpty()) {
					ObjectNode mpWeixin = (obj.get("mp-weixin") instanceof ObjectNode existing)
							? existing : obj.putObject("mp-weixin");
					mpWeixin.put("appid", opts.wxAppId());
				}
				project.putText(manifestPath, prettyJson(obj));
			}
			project.addKeyFile(manifestPath);
		}

		if (manifestRaw != null && manifestRaw.contains("unpackage/res/icons/") && !hasAllRealNativeIcons(project, prefix)) {
			exportNativeIcons(project, prefix);
		}

		// 2. pages.json & index.html
		if (!appName.isEmpty()) {
			String pagesPath = prefix + "pages.json";
			String pagesRaw = project.readText(pagesPath);
			if (pagesRaw != null) {
				String encodedName = this.jsonMapper.writeValueAsString(appName);
				String updated = GLOBAL_STYLE_TITLE.matcher(pagesRaw)
					.replaceFirst((mr) -> Matcher.quoteReplacement(mr.group(1) + encodedName));
				project.putText(pagesPath, updated);
			}

			String htmlPath = prefix + "index.html";
			String htmlRaw = project.readText(htmlPath);
			if (htmlRaw != null) {
				String updated = HTML_TITLE.matcher(htmlRaw)
					.replaceFirst(Matcher.quoteReplacement("<title>" + htmlEscape(appName) + "</title>"));
				project.putText(htmlPath, updated);
			}
		}

		// 3. package.json & core/hooks/useDeepLink.ts
		if (!slug.isEmpty() || pairedWithBackend) {
			String pkgPath = prefix + "package.json";
			String pkgRaw = project.readText(pkgPath);
			if (pairedWithBackend && pkgRaw == null) {
				throw MugsunRequestException.templateUnavailable();
			}
			if (pkgRaw != null) {
				JsonNode parsed = this.jsonMapper.readTree(pkgRaw);
				if (pairedWithBackend && !(parsed.path("scripts") instanceof ObjectNode)) {
					throw MugsunRequestException.templateUnavailable();
				}
				if (parsed instanceof ObjectNode obj) {
					if (!slug.isEmpty()) {
						obj.put("name", slug);
					}
					if (pairedWithBackend && obj.get("scripts") instanceof ObjectNode scripts) {
						String check = "node scripts/check-boot-contract.mjs";
						String pairedCheck = check + " --strict --paired-boot";
						scripts.put("check:boot", pairedCheck);
						String all = scripts.path("check:all").asString("");
						if (!all.contains(check)) {
							throw MugsunRequestException.templateUnavailable();
						}
						scripts.put("check:all", all.replace(check + " --strict", check).replace(check, pairedCheck));
					}
					project.putText(pkgPath, prettyJson(obj));
				}
				project.addKeyFile(pkgPath);
			}

			String dlPath = prefix + "core/hooks/useDeepLink.ts";
			String dlRaw = project.readText(dlPath);
			if (dlRaw != null && !scheme.isEmpty()) {
				String replacement = "const CUSTOM_SCHEME_RE = /^(?:" + scheme + "|app):\\/\\/(.*)$/i";
				String updated = CUSTOM_SCHEME_RE.matcher(dlRaw)
					.replaceFirst(Matcher.quoteReplacement(replacement));
				project.putText(dlPath, updated);
			}

			String v3TestPath = prefix + "tests/v3-features.test.mjs";
			String v3TestRaw = project.readText(v3TestPath);
			if (v3TestRaw != null && !scheme.isEmpty()) {
				project.putText(v3TestPath,
						v3TestRaw.replace("'mugsun://", "'" + escapeSingleQuote(scheme) + "://"));
			}
		}

		// 4. harmony-configs/AppScope/app.json5
		if (!opts.harmonyBundleName().isEmpty()) {
			String appJson5Path = prefix + "harmony-configs/AppScope/app.json5";
			String examplePath = prefix + "harmony-configs/AppScope/app.example.json5";
			String baseRaw = project.contains(appJson5Path) ? project.readText(appJson5Path)
					: project.readText(examplePath);
			ObjectNode rootNode;
			if (baseRaw != null && !baseRaw.isBlank()) {
				JsonNode parsed = parseJsonc(baseRaw);
				rootNode = (parsed instanceof ObjectNode obj) ? obj : this.jsonMapper.createObjectNode();
			}
			else {
				rootNode = this.jsonMapper.createObjectNode();
				ObjectNode app = rootNode.putObject("app");
				app.put("versionCode", 1000000);
				app.put("versionName", "1.0.0");
				app.put("icon", "$media:layered_image");
				app.put("label", "$string:app_name");
			}
			ObjectNode appObj = (rootNode.get("app") instanceof ObjectNode existing)
					? existing : rootNode.putObject("app");
			appObj.put("bundleName", opts.harmonyBundleName());
			if (!slug.isEmpty()) {
				appObj.put("vendor", slug);
			}
			project.putText(appJson5Path, prettyJson(rootNode));
			project.addKeyFile(appJson5Path);
		}

		// 5. config/env.ts（严格隔离 DEV_CONFIG / STAGING_CONFIG / PROD_CONFIG）
		String envPath = prefix + "config/env.ts";
		String envRaw = project.readText(envPath);
		if (envRaw != null) {
			String envText = envRaw;
			if (!appName.isEmpty()) {
				envText = envText.replaceAll("appName:\\s*'[^']*'",
						Matcher.quoteReplacement("appName: '" + escapeSingleQuote(appName) + "'"));
			}
			if (!storagePrefix.isEmpty()) {
				envText = envText.replaceAll("storagePrefix:\\s*'[^']*'",
						Matcher.quoteReplacement("storagePrefix: '" + escapeSingleQuote(storagePrefix) + "'"));
			}
			if (!adapter.isEmpty()) {
				envText = envText.replaceAll("adapter:\\s*'[^']*'",
						Matcher.quoteReplacement("adapter: '" + escapeSingleQuote(adapter) + "'"));
			}
			if (pairedWithBackend) {
				// 联动 mugsun-boot 时确保 DEV_CONFIG 对齐本机后端 :8080 端口
				envText = replaceConstObjectBlock(envText, "DEV_CONFIG", (block) -> block
					.replaceAll("bootBaseUrl:\\s*'[^']*'", "bootBaseUrl: 'http://127.0.0.1:8080'")
					.replaceAll("restBaseUrl:\\s*'[^']*'", "restBaseUrl: 'http://127.0.0.1:8080/api'"));
			}
			if (prodUrl != null) {
				envText = replaceConstObjectBlock(envText, "PROD_CONFIG", (block) -> applyUrlToConfigBlock(block, prodUrl));
			}
			if (opts.cleanDemo()) {
				envText = replaceConstObjectBlock(envText, "DEV_CONFIG", (block) -> {
					String next = stripDemoHosts(block);
					return next.replaceAll("devTools:\\s*false", "devTools: true");
				});
				envText = replaceConstObjectBlock(envText, "PROD_CONFIG",
						(block) -> block.replaceAll("devTools:\\s*true", "devTools: false"));
			}
			project.putText(envPath, envText);
			project.addKeyFile(envPath);
		}

		// 6. config/compliance.ts（同步中英文两套配置）
		String compPath = prefix + "config/compliance.ts";
		String compRaw = project.readText(compPath);
		if (compRaw != null) {
			String compText = compRaw;
			if (!appName.isEmpty()) {
				compText = compText.replaceAll("appDisplayName:\\s*'[^']*'",
						Matcher.quoteReplacement("appDisplayName: '" + escapeSingleQuote(appName) + "'"));
			}
			if (!opts.companyName().isEmpty()) {
				compText = compText.replaceAll("companyName:\\s*'[^']*'",
						Matcher.quoteReplacement("companyName: '" + escapeSingleQuote(opts.companyName()) + "'"));
			}
			if (!opts.icpNumber().isEmpty()) {
				compText = compText.replaceAll("icpNumber:\\s*'[^']*'",
						Matcher.quoteReplacement("icpNumber: '" + escapeSingleQuote(opts.icpNumber()) + "'"));
			}
			if (!opts.contactEmail().isEmpty()) {
				compText = compText.replaceAll("contactEmail:\\s*'[^']*'",
						Matcher.quoteReplacement("contactEmail: '" + escapeSingleQuote(opts.contactEmail()) + "'"));
			}
			if (prodUrl != null) {
				String shareBase = appendPath(prodUrl, "share");
				compText = compText.replaceAll("shareBaseUrl:\\s*'[^']*'",
						Matcher.quoteReplacement("shareBaseUrl: '" + escapeSingleQuote(shareBase) + "'"));
			}
			project.putText(compPath, compText);
			project.addKeyFile(compPath);
		}

		// 7. 保持生成工程内置自检与单测全绿：
		//    - cleanDemo=true 移除 docs.mugsun.com 后，将单测白名单样例切换为始终保留的 beian.miit.gov.cn；
		//    - ZIP 产包不含符号链接，调整 doctor.mjs 在 AGENTS.md 存在时降级 CLAUDE.md 软链为 warn；
		//    - 全栈联动时将 check-boot-contract.mjs 默认扫描目录指向同级 ../backend/。
		if (opts.cleanDemo()) {
			for (String testRel : List.of(
					"tests/v3-features.test.mjs",
					"tests/router-storage-security.test.mjs",
					"tests/core-hardening.test.mjs")) {
				String testPath = prefix + testRel;
				String testRaw = project.readText(testPath);
				if (testRaw != null && testRaw.contains("docs.mugsun.com")) {
					project.putText(testPath, testRaw.replace("docs.mugsun.com", "beian.miit.gov.cn"));
				}
			}
		}

		String doctorPath = prefix + "scripts/doctor.mjs";
		String doctorRaw = project.readText(doctorPath);
		if (doctorRaw != null && doctorRaw.contains("let symlinkStatus = isWin ? 'warn' : 'fail'")) {
			String updatedDoctor = doctorRaw
				.replace("let symlinkStatus = isWin ? 'warn' : 'fail'",
						"let symlinkStatus = (isWin || fs.existsSync(path.join(rootDir, 'AGENTS.md'))) ? 'warn' : 'fail'")
				.replace("let symlinkDetail = '缺失'",
						"let symlinkDetail = fs.existsSync(path.join(rootDir, 'AGENTS.md'))"
								+ " ? 'ZIP 导出包不含软链（不影响构建，维护 AGENTS.md 即可）' : '缺失'");
			project.putText(doctorPath, updatedDoctor);
		}

		if (pairedWithBackend) {
			String contractPath = prefix + "scripts/check-boot-contract.mjs";
			String contractRaw = project.readText(contractPath);
			if (contractRaw == null) {
				throw MugsunRequestException.templateUnavailable();
			}
			project.putText(contractPath, pairedContract(contractRaw, req), project.get(contractPath).executable());
		}
	}

	static boolean hasAllRealNativeIcons(VirtualProject project, String prefix) {
		for (int size : List.of(72, 96, 144, 192, 1024)) {
			var file = project.get(prefix + "unpackage/res/icons/" + size + "x" + size + ".png");
			if (file == null || file.size() <= 0) {
				return false;
			}
		}
		return true;
	}

	// 仅在旧归档缺失仓内真实 unpackage/res/icons/*.png 时降级由启动图缩放生成，不覆盖真 1024×1024 图标。
	static void exportNativeIcons(VirtualProject project, String prefix) {
		String dir = "nativeResources/icons";
		for (String rel : List.of("manifest.json", "scripts/gen-icons.mjs", "tests/gen-icons.test.mjs",
				"tests/starter-cleanup.test.mjs", "tests/v4-release-compliance.test.mjs")) {
			String text = project.readText(prefix + rel);
			if (text != null) {
				project.putText(prefix + rel, text.replace("unpackage/res/icons", dir),
						project.get(prefix + rel).executable());
			}
		}
		String icon = prefix + "harmony-configs/AppScope/resources/base/media/startIcon.png";
		var source = project.get(project.contains(icon) ? icon : prefix + "static/logo.png");
		if (source == null) {
			throw MugsunRequestException.templateUnavailable();
		}
		String id = source instanceof VirtualFile.SourceRefFile ref ? ref.entry().immutableArchiveId() : null;
		var icons = id == null ? renderIcons(source) : ICONS.get(id, key -> renderIcons(source));
		icons.forEach((size, png) -> project.putBytes(prefix + dir + "/" + size + "x" + size + ".png", png, false));
	}

	private static Map<Integer, byte[]> renderIcons(VirtualFile source) {
		Map<Integer, byte[]> icons = new LinkedHashMap<>();
		try (var in = source.openStream()) {
			BufferedImage original = ImageIO.read(new MemoryCacheImageInputStream(in));
			if (original == null) {
				throw MugsunRequestException.templateUnavailable();
			}
			for (int size : List.of(72, 96, 144, 192, 1024)) {
				BufferedImage image = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
				var graphics = image.createGraphics();
				try {
					graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
					graphics.drawImage(original, 0, 0, size, size, null);
				}
				finally {
					graphics.dispose();
				}
				var png = new ByteArrayOutputStream();
				try (var out = new MemoryCacheImageOutputStream(png)) {
					ImageIO.write(image, "png", out);
				}
				icons.put(size, png.toByteArray());
			}
			return icons;
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
	}

	static String pairedContract(String source, ResolvedGenerateRequest req) {
		// 同时支持旧版单仓校验器和新版 Boot / Cloud 双清单。保留后者的语义检查和缺失接口诊断。
		String calls = "const adapterCalls = extractCoreBootEndpoints(rootDir)";
		String inventoryCalls = "const adapterCalls = noInventory ? [] : extractCoreBootEndpoints(rootDir)";
		boolean dualInventory = source.contains(inventoryCalls);
		if (!source.contains("../mugsun-boot") || !source.contains("if (!res.ok)")
				|| (!dualInventory && !source.contains(calls))) {
			throw MugsunRequestException.templateUnavailable();
		}
		// 只排除本次未交付模块的三个默认 POST 调用，新增或漂移接口仍须逐一匹配。
		List<String> excluded = new ArrayList<>();
		if (!req.hasModule("track")) {
			excluded.add("'POST /track/collect'");
		}
		if (!req.hasModule("ai")) {
			excluded.add("'POST /system/ai/chat/stream'");
			excluded.add("'POST /system/ai/chat/stop'");
		}
		if (dualInventory) {
			// 新版 extractCoreBootEndpoints 还会补两条固定鉴权路径，不能让它们替代适配器中的真实请求。
			if (!source.contains("function extractAdapterEndpoints(")) {
				throw MugsunRequestException.templateUnavailable();
			}
			// 仅在组合包的 npm 命令中限定随包后端。原生 --strict 和导入 API 仍检查 Boot / Cloud 两仓。
			String direct = "const res = checkBootContract(ROOT, DEFAULT_BOOT_ROOT, DEFAULT_CLOUD_ROOT, { strict })";
			String targets = "const targets = [{ name: 'Boot', dir: bootDir }, { name: 'Cloud', dir: cloudDir }]";
			String cloud = "const cloudMissing = parity[1].missingSibling";
			if (!source.contains(direct) || !source.contains(targets) || !source.contains(cloud)) {
				throw MugsunRequestException.templateUnavailable();
			}
			String script = source.replace(direct, """
					const pairedBoot = process.argv.includes('--paired-boot')
						const bootRoot = pairedBoot ? path.resolve(ROOT, '../backend') : DEFAULT_BOOT_ROOT
						const res = checkBootContract(ROOT, bootRoot, DEFAULT_CLOUD_ROOT, { strict: strict || pairedBoot, pairedBoot })""")
					.replace("if (!res.ok)", "if (!res.ok || (pairedBoot && (res.skipped || !(res.matched > 0))))")
					.replace(targets, targets + "\n\tif (options.pairedBoot === true) targets.pop()")
					.replace(cloud, "const cloudMissing = !parity[1] || parity[1].missingSibling");
			String selection = excluded.isEmpty() ? "" : ".filter(included)";
			String predicate = excluded.isEmpty() ? "" : "const excluded = new Set([" + String.join(", ", excluded)
					+ "])\n\tconst included = call => !options.pairedBoot || !excluded.has(call.method + ' ' + call.path)\n\t";
			return script.replace(inventoryCalls, predicate + inventoryCalls + selection
					+ "\n\tif (options.pairedBoot && extractAdapterEndpoints(path.join(rootDir, 'core/adapter/mugsun-boot.ts'))"
					+ selection + ".length === 0) semantic.push('主适配器没有有效调用')");
		}
		// 主适配器必须贡献至少一个本次交付的调用，不能由字典与上传接口代替。
		String script = source.replace("../mugsun-boot", "../backend")
				.replace("const strict = process.argv.includes('--strict')", "const strict = true")
				.replace("ok: true, skipped: true", "ok: false, skipped: true")
				.replace("if (!res.ok)", "if (!res.ok || res.skipped || !(res.matched > 0))");
		String filter = excluded.isEmpty() ? "" : ".filter(call => !excluded.has(call.method + ' ' + call.path))";
		String exclusions = excluded.isEmpty() ? "" : "const excluded = new Set([" + String.join(", ", excluded) + "])\n\t";
		return script.replace(calls, exclusions + calls + filter + """

					const mainAdapter = 'core/adapter/mugsun-boot.ts'
					if (!fs.existsSync(path.join(rootDir, mainAdapter)) || !adapterCalls.some(call => call.file === mainAdapter)) {
						return { ok: false, skipped: false, matched: 0, missing: [], reason: '主适配器缺失或没有有效调用' }
					}""")
				.replace("if (!res.ok || res.skipped || !(res.matched > 0)) {",
						"if (!res.ok || res.skipped || !(res.matched > 0)) {\n\t\tif (res.reason) {"
								+ " console.error('check-boot-contract FAILED: ' + res.reason); process.exit(1) }");
	}

	private JsonNode parseJsonc(String raw) {
		String cleaned = stripJsoncComments(raw).replaceAll(",\\s*([}\\]])", "$1");
		return this.jsonMapper.readTree(cleaned);
	}

	private static String stripJsoncComments(String src) {
		StringBuilder out = new StringBuilder(src.length());
		boolean inString = false;
		char quote = 0;
		for (int i = 0; i < src.length(); i++) {
			char c = src.charAt(i);
			if (inString) {
				out.append(c);
				if (c == '\\' && i + 1 < src.length()) {
					out.append(src.charAt(++i));
				}
				else if (c == quote) {
					inString = false;
				}
				continue;
			}
			if (c == '"' || c == '\'') {
				inString = true;
				quote = c;
				out.append(c);
				continue;
			}
			if (c == '/' && i + 1 < src.length() && src.charAt(i + 1) == '/') {
				i += 2;
				while (i < src.length() && src.charAt(i) != '\n') {
					i++;
				}
				if (i < src.length()) {
					out.append('\n');
				}
				continue;
			}
			if (c == '/' && i + 1 < src.length() && src.charAt(i + 1) == '*') {
				i += 2;
				while (i + 1 < src.length() && !(src.charAt(i) == '*' && src.charAt(i + 1) == '/')) {
					i++;
				}
				i++;
				continue;
			}
			out.append(c);
		}
		return out.toString();
	}

	private String prettyJson(ObjectNode node) {
		return this.jsonMapper.writerWithDefaultPrettyPrinter().writeValueAsString(node) + "\n";
	}

	/** 精准定位顶层 `const <constName>: ... = { ... }` 块（花括号配对，绝不跨块误改） */
	static String replaceConstObjectBlock(String source, String constName, UnaryOperator<String> transform) {
		Pattern head = Pattern.compile("const\\s+" + Pattern.quote(constName) + "\\s*(?::[^=]+)?=\\s*\\{");
		Matcher m = head.matcher(source);
		if (!m.find()) {
			return source;
		}
		int openBrace = m.end() - 1;
		int depth = 0;
		char quote = 0;
		int closeIdx = -1;
		for (int i = openBrace; i < source.length(); i++) {
			char ch = source.charAt(i);
			if (quote != 0) {
				if (ch == '\\') {
					i++;
					continue;
				}
				if (ch == quote) {
					quote = 0;
				}
				continue;
			}
			if (ch == '/' && i + 1 < source.length() && source.charAt(i + 1) == '/') {
				int nl = source.indexOf('\n', i + 2);
				i = (nl < 0) ? source.length() : nl;
				continue;
			}
			if (ch == '/' && i + 1 < source.length() && source.charAt(i + 1) == '*') {
				int end = source.indexOf("*/", i + 2);
				i = (end < 0) ? source.length() : end + 1;
				continue;
			}
			if (ch == '\'' || ch == '"' || ch == '`') {
				quote = ch;
				continue;
			}
			if (ch == '{') {
				depth++;
			}
			else if (ch == '}') {
				depth--;
				if (depth == 0) {
					closeIdx = i;
					break;
				}
			}
		}
		if (closeIdx < 0) {
			return source;
		}
		String before = source.substring(0, m.start());
		String block = source.substring(m.start(), closeIdx + 1);
		String after = source.substring(closeIdx + 1);
		return before + transform.apply(block) + after;
	}

	private static String appendPath(URI base, String segment) {
		// Resolve relative to a directory URI, preserving encoded path separators such as %2F.
		URI directory = URI.create(base.toString().replaceAll("/+$", "") + "/");
		return directory.resolve(segment).toString();
	}

	private static String applyUrlToConfigBlock(String block, URI base) {
		String cleanUrl = base.toString().replaceAll("/+$", "");
		String safeUrl = escapeSingleQuote(cleanUrl);
		String restUrl = base.getRawPath().replaceAll("/+$", "").endsWith("/api")
				? cleanUrl : appendPath(base, "api");
		String safeRestUrl = escapeSingleQuote(restUrl);
		String host = base.getHost();

		String next = block
			.replaceAll("apiBaseUrl:\\s*'[^']*'", Matcher.quoteReplacement("apiBaseUrl: '" + safeUrl + "'"))
			.replaceAll("restBaseUrl:\\s*'[^']*'", Matcher.quoteReplacement("restBaseUrl: '" + safeRestUrl + "'"))
			.replaceAll("bootBaseUrl:\\s*'[^']*'", Matcher.quoteReplacement("bootBaseUrl: '" + safeUrl + "'"));

		if (!host.isEmpty() && !isPlaceholderHost(host)) {
			Matcher hm = ALLOWED_WEBVIEW_HOSTS.matcher(next);
			if (hm.find()) {
				List<String> hosts = new ArrayList<>(extractQuotedStrings(hm.group(1)).stream()
					.filter((h) -> !isPlaceholderHost(h))
					.toList());
				if (!hosts.contains(host)) {
					hosts.add(host);
				}
				String replacement = "allowedWebviewHosts: [" + formatQuotedList(hosts) + "]";
				next = hm.replaceFirst(Matcher.quoteReplacement(replacement));
			}
		}
		return next;
	}

	static boolean isPlaceholderHost(String host) {
		if (host == null || host.isBlank()) {
			return true;
		}
		String lower = host.toLowerCase(Locale.ROOT);
		return "example.com".equals(lower) || lower.endsWith(".example.com");
	}

	private static String stripDemoHosts(String block) {
		Matcher hm = ALLOWED_WEBVIEW_HOSTS.matcher(block);
		if (!hm.find()) {
			return block;
		}
		List<String> kept = extractQuotedStrings(hm.group(1)).stream()
			.filter((h) -> !DEMO_HOSTS.contains(h))
			.toList();
		String replacement = "allowedWebviewHosts: [" + formatQuotedList(kept) + "]";
		return hm.replaceFirst(Matcher.quoteReplacement(replacement));
	}

	private static List<String> extractQuotedStrings(String inner) {
		List<String> out = new ArrayList<>();
		Matcher m = SINGLE_QUOTED_ITEM.matcher(inner);
		while (m.find()) {
			out.add(m.group(1));
		}
		return out;
	}

	private static String formatQuotedList(List<String> items) {
		StringBuilder sb = new StringBuilder();
		for (int i = 0; i < items.size(); i++) {
			if (i > 0) {
				sb.append(", ");
			}
			sb.append('\'').append(escapeSingleQuote(items.get(i))).append('\'');
		}
		return sb.toString();
	}

	private static String escapeSingleQuote(String s) {
		return s.replace("\\", "\\\\").replace("'", "\\'");
	}

	private static String htmlEscape(String s) {
		return s.replace("&", "&amp;")
			.replace("<", "&lt;")
			.replace(">", "&gt;")
			.replace("\"", "&quot;");
	}

}
