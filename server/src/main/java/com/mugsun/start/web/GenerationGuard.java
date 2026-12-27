package com.mugsun.start.web;

import java.io.IOException;
import java.time.Duration;
import java.util.Objects;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.stats.CacheStats;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.model.FilePreviewReader.FilePreview;
import com.mugsun.start.model.PreviewTreeBuilder.PreviewSnapshot;
import org.springframework.stereotype.Component;

/**
 * 工程生成并发信号量与预览结果权重缓存（{@code docs/api-contract.md} §8.4）：
 * <ul>
 * <li>公平信号量限制 {@code /api/v1/preview}、{@code /api/v1/preview/file} 与 {@code /starter.zip} 的并发生成数，
 * 超时返回 {@code 429 RATE_LIMITED} 与正整数秒 {@code Retry-After}；</li>
 * <li>Caffeine 按节点权重缓存不可变 {@link PreviewSnapshot}，并按字节权重缓存单文件 {@link FilePreview}，
 * 命中时零并发占用。</li>
 * </ul>
 */
@Component
public class GenerationGuard {

	private final Cache<String, PreviewSnapshot> previewCache;

	private final Cache<FileCacheKey, FilePreview> previewFileCache;

	private final Semaphore permits;

	private final int maxConcurrent;

	private final Semaphore downloadPermits;

	private final int maxConcurrentDownloads;

	private final Duration acquireTimeout;

	private final long retryAfterSeconds;

	public GenerationGuard(MugsunStartProperties properties) {
		MugsunStartProperties.Preview cfg = properties.getPreview();
		long maxWeight = cfg.getCache().getMaxWeight();
		long fileMaxWeight = cfg.getCache().getFileMaxWeight();
		Duration ttl = cfg.getCache().getTtl();
		int maxConc = cfg.getMaxConcurrent();
		int maxDownloads = cfg.getMaxConcurrentDownloads();
		Duration timeout = cfg.getAcquireTimeout();
		long retryAfter = cfg.getRetryAfterSeconds();

		if (maxWeight < 0 || fileMaxWeight < 0 || maxConc < 1 || maxDownloads < 1 || ttl.isNegative()
				|| timeout.isNegative() || retryAfter < 1) {
			throw new IllegalArgumentException("Invalid mugsun.start.preview configuration");
		}
		this.previewCache = Caffeine.newBuilder()
			.maximumWeight(maxWeight)
			.weigher((String key, PreviewSnapshot value) -> weight(value))
			.expireAfterWrite(ttl)
			.recordStats()
			.build();
		this.previewFileCache = Caffeine.newBuilder()
			.maximumWeight(fileMaxWeight)
			.weigher(GenerationGuard::fileWeight)
			.expireAfterWrite(ttl)
			.recordStats()
			.build();
		this.permits = new Semaphore(maxConc, true);
		this.maxConcurrent = maxConc;
		this.downloadPermits = new Semaphore(maxDownloads, true);
		this.maxConcurrentDownloads = maxDownloads;
		this.acquireTimeout = timeout;
		this.retryAfterSeconds = retryAfter;
	}

	@FunctionalInterface
	public interface Work<T, E extends Exception> {

		T run() throws E;

	}

	private record FileCacheKey(String requestCacheKey, String path) {

		private FileCacheKey {
			Objects.requireNonNull(requestCacheKey, "requestCacheKey");
			Objects.requireNonNull(path, "path");
		}

	}

	public PreviewSnapshot getPreview(String cacheKey, Supplier<PreviewSnapshot> generator) {
		PreviewSnapshot cached = this.previewCache.getIfPresent(cacheKey);
		if (cached != null) {
			return cached;
		}
		return withPermit(() -> {
			PreviewSnapshot again = this.previewCache.getIfPresent(cacheKey);
			if (again != null) {
				return again;
			}
			PreviewSnapshot created = Objects.requireNonNull(generator.get(), "preview snapshot");
			this.previewCache.put(cacheKey, created);
			return created;
		});
	}

