package com.mugsun.start.request;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

import javax.lang.model.SourceVersion;

import com.mugsun.start.catalog.CatalogModels.AppDefaults;
import com.mugsun.start.catalog.CatalogModels.AppOptionFieldSpec;
import com.mugsun.start.catalog.CatalogModels.Catalog;
import com.mugsun.start.catalog.CatalogModels.CatalogDefaults;
import com.mugsun.start.catalog.CatalogModels.DatabaseSpec;
import com.mugsun.start.catalog.CatalogModels.FieldRuleSpec;
import com.mugsun.start.catalog.CatalogModels.InfraServiceSpec;
import com.mugsun.start.catalog.CatalogModels.ProjectTypeSpec;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.request.ResolvedGenerateRequest.ResolvedAppOptions;
import com.mugsun.start.request.ResolvedGenerateRequest.ResolvedDeliveryOptions;
import com.mugsun.start.web.ErrorCode;
import com.mugsun.start.web.FieldProblem;
import com.mugsun.start.web.MugsunRequestException;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.stereotype.Component;

/**
 * 统一请求参数默认值推导、全量校验与非阻塞警告计算（{@code docs/api-contract.md} §3.2–§3.4）。
 * 所有正则与长度上限均从 {@code catalog/catalog.json} 单一真源读取。
 */
@Component
public class GenerateRequestValidator {

	private static final Set<String> JAVA_LITERALS = Set.of("true", "false", "null");

	private final CatalogRepository catalogRepository;

	public GenerateRequestValidator(CatalogRepository catalogRepository) {
		this.catalogRepository = catalogRepository;
	}

	public ResolvedGenerateRequest validateAndResolve(GenerateRequest raw) {
		Catalog catalog = this.catalogRepository.get();
		CatalogDefaults def = catalog.defaults();
		GenerateRequest req = (raw != null) ? raw : new GenerateRequest();
		List<FieldProblem> problems = new ArrayList<>();

		// 1. projectType & alias consistency
		String projectTypeId = resolveAlias("projectType", req.getProjectType(), req.getType(), def.projectType(),
				problems);
		if (!problems.isEmpty()) {
			throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER, problems);
		}
		ProjectTypeSpec projectType = catalog.projectType(projectTypeId);
		if (projectType == null) {
			throw new MugsunRequestException(ErrorCode.UNSUPPORTED_OPTION,
					List.of(new FieldProblem("projectType", "unsupported", projectTypeId)));
		}
		if (projectType.isPlanned()) {
			throw new MugsunRequestException(ErrorCode.UNSUPPORTED_OPTION,
					List.of(new FieldProblem("projectType", "comingSoon", projectTypeId)));
		}

