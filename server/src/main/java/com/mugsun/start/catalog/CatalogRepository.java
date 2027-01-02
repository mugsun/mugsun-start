package com.mugsun.start.catalog;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import com.mugsun.start.catalog.CatalogModels.AppDefaults;
import com.mugsun.start.catalog.CatalogModels.AppOptionFieldSpec;
import com.mugsun.start.catalog.CatalogModels.Catalog;
import com.mugsun.start.catalog.CatalogModels.CatalogDefaults;
import com.mugsun.start.catalog.CatalogModels.DatabaseSpec;
import com.mugsun.start.catalog.CatalogModels.DeliveryDefaults;
import com.mugsun.start.catalog.CatalogModels.DriverDependencySpec;
import com.mugsun.start.catalog.CatalogModels.FeatureSupport;
import com.mugsun.start.catalog.CatalogModels.FieldRuleSpec;
import com.mugsun.start.catalog.CatalogModels.InfraServiceSpec;
import com.mugsun.start.catalog.CatalogModels.LocalizedText;
import com.mugsun.start.catalog.CatalogModels.ModuleSpec;
import com.mugsun.start.catalog.CatalogModels.PlannedPcModule;
import com.mugsun.start.catalog.CatalogModels.PlatformInfo;
import com.mugsun.start.catalog.CatalogModels.ProjectTypeSpec;
import com.mugsun.start.catalog.CatalogModels.StarterSpec;
import com.mugsun.start.config.MugsunStartProperties;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * 加载并校验单一真源 {@code catalog.json}（默认从构建期打包的 classpath 读取，可经配置覆盖外部路径）。
 */
@Component
public class CatalogRepository {

	private final Catalog catalog;

	public CatalogRepository(MugsunStartProperties properties, JsonMapper jsonMapper) {
		this.catalog = load(properties.getCatalogPath(), jsonMapper);
	}

	public Catalog get() {
		return this.catalog;
	}

	public boolean isLoaded() {
		return this.catalog != null;
	}

