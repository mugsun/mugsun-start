package com.mugsun.start.zip;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.generator.BootPlatformSlicer;
import com.mugsun.start.generator.ExportBaseline;
import com.mugsun.start.generator.PcFrontendSlicer;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceEntry;
import com.mugsun.start.zip.DeterministicZipWriter.PreparedEntry;
import com.mugsun.start.zip.DeterministicZipWriter.PreparedZip;
import com.mugsun.start.zip.StaticZipEntryCache.CompressedEntry;
import org.springframework.stereotype.Service;

/**
 * 静态基础分片（{@code boot} / {@code pc} / {@code app}）的条目过滤、摘要缓存与零重压流式构建服务：
 * <ul>
 * <li>仅排除 {@code SourceFilter} 敏感文件与第一档通用死文件（任何模块组合都不会用到的研发垃圾），
 * 完整保留所有可选模块（{@code gis}/{@code track}/{@code ai}）、测试与方言文件；</li>
 * <li>不可变归档模式下永久缓存每个仓库分片的轻量元数据 {@code {exactSizeBytes, sha256, entryPaths}}，
 * 绝不常驻整包 ZIP 字节数组，写出时直接从 {@link StaticZipEntryCache} 零重压直拷贝；</li>
 * <li>{@code local-dir} 开发模式不跨请求缓存，保证本地文件改动实时生效，且单次 overlay 内复算零重复压缩。</li>
 * </ul>
 */
@Service
public class StaticBundleService {

	private static final Set<String> SUPPORTED_REPOS = Set.of("boot", "pc", "app");

	private static final Pattern HEX_12 = Pattern.compile("^[0-9a-f]{12}$");

	private final StaticZipEntryCache staticZipEntryCache;

	private final Cache<String, BundleMeta> metaCache = Caffeine.newBuilder()
		.maximumSize(16)
		.build();

	private final CatalogRepository catalogRepository;

	public StaticBundleService(StaticZipEntryCache staticZipEntryCache, CatalogRepository catalogRepository) {
		this.staticZipEntryCache = staticZipEntryCache;
		this.catalogRepository = catalogRepository;
	}

	public static boolean isSupportedRepo(String repo) {
		return repo != null && SUPPORTED_REPOS.contains(repo);
	}

	public static boolean isValidRevFormat(String rev) {
		return rev != null && HEX_12.matcher(rev).matches();
	}

	public static boolean isBundleDeadFile(String repo, String rel) {
		if ("boot".equals(repo)) {
			return BootPlatformSlicer.isBundleDeadFile(rel);
		}
		if ("pc".equals(repo)) {
			return PcFrontendSlicer.isBundleDeadFile(rel);
		}
		return false;
	}

	/**
	 * 返回该仓库应打入静态基础分片的全部不可变条目（已按 POSIX 路径升序排列）。
	 */
	public List<SourceEntry> filterBundleEntries(SourceArchive archive) {
		String repo = archive.repo();
		List<SourceEntry> entries = archive.listEntries().stream()
			.filter((e) -> !isBundleDeadFile(repo, e.path()))
			.toList();
		return archive.immutable() ? ExportBaseline.render(archive, entries, this.catalogRepository.get()) : entries;
	}

	/**
	 * 若不可变分片元数据已命中内存缓存则直接返回（供 {@code If-None-Match} 零阻塞快速返回 304）。
	 */
	public BundleMeta getCachedMeta(SourceArchive archive) {
		if (archive == null || !archive.immutable()) {
			return null;
		}
		return this.metaCache.getIfPresent(cacheKey(archive));
	}

	/**
	 * 获取或计算仓库静态分片的轻量元数据（{@code exactSizeBytes}、{@code sha256} 与分片条目路径集合）。
	 */
	public BundleMeta getOrComputeMeta(SourceArchive archive) throws IOException {
		if (!archive.immutable()) {
			return computeEphemeralSnapshot(archive).meta();
		}
		String key = cacheKey(archive);
		BundleMeta cached = this.metaCache.getIfPresent(key);
		if (cached != null) {
			return cached;
		}
		try {
			return this.metaCache.get(key, (k) -> {
				try {
					return computeImmutableMeta(archive);
				}
				catch (IOException ex) {
					throw new UncheckedIOException(ex);
				}
			});
		}
		catch (UncheckedIOException ex) {
			throw ex.getCause();
		}
	}

