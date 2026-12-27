package com.mugsun.start.model;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import com.mugsun.start.web.ErrorCode;
import com.mugsun.start.web.FieldProblem;
import com.mugsun.start.web.MugsunRequestException;

/**
 * 单文件安全预览读取器（{@code docs/api-contract.md} §5）：
 * 路径穿越防护、二进制文件拒绝（扩展名 + 前 8 KiB NUL 探测）与 256 KiB UTF-8 字符安全截断。
 */
public final class FilePreviewReader {

	private static final int MAX_PATH_LENGTH = 512;

	private static final int BINARY_PROBE_BYTES = 8192;

	private FilePreviewReader() {
	}

	public record FilePreview(String path, String language, String content, boolean truncated, long sizeBytes) {
	}

	public static String validatePath(String rawPath) {
		if (rawPath == null || rawPath.isBlank()) {
			throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER,
					List.of(new FieldProblem("path", "required")));
		}
		if (rawPath.length() > MAX_PATH_LENGTH || rawPath.startsWith("/") || rawPath.endsWith("/")
				|| rawPath.contains("\\") || rawPath.contains("//") || rawPath.indexOf('\0') >= 0) {
			throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER,
					List.of(new FieldProblem("path", "invalidPath")));
		}
		for (int i = 0; i < rawPath.length(); i++) {
			char c = rawPath.charAt(i);
			if (c < 0x20 || c == 0x7F) {
				throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER,
						List.of(new FieldProblem("path", "invalidPath")));
			}
		}
		for (String seg : rawPath.split("/")) {
			if (seg.isEmpty() || ".".equals(seg) || "..".equals(seg)) {
				throw new MugsunRequestException(ErrorCode.INVALID_PARAMETER,
						List.of(new FieldProblem("path", "invalidPath")));
			}
		}
		return rawPath;
	}

	public static FilePreview read(VirtualProject project, String rawPath, int maxBytes) throws IOException {
		String path = validatePath(rawPath);
		VirtualFile file = project.get(path);
		if (file == null) {
			throw new MugsunRequestException(ErrorCode.FILE_NOT_FOUND);
		}
		if (PreviewTreeBuilder.isBinaryExtension(path)) {
			throw new MugsunRequestException(ErrorCode.BINARY_FILE_NOT_PREVIEWABLE);
		}

		long totalSize = file.size();
		int readLimit = Math.max(1, maxBytes) + 1;
		byte[] buf = readUpTo(file, readLimit);
		int probeLen = Math.min(buf.length, BINARY_PROBE_BYTES);
		for (int i = 0; i < probeLen; i++) {
			if (buf[i] == 0) {
				throw new MugsunRequestException(ErrorCode.BINARY_FILE_NOT_PREVIEWABLE);
			}
		}

		boolean truncated = buf.length > maxBytes || totalSize > maxBytes;
		int sliceLen = truncated ? trimToUtf8Boundary(buf, Math.min(buf.length, maxBytes)) : buf.length;
		String content = new String(buf, 0, sliceLen, StandardCharsets.UTF_8);
		String language = PreviewTreeBuilder.detectLanguage(path);
		return new FilePreview(path, language != null ? language : "plaintext", content, truncated, totalSize);
	}

	private static byte[] readUpTo(VirtualFile file, int maxRead) throws IOException {
		try (InputStream in = file.openStream()) {
			return in.readNBytes(maxRead);
		}
	}

	/** 确保截断点不会劈断 UTF-8 多字节字符 */
	static int trimToUtf8Boundary(byte[] bytes, int maxLen) {
		if (maxLen <= 0 || maxLen >= bytes.length) {
			return Math.max(0, Math.min(maxLen, bytes.length));
		}
		int end = maxLen;
		// 如果 bytes[end] 是 UTF-8 续字节 (10xxxxxx)，回退到前导字节之前
		if ((bytes[end] & 0xC0) == 0x80) {
			while (end > 0 && (bytes[end - 1] & 0xC0) == 0x80) {
				end--;
			}
			if (end > 0) {
				end--;
			}
		}
		return end;
	}

}
