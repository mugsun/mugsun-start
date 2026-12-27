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

	record PathSourceEntry(String path, Path file, long size, boolean executable) implements SourceEntry {

		@Override
		public InputStream openStream() throws IOException {
			return Files.newInputStream(this.file);
		}

	}

}
