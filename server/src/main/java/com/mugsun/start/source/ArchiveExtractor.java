package com.mugsun.start.source;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Locale;

import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream;
import org.apache.commons.compress.compressors.gzip.GzipCompressorInputStream;

/**
 * 安全的 {@code .tar.gz} 解包与 SHA-256 校验工具（防 Tar-Slip / 符号链接逃逸，自动剥离顶层单目录前缀）。
 */
public final class ArchiveExtractor {

	private ArchiveExtractor() {
	}

	public static String sha256Hex(Path file) throws IOException {
		MessageDigest digest;
		try {
			digest = MessageDigest.getInstance("SHA-256");
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
		byte[] buf = new byte[8192];
		try (InputStream in = Files.newInputStream(file)) {
			int n;
			while ((n = in.read(buf)) > 0) {
				digest.update(buf, 0, n);
			}
		}
		return HexFormat.of().formatHex(digest.digest()).toLowerCase(Locale.ROOT);
	}

	public static void verifySha256IfPresent(Path archiveFile, String expectedSha256) throws IOException {
		String expected = (expectedSha256 == null) ? "" : expectedSha256.trim().toLowerCase(Locale.ROOT);
		if (expected.isEmpty()) {
			Path sidecar = Path.of(archiveFile.toString() + ".sha256");
			if (Files.isRegularFile(sidecar)) {
				String content = Files.readString(sidecar).trim();
				if (!content.isEmpty()) {
					expected = content.split("\\s+")[0].toLowerCase(Locale.ROOT);
				}
			}
		}
		if (expected.isEmpty()) {
			return;
		}
		String actual = sha256Hex(archiveFile);
		if (!actual.equals(expected)) {
			throw new IOException("Archive SHA-256 mismatch");
		}
	}

	public static void extractTarGz(Path archiveFile, Path targetDir) throws IOException {
		extractTarGz(archiveFile, targetDir, "");
	}

	/**
	 * 将 {@code .tar.gz} 解包到目标目录，自动剥离统一顶层目录前缀（如 {@code mugsun-boot-1.0.0/}）。
	 */
	public static void extractTarGz(Path archiveFile, Path targetDir, String repo) throws IOException {
		String topPrefix = detectSingleTopLevelPrefix(archiveFile);
		Files.createDirectories(targetDir);
		Path normalizedRoot = targetDir.toAbsolutePath().normalize();

		try (InputStream fis = Files.newInputStream(archiveFile);
				BufferedInputStream bis = new BufferedInputStream(fis);
				GzipCompressorInputStream gis = new GzipCompressorInputStream(bis);
				TarArchiveInputStream tis = new TarArchiveInputStream(gis)) {
			TarArchiveEntry entry;
			while ((entry = tis.getNextEntry()) != null) {
				if (entry.isDirectory() || entry.isSymbolicLink() || entry.isLink()) {
					continue;
				}
				String rel = normalizeTarPath(entry.getName(), topPrefix);
				if (rel == null || SourceFilter.isExcludedPath(repo, rel)) {
					continue;
				}
				Path out = normalizedRoot.resolve(rel).normalize();
				if (!out.startsWith(normalizedRoot) || out.equals(normalizedRoot)) {
					throw new IOException("Tar entry escapes target root: " + entry.getName());
				}
				Path parent = out.getParent();
				if (parent != null) {
					Files.createDirectories(parent);
				}
				try (OutputStream os = Files.newOutputStream(out)) {
					tis.transferTo(os);
				}
				if ((entry.getMode() & 0111) != 0 || SourceFilter.isScriptExecutablePath(rel)) {
					out.toFile().setExecutable(true, false);
				}
			}
		}
	}

	private static String detectSingleTopLevelPrefix(Path archiveFile) throws IOException {
		String candidate = null;
		try (InputStream fis = Files.newInputStream(archiveFile);
				BufferedInputStream bis = new BufferedInputStream(fis);
				GzipCompressorInputStream gis = new GzipCompressorInputStream(bis);
				TarArchiveInputStream tis = new TarArchiveInputStream(gis)) {
			TarArchiveEntry entry;
			while ((entry = tis.getNextEntry()) != null) {
				String clean = stripLeadingDotSlash(entry.getName());
				if (clean.isEmpty()) {
					continue;
				}
				int slash = clean.indexOf('/');
				if (slash <= 0) {
					return null;
				}
				String firstSeg = clean.substring(0, slash);
				if ("..".equals(firstSeg) || ".".equals(firstSeg)) {
					return null;
				}
				String first = firstSeg + "/";
				if (candidate == null) {
					candidate = first;
				}
				else if (!candidate.equals(first)) {
					return null;
				}
			}
		}
		return candidate;
	}

	private static String normalizeTarPath(String rawName, String topPrefix) throws IOException {
		if (rawName == null) {
			return null;
		}
		String p = stripLeadingDotSlash(rawName.replace('\\', '/'));
		if (p.startsWith("/") || p.contains("\0")) {
			throw new IOException("Unsafe tar entry path: " + rawName);
		}
		for (String seg : p.split("/")) {
			if ("..".equals(seg)) {
				throw new IOException("Unsafe tar entry path: " + rawName);
			}
		}
		if (topPrefix != null && p.startsWith(topPrefix)) {
			p = p.substring(topPrefix.length());
		}
		if (p.isEmpty() || p.endsWith("/")) {
			return null;
		}
		for (String seg : p.split("/")) {
			if ("..".equals(seg) || seg.isEmpty()) {
				throw new IOException("Unsafe tar entry path: " + rawName);
			}
		}
		return p;
	}

	private static String stripLeadingDotSlash(String name) {
		String s = name;
		while (s.startsWith("./")) {
			s = s.substring(2);
		}
		return s;
	}

}