	@SuppressWarnings("unchecked")
	static Catalog load(String overridePath, JsonMapper mapper) {
		byte[] bytes = readBytes(overridePath);
		JsonNode root = mapper.readTree(bytes);
		Map<String, Object> raw = Collections.unmodifiableMap(mapper.readValue(bytes, LinkedHashMap.class));

		String schemaVersion = reqText(root, "schemaVersion");
		String catalogVersion = reqText(root, "catalogVersion");

		JsonNode p = root.path("platform");
		PlatformInfo platform = new PlatformInfo(
				reqText(p, "mugsunCoreVersion"),
				reqText(p, "springBootVersion"),
				reqText(p, "javaVersion"),
				reqText(p, "bootVersion"),
				reqText(p, "pcVersion"),
				reqText(p, "appVersion"),
				optText(p, "jacksonVersion", "3.1.9"),
				optText(p, "nodeVersion", ">=22.13"),
				reqText(p, "pnpmVersion"),
				optText(p, "packaging", "jar"),
				optText(p, "language", "java"),
				optText(p, "configFormat", "yaml"));
		if (!platform.pnpmVersion().matches("[0-9]+\\.[0-9]+\\.[0-9]+")) {
			throw new IllegalStateException("Expected an exact catalog pnpmVersion");
		}

		Map<String, ProjectTypeSpec> projectTypes = new LinkedHashMap<>();
		for (JsonNode n : root.path("projectTypes")) {
			ProjectTypeSpec spec = new ProjectTypeSpec(
					reqText(n, "id"),
					optText(n, "status", "active"),
					n.path("comingSoon").asBoolean(false),
					n.path("default").asBoolean(false),
					localized(n.path("name")),
					localized(n.path("description")),
					n.path("supportsModules").asBoolean(false),
					n.path("supportsStarters").asBoolean(false),
					n.path("supportsDatabase").asBoolean(false),
					n.path("supportsAppAddon").asBoolean(false),
					n.path("supportsAppOptions").asBoolean(false),
					n.path("supportsBizPackage").asBoolean(false),
					n.path("supportsDeliveryOptions").asBoolean(false),
					n.path("supportsInfraServices").asBoolean(false),
					stringList(n.path("sourcesRequired")),
					stringList(n.path("optionalSources")));
			projectTypes.put(spec.id(), spec);
		}

		List<PlannedPcModule> plannedPcModules = new ArrayList<>();
		for (ProjectTypeSpec type : projectTypes.values()) {
			JsonNode ext = root.path("futureExtensions").path(type.id());
			if (type.isPlanned() && (ext.has("pcModuleDir") || ext.has("pcEnvFlag"))) {
				plannedPcModules.add(new PlannedPcModule(type.id(), reqText(ext, "pcModuleDir"), reqText(ext, "pcEnvFlag")));
			}
		}

		Map<String, ModuleSpec> modules = new LinkedHashMap<>();
		for (JsonNode n : root.path("modules")) {
			ModuleSpec spec = new ModuleSpec(
					reqText(n, "id"),
					optText(n, "group", ""),
					n.path("default").asBoolean(false),
					localized(n.path("name")),
					localized(n.path("description")),
					reqText(n, "bootModuleDir"),
					reqText(n, "bootArtifactId"),
					optText(n, "bootConfigImport", ""),
					optText(n, "bootEnvToggle", ""),
					stringList(n.path("serverSurefireExecutionsRemove")),
					stringList(n.path("serverTestGlobs")),
					reqText(n, "pcModuleDir"),
					optText(n, "pcEnvFlag", ""),
					stringList(n.path("pcNpmRemove")));
			modules.put(spec.id(), spec);
		}

		Map<String, DatabaseSpec> databases = new LinkedHashMap<>();
		for (JsonNode n : root.path("databases")) {
			List<DriverDependencySpec> drivers = new ArrayList<>();
			for (JsonNode d : n.path("driverDependencies")) {
				drivers.add(new DriverDependencySpec(
						reqText(d, "groupId"),
						reqText(d, "artifactId"),
						nullableText(d, "version"),
						optText(d, "scope", "runtime"),
						optText(d, "purpose", "jdbc")));
			}
			JsonNode features = n.path("featureSupport");
			DatabaseSpec spec = new DatabaseSpec(
					reqText(n, "id"),
					n.path("default").asBoolean(false),
					optText(n, "dialectFamily", "pg"),
					localized(n.path("name")),
					nullableText(n, "mavenProfile"),
					List.copyOf(drivers),
					reqText(n, "flywayLocations"),
					n.path("flywayEnabled").asBoolean(true),
					n.path("initScriptRequired").asBoolean(false),
					nullableLocalized(n.path("initCommandHint")),
					n.path("defaultPort").asInt(5432),
					reqText(n, "defaultJdbcUrl"),
					nullableText(n, "dockerImage"),
					n.path("trackSupported").asBoolean(false),
					nullableText(n, "trackFlywayLocations"),
					nullableLocalized(n.path("warnings")),
					reqBoolean(n, "xinchuang"),
					reqBoolean(n, "localDocker"),
					reqChoice(n, "flywayMode", "auto", "plugin", "manual"),
					new FeatureSupport(
							reqChoice(features, "gis", "native", "fallback"),
							reqChoice(features, "aiVector", "native", "fallback"),
							reqChoice(features, "track", "native", "external_required"),
							reqChoice(features, "demoMode", "native", "unsupported")));
			boolean manual = "manual".equals(spec.flywayMode());
			if (spec.localDocker() != (spec.dockerImage() != null)
					|| spec.trackSupported() != "native".equals(spec.featureSupport().track())
					|| manual == spec.flywayEnabled() || manual != spec.initScriptRequired()) {
				throw new IllegalStateException("Inconsistent capabilities for database " + spec.id());
			}
			databases.put(spec.id(), spec);
		}

		Map<String, StarterSpec> starters = new LinkedHashMap<>();
		for (JsonNode n : root.path("starters")) {
			Map<String, String> testProps = new LinkedHashMap<>();
			JsonNode tp = n.path("testProperties");
			if (tp.isObject()) {
				tp.properties().forEach((e) -> testProps.put(e.getKey(), e.getValue().asString("")));
			}
			StarterSpec spec = new StarterSpec(
					reqText(n, "id"),
					reqText(n, "groupId"),
					reqText(n, "artifactId"),
					optText(n, "category", "web"),
					optText(n, "scope", "compile"),
					n.path("default").asBoolean(false),
					n.path("requiresWeb").asBoolean(false),
					n.path("requiresDatabase").asBoolean(false),
					n.path("requiresRedis").asBoolean(false),
					n.path("requiresNacos").asBoolean(false),
					n.path("testProfileRequired").asBoolean(false),
					n.path("defaultDisabled").asBoolean(false),
					n.path("bootFrozen").asBoolean(false),
					localized(n.path("name")),
					localized(n.path("description")),
					Collections.unmodifiableMap(testProps),
					nullableLocalized(n.path("notes")));
			starters.put(spec.id(), spec);
		}

		Map<String, InfraServiceSpec> infraServices = new LinkedHashMap<>();
		for (JsonNode n : root.path("infraServices")) {
			InfraServiceSpec spec = new InfraServiceSpec(
					reqText(n, "id"),
					n.path("default").asBoolean(false),
					stringList(n.path("projectTypes")),
					stringList(n.path("requiresStarters")),
					localized(n.path("name")),
					localized(n.path("shortLabel")),
					optText(n, "badge", ""),
					localized(n.path("description")),
					optText(n, "consoleUrl", ""),
					localized(n.path("consoleNote")),
					intList(n.path("ports")),
					stringList(n.path("dockerImages")),
					optText(n, "ramHint", ""));
			infraServices.put(spec.id(), spec);
		}

		Map<String, AppOptionFieldSpec> appFields = new LinkedHashMap<>();
		for (JsonNode n : root.path("appOptions").path("fields")) {
			String pattern = nullableText(n, "pattern");
			if (pattern != null) {
				Pattern.compile(pattern);
			}
			List<String> enumValues = new ArrayList<>();
			for (JsonNode v : n.path("values")) {
				enumValues.add(reqText(v, "id"));
			}
			JsonNode defNode = n.path("default");
			AppOptionFieldSpec spec = new AppOptionFieldSpec(
					reqText(n, "id"),
					optText(n, "type", "string"),
					n.path("required").asBoolean(false),
					defNode.isString() ? defNode.asString("") : "",
					defNode.isBoolean() && defNode.asBoolean(false),
					n.path("maxLength").isInt() ? n.path("maxLength").asInt() : null,
					pattern,
					nullableText(n, "forbiddenPrefix"),
					List.copyOf(enumValues));
			appFields.put(spec.id(), spec);
		}

		Map<String, FieldRuleSpec> fields = new LinkedHashMap<>();
		JsonNode fieldsNode = root.path("fields");
		if (fieldsNode.isObject()) {
			fieldsNode.properties().forEach((entry) -> {
				String key = entry.getKey();
				JsonNode n = entry.getValue();
				String pattern = nullableText(n, "pattern");
				if (pattern != null) {
					Pattern.compile(pattern);
				}
				fields.put(key, new FieldRuleSpec(
						key,
						pattern,
						n.path("maxLength").isInt() ? n.path("maxLength").asInt() : null,
						n.path("required").asBoolean(false),
						n.path("javaKeywordCheck").asBoolean(false),
						stringList(n.path("prohibitedRootPackages")),
						n.path("forbidDotDot").asBoolean(false)));
			});
		}

		JsonNode def = root.path("defaults");
		JsonNode appDef = def.path("appOptions");
		JsonNode delDef = def.path("deliveryOptions");
		CatalogDefaults defaults = new CatalogDefaults(
				optText(def, "projectType", "fullstack"),
				optText(def, "groupId", "com.example"),
				optText(def, "artifactId", "mugsun-demo"),
				optText(def, "name", "mugsun-demo"),
				localized(def.path("description")),
				optText(def, "packageName", "com.example.mugsun_demo"),
				optText(def, "bizPackage", ""),
				optText(def, "version", "1.0.0-SNAPSHOT"),
				optText(def, "baseDir", "mugsun-demo"),
				optText(def, "database", "postgresql"),
				stringList(def.path("modules")),
				stringList(def.path("starters")),
				stringList(def.path("infraServices")),
				def.path("includeApp").asBoolean(false),
				new AppDefaults(
						optText(appDef, "appName", "Mugsun App"),
						optText(appDef, "appSlug", "mugsun-app"),
						optText(appDef, "adapter", "mugsun-boot"),
						optText(appDef, "apiBaseUrl", "https://api.example.com"),
						optText(appDef, "wxAppId", ""),
						optText(appDef, "harmonyBundleName", ""),
						optText(appDef, "dcloudAppId", ""),
						optText(appDef, "companyName", ""),
						optText(appDef, "icpNumber", ""),
						optText(appDef, "contactEmail", ""),
						appDef.path("cleanDemo").asBoolean(false)),
				new DeliveryDefaults(
						delDef.path("dockerCompose").asBoolean(true),
						delDef.path("dockerfile").asBoolean(true),
						delDef.path("githubCi").asBoolean(true)));

		Catalog loaded = new Catalog(
				schemaVersion,
				catalogVersion,
				platform,
				Collections.unmodifiableMap(projectTypes),
				Collections.unmodifiableMap(modules),
				List.copyOf(plannedPcModules),
				Collections.unmodifiableMap(databases),
				Collections.unmodifiableMap(starters),
				Collections.unmodifiableMap(infraServices),
				Collections.unmodifiableMap(appFields),
				Collections.unmodifiableMap(fields),
				defaults,
				raw);
		verifyConsistency(loaded);
		return loaded;
	}

