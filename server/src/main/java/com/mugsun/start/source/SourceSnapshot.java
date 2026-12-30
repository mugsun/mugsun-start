package com.mugsun.start.source;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import com.mugsun.start.web.MugsunRequestException;

/** 单次请求内的源码视图。分片和 ZIP 均从该视图取文件，不再按仓名查找最新版本。 */
public record SourceSnapshot(Map<String, SourceArchive> archives, String revision) {

	public SourceSnapshot {
		archives = Map.copyOf(archives);
	}

	public SourceArchive require(String repo) {
		SourceArchive archive = archives.get(repo);
		if (archive == null || !archive.isReady()) {
			throw MugsunRequestException.templateUnavailable();
		}
		return archive;
	}

	// 发布快照由摘要定位，直接复用轻量条目。本地开发目录随时可改，固定读取到的字节及执行位。
	static SourceArchive capture(SourceArchive archive) {
		if (!archive.isReady() || archive.immutable()) {
			return archive;
		}
		try {
			List<SourceEntry> entries = new ArrayList<>();
			for (SourceEntry entry : archive.listEntries()) {
				entries.add(new LocalEntry(entry.path(), entry.readAllBytes(), entry.executable(), archive.repo()));
			}
			if ("app".equals(archive.repo()) && !SourceFilter.validAppSkills(entries)) {
				throw MugsunRequestException.templateUnavailable();
			}
			return new LocalArchive(archive.repo(), archive.version(), archive.mode(), archive.provenance(),
					List.copyOf(entries), SourceProvenance.treeDigest(entries));
		}
		catch (IOException ex) {
			throw MugsunRequestException.templateUnavailable();
		}
	}

	private record LocalArchive(String repo, String version, String mode, SourceProvenance provenance,
			List<SourceEntry> listEntries, String contentDigest) implements SourceArchive {

		@Override
		public boolean isReady() {
			return true;
		}

		@Override
		public String treeDigest() {
			return contentDigest;
		}
	}

	private record LocalEntry(String path, byte[] content, boolean executable, String repo) implements SourceEntry {

		@Override
		public long size() {
			return content.length;
		}

		@Override
		public InputStream openStream() {
			return new ByteArrayInputStream(content);
		}
	}
}