	/**
	 * 供 {@code POST /api/v1/generate/overlay} 使用：
	 * 不可变模式 O(1) 命中缓存元数据；{@code local-dir} 模式单次计算并附带请求级预压缩映射避免重复压缩。
	 */
	public OverlayBundleSnapshot inspectForOverlay(SourceArchive archive) throws IOException {
		if (archive.immutable()) {
			return new OverlayBundleSnapshot(getOrComputeMeta(archive), null);
		}
		return computeEphemeralSnapshot(archive);
	}

	/**
	 * 供 {@code GET /api/v1/bundles/{repo}/{rev}.zip} 使用：
	 * 构建零重压流式 {@link PreparedZip}，不可变模式直接从 {@link StaticZipEntryCache} 零 CPU 直拷贝。
	 */
	public BundleStream openStream(SourceArchive archive) throws IOException {
		if (archive.immutable()) {
			BundleMeta meta = getOrComputeMeta(archive);
			PreparedZip zip = DeterministicZipWriter.preparePreSortedRawEntries(meta.entries(),
					this.staticZipEntryCache);
			return new BundleStream(meta, zip);
		}
		List<SourceEntry> entries = filterBundleEntries(archive);
		PreparedZip zip = DeterministicZipWriter.prepareRawEntries(entries, null);
		long exactSize = zip.measureLength();
		String sha256 = zip.sha256Hex();
		Set<String> entryPaths = entries.stream()
			.map(SourceEntry::path)
			.collect(Collectors.toUnmodifiableSet());
		return new BundleStream(new BundleMeta(archive.repo(), exactSize, sha256, entryPaths, entries), zip);
	}

	/**
	 * 启动预热：仅预压缩会被静态分片保留的条目并提前计算 {@code {exactSizeBytes, sha256}}。
	 */
	public int warmBundle(SourceArchive archive) throws IOException {
		if (archive == null || !archive.isReady() || !archive.immutable()) {
			return 0;
		}
		// 元数据计算已预压缩所有分片条目，复用同一份裁剪结果。
		return getOrComputeMeta(archive).entries().size();
	}

	public void invalidateAll() {
		this.metaCache.invalidateAll();
	}

	private BundleMeta computeImmutableMeta(SourceArchive archive) throws IOException {
		List<SourceEntry> entries = filterBundleEntries(archive);
		PreparedZip zip = DeterministicZipWriter.prepareRawEntries(entries, this.staticZipEntryCache);
		long exactSize = zip.measureLength();
		String sha256 = zip.sha256Hex();
		Set<String> entryPaths = entries.stream()
			.map(SourceEntry::path)
			.collect(Collectors.toUnmodifiableSet());
		return new BundleMeta(archive.repo(), exactSize, sha256, entryPaths, entries);
	}

	private OverlayBundleSnapshot computeEphemeralSnapshot(SourceArchive archive) throws IOException {
		List<SourceEntry> entries = filterBundleEntries(archive);
		PreparedZip zip = DeterministicZipWriter.prepareRawEntries(entries, null);
		long exactSize = zip.measureLength();
		String sha256 = zip.sha256Hex();
		Map<String, CompressedEntry> byPath = new LinkedHashMap<>(zip.entries().size() * 2);
		for (PreparedEntry pe : zip.entries()) {
			byPath.put(pe.entryName(), pe.compressed());
		}
		BundleMeta meta = new BundleMeta(archive.repo(), exactSize, sha256, Set.copyOf(byPath.keySet()), entries);
		return new OverlayBundleSnapshot(meta, byPath);
	}

	private static String cacheKey(SourceArchive archive) {
		return archive.repo() + ":" + archive.contentDigest();
	}

	public record BundleMeta(String repo, long exactSizeBytes, String sha256, Set<String> entryPaths,
			List<SourceEntry> entries) {
	}

	public record BundleStream(BundleMeta meta, PreparedZip zip) {
	}

	public record OverlayBundleSnapshot(BundleMeta meta, Map<String, CompressedEntry> ephemeralCompressed) {
	}

}
