package com.mugsun.start.source;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * 上游源码快照中的只读文件轻量指针（按需流式读取，不常驻堆内存）。
 */
public interface SourceEntry {

	String path();

	long size();

	boolean executable();

	InputStream openStream() throws IOException;

	default byte[] readAllBytes() throws IOException {
		try (InputStream in = openStream()) {
			return in.readAllBytes();
		}
	}

	/**
	 * 条目所属上游仓库标识（{@code "boot"} / {@code "pc"} / {@code "app"}），
	 * 供静态基础分片与增量补丁拆分精确归属来源；未知来源返回 {@code null}。
	 */
	default String repo() {
		return null;
	}

	/**
	 * 若条目来自不可变归档快照，返回全局唯一的归档分桶标识（如 {@code boot:<sha256-prefix>}），
	 * 供静态 ZIP 预压缩缓存零重压直拷贝；{@code local-dir} 开发模式返回 {@code null} 以实时感知本地改动。
	 */
	default String immutableArchiveId() {
		return null;
	}

	record PathSourceEntry(String path, Path file, long size, boolean executable,
			String immutableArchiveId, String repo) implements SourceEntry {

		public PathSourceEntry(String path, Path file, long size, boolean executable) {
			this(path, file, size, executable, null, null);
		}

		public PathSourceEntry(String path, Path file, long size, boolean executable, String immutableArchiveId) {
			this(path, file, size, executable, immutableArchiveId, null);
		}

		@Override
		public InputStream openStream() throws IOException {
			return Files.newInputStream(this.file);
		}

	}

}
