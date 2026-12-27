package com.mugsun.start.zip;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;
import java.util.zip.CRC32;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceEntry;
import org.springframework.stereotype.Component;

/**
 * 不可变归档静态条目预压缩缓存：
 * <ul>
 * <li>按不可变归档分桶 + POSIX 路径懒加载/预热缓存 Deflate Level 9 原始压缩流（无 zlib 头尾）与 CRC32；</li>
 * <li>对已压缩二进制后缀（{@code .jpg/.jpeg/.png/.webp/.woff2/.woff/.gif/.ico/.gz/.zip}）与 0 字节文件直接
 * {@link ZipEntry#STORED}，零无效 CPU 消耗；</li>
 * <li>所有条目仅存压缩态原始字节（三仓全量约 7 MB），完全兼容 512 MB 容器，且与输出 {@code baseDir}/子目录前缀解耦，
 * 任意组合均可 100% 复用。</li>
 * </ul>
 */
@Component
public class StaticZipEntryCache {

	private static final Set<String> PRECOMPRESSED_EXTENSIONS = Set.of(
			".jpg", ".jpeg", ".png", ".webp", ".woff2", ".woff", ".gif", ".ico", ".gz", ".zip");

	private static final byte[] EMPTY_BYTES = new byte[0];

	private final Cache<String, ConcurrentHashMap<String, CompressedEntry>> archiveBuckets = Caffeine.newBuilder()
		.maximumSize(16)
		.build();

	private final AtomicLong hits = new AtomicLong();

	private final AtomicLong misses = new AtomicLong();

	public record CompressedEntry(
			int method,
			long crc32,
			long uncompressedSize,
			long compressedSize,
			byte[] rawData) {
	}

	/**
	 * 获取或压缩单个上游静态条目：
	 * 不可变归档条目走内存缓存零重压直返；{@code local-dir} 开发条目现场压缩保持字节一致性。
	 */
	public CompressedEntry getOrCompress(SourceEntry entry, Deflater reusableDeflater) throws IOException {
		return getOrCompress(entry, reusableDeflater != null ? () -> reusableDeflater : null);
	}

	/**
	 * 惰性 {@link Deflater} 重载：缓存 100% 命中时完全不分配本地 zlib {@code Deflater} 资源。
	 */
	public CompressedEntry getOrCompress(SourceEntry entry, Supplier<Deflater> deflaterSupplier) throws IOException {
		String archiveId = entry.immutableArchiveId();
		if (archiveId == null || archiveId.isEmpty()) {
			Deflater deflater = (deflaterSupplier != null) ? deflaterSupplier.get() : null;
			return compressBytes(entry.path(), entry.readAllBytes(), deflater);
		}
		ConcurrentHashMap<String, CompressedEntry> bucket = this.archiveBuckets.get(archiveId,
				(k) -> new ConcurrentHashMap<>());
		CompressedEntry cached = bucket.get(entry.path());
		if (cached != null) {
			this.hits.incrementAndGet();
			return cached;
		}
		this.misses.incrementAndGet();
		try {
			return bucket.computeIfAbsent(entry.path(), (p) -> {
				try {
					Deflater deflater = (deflaterSupplier != null) ? deflaterSupplier.get() : null;
					return compressBytes(entry.path(), entry.readAllBytes(), deflater);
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
	 * 预热不可变归档全部静态条目（单个可复用 {@link Deflater} 并在 {@code finally} 中释放本地内存）。
	 */
	public int warmArchive(SourceArchive archive) throws IOException {
		if (archive == null || !archive.isReady() || !archive.immutable()) {
			return 0;
		}
		return warmEntries(archive.listEntries());
	}

	/**
	 * 预热指定不可变条目集合（单个惰性复用 {@link Deflater} 并在 {@code finally} 中释放本地内存）。
	 */
	public int warmEntries(List<SourceEntry> entries) throws IOException {
		if (entries == null || entries.isEmpty()) {
			return 0;
		}
		int count = 0;
		Deflater[] holder = new Deflater[1];
		Supplier<Deflater> supplier = () -> {
			if (holder[0] == null) {
				holder[0] = newRawLevel9Deflater();
			}
			return holder[0];
		};
		try {
			for (SourceEntry entry : entries) {
				getOrCompress(entry, supplier);
				count++;
			}
		}
		finally {
			if (holder[0] != null) {
				holder[0].end();
			}
		}
		return count;
	}

	/**
	 * 使用与静态缓存完全一致的规则压缩单份内存字节（用于每次请求 ~10–20 个动态改写文件）。
	 */
	public static CompressedEntry compressBytes(String path, byte[] plain, Deflater reusableDeflater) {
		byte[] input = (plain == null) ? EMPTY_BYTES : plain;
		CRC32 crc = new CRC32();
		crc.update(input, 0, input.length);
		long crcVal = crc.getValue();

		if (input.length == 0 || isPrecompressedExtension(path)) {
			return new CompressedEntry(ZipEntry.STORED, crcVal, input.length, input.length, input);
		}

		Deflater deflater = (reusableDeflater != null) ? reusableDeflater : newRawLevel9Deflater();
		try {
			deflater.reset();
			deflater.setLevel(Deflater.BEST_COMPRESSION);
			deflater.setInput(input);
			deflater.finish();

			ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(64, input.length / 2));
			byte[] buf = new byte[8192];
			while (!deflater.finished()) {
				int n = deflater.deflate(buf);
				if (n > 0) {
					out.write(buf, 0, n);
				}
				else if (deflater.needsInput()) {
					break;
				}
			}
			byte[] compressed = out.toByteArray();
			return new CompressedEntry(ZipEntry.DEFLATED, crcVal, input.length, compressed.length, compressed);
		}
		finally {
			if (reusableDeflater == null) {
				deflater.end();
			}
		}
	}

	public static Deflater newRawLevel9Deflater() {
		return new Deflater(Deflater.BEST_COMPRESSION, true);
	}

	public static boolean isPrecompressedExtension(String path) {
		if (path == null) {
			return false;
		}
		String lower = path.toLowerCase(Locale.ROOT);
		int dot = lower.lastIndexOf('.');
		int slash = lower.lastIndexOf('/');
		if (dot <= slash || dot < 0) {
			return false;
		}
		return PRECOMPRESSED_EXTENSIONS.contains(lower.substring(dot));
	}

	public long hitCount() {
		return this.hits.get();
	}

	public long missCount() {
		return this.misses.get();
	}

	public void invalidateAll() {
		this.archiveBuckets.invalidateAll();
		this.hits.set(0);
		this.misses.set(0);
	}

}