		// 2. database alias consistency
		String databaseId = resolveAlias("database", req.getDatabase(), req.getDb(), def.database(), problems);
		if (!problems.isEmpty()) {
			throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER, problems);
		}

		boolean isMobileOnly = "mobile-app".equals(projectType.id());
		validateSingleLines(req, problems);
		if (!problems.isEmpty()) {
			throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER, problems);
		}

		// 3. Resolve appOptions first (mobile-app artifactId / name / baseDir fallback on appOptions)
		ResolvedAppOptions appOptions = resolveAppOptions(req.getAppOptions(), def.appOptions(), catalog, problems);
		boolean includeApp = Boolean.TRUE.equals(req.getIncludeApp());
		if (includeApp && !projectType.supportsAppAddon()) {
			throw new MugsunRequestException(ErrorCode.OPTION_NOT_APPLICABLE,
					List.of(new FieldProblem("includeApp", "notApplicable")));
		}

		// 4. Resolve coordinates & basic fields
		String groupId = isMobileOnly ? "" : defaultIfNull(req.getGroupId(), def.groupId());
		String artifactId;
		if (req.getArtifactId() != null) {
			artifactId = req.getArtifactId().trim();
		}
		else if (isMobileOnly) {
			artifactId = appOptions.appSlug();
		}
		else {
			artifactId = def.artifactId();
		}

		String name;
		if (req.getName() != null) {
			name = req.getName().trim();
		}
		else if (isMobileOnly) {
			name = appOptions.appName();
		}
		else {
			name = artifactId.isBlank() ? def.name() : artifactId;
		}

		Locale locale = LocaleContextHolder.getLocale();
		boolean english = locale != null && "en".equalsIgnoreCase(locale.getLanguage());
		String description = (req.getDescription() != null) ? req.getDescription().trim()
				: def.description().forLang(english);

		String version = req.getVersion() == null || req.getVersion().isBlank() ? def.version() : req.getVersion().strip();
		String baseDir = req.getBaseDir() == null || req.getBaseDir().isEmpty() ? artifactId : req.getBaseDir();

		String rawPkg = (req.getPackageName() != null) ? req.getPackageName().trim() : "";
		String packageName;
		if (!rawPkg.isEmpty()) {
			packageName = rawPkg;
		}
		else if (!isMobileOnly) {
			packageName = ResolvedGenerateRequest.derivePackageName(groupId, artifactId);
		}
		else {
			packageName = "";
		}

		String bizPackage = (req.getBizPackage() != null) ? req.getBizPackage().trim() : def.bizPackage();

		// 5. Validate coordinates & identifiers
		if (!isMobileOnly) {
			validatePatternField(catalog, "groupId", groupId, true, problems);
		}
		validatePatternField(catalog, "artifactId", artifactId, true, problems);
		validateTextField(catalog, "name", name, true, problems);
		validateTextField(catalog, "description", description, false, problems);
		if (!isMobileOnly) {
			validatePatternField(catalog, "version", version, true, problems);
		}
		if (!baseDir.isEmpty()) {
			validateBaseDir(catalog, baseDir, problems);
		}
		else {
			problems.add(new FieldProblem("baseDir", "required"));
		}

		if (!isMobileOnly) {
			validateJavaPackage(catalog, "packageName", packageName, problems);
			// 空白业务包继承已校验的 packageName，避免同一推导错误被报告两次。
			if (!bizPackage.isBlank()) {
				validateJavaPackage(catalog, "bizPackage", bizPackage, problems);
			}
		}

		// 6. Database validation
		DatabaseSpec database = null;
		if (projectType.supportsDatabase()) {
			database = catalog.database(databaseId);
			if (database == null) {
				throw new MugsunRequestException(ErrorCode.UNSUPPORTED_OPTION,
						List.of(new FieldProblem("database", "unsupported", databaseId)));
			}
		}

		// 7. Modules validation
		List<String> modules = normalizeList(req.getModules());
		if (!modules.isEmpty()) {
			if (!projectType.supportsModules()) {
				throw new MugsunRequestException(ErrorCode.OPTION_NOT_APPLICABLE,
						List.of(new FieldProblem("modules", "notApplicable")));
			}
			List<FieldProblem> unknownModules = new ArrayList<>();
			for (String m : modules) {
				if (catalog.module(m) == null) {
					unknownModules.add(new FieldProblem("modules", "unknown", m));
				}
			}
			if (!unknownModules.isEmpty()) {
				throw new MugsunRequestException(ErrorCode.UNKNOWN_MODULE, unknownModules);
			}
		}
		// Keep deterministic catalog order for modules
		List<String> orderedModules = catalog.modules().keySet().stream()
			.filter(modules::contains)
			.toList();

		// 8. Starters validation
		List<String> starters;
		if (req.getStarters() == null) {
			starters = projectType.supportsStarters() ? List.copyOf(def.starters()) : List.of();
		}
		else {
			List<String> provided = normalizeList(req.getStarters());
			if (!provided.isEmpty() && !projectType.supportsStarters()) {
				throw new MugsunRequestException(ErrorCode.OPTION_NOT_APPLICABLE,
						List.of(new FieldProblem("starters", "notApplicable")));
			}
			List<FieldProblem> unknownStarters = new ArrayList<>();
			for (String s : provided) {
				if (catalog.starter(s) == null) {
					unknownStarters.add(new FieldProblem("starters", "unknown", s));
				}
			}
			if (!unknownStarters.isEmpty()) {
				throw new MugsunRequestException(ErrorCode.UNKNOWN_STARTER, unknownStarters);
			}
			starters = catalog.starters().keySet().stream()
				.filter(provided::contains)
				.toList();
		}

		// 9. Delivery options (resolved before infraServices so dockerCompose=false guard is exact)
		ResolvedDeliveryOptions delivery = resolveDeliveryOptions(req.getDeliveryOptions(), def.deliveryOptions());

		// 10. InfraServices validation
		List<String> providedInfra = normalizeList(req.getInfraServices());
		if (!providedInfra.isEmpty()) {
			if (!projectType.supportsInfraServices()) {
				throw new MugsunRequestException(ErrorCode.OPTION_NOT_APPLICABLE,
						List.of(new FieldProblem("infraServices", "notApplicable")));
			}
			List<FieldProblem> unknownInfra = new ArrayList<>();
			for (String id : providedInfra) {
				if (catalog.infraService(id) == null) {
					unknownInfra.add(new FieldProblem("infraServices", "unknown", id));
				}
			}
			if (!unknownInfra.isEmpty()) {
				throw new MugsunRequestException(ErrorCode.UNKNOWN_INFRA_SERVICE, unknownInfra);
			}
			if (projectType.supportsDeliveryOptions() && !delivery.dockerCompose()) {
				throw new MugsunRequestException(ErrorCode.OPTION_NOT_APPLICABLE,
						List.of(new FieldProblem("infraServices", "notApplicable")));
			}
			for (String id : providedInfra) {
				InfraServiceSpec spec = catalog.infraService(id);
				boolean typeAllowed = spec.projectTypes().contains(projectType.id());
				boolean startersSatisfied = spec.requiresStarters().stream().allMatch(starters::contains);
				if (!typeAllowed || !startersSatisfied) {
					throw new MugsunRequestException(ErrorCode.OPTION_NOT_APPLICABLE,
							List.of(new FieldProblem("infraServices", "notApplicable", id)));
				}
			}
		}
		List<String> orderedInfra = catalog.infraServices().keySet().stream()
			.filter(providedInfra::contains)
			.toList();

		// 11. AppOptions validation (when mobile-app or includeApp=true)
		boolean needsApp = isMobileOnly || includeApp;
		if (needsApp) {
			validateAppOptions(catalog, appOptions, problems);
		}

		if (!problems.isEmpty()) {
			ErrorCode code = problems.stream().anyMatch((p) -> "unsupported".equals(p.reason()))
					? ErrorCode.UNSUPPORTED_OPTION : ErrorCode.INVALID_PARAMETER;
			throw new MugsunRequestException(code, problems);
		}

		// 12. Compute non-blocking warnings (§3.4)
		List<GenerationWarning> warnings = computeWarnings(projectType, database, orderedModules, starters,
				orderedInfra, artifactId);

		return new ResolvedGenerateRequest(
				projectType,
				groupId,
				artifactId,
				name,
				description,
				packageName,
				bizPackage,
				version,
				baseDir,
				database,
				orderedModules,
				starters,
				orderedInfra,
				includeApp,
				appOptions,
				delivery,
				warnings);
	}

	private static String resolveAlias(String field, String primary, String alias, String defaultValue,
			List<FieldProblem> problems) {
		String p = primary == null ? "" : primary.trim();
		String a = alias == null ? "" : alias.trim();
		if (!p.isEmpty() && !a.isEmpty() && !p.equals(a)) {
			problems.add(new FieldProblem(field, "ambiguous"));
			return p;
		}
		if (!p.isEmpty()) {
			return p;
		}
		if (!a.isEmpty()) {
			return a;
		}
		return defaultValue;
	}

	private static String defaultIfNull(String value, String fallback) {
		return value != null ? value.trim() : fallback;
	}

	private static void validatePatternField(Catalog catalog, String fieldName, String value, boolean required,
			List<FieldProblem> problems) {
		FieldRuleSpec rule = catalog.field(fieldName);
		if (value == null || value.isEmpty()) {
			if (required) {
				problems.add(new FieldProblem(fieldName, "required"));
			}
			return;
		}
		if (rule != null && rule.maxLength() != null && value.length() > rule.maxLength()) {
			problems.add(new FieldProblem(fieldName, "maxLength", rule.maxLength()));
			return;
		}
		if (rule != null && rule.pattern() != null && !Pattern.matches(rule.pattern(), value)) {
			problems.add(new FieldProblem(fieldName, "pattern"));
		}
	}

	private static void validateTextField(Catalog catalog, String fieldName, String value, boolean required,
			List<FieldProblem> problems) {
		FieldRuleSpec rule = catalog.field(fieldName);
		if (value == null || value.isBlank()) {
			if (required) {
				problems.add(new FieldProblem(fieldName, "required"));
			}
			return;
		}
		if (containsControlChar(value)) {
			problems.add(new FieldProblem(fieldName, "pattern"));
			return;
		}
		if (rule != null && rule.maxLength() != null && value.length() > rule.maxLength()) {
			problems.add(new FieldProblem(fieldName, "maxLength", rule.maxLength()));
		}
	}

	private static void validateBaseDir(Catalog catalog, String baseDir, List<FieldProblem> problems) {
		FieldRuleSpec rule = catalog.field("baseDir");
		if (baseDir.contains("..") || baseDir.contains("/") || baseDir.contains("\\") || baseDir.indexOf('\0') >= 0
				|| baseDir.startsWith(".")) {
			problems.add(new FieldProblem("baseDir", "invalidPath"));
			return;
		}
		if (rule != null && rule.maxLength() != null && baseDir.length() > rule.maxLength()) {
			problems.add(new FieldProblem("baseDir", "maxLength", rule.maxLength()));
			return;
		}
		if (rule != null && rule.pattern() != null && !Pattern.matches(rule.pattern(), baseDir)) {
			problems.add(new FieldProblem("baseDir", "pattern"));
		}
	}

	private static void validateJavaPackage(Catalog catalog, String fieldName, String pkg, List<FieldProblem> problems) {
		FieldRuleSpec rule = catalog.field(fieldName);
		if (pkg == null || pkg.isEmpty()) {
			problems.add(new FieldProblem(fieldName, "required"));
			return;
		}
		if (rule != null && rule.maxLength() != null && pkg.length() > rule.maxLength()) {
			problems.add(new FieldProblem(fieldName, "maxLength", rule.maxLength()));
			return;
		}
		if (rule != null && rule.pattern() != null && !Pattern.matches(rule.pattern(), pkg)) {
			problems.add(new FieldProblem(fieldName, "pattern"));
			return;
		}
		String[] segments = pkg.split("\\.");
		if (rule != null && rule.prohibitedRootPackages().contains(segments[0])) {
			problems.add(new FieldProblem(fieldName, "prohibitedRootPackage", segments[0]));
			return;
		}
		for (String segment : segments) {
			if (isJava25KeywordOrLiteral(segment)) {
				problems.add(new FieldProblem(fieldName, "keyword", segment));
				return;
			}
		}
	}

	public static boolean isJava25KeywordOrLiteral(String segment) {
		return segment != null && (SourceVersion.isKeyword(segment, SourceVersion.RELEASE_25)
				|| JAVA_LITERALS.contains(segment));
	}

	private static void validateAppOptions(Catalog catalog, ResolvedAppOptions app, List<FieldProblem> problems) {
		// appName
		AppOptionFieldSpec nameRule = catalog.appField("appName");
		if (app.appName().isBlank()) {
			problems.add(new FieldProblem("appOptions.appName", "required"));
		}
		else if (containsControlChar(app.appName())) {
			problems.add(new FieldProblem("appOptions.appName", "pattern"));
		}
		else if (nameRule != null && nameRule.maxLength() != null && app.appName().length() > nameRule.maxLength()) {
			problems.add(new FieldProblem("appOptions.appName", "maxLength", nameRule.maxLength()));
		}

		// appSlug
		validateAppPattern(catalog, "appSlug", app.appSlug(), true, problems);

		// adapter
		AppOptionFieldSpec adapterRule = catalog.appField("adapter");
		if (app.adapter().isBlank()) {
			problems.add(new FieldProblem("appOptions.adapter", "required"));
		}
		else if (adapterRule != null && !adapterRule.enumValues().contains(app.adapter())) {
			problems.add(new FieldProblem("appOptions.adapter", "unsupported", app.adapter()));
		}

		// apiBaseUrl
		if (!app.apiBaseUrl().isEmpty()) {
			AppOptionFieldSpec urlRule = catalog.appField("apiBaseUrl");
			if (urlRule != null && urlRule.maxLength() != null && app.apiBaseUrl().length() > urlRule.maxLength()) {
				problems.add(new FieldProblem("appOptions.apiBaseUrl", "maxLength", urlRule.maxLength()));
			}
			else if ((urlRule != null && urlRule.pattern() != null && !Pattern.matches(urlRule.pattern(), app.apiBaseUrl()))
					|| !isValidHttpUrl(app.apiBaseUrl())) {
				problems.add(new FieldProblem("appOptions.apiBaseUrl", "pattern"));
			}
		}

		// wxAppId
		validateAppPattern(catalog, "wxAppId", app.wxAppId(), false, problems);

		// harmonyBundleName (pattern + forbiddenPrefix com.example.)
		if (!app.harmonyBundleName().isEmpty()) {
			AppOptionFieldSpec rule = catalog.appField("harmonyBundleName");
			String v = app.harmonyBundleName();
			if (rule != null && rule.maxLength() != null && v.length() > rule.maxLength()) {
				problems.add(new FieldProblem("appOptions.harmonyBundleName", "maxLength", rule.maxLength()));
			}
			else if (rule != null && rule.pattern() != null && !Pattern.matches(rule.pattern(), v)) {
				problems.add(new FieldProblem("appOptions.harmonyBundleName", "pattern"));
			}
			else if (rule != null && rule.forbiddenPrefix() != null
					&& v.toLowerCase(Locale.ROOT).startsWith(rule.forbiddenPrefix().toLowerCase(Locale.ROOT))) {
				problems.add(new FieldProblem("appOptions.harmonyBundleName", "forbiddenPrefix"));
			}
		}

		// dcloudAppId
		validateAppPattern(catalog, "dcloudAppId", app.dcloudAppId(), false, problems);

		// companyName / icpNumber
		validateAppText(catalog, "companyName", app.companyName(), problems);
		validateAppText(catalog, "icpNumber", app.icpNumber(), problems);

		// contactEmail
		validateAppPattern(catalog, "contactEmail", app.contactEmail(), false, problems);
	}

	private static void validateAppPattern(Catalog catalog, String id, String value, boolean required,
			List<FieldProblem> problems) {
		AppOptionFieldSpec rule = catalog.appField(id);
		String field = "appOptions." + id;
		if (value == null || value.isEmpty()) {
			if (required) {
				problems.add(new FieldProblem(field, "required"));
			}
			return;
		}
		if (rule != null && rule.maxLength() != null && value.length() > rule.maxLength()) {
			problems.add(new FieldProblem(field, "maxLength", rule.maxLength()));
			return;
		}
		if (rule != null && rule.pattern() != null && !Pattern.matches(rule.pattern(), value)) {
			problems.add(new FieldProblem(field, "pattern"));
		}
	}

	private static void validateAppText(Catalog catalog, String id, String value, List<FieldProblem> problems) {
		if (value == null || value.isEmpty()) {
			return;
		}
		AppOptionFieldSpec rule = catalog.appField(id);
		String field = "appOptions." + id;
		if (containsControlChar(value)) {
			problems.add(new FieldProblem(field, "pattern"));
			return;
		}
		if (rule != null && rule.maxLength() != null && value.length() > rule.maxLength()) {
			problems.add(new FieldProblem(field, "maxLength", rule.maxLength()));
		}
	}

	private static boolean isValidHttpUrl(String value) {
		try {
			AppApiUrl.parse(value);
			return true;
		}
		catch (IllegalArgumentException ex) {
			return false;
		}
	}

	// Check raw inputs before trim/strip can turn a control character into an omitted or empty field.
	private static void validateSingleLines(GenerateRequest req, List<FieldProblem> problems) {
		java.util.function.BiConsumer<String, String> check = (field, value) -> {
			if (value != null && containsControlChar(value)) {
				problems.add(new FieldProblem(field, "pattern"));
			}
		};
		check.accept("projectType", req.getProjectType());
		check.accept("type", req.getType());
		check.accept("database", req.getDatabase());
		check.accept("db", req.getDb());
		check.accept("groupId", req.getGroupId());
		check.accept("artifactId", req.getArtifactId());
		check.accept("name", req.getName());
		check.accept("description", req.getDescription());
		check.accept("version", req.getVersion());
		check.accept("packageName", req.getPackageName());
		check.accept("bizPackage", req.getBizPackage());
		check.accept("baseDir", req.getBaseDir());
		var app = req.getAppOptions();
		if (app != null) {
			check.accept("appOptions.appName", app.getAppName());
			check.accept("appOptions.appSlug", app.getAppSlug());
			check.accept("appOptions.adapter", app.getAdapter());
			check.accept("appOptions.apiBaseUrl", app.getApiBaseUrl());
			check.accept("appOptions.wxAppId", app.getWxAppId());
			check.accept("appOptions.harmonyBundleName", app.getHarmonyBundleName());
			check.accept("appOptions.dcloudAppId", app.getDcloudAppId());
			check.accept("appOptions.companyName", app.getCompanyName());
			check.accept("appOptions.icpNumber", app.getIcpNumber());
			check.accept("appOptions.contactEmail", app.getContactEmail());
		}
	}

	private static boolean containsControlChar(String s) {
		for (int i = 0; i < s.length(); i++) {
			char c = s.charAt(i);
			if (c < 0x20 || c == 0x7F) {
				return true;
			}
		}
		return false;
	}

	private static ResolvedAppOptions resolveAppOptions(GenerateRequest.AppOptions raw, AppDefaults def,
			Catalog catalog, List<FieldProblem> problems) {
		GenerateRequest.AppOptions in = (raw != null) ? raw : new GenerateRequest.AppOptions();
		String slug = defaultIfNull(in.getAppSlug(), def.appSlug());
		// Validate the input before collapsing hyphens, then validate the effective value in validateAppOptions.
		if (slug.contains("--") || slug.endsWith("-")) {
			validateAppPattern(catalog, "appSlug", slug, true, problems);
			slug = slug.replaceAll("-+", "-").replaceFirst("-$", "");
		}
		return new ResolvedAppOptions(
				in.getAppName() != null ? in.getAppName().trim() : def.appName(),
				slug,
				(in.getAdapter() != null && !in.getAdapter().isBlank()) ? in.getAdapter().trim() : def.adapter(),
				in.getApiBaseUrl() != null ? in.getApiBaseUrl() : def.apiBaseUrl(),
				in.getWxAppId() != null ? in.getWxAppId().trim() : def.wxAppId(),
				in.getHarmonyBundleName() != null ? in.getHarmonyBundleName().trim() : def.harmonyBundleName(),
				in.getDcloudAppId() != null ? in.getDcloudAppId().trim() : def.dcloudAppId(),
				in.getCompanyName() != null ? in.getCompanyName().trim() : def.companyName(),
				in.getIcpNumber() != null ? in.getIcpNumber().trim() : def.icpNumber(),
				in.getContactEmail() != null ? in.getContactEmail().trim() : def.contactEmail(),
				in.getCleanDemo() != null ? in.getCleanDemo() : def.cleanDemo());
	}

	private static ResolvedDeliveryOptions resolveDeliveryOptions(GenerateRequest.DeliveryOptions raw,
			com.mugsun.start.catalog.CatalogModels.DeliveryDefaults def) {
		GenerateRequest.DeliveryOptions in = (raw != null) ? raw : new GenerateRequest.DeliveryOptions();
		return new ResolvedDeliveryOptions(
				in.getDockerCompose() != null ? in.getDockerCompose() : def.dockerCompose(),
				in.getDockerfile() != null ? in.getDockerfile() : def.dockerfile(),
				in.getGithubCi() != null ? in.getGithubCi() : def.githubCi());
	}

	private static List<String> normalizeList(List<String> input) {
		if (input == null || input.isEmpty()) {
			return List.of();
		}
		Set<String> dedup = new LinkedHashSet<>();
		for (String item : input) {
			if (item != null) {
				String trimmed = item.trim();
				if (!trimmed.isEmpty()) {
					dedup.add(trimmed);
				}
			}
		}
		return List.copyOf(dedup);
	}

	private static List<GenerationWarning> computeWarnings(ProjectTypeSpec projectType, DatabaseSpec database,
			List<String> modules, List<String> starters, List<String> infraServices, String artifactId) {
		List<GenerationWarning> warnings = new ArrayList<>();
		boolean isPlatform = "fullstack".equals(projectType.id()) || "backend".equals(projectType.id());
		if (isPlatform && database != null) {
			if (modules.contains("track") && !database.trackSupported()) {
				warnings.add(GenerationWarning.of(
						"TRACK_UNSUPPORTED_DATABASE",
						"warning",
						"database",
						"所选数据库方言不支持内置埋点库：已保留埋点模块代码并默认设置 MUGSUN_TRACK_ENABLED=false，生产使用请通过 TRACK_JDBC_URL 指向独立 PostgreSQL 或 MySQL 实例。",
						"The selected database dialect does not natively support the analytics store: mugsun-boot-track is kept with MUGSUN_TRACK_ENABLED=false by default; point TRACK_JDBC_URL to a dedicated PostgreSQL or MySQL instance."));
			}
			if (database.initScriptRequired()) {
				String zhHint = database.initCommandHint() != null ? database.initCommandHint().zh() : "";
				String enHint = database.initCommandHint() != null ? database.initCommandHint().en() : "";
				warnings.add(GenerationWarning.of(
						"FLYWAY_MANUAL_INIT_REQUIRED",
						"warning",
						"database",
						"当前方言已自动关闭 Flyway 自动迁移（spring.flyway.enabled=false），首次部署前请手工执行基线初始化脚本。"
								+ (zhHint.isEmpty() ? "" : " " + zhHint),
						"Flyway auto-migration is disabled by default for this dialect (spring.flyway.enabled=false); run the baseline SQL script manually before first startup."
								+ (enHint.isEmpty() ? "" : " " + enHint)));
			}
			var support = database.featureSupport();
			boolean gis = modules.contains("gis") && "fallback".equals(support.gis());
			boolean ai = modules.contains("ai") && "fallback".equals(support.aiVector());
			if (gis || ai) {
				String zh = gis ? "GIS 空间查询回落到 Java 计算，不提供 PostGIS MVT 矢量瓦片。" : "";
				String en = gis ? "GIS spatial queries use Java calculations without PostGIS MVT tiles." : "";
				if (ai) {
					zh += "AI 知识库缺少 pgvector，向量检索回落到关键词检索或外置向量库。";
					en += (gis ? " " : "") + "AI vector search falls back to keywords or an external vector store without pgvector.";
				}
				warnings.add(GenerationWarning.of("DIALECT_EXTENSION_FALLBACK", "info", "database", zh, en));
			}
		}
		if ("starter-service".equals(projectType.id())) {
			if (starters.contains("mybatis") || starters.contains("test")) {
				warnings.add(GenerationWarning.of(
						"STARTER_DATABASE_TEST_H2",
						"info",
						"starters",
						"已自动补充测试期 H2 内存数据库依赖与 application-test.yml，确保离线运行 mvn test 无需外部数据库即可通过。",
						"Added test-scoped H2 database dependency and application-test.yml so mvn test passes offline without an external database."));
			}
			if (starters.contains("cache")) {
				warnings.add(GenerationWarning.of(
						"STARTER_REDIS_DEV_FALLBACK",
						"info",
						"starters",
						"测试类已自动启用 @ActiveProfiles(\"test\") 并在测试配置中开启 JetCache 内存 mock 降级，离线测试无需 Redis。",
						"Tests are annotated with @ActiveProfiles(\"test\") with JetCache mock fallback enabled so offline tests pass without Redis."));
			}
			if (starters.contains("cloud")) {
				warnings.add(GenerationWarning.of(
						"STARTER_CLOUD_OFFLINE_TEST",
						"info",
						"starters",
						"测试配置已自动关闭 Nacos 服务发现与 Sentinel，确保无注册中心环境下 mvn test 稳定通过。",
						"Nacos discovery and Sentinel are disabled in application-test.yml so mvn test passes without a running registry."));
			}
		}
		if (infraServices.contains("powerjob")) {
			warnings.add(GenerationWarning.of(
					"POWERJOB_APP_INIT_REQUIRED",
					"info",
					"infraServices",
					"已编排 PowerJob 5（:7700）并仅在本地开发段开启 Worker 与延迟建连（不会阻塞启动）；请首次访问 http://127.0.0.1:7700 或在管理台「任务服务」登记应用名 "
							+ artifactId + "。",
					"PowerJob 5 (:7700) is included with local-dev Worker lazy connect enabled so startup never blocks; register app "
							+ artifactId + " at http://127.0.0.1:7700 or via Admin Job Servers."));
		}
		if (infraServices.contains("minio")) {
			warnings.add(GenerationWarning.of(
					"MINIO_ADMIN_ENABLE_REQUIRED",
					"info",
					"infraServices",
					"已编排 RustFS 对象存储（S3 / MinIO 兼容，API :9000 / 控制台 :9001/rustfs/console/index.html）、自动建桶 mugsun 并预放行本地开发探测白名单；默认存储仍保留本地磁盘，请在管理台「存储配置」新增并启用切换上传。",
					"RustFS (S3 / MinIO-compatible on :9000, console :9001/rustfs/console/index.html) auto-creates bucket mugsun and whitelists local dev probe hosts; default storage stays local disk until enabled in Admin Storage Settings."));
		}
		if (infraServices.contains("observability")) {
			warnings.add(GenerationWarning.of(
					"OBSERVABILITY_MEMORY_NOTICE",
					"info",
					"infraServices",
					"已引入 5 容器可观测套件（Grafana :3000 / Prometheus / Tempo / Loki / Alloy，约占 1.5 GB 内存），scripts/init-env.sh 会自动生成 Grafana 口令；Prometheus 抓取应用指标需按 prometheus.yml 配置监控令牌。",
					"Includes the 5-container observability stack (~1.5 GB RAM; Grafana :3000 password generated by scripts/init-env.sh). Traces and logs work immediately; Prometheus app scraping requires a bearer token per prometheus.yml."));
		}
		return List.copyOf(warnings);
	}

}
