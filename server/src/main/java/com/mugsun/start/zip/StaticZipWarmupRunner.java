package com.mugsun.start.zip;

import java.util.List;

import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceArchiveProvider;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.ApplicationListener;
import org.springframework.stereotype.Component;

/**
 * 在不可变归档模式（{@code archive-dir} / {@code remote-url}）下启动就绪后异步预热条目清单与 Level 9 预压缩缓存，
 * 让容器启动后的首个下载请求即达热命中延迟（{@code <15 ms}）。
 */
@Component
public class StaticZipWarmupRunner implements ApplicationListener<ApplicationReadyEvent> {

	private static final Logger log = LoggerFactory.getLogger(StaticZipWarmupRunner.class);

	private static final List<String> REPOS = List.of("boot", "pc", "app");

	private final SourceArchiveProvider sourceArchiveProvider;

	private final StaticBundleService staticBundleService;

	public StaticZipWarmupRunner(SourceArchiveProvider sourceArchiveProvider,
			StaticBundleService staticBundleService) {
		this.sourceArchiveProvider = sourceArchiveProvider;
		this.staticBundleService = staticBundleService;
	}

	@Override
	public void onApplicationEvent(ApplicationReadyEvent event) {
		if (!this.sourceArchiveProvider.isImmutableMode()) {
			return;
		}
		Thread.ofVirtual().name("zip-precompress-warmup").start(this::warmAll);
	}

	private void warmAll() {
		long start = System.nanoTime();
		int total = 0;
		for (String repo : REPOS) {
			try {
				SourceArchive archive = this.sourceArchiveProvider.getArchive(repo);
				if (archive.isReady() && archive.immutable()) {
					total += this.staticBundleService.warmBundle(archive);
				}
			}
			catch (Exception ex) {
				log.warn("静态条目预压缩预热跳过 repo={}: {}", repo, ex.getMessage());
			}
		}
		long ms = Math.round((System.nanoTime() - start) / 1_000_000.0);
		if (total > 0) {
			log.info("静态条目 Level 9 预压缩与分片摘要预热完成：entries={} duration={}ms", total, ms);
		}
	}

}
