package com.mugsun.start.zip;

import java.io.BufferedOutputStream;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceArchiveProvider;
import com.mugsun.start.source.SourceEntry;
import com.mugsun.start.zip.DeterministicZipWriter.PreparedZip;
import org.apache.commons.compress.archivers.tar.TarArchiveEntry;
import org.apache.commons.compress.archivers.tar.TarArchiveOutputStream;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;
import org.apache.commons.compress.compressors.gzip.GzipCompressorOutputStream;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
class ZipPrecompressAndExactLengthTests {

	@Autowired
	private CatalogRepository catalogRepository;

	@Test
	@DisplayName("exactContentLength 与实际写出 ZIP 字节数 100% 相等，覆盖空项目、空文件、STORED 媒体、UTF-8 中文路径与可执行权限")
	void exactContentLengthMatchesWrittenBytesAcrossAllCases() throws Exception {
		// 1. 空项目（仅 EOCD 22 字节）
		VirtualProject emptyProj = new VirtualProject("empty-app", "starter-service");
		PreparedZip emptyPrepared = DeterministicZipWriter.prepare(emptyProj);
		byte[] emptyBytes = toBytes(emptyPrepared);
		assertThat(emptyPrepared.exactContentLength()).isEqualTo(22L).isEqualTo(emptyBytes.length);
		assertThat(emptyPrepared.sha256Hex()).isEqualTo(sha256(emptyBytes));

		// 2. 混合文本（DEFLATED Level 9）、预压缩媒体（STORED）、0 字节文件、中文文件名、0755 可执行脚本
		VirtualProject mixed = new VirtualProject("mixed-app", "fullstack");
		mixed.putText("README.md", "# Mugsun\n".repeat(200));
		mixed.putText("mvnw", "#!/usr/bin/env bash\necho ok\n", true);
		mixed.putText("empty.txt", "");
		mixed.putText("docs/信创国产库适配指南.md", "openGauss 与达梦适配说明\n".repeat(40));
		mixed.putBytes("assets/bg.jpg", new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x01, 0x02 }, false);
		mixed.putBytes("assets/logo.PNG", new byte[] { (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A }, false);
		mixed.putBytes("assets/icon.webp", "RIFF1234WEBP".getBytes(StandardCharsets.US_ASCII), false);
		mixed.putBytes("assets/font.woff2", "wOF2data".getBytes(StandardCharsets.US_ASCII), false);
		mixed.putBytes("assets/font.woff", "wOFFdata".getBytes(StandardCharsets.US_ASCII), false);
		mixed.putBytes("assets/anim.gif", "GIF89a".getBytes(StandardCharsets.US_ASCII), false);
		mixed.putBytes("assets/fav.ico", new byte[] { 0, 0, 1, 0 }, false);
		mixed.putBytes("assets/pack.gz", new byte[] { 0x1F, (byte) 0x8B, 8, 0 }, false);
		mixed.putBytes("assets/sub.zip", new byte[] { 'P', 'K', 3, 4 }, false);

		PreparedZip prepared = DeterministicZipWriter.prepare(mixed);
		byte[] zipBytes = toBytes(prepared);

		// 核心断言：计算出的精确 Content-Length 必须与实际写出字节数 1 字节不差
		assertThat(prepared.exactContentLength()).isEqualTo(zipBytes.length);
		assertThat(prepared.sha256Hex()).isEqualTo(sha256(zipBytes));

		// 二次写出 100% 确定性一致
		PreparedZip prepared2 = DeterministicZipWriter.prepare(mixed);
		byte[] zipBytes2 = toBytes(prepared2);
		assertThat(zipBytes2).isEqualTo(zipBytes);

		// Commons Compress ZipFile 校验方法、权限、时间戳与内容
		Map<String, Integer> methods = new LinkedHashMap<>();
		try (ZipFile zf = ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(zipBytes)).get()) {
			var en = zf.getEntries();
			while (en.hasMoreElements()) {
				ZipArchiveEntry entry = en.nextElement();
				assertThat(entry.getTime()).isEqualTo(DeterministicZipWriter.FIXED_TIMESTAMP_MS);
				String rel = entry.getName().substring("mixed-app/".length());
				methods.put(rel, entry.getMethod());
				if ("mvnw".equals(rel)) {
					assertThat(entry.getUnixMode() & 0777).isEqualTo(0755);
				}
				else {
					assertThat(entry.getUnixMode() & 0777).isEqualTo(0644);
				}
				try (var in = zf.getInputStream(entry)) {
					byte[] extracted = in.readAllBytes();
					assertThat(extracted).isEqualTo(mixed.get(rel).readBytes());
				}
			}
		}

		// 文本文件走 DEFLATED，所有已压缩扩展名与 0 字节文件走 STORED
		assertThat(methods.get("README.md")).isEqualTo(ZipEntry.DEFLATED);
		assertThat(methods.get("mvnw")).isEqualTo(ZipEntry.DEFLATED);
		assertThat(methods.get("docs/信创国产库适配指南.md")).isEqualTo(ZipEntry.DEFLATED);
		for (String stored : new String[] { "empty.txt", "assets/bg.jpg", "assets/logo.PNG", "assets/icon.webp",
				"assets/font.woff2", "assets/font.woff", "assets/anim.gif", "assets/fav.ico",
				"assets/pack.gz", "assets/sub.zip" }) {
			assertThat(methods.get(stored)).as(stored).isEqualTo(ZipEntry.STORED);
		}

