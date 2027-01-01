package com.mugsun.start.generator;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;

import com.mugsun.start.catalog.CatalogModels.Catalog;
import com.mugsun.start.model.VirtualFile;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceEntry;
import com.mugsun.start.web.MugsunRequestException;

/** 将默认裁剪的大文件放入不可变分片。非默认组合仅在内容、权限均相同时复用。 */
public final class ExportBaseline {

	/** 调整导出规则时同时失效静态分片、请求缓存和解包目录。 */
	public static final String BUNDLE_RULES_VERSION = "9";

	private ExportBaseline() {
	}

	public static List<SourceEntry> render(SourceArchive archive, List<SourceEntry> entries, Catalog catalog) {
		var base = new VirtualProject("", archive.repo());
		entries.forEach(entry -> base.putSourceRef(entry.path(), entry));
		switch (archive.repo()) {
			case "boot" -> {
				BootExportGuards.adaptPlatform(base, "mugsun-boot-core/src/test/java/com/mugsun/boot/",
						List.of("mugsun-boot-core"), false, false, false, true, "");
				String application = base.readText(DialectImports.APPLICATION);
				if (application != null) {
					base.putText(DialectImports.APPLICATION, DialectImports.inject(application));
				}
			}
			case "pc" -> {
				PcFrontendSlicer.disablePlannedModules(base, "", catalog);
				String lock = base.readText("pnpm-lock.yaml");
				if (lock != null) {
					var remove = new HashSet<String>();
					catalog.modules().values().forEach(mod -> remove.addAll(mod.pcNpmRemove()));
					remove.remove(PcFrontendSlicer.PROTECTED_PKG);
					base.putText("pnpm-lock.yaml", PcFrontendSlicer.pruneRootImporter(lock, remove));
				}
			}
			case "app" -> {
				String manifest = base.readText("manifest.json");
				if (manifest != null && manifest.contains("unpackage/res/icons/")
						&& !AppClientSlicer.hasAllRealNativeIcons(base, "")) {
					AppClientSlicer.exportNativeIcons(base, "");
				}
			}
		}
		String id = archive.repo() + ":export:" + BUNDLE_RULES_VERSION + ":" + archive.contentDigest();
		return base.files().stream().<SourceEntry>map(file -> file instanceof VirtualFile.SourceRefFile ref
				? ref.entry() : new Rendered(file.path(), ((VirtualFile.MemoryFile) file).content(),
						file.executable(), archive.repo(), id)).toList();
	}

	public static void bind(VirtualProject project, String prefix, List<SourceEntry> entries) throws IOException {
		for (SourceEntry entry : entries) {
			String path = prefix + entry.path();
			var file = project.get(path);
			if (file == null) {
				continue;
			}
			if (entry instanceof Rendered rendered) {
				byte[] bytes = file.readBytes();
				if (entry.executable() == file.executable() && Arrays.equals(rendered.content(), bytes)) {
					project.putSourceRef(path, entry);
				}
				else if (file instanceof VirtualFile.SourceRefFile) {
					// 同路径的原仓文件与静态分片不同，必须作为补丁发送。
					project.putBytes(path, bytes, file.executable());
				}
			}
			else if (file instanceof VirtualFile.SourceRefFile ref && ref.entry() != entry) {
				// 普通条目在预压缩复用前验证来源；本地快照无归档 ID，必须是同一条目。
				String id = entry.immutableArchiveId();
				if (id == null || !id.equals(ref.entry().immutableArchiveId())
						|| !entry.path().equals(ref.entry().path()) || entry.executable() != file.executable()) {
					throw MugsunRequestException.templateUnavailable();
				}
			}
		}
	}

	private record Rendered(String path, byte[] content, boolean executable, String repo, String immutableArchiveId)
			implements SourceEntry {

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
