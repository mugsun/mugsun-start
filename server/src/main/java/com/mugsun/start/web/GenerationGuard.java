package com.mugsun.start.web;

import java.time.Duration;
import java.util.Objects;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.stats.CacheStats;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.model.PreviewTreeBuilder.PreviewSnapshot;
import org.springframework.stereotype.Component;

/**
 * 工程生成并发信号量与预览结果权重缓存（{@code docs/api-contract.md} §8.4）：
 * <ul>
 * <li>公平信号量限制 {@code /api/v1/preview}、{@code /api/v1/preview/file} 与 {@code /starter.zip} 的并发生成数，
 * 超时返回 {@code 429 RATE_LIMITED} 与正整数秒 {@code Retry-After}；</li>
 * <li>Caffeine 按节点权重缓存不可变 {@link PreviewSnapshot}，命中时零并发占用。</li>
 * </ul>
 */
@Component
public class GenerationGuard {

	private final Cache<String, PreviewSnapshot> previewCache;

	private final Semaphore permits;

	private final int maxConcurrent;

	private final Duration acquireTimeout;

	private final long retryAfterSeconds;

	public GenerationGuard(MugsunStartProperties properties) {
		MugsunStartProperties.Preview cfg = properties.getPreview();
		long maxWeight = cfg.getCache().getMaxWeight();
		Duration ttl = cfg.getCache().getTtl();
		int maxConc = cfg.getMaxConcurrent();
		Duration timeout = cfg.getAcquireTimeout();
		long retryAfter = cfg.getRetryAfterSeconds();

		if (maxWeight < 0 || maxConc < 1 || ttl.isNegative() || timeout.isNegative() || retryAfter < 1) {
			throw new IllegalArgumentException("Invalid mugsun.start.preview configuration");
		}
		this.previewCache = Caffeine.newBuilder()
			.maximumWeight(maxWeight)
			.weigher((String key, PreviewSnapshot value) -> weight(value))
			.expireAfterWrite(ttl)
			.recordStats()
			.build();
		this.permits = new Semaphore(maxConc, true);
		this.maxConcurrent = maxConc;
		this.acquireTimeout = timeout;
		this.retryAfterSeconds = retryAfter;
	}

	@FunctionalInterface
	public interface Work<T, E extends Exception> {

		T run() throws E;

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

	public <T, E extends Exception> T withPermit(Work<T, E> work) throws E {
		boolean acquired;
		try {
			acquired = this.permits.tryAcquire(this.acquireTimeout.toMillis(), TimeUnit.MILLISECONDS);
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
			this.permits.release();
		}
	}

	static int weight(PreviewSnapshot snapshot) {
		long nodes = (long) snapshot.fileCount() + snapshot.dirCount();
		return (int) Math.max(1L, Math.min(Integer.MAX_VALUE, nodes));
	}

	public int availablePermits() {
		return this.permits.availablePermits();
	}

	public int maxConcurrent() {
		return this.maxConcurrent;
	}

	public CacheStats stats() {
		return this.previewCache.stats();
	}

	public void invalidateAll() {
		this.previewCache.invalidateAll();
	}

	/** 供并发测试占满信号量 */
	Semaphore permits() {
		return this.permits;
	}

}
