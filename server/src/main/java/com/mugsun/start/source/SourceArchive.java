package com.mugsun.start.source;

import java.util.List;

/**
 * 统一的上游只读源码快照抽象（支持 {@code boot} / {@code pc} / {@code app}）。
 */
public interface SourceArchive {

	String repo();

	String version();

	/** 对外健康检查与元数据模式值：{@code "local"} 或 {@code "release"} */
	String mode();

	boolean isReady();

	default SourceProvenance provenance() {
		return SourceProvenance.local(contentDigest());
	}

	List<SourceEntry> listEntries();

	default String treeDigest() {
		return SourceProvenance.treeDigest(listEntries());
	}

	/** 是否来自不可变发布快照（{@code archive-dir} / {@code remote-url}），可安全常驻条目清单与预压缩缓存 */
	default boolean immutable() {
		return false;
	}

	/** 归档唯一内容摘要（用于 {@code rev} 计算与预压缩缓存分桶） */
	default String contentDigest() {
		return "";
	}

}
