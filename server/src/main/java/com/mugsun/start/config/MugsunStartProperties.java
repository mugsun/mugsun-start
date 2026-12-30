package com.mugsun.start.config;

import java.time.Duration;
import java.util.Arrays;
import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * {@code mugsun.start.*} 服务端配置属性。
 */
@ConfigurationProperties(prefix = "mugsun.start")
public class MugsunStartProperties {

	private String catalogPath = "";

	private String publicBaseUrl = "https://start.mugsun.com";

	private String staticDir = "";

	private final Cors cors = new Cors();

	private final Sources sources = new Sources();

	private final Preview preview = new Preview();

	public String getCatalogPath() {
		return this.catalogPath;
	}

	public void setCatalogPath(String catalogPath) {
		this.catalogPath = catalogPath == null ? "" : catalogPath.trim();
	}

	public String getPublicBaseUrl() {
		return this.publicBaseUrl;
	}

	public void setPublicBaseUrl(String publicBaseUrl) {
		this.publicBaseUrl = (publicBaseUrl == null || publicBaseUrl.isBlank())
				? "https://start.mugsun.com" : publicBaseUrl.trim().replaceAll("/+$", "");
	}

	public String getStaticDir() {
		return this.staticDir;
	}

	public void setStaticDir(String staticDir) {
		this.staticDir = staticDir == null ? "" : staticDir.trim();
	}

	public Cors getCors() {
		return this.cors;
	}

	public Sources getSources() {
		return this.sources;
	}

	public Preview getPreview() {
		return this.preview;
	}

	public static class Cors {

		private String allowedOrigins = "http://localhost:3093";

		public String getAllowedOrigins() {
			return this.allowedOrigins;
		}

		public void setAllowedOrigins(String allowedOrigins) {
			this.allowedOrigins = allowedOrigins == null ? "" : allowedOrigins;
		}

		public List<String> allowedOriginList() {
			if (this.allowedOrigins == null || this.allowedOrigins.isBlank()) {
				return List.of();
			}
			return Arrays.stream(this.allowedOrigins.split(","))
				.map(String::trim)
				.filter((s) -> !s.isEmpty())
				.distinct()
				.toList();
		}

	}

	public static class Sources {

		/** {@code local-dir} | {@code archive-dir} | {@code remote-url} */
		private String mode = "local-dir";

		private String archiveDir = "";

		private String cacheDir = "";

		private Duration connectTimeout = Duration.ofSeconds(10);

		private Duration readTimeout = Duration.ofSeconds(60);

		private final RepoSource boot = new RepoSource();

		private final RepoSource pc = new RepoSource();

		private final RepoSource app = new RepoSource();

		public String getMode() {
			return this.mode;
		}

		public void setMode(String mode) {
			this.mode = (mode == null || mode.isBlank()) ? "local-dir" : mode.trim();
		}

		public String getArchiveDir() {
			return this.archiveDir;
		}

		public void setArchiveDir(String archiveDir) {
			this.archiveDir = archiveDir == null ? "" : archiveDir.trim();
		}

		public String getCacheDir() {
			return this.cacheDir;
		}

		public void setCacheDir(String cacheDir) {
			this.cacheDir = cacheDir == null ? "" : cacheDir.trim();
		}

		public Duration getConnectTimeout() {
			return this.connectTimeout;
		}

		public void setConnectTimeout(Duration connectTimeout) {
			this.connectTimeout = connectTimeout == null ? Duration.ofSeconds(10) : connectTimeout;
		}

		public Duration getReadTimeout() {
			return this.readTimeout;
		}

		public void setReadTimeout(Duration readTimeout) {
			this.readTimeout = readTimeout == null ? Duration.ofSeconds(60) : readTimeout;
		}

		public RepoSource getBoot() {
			return this.boot;
		}

		public RepoSource getPc() {
			return this.pc;
		}

		public RepoSource getApp() {
			return this.app;
		}

		public RepoSource repo(String name) {
			return switch (name) {
				case "boot" -> this.boot;
				case "pc" -> this.pc;
				case "app" -> this.app;
				default -> throw new IllegalArgumentException("Unknown repo: " + name);
			};
		}

	}

	public static class RepoSource {

		private String localDir = "";

		private String url = "";

		private String sha256 = "";

		/** 独立部署配置，按仓固定 version:commit:sha256，不能从归档同目录加载。 */
		private String trustedRelease = "";

		public String getTrustedRelease() {
			return this.trustedRelease;
		}

		public void setTrustedRelease(String trustedRelease) {
			this.trustedRelease = trustedRelease == null ? "" : trustedRelease.trim();
		}

		public String getLocalDir() {
			return this.localDir;
		}

		public void setLocalDir(String localDir) {
			this.localDir = localDir == null ? "" : localDir.trim();
		}

		public String getUrl() {
			return this.url;
		}

		public void setUrl(String url) {
			this.url = url == null ? "" : url.trim();
		}

		public String getSha256() {
			return this.sha256;
		}

		public void setSha256(String sha256) {
			this.sha256 = sha256 == null ? "" : sha256.trim().toLowerCase(java.util.Locale.ROOT);
		}

	}

	public static class Preview {

		private int maxNodes = 5000;

		private int maxFileBytes = 262_144;

		private int maxConcurrent = 4;

		private int maxConcurrentDownloads = 64;

		private Duration acquireTimeout = Duration.ofSeconds(2);

		private long retryAfterSeconds = 5;

		private final Cache cache = new Cache();

		public int getMaxNodes() {
			return this.maxNodes;
		}

		public void setMaxNodes(int maxNodes) {
			this.maxNodes = maxNodes;
		}

		public int getMaxFileBytes() {
			return this.maxFileBytes;
		}

		public void setMaxFileBytes(int maxFileBytes) {
			this.maxFileBytes = maxFileBytes;
		}

		public int getMaxConcurrent() {
			return this.maxConcurrent;
		}

		public void setMaxConcurrent(int maxConcurrent) {
			this.maxConcurrent = maxConcurrent;
		}

		public int getMaxConcurrentDownloads() {
			return this.maxConcurrentDownloads;
		}

		public void setMaxConcurrentDownloads(int maxConcurrentDownloads) {
			this.maxConcurrentDownloads = maxConcurrentDownloads;
		}

		public Duration getAcquireTimeout() {
			return this.acquireTimeout;
		}

		public void setAcquireTimeout(Duration acquireTimeout) {
			this.acquireTimeout = acquireTimeout == null ? Duration.ofSeconds(2) : acquireTimeout;
		}

		public long getRetryAfterSeconds() {
			return this.retryAfterSeconds;
		}

		public void setRetryAfterSeconds(long retryAfterSeconds) {
			this.retryAfterSeconds = retryAfterSeconds;
		}

		public Cache getCache() {
			return this.cache;
		}

	}

	public static class Cache {

		private long maxWeight = 200_000L;

		private long fileMaxWeight = 32L * 1024L * 1024L;

		private Duration ttl = Duration.ofMinutes(10);

		public long getMaxWeight() {
			return this.maxWeight;
		}

		public void setMaxWeight(long maxWeight) {
			this.maxWeight = maxWeight;
		}

		public long getFileMaxWeight() {
			return this.fileMaxWeight;
		}

		public void setFileMaxWeight(long fileMaxWeight) {
			this.fileMaxWeight = fileMaxWeight;
		}

		public Duration getTtl() {
			return this.ttl;
		}

		public void setTtl(Duration ttl) {
			this.ttl = ttl == null ? Duration.ofMinutes(10) : ttl;
		}

	}

}
