package com.mugsun.start.zip;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.zip.Deflater;

import com.mugsun.start.model.VirtualFile;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.zip.StaticZipEntryCache.CompressedEntry;
import org.apache.commons.compress.archivers.zip.UnixStat;
import org.apache.commons.compress.archivers.zip.Zip64Mode;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipArchiveOutputStream;

/**
 * 确定性流式 ZIP 打包器（{@code docs/api-contract.md} §6）：
 * <ul>
 * <li>所有条目位于 {@code <baseDir>/} 之下、按 POSIX 路径升序写入；</li>
 * <li>统一固定时间戳 {@code 2026-01-01T00:00:00Z}（epoch ms {@code 1767225600000}）；</li>
 * <li>完整保留 POSIX 可执行权限位（{@code 0755} / {@code 0644}），解压即可运行 {@code ./mvnw} 与脚本；</li>
 * <li>静态条目复用 {@link StaticZipEntryCache} 的 Deflate Level 9 / STORED 预压缩字节，通过
 * {@link ZipArchiveOutputStream#addRawArchiveEntry} 零重压直拷贝，并在开写前精确算出 {@code Content-Length}。</li>
 * </ul>
 */
public final class DeterministicZipWriter {

	/** {@code 2026-01-01T00:00:00Z} */
	public static final long FIXED_TIMESTAMP_MS = 1_767_225_600_000L;

	private static final long ZIP32_MAX_UINT = 0xFFFF_FFFFL;

	private static final int ZIP32_MAX_ENTRIES = 0xFFFF;

	private static final long LFH_FIXED_BYTES = 30L;

	private static final long CDFH_FIXED_BYTES = 46L;

	private static final long EOCD_FIXED_BYTES = 22L;

	private DeterministicZipWriter() {
	}

	/**
	 * 在内存中完成动态条目压缩并绑定静态预压缩条目，返回可精确计算 {@code Content-Length} 与多次流式直写的 {@link PreparedZip}。
	 */
	public static PreparedZip prepare(VirtualProject project, StaticZipEntryCache cache) throws IOException {
		String baseDir = sanitizeBaseDir(project.root());
		List<PreparedEntry> preparedEntries = new ArrayList<>(project.files().size());

		long lfhAndDataBytes = 0L;
		long cdBytes = 0L;
		boolean needsZip64 = false;

		Deflater deflater = StaticZipEntryCache.newRawLevel9Deflater();
		try {
			for (VirtualFile file : project.files()) {
				String rel = sanitizeRelativePath(file.path());
				String entryName = baseDir + "/" + rel;
				byte[] nameUtf8 = entryName.getBytes(StandardCharsets.UTF_8);

				CompressedEntry compressed;
				if (file instanceof VirtualFile.SourceRefFile ref && cache != null) {
					compressed = cache.getOrCompress(ref.entry(), deflater);
				}
				else {
					compressed = StaticZipEntryCache.compressBytes(file.path(), file.readBytes(), deflater);
				}

				if (compressed.uncompressedSize() >= ZIP32_MAX_UINT || compressed.compressedSize() >= ZIP32_MAX_UINT) {
					needsZip64 = true;
				}
				lfhAndDataBytes += LFH_FIXED_BYTES + nameUtf8.length + compressed.compressedSize();
				cdBytes += CDFH_FIXED_BYTES + nameUtf8.length;

				int unixMode = UnixStat.FILE_FLAG | (file.executable() ? 0755 : 0644);
				preparedEntries.add(new PreparedEntry(entryName, unixMode, compressed));
			}
		}
		finally {
			deflater.end();
		}

		if (preparedEntries.size() >= ZIP32_MAX_ENTRIES
				|| lfhAndDataBytes >= ZIP32_MAX_UINT
				|| cdBytes >= ZIP32_MAX_UINT) {
			needsZip64 = true;
		}
		long exactLength = needsZip64 ? -1L : (lfhAndDataBytes + cdBytes + EOCD_FIXED_BYTES);
		return new PreparedZip(baseDir, List.copyOf(preparedEntries), exactLength, needsZip64);
	}

	public static PreparedZip prepare(VirtualProject project) throws IOException {
		return prepare(project, null);
	}

	public static void write(VirtualProject project, OutputStream target) throws IOException {
		prepare(project, null).writeTo(target);
	}

	public static void write(VirtualProject project, StaticZipEntryCache cache, OutputStream target)
			throws IOException {
		prepare(project, cache).writeTo(target);
	}

	public record PreparedEntry(String entryName, int unixMode, CompressedEntry compressed) {
	}