	private static void verifyConsistency(Catalog catalog) {
		if (catalog.projectType(catalog.defaults().projectType()) == null) {
			throw new IllegalStateException("Default projectType not in catalog: " + catalog.defaults().projectType());
		}
		if (catalog.database(catalog.defaults().database()) == null) {
			throw new IllegalStateException("Default database not in catalog: " + catalog.defaults().database());
		}
		for (String starter : catalog.defaults().starters()) {
			if (catalog.starter(starter) == null) {
				throw new IllegalStateException("Default starter not in catalog: " + starter);
			}
		}
		for (String module : catalog.defaults().modules()) {
			if (catalog.module(module) == null) {
				throw new IllegalStateException("Default module not in catalog: " + module);
			}
		}
		for (String infra : catalog.defaults().infraServices()) {
			if (catalog.infraService(infra) == null) {
				throw new IllegalStateException("Default infraService not in catalog: " + infra);
			}
		}
	}

	private static byte[] readBytes(String overridePath) {
		try {
			if (overridePath != null && !overridePath.isBlank()) {
				return Files.readAllBytes(Path.of(overridePath));
			}
			ClassPathResource resource = new ClassPathResource("catalog.json");
			try (InputStream in = resource.getInputStream()) {
				return in.readAllBytes();
			}
		}
		catch (IOException ex) {
			throw new IllegalStateException("Failed to load catalog.json", ex);
		}
	}

