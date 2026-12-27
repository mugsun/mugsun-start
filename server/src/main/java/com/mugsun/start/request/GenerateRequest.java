package com.mugsun.start.request;

import java.util.List;

/**
 * 统一工程生成请求模型（{@code docs/api-contract.md} §3.1）。
 * 同时兼容 JSON 请求体与 Query/Form 绑定，不依赖 Jackson 2 注解。
 */
public class GenerateRequest {

	private String projectType;

	/** Query/Form/JSON 别名，与 projectType 冲突时报错 */
	private String type;

	private String groupId;

	private String artifactId;

	private String name;

	private String description;

	private String packageName;

	private String bizPackage;

	private String version;

	private String baseDir;

	private String database;

	/** Query/Form/JSON 别名，与 database 冲突时报错 */
	private String db;

	private List<String> modules;

	private List<String> starters;

	private List<String> infraServices;

	private Boolean includeApp;

	private AppOptions appOptions;

	private DeliveryOptions deliveryOptions;

	public String getProjectType() {
		return this.projectType;
	}

	public void setProjectType(String projectType) {
		this.projectType = projectType;
	}

	public String getType() {
		return this.type;
	}

	public void setType(String type) {
		this.type = type;
	}

	public String getGroupId() {
		return this.groupId;
	}

	public void setGroupId(String groupId) {
		this.groupId = groupId;
	}

	public String getArtifactId() {
		return this.artifactId;
	}

	public void setArtifactId(String artifactId) {
		this.artifactId = artifactId;
	}

	public String getName() {
		return this.name;
	}

	public void setName(String name) {
		this.name = name;
	}

	public String getDescription() {
		return this.description;
	}

	public void setDescription(String description) {
		this.description = description;
	}

	public String getPackageName() {
		return this.packageName;
	}

	public void setPackageName(String packageName) {
		this.packageName = packageName;
	}

	public String getBizPackage() {
		return this.bizPackage;
	}

	public void setBizPackage(String bizPackage) {
		this.bizPackage = bizPackage;
	}

	public String getVersion() {
		return this.version;
	}

	public void setVersion(String version) {
		this.version = version;
	}

	public String getBaseDir() {
		return this.baseDir;
	}

	public void setBaseDir(String baseDir) {
		this.baseDir = baseDir;
	}

	public String getDatabase() {
		return this.database;
	}

	public void setDatabase(String database) {
		this.database = database;
	}

	public String getDb() {
		return this.db;
	}

	public void setDb(String db) {
		this.db = db;
	}

	public List<String> getModules() {
		return this.modules;
	}

	public void setModules(List<String> modules) {
		this.modules = modules;
	}

	public List<String> getStarters() {
		return this.starters;
	}

	public void setStarters(List<String> starters) {
		this.starters = starters;
	}

	public List<String> getInfraServices() {
		return this.infraServices;
	}

	public void setInfraServices(List<String> infraServices) {
		this.infraServices = infraServices;
	}

	public Boolean getIncludeApp() {
		return this.includeApp;
	}

	public void setIncludeApp(Boolean includeApp) {
		this.includeApp = includeApp;
	}

	public AppOptions getAppOptions() {
		return this.appOptions;
	}

	public void setAppOptions(AppOptions appOptions) {
		this.appOptions = appOptions;
	}

	public DeliveryOptions getDeliveryOptions() {
		return this.deliveryOptions;
	}

	public void setDeliveryOptions(DeliveryOptions deliveryOptions) {
		this.deliveryOptions = deliveryOptions;
	}

	public static class AppOptions {

		private String appName;

		private String appSlug;

		private String adapter;

		private String apiBaseUrl;

		private String wxAppId;

		private String harmonyBundleName;

		private String dcloudAppId;

		private String companyName;

		private String icpNumber;

		private String contactEmail;

		private Boolean cleanDemo;

		public String getAppName() {
			return this.appName;
		}

		public void setAppName(String appName) {
			this.appName = appName;
		}

		public String getAppSlug() {
			return this.appSlug;
		}

		public void setAppSlug(String appSlug) {
			this.appSlug = appSlug;
		}

		public String getAdapter() {
			return this.adapter;
		}

		public void setAdapter(String adapter) {
			this.adapter = adapter;
		}

		public String getApiBaseUrl() {
			return this.apiBaseUrl;
		}

		public void setApiBaseUrl(String apiBaseUrl) {
			this.apiBaseUrl = apiBaseUrl;
		}

		public String getWxAppId() {
			return this.wxAppId;
		}

		public void setWxAppId(String wxAppId) {
			this.wxAppId = wxAppId;
		}

		public String getHarmonyBundleName() {
			return this.harmonyBundleName;
		}

		public void setHarmonyBundleName(String harmonyBundleName) {
			this.harmonyBundleName = harmonyBundleName;
		}

		public String getDcloudAppId() {
			return this.dcloudAppId;
		}

		public void setDcloudAppId(String dcloudAppId) {
			this.dcloudAppId = dcloudAppId;
		}

		public String getCompanyName() {
			return this.companyName;
		}

		public void setCompanyName(String companyName) {
			this.companyName = companyName;
		}

		public String getIcpNumber() {
			return this.icpNumber;
		}

		public void setIcpNumber(String icpNumber) {
			this.icpNumber = icpNumber;
		}

		public String getContactEmail() {
			return this.contactEmail;
		}

		public void setContactEmail(String contactEmail) {
			this.contactEmail = contactEmail;
		}

		public Boolean getCleanDemo() {
			return this.cleanDemo;
		}

		public void setCleanDemo(Boolean cleanDemo) {
			this.cleanDemo = cleanDemo;
		}

	}

	public static class DeliveryOptions {

		private Boolean dockerCompose;

		private Boolean dockerfile;

		private Boolean githubCi;

		public Boolean getDockerCompose() {
			return this.dockerCompose;
		}

		public void setDockerCompose(Boolean dockerCompose) {
			this.dockerCompose = dockerCompose;
		}

		public Boolean getDockerfile() {
			return this.dockerfile;
		}

		public void setDockerfile(Boolean dockerfile) {
			this.dockerfile = dockerfile;
		}

		public Boolean getGithubCi() {
			return this.githubCi;
		}

		public void setGithubCi(Boolean githubCi) {
			this.githubCi = githubCi;
		}

	}

}
