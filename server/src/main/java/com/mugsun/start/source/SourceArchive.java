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

	List<SourceEntry> listEntries();

}