	/**
	 * 已完成全部压缩与尺寸核算的不可变 ZIP 计划对象，流式写出阶段零 Deflate CPU 消耗，可安全在构建信号量外写出慢速网络流。
	 */
	public static final class PreparedZip {

		private final String baseDir;

		private final List<PreparedEntry> entries;

		private final long exactContentLength;

		private final boolean needsZip64;

		PreparedZip(String baseDir, List<PreparedEntry> entries, long exactContentLength, boolean needsZip64) {
			this.baseDir = baseDir;
			this.entries = entries;
			this.exactContentLength = exactContentLength;
			this.needsZip64 = needsZip64;
		}

		public String baseDir() {
			return this.baseDir;
		}

		public int fileCount() {
			return this.entries.size();
		}

		/** 精确 ZIP 字节长度（正常 32-bit ZIP 恒为精确正整数；超 4 GiB Zip64 场景返回 {@code -1} 退化 chunked） */
		public long exactContentLength() {
			return this.exactContentLength;
		}

		public List<PreparedEntry> entries() {
			return this.entries;
		}

		public void writeTo(OutputStream target) throws IOException {
			try (ZipArchiveOutputStream zos = new ZipArchiveOutputStream(target)) {
				zos.setEncoding(StandardCharsets.UTF_8.name());
				zos.setCreateUnicodeExtraFields(ZipArchiveOutputStream.UnicodeExtraFieldPolicy.NOT_ENCODEABLE);
				zos.setUseZip64(this.needsZip64 ? Zip64Mode.AsNeeded : Zip64Mode.Never);

				for (PreparedEntry pe : this.entries) {
					CompressedEntry ce = pe.compressed();
					ZipArchiveEntry entry = new ZipArchiveEntry(pe.entryName());
					entry.setMethod(ce.method());
					entry.setSize(ce.uncompressedSize());
					entry.setCompressedSize(ce.compressedSize());
					entry.setCrc(ce.crc32());
					entry.setTime(FIXED_TIMESTAMP_MS);
					entry.setUnixMode(pe.unixMode());
					zos.addRawArchiveEntry(entry, new ByteArrayInputStream(ce.rawData()));
				}
				zos.finish();
			}
		}

		/** 零全量缓冲计算实际输出 ZIP 字节流的 64 位小写 SHA-256（供 {@code ETag} 与 304 校验） */
		public String sha256Hex() throws IOException {
			MessageDigest digest;
			try {
				digest = MessageDigest.getInstance("SHA-256");
			}
			catch (NoSuchAlgorithmException ex) {
				throw new IllegalStateException(ex);
			}
			writeTo(new DigestSinkOutputStream(digest));
			return HexFormat.of().formatHex(digest.digest()).toLowerCase(Locale.ROOT);
		}

	}

	private static final class DigestSinkOutputStream extends OutputStream {

		private final MessageDigest digest;

		DigestSinkOutputStream(MessageDigest digest) {
			this.digest = digest;
		}

		@Override
		public void write(int b) {
			this.digest.update((byte) b);
		}

		@Override
		public void write(byte[] b, int off, int len) {
			this.digest.update(b, off, len);
		}

	}

	private static String sanitizeBaseDir(String baseDir) {
		if (baseDir == null || baseDir.isBlank() || baseDir.contains("..") || baseDir.contains("/")
				|| baseDir.contains("\\") || baseDir.indexOf('\0') >= 0 || baseDir.startsWith(".")) {
			throw new IllegalArgumentException("Unsafe baseDir for ZIP");
		}
		return baseDir;
	}

	private static String sanitizeRelativePath(String path) {
		if (path == null || path.isEmpty() || path.charAt(0) == '/') {
			throw new IllegalArgumentException("Unsafe ZIP entry path: " + path);
		}
		int len = path.length();
		int segStart = 0;
		for (int i = 0; i <= len; i++) {
			char c = (i < len) ? path.charAt(i) : '/';
			if (c == '\\' || c == '\0') {
				throw new IllegalArgumentException("Unsafe ZIP entry path: " + path);
			}
			if (c == '/') {
				int segLen = i - segStart;
				if (segLen == 0
						|| (segLen == 1 && path.charAt(segStart) == '.')
						|| (segLen == 2 && path.charAt(segStart) == '.' && path.charAt(segStart + 1) == '.')) {
					throw new IllegalArgumentException("Unsafe ZIP entry segment: " + path);
				}
				segStart = i + 1;
			}
		}
		return path;
	}

}
