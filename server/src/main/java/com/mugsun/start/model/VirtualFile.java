package com.mugsun.start.model;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

import com.mugsun.start.source.SourceEntry;

/**
 * 虚拟工程中的单个文件节点：新增/改写文件存字节数组，未改动上游源码仅保留轻量引用指针。
 */
public sealed interface VirtualFile permits VirtualFile.MemoryFile, VirtualFile.SourceRefFile {

	String path();

	long size();

	boolean executable();

	InputStream openStream() throws IOException;

	byte[] readBytes() throws IOException;

	default String readUtf8() throws IOException {
		return new String(readBytes(), StandardCharsets.UTF_8);
	}

	record MemoryFile(String path, byte[] content, boolean executable) implements VirtualFile {

		@Override
		public long size() {
			return this.content.length;
		}

		@Override
		public InputStream openStream() {
			return new ByteArrayInputStream(this.content);
		}

		@Override
		public byte[] readBytes() {
			return this.content;
		}

	}

	record SourceRefFile(String path, SourceEntry entry, boolean executable) implements VirtualFile {

		@Override
		public long size() {
			return this.entry.size();
		}

		@Override
		public InputStream openStream() throws IOException {
			return this.entry.openStream();
		}

		@Override
		public byte[] readBytes() throws IOException {
			return this.entry.readAllBytes();
		}

	}

}
