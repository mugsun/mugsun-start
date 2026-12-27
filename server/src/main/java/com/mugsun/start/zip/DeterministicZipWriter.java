package com.mugsun.start.zip;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.Deflater;

import com.mugsun.start.model.VirtualFile;
import com.mugsun.start.model.VirtualProject;
import org.apache.commons.compress.archivers.zip.UnixStat;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipArchiveOutputStream;

/**
 * 确定性流式 ZIP 打包器（{@code docs/api-contract.md} §6）：
 * <ul>
 * <li>所有条目位于 {@code <baseDir>/} 之下、按 POSIX 路径升序写入；</li>
 * <li>统一固定时间戳 {@code 2026-01-01T00:00:00Z}（epoch ms {@code 1767225600000}）；</li>
 * <li>完整保留 POSIX 可执行权限位（{@code 0755} / {@code 0644}），解压即可运行 {@code ./mvnw} 与脚本。</li>
 * </ul>
 */
public final class DeterministicZipWriter {

	/** {@code 2026-01-01T00:00:00Z} */
	public static final long FIXED_TIMESTAMP_MS = 1_767_225_600_000L;

	private DeterministicZipWriter() {
	}

	public static void write(VirtualProject project, OutputStream target) throws IOException {
		String baseDir = sanitizeBaseDir(project.root());
		try (ZipArchiveOutputStream zos = new ZipArchiveOutputStream(target)) {
			zos.setEncoding(StandardCharsets.UTF_8.name());
			zos.setLevel(Deflater.DEFAULT_COMPRESSION);
			zos.setCreateUnicodeExtraFields(ZipArchiveOutputStream.UnicodeExtraFieldPolicy.NOT_ENCODEABLE);

			byte[] buffer = new byte[16_384];
			for (VirtualFile file : project.files()) {
				String rel = sanitizeRelativePath(file.path());
				String entryName = baseDir + "/" + rel;
				ZipArchiveEntry entry = new ZipArchiveEntry(entryName);
				entry.setTime(FIXED_TIMESTAMP_MS);
				entry.setUnixMode(UnixStat.FILE_FLAG | (file.executable() ? 0755 : 0644));
				zos.putArchiveEntry(entry);
				try (InputStream in = file.openStream()) {
					int read;
					while ((read = in.read(buffer)) != -1) {
						zos.write(buffer, 0, read);
					}
				}
				zos.closeArchiveEntry();
			}
			zos.finish();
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
		if (path == null || path.isBlank() || path.startsWith("/") || path.contains("\\") || path.indexOf('\0') >= 0) {
			throw new IllegalArgumentException("Unsafe ZIP entry path: " + path);
		}
		for (String seg : path.split("/")) {
			if (seg.isEmpty() || ".".equals(seg) || "..".equals(seg)) {
				throw new IllegalArgumentException("Unsafe ZIP entry segment: " + path);
			}
		}
		return path;
	}

}
