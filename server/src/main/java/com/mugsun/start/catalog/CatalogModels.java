package com.mugsun.start.catalog;

import java.util.List;
import java.util.Map;

/**
 * {@code catalog/catalog.json} 单一真源的类型化只读模型。
 */
public final class CatalogModels {

	private CatalogModels() {
	}

	public record LocalizedText(String zh, String en) {

		public String forLang(boolean english) {
			return english ? this.en : this.zh;
		}

		public Map<String, String> toMap() {
			return Map.of("zh", this.zh, "en", this.en);
		}

	}

	public record PlatformInfo(
			String mugsunCoreVersion,
			String springBootVersion,
			String javaVersion,
			String bootVersion,
			String pcVersion,
			String appVersion,
			String jacksonVersion,
			String nodeVersion,
			String pnpmVersion,
			String packaging,
			String language,
			String configFormat) {

		public String repoVersion(String repo) {
			return switch (repo) {
				case "boot" -> this.bootVersion;
				case "pc" -> this.pcVersion;
				case "app" -> this.appVersion;
				default -> "1.0.0";
			};
		}

	}

	public record ProjectTypeSpec(
			String id,
			String status,
			boolean comingSoon,
			boolean isDefault,
			LocalizedText name,
			LocalizedText description,
			boolean supportsModules,
			boolean supportsStarters,
			boolean supportsDatabase,
			boolean supportsAppAddon,
			boolean supportsAppOptions,
			boolean supportsBizPackage,
			boolean supportsDeliveryOptions,
			boolean supportsInfraServices,
			List<String> sourcesRequired,
			List<String> optionalSources) {

		public boolean isPlanned() {
			return this.comingSoon || "planned".equalsIgnoreCase(this.status);
		}

	}

	public record PlannedPcModule(String id, String pcModuleDir, String pcEnvFlag) {
	}

	public record ModuleSpec(
			String id,
			String group,
			boolean isDefault,
			LocalizedText name,
			LocalizedText description,
			String bootModuleDir,
			String bootArtifactId,
			String bootConfigImport,
			String bootEnvToggle,
			List<String> serverSurefireExecutionsRemove,
			List<String> serverTestGlobs,
			String pcModuleDir,
			String pcEnvFlag,
			List<String> pcNpmRemove) {
	}

	public record DriverDependencySpec(
			String groupId,
			String artifactId,
			String version,
			String scope,
			String purpose) {
	}

	public record FeatureSupport(String gis, String aiVector, String track, String demoMode) {
	}

	public record DatabaseSpec(
			String id,
			boolean isDefault,
			String dialectFamily,
			LocalizedText name,
			String mavenProfile,
			List<DriverDependencySpec> driverDependencies,
			String flywayLocations,
			boolean flywayEnabled,
			boolean initScriptRequired,
			LocalizedText initCommandHint,
			int defaultPort,
			String defaultJdbcUrl,
			String dockerImage,
			boolean trackSupported,
			String trackFlywayLocations,
			LocalizedText warnings,
			boolean xinchuang,
			boolean localDocker,
			String flywayMode,
			FeatureSupport featureSupport) {
	}

	public record StarterSpec(
			String id,
			String groupId,
			String artifactId,
			String category,
			String scope,
			boolean isDefault,
			boolean requiresWeb,
			boolean requiresDatabase,
			boolean requiresRedis,
			boolean requiresNacos,
			boolean testProfileRequired,
			boolean defaultDisabled,
			boolean bootFrozen,
			LocalizedText name,
			LocalizedText description,
			Map<String, String> testProperties,
			LocalizedText notes) {
	}

	public record InfraServiceSpec(
			String id,
			boolean isDefault,
			List<String> projectTypes,
			List<String> requiresStarters,
			LocalizedText name,
			LocalizedText shortLabel,
			String badge,
			LocalizedText description,
			String consoleUrl,
			LocalizedText consoleNote,
			List<Integer> ports,
			List<String> dockerImages,
			String ramHint) {
	}

	public record AppOptionFieldSpec(
			String id,
			String type,
			boolean required,
			String defaultValue,
			boolean defaultBoolean,
			Integer maxLength,
			String pattern,
			String forbiddenPrefix,
			List<String> enumValues) {
	}

	public record FieldRuleSpec(
			String id,
			String pattern,
			Integer maxLength,
			boolean required,
			boolean javaKeywordCheck,
			List<String> prohibitedRootPackages,
			boolean forbidDotDot) {
	}

	public record AppDefaults(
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

	public record DeliveryDefaults(
			boolean dockerCompose,
			boolean dockerfile,
			boolean githubCi) {
	}

	public record CatalogDefaults(
			String projectType,
			String groupId,
			String artifactId,
			String name,
			LocalizedText description,
			String packageName,
			String bizPackage,
			String version,
			String baseDir,
			String database,
			List<String> modules,
			List<String> starters,
			List<String> infraServices,
			boolean includeApp,
			AppDefaults appOptions,
			DeliveryDefaults deliveryOptions) {
	}

	public record Catalog(
			String schemaVersion,
			String catalogVersion,
			PlatformInfo platform,
			Map<String, ProjectTypeSpec> projectTypes,
			Map<String, ModuleSpec> modules,
			List<PlannedPcModule> plannedPcModules,
			Map<String, DatabaseSpec> databases,
			Map<String, StarterSpec> starters,
			Map<String, InfraServiceSpec> infraServices,
			Map<String, AppOptionFieldSpec> appOptionFields,
			Map<String, FieldRuleSpec> fields,
			CatalogDefaults defaults,
			Map<String, Object> rawDocument) {

		public ProjectTypeSpec projectType(String id) {
			return this.projectTypes.get(id);
		}

		public ModuleSpec module(String id) {
			return this.modules.get(id);
		}

		public DatabaseSpec database(String id) {
			return this.databases.get(id);
		}

		public StarterSpec starter(String id) {
			return this.starters.get(id);
		}

		public InfraServiceSpec infraService(String id) {
			return this.infraServices.get(id);
		}

		public FieldRuleSpec field(String id) {
			return this.fields.get(id);
		}

		public AppOptionFieldSpec appField(String id) {
			return this.appOptionFields.get(id);
		}

	}

}