	private static boolean reqBoolean(JsonNode node, String field) {
		if (!node.path(field).isBoolean()) {
			throw new IllegalStateException("Expected catalog boolean " + field);
		}
		return node.path(field).asBoolean();
	}

	private static String reqChoice(JsonNode node, String field, String... choices) {
		String value = reqText(node, field);
		if (!List.of(choices).contains(value)) {
			throw new IllegalStateException("Invalid catalog choice for " + field);
		}
		return value;
	}

	private static String reqText(JsonNode node, String field) {
		JsonNode child = node.path(field);
		if (!child.isString() || child.asString("").isBlank()) {
			throw new IllegalStateException("Missing required catalog field: " + field);
		}
		return child.asString("");
	}

	private static String optText(JsonNode node, String field, String fallback) {
		JsonNode child = node.path(field);
		return child.isString() ? child.asString(fallback) : fallback;
	}

	private static String nullableText(JsonNode node, String field) {
		JsonNode child = node.path(field);
		return child.isString() ? child.asString("") : null;
	}

	private static LocalizedText localized(JsonNode node) {
		return new LocalizedText(node.path("zh").asString(""), node.path("en").asString(""));
	}

	private static LocalizedText nullableLocalized(JsonNode node) {
		if (node == null || node.isMissingNode() || node.isNull()) {
			return null;
		}
		return localized(node);
	}

	private static List<String> stringList(JsonNode node) {
		if (node == null || !node.isArray()) {
			return List.of();
		}
		List<String> out = new ArrayList<>();
		for (JsonNode item : node) {
			if (item.isString()) {
				out.add(item.asString(""));
			}
		}
		return List.copyOf(out);
	}

	private static List<Integer> intList(JsonNode node) {
		if (node == null || !node.isArray()) {
			return List.of();
		}
		List<Integer> out = new ArrayList<>();
		for (JsonNode item : node) {
			if (item.isInt()) {
				out.add(item.asInt());
			}
		}
		return List.copyOf(out);
	}

}