	/**
	 * 获取单文件预览内容：先在无锁/无信号量占用状态下检索 {@code previewFileCache}，
	 * 未命中时再申请构建并发信号量并执行双重检查加载与写入。
	 */
	public FilePreview getPreviewFile(String requestCacheKey, String safePath, Work<FilePreview, IOException> loader)
			throws IOException {
		FileCacheKey key = new FileCacheKey(requestCacheKey, safePath);
		FilePreview cached = this.previewFileCache.getIfPresent(key);
		if (cached != null) {
			return cached;
		}
		return withPermit(() -> {
			FilePreview again = this.previewFileCache.getIfPresent(key);
			if (again != null) {
				return again;
			}
			FilePreview loaded = Objects.requireNonNull(loader.run(), "file preview");
			this.previewFileCache.put(key, loaded);
			return loaded;
		});
	}

	/** 供 {@code /api/v1/preview} 同轮预热关键文件写入 {@code previewFileCache} */
	public void putPreviewFile(String requestCacheKey, String safePath, FilePreview preview) {
		Objects.requireNonNull(preview, "file preview");
		this.previewFileCache.put(new FileCacheKey(requestCacheKey, safePath), preview);
	}

	public <T, E extends Exception> T withPermit(Work<T, E> work) throws E {
		return acquireAndRun(this.permits, work);
	}

	/**
	 * 独立下载流并发保护（默认 64 并发），与短耗时内存建树信号量（默认 4 并发）彻底解耦，
	 * 防止慢速公网客户端拉长下载流阻塞全站 {@code /api/v1/preview} 与其他构建请求。
	 */
	public <T, E extends Exception> T withDownloadPermit(Work<T, E> work) throws E {
		return acquireAndRun(this.downloadPermits, work);
	}

	private <T, E extends Exception> T acquireAndRun(Semaphore semaphore, Work<T, E> work) throws E {
		boolean acquired;
		try {
			acquired = semaphore.tryAcquire(this.acquireTimeout.toMillis(), TimeUnit.MILLISECONDS);
		}
		catch (InterruptedException ex) {
			Thread.currentThread().interrupt();
			throw MugsunRequestException.rateLimited(this.retryAfterSeconds);
		}
		if (!acquired) {
			throw MugsunRequestException.rateLimited(this.retryAfterSeconds);
		}
		try {
			return work.run();
		}
		finally {
			semaphore.release();
		}
	}

	static int weight(PreviewSnapshot snapshot) {
		long nodes = (long) snapshot.fileCount() + snapshot.dirCount();
		return (int) Math.max(1L, Math.min(Integer.MAX_VALUE, nodes));
	}

	static int fileWeight(FileCacheKey key, FilePreview preview) {
		long estimatedBytes = ((long) key.requestCacheKey().length() + key.path().length()
				+ preview.content().length()) * 2L + 512L;
		return (int) Math.max(1L, Math.min(Integer.MAX_VALUE, estimatedBytes));
	}

	public int availablePermits() {
		return this.permits.availablePermits();
	}

	public int maxConcurrent() {
		return this.maxConcurrent;
	}

	public int availableDownloadPermits() {
		return this.downloadPermits.availablePermits();
	}

	public int maxConcurrentDownloads() {
		return this.maxConcurrentDownloads;
	}

	public CacheStats stats() {
		return this.previewCache.stats();
	}

	public CacheStats fileStats() {
		return this.previewFileCache.stats();
	}

	public void invalidateAll() {
		this.previewCache.invalidateAll();
		this.previewFileCache.invalidateAll();
	}

	/** 供单测确定性触发权重淘汰后校验容量上限 */
	void cleanUpCaches() {
		this.previewCache.cleanUp();
		this.previewFileCache.cleanUp();
	}

	long estimatedFileCacheSize() {
		return this.previewFileCache.estimatedSize();
	}

	/** 供并发测试占满构建信号量 */
	Semaphore permits() {
		return this.permits;
	}

	/** 供并发测试占满下载流信号量 */
	Semaphore downloadPermits() {
		return this.downloadPermits;
	}

}