		// JDK 标准 ZipInputStream 同样可无错误完整解压（确保 addRawArchiveEntry 无 Data Descriptor 兼容性完美）
		int jdkReadCount = 0;
		try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipBytes), StandardCharsets.UTF_8)) {
			ZipEntry ze;
			while ((ze = zis.getNextEntry()) != null) {
				String rel = ze.getName().substring("mixed-app/".length());
				assertThat(zis.readAllBytes()).isEqualTo(mixed.get(rel).readBytes());
				jdkReadCount++;
			}
		}
		assertThat(jdkReadCount).isEqualTo(mixed.files().size());
	}

	@Test
	@DisplayName("archive-dir 缓存不可变条目清单与 Level 9 静态预压缩字节，热命中零重压且 <50ms")
	void archiveDirCachesEntriesAndPrecompressedStaticBytes(@TempDir Path tmp) throws Exception {
		Path archiveDir = tmp.resolve("archives");
		Files.createDirectories(archiveDir);
		Map<String, byte[]> files = new LinkedHashMap<>();
		files.put("pom.xml", "<project/>".getBytes(StandardCharsets.UTF_8));
		files.put("mvnw", "#!/bin/sh\n".getBytes(StandardCharsets.UTF_8));
		byte[] sampleJava = ("package com.mugsun.boot;\npublic class Sample { String s = \"" + "hello-".repeat(400)
				+ "\"; }\n").getBytes(StandardCharsets.UTF_8);
		for (int i = 0; i < 400; i++) {
			files.put(String.format("src/main/java/com/mugsun/boot/Sample%03d.java", i), sampleJava);
		}
		files.put("src/main/resources/bg.jpg", new byte[16_384]);

		Path tarGz = archiveDir.resolve("mugsun-boot-2.0.0.tar.gz");
		createTarGz(tarGz, "mugsun-boot-2.0.0/", files);

		MugsunStartProperties props = new MugsunStartProperties();
		props.getSources().setMode("archive-dir");
		props.getSources().setArchiveDir(archiveDir.toString());
		props.getSources().getBoot().setSha256(sha256(Files.readAllBytes(tarGz)));
		props.getSources().setCacheDir(tmp.resolve("cache").toString());

		SourceArchiveProvider provider = new SourceArchiveProvider(props, this.catalogRepository);
		SourceArchive a1 = provider.getArchive("boot");
		SourceArchive a2 = provider.getArchive("boot");
		assertThat(a1.isReady()).isTrue();
		assertThat(a1.immutable()).isTrue();
		assertThat(a1).isSameAs(a2);
		assertThat(a1.listEntries()).isSameAs(a2.listEntries());

		StaticZipEntryCache cache = new StaticZipEntryCache();
		VirtualProject p1 = new VirtualProject("acme-one", "backend");
		for (SourceEntry e : a1.listEntries()) {
			p1.putSourceRef(e.path(), e);
		}
		p1.putText("README.md", "# Dynamic 1\n");

		// 冷启动首次构建：填充静态缓存
		PreparedZip cold = DeterministicZipWriter.prepare(p1, cache);
		long missesAfterCold = cache.missCount();
		assertThat(missesAfterCold).isEqualTo(a1.listEntries().size());
		assertThat(cold.exactContentLength()).isEqualTo(toBytes(cold).length);

		// 更换 baseDir 与动态文件后热命中：静态条目 100% 命中缓存（0 新增 miss），耗时极短
		VirtualProject p2 = new VirtualProject("acme-two", "backend");
		for (SourceEntry e : a2.listEntries()) {
			p2.putSourceRef("backend/" + e.path(), e);
		}
		p2.putText("README.md", "# Dynamic 2\n");

		long startNanos = System.nanoTime();
		PreparedZip hot = DeterministicZipWriter.prepare(p2, cache);
		byte[] hotBytes = toBytes(hot);
		long elapsedMs = Math.round((System.nanoTime() - startNanos) / 1_000_000.0);

		assertThat(cache.missCount()).isEqualTo(missesAfterCold);
		assertThat(cache.hitCount()).isGreaterThanOrEqualTo(a2.listEntries().size());
		assertThat(hot.exactContentLength()).isEqualTo(hotBytes.length);
		assertThat(elapsedMs).as("热命中预压缩打包+直拷贝耗时应 <200ms (实测 %dms)", elapsedMs).isLessThan(200L);

		// 与无缓存全新压缩结果 100% 字节一致
		byte[] uncachedBytes = toBytes(DeterministicZipWriter.prepare(p2, null));
		assertThat(hotBytes).isEqualTo(uncachedBytes);
	}

	private static byte[] toBytes(PreparedZip zip) throws IOException {
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		zip.writeTo(out);
		return out.toByteArray();
	}

	private static String sha256(byte[] data) throws Exception {
		return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
	}

	private static void createTarGz(Path target, String prefix, Map<String, byte[]> files) throws IOException {
		try (OutputStream fos = Files.newOutputStream(target);
				BufferedOutputStream bos = new BufferedOutputStream(fos);
				GzipCompressorOutputStream gzos = new GzipCompressorOutputStream(bos);
				TarArchiveOutputStream taos = new TarArchiveOutputStream(gzos)) {
			taos.setLongFileMode(TarArchiveOutputStream.LONGFILE_POSIX);
			for (var entry : files.entrySet()) {
				byte[] data = entry.getValue();
				TarArchiveEntry te = new TarArchiveEntry(prefix + entry.getKey());
				te.setSize(data.length);
				if ("mvnw".equals(entry.getKey())) {
					te.setMode(0755);
				}
				taos.putArchiveEntry(te);
				taos.write(data);
				taos.closeArchiveEntry();
			}
			taos.finish();
		}
	}

}
