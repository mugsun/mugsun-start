package com.mugsun.start.source;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Properties;

/** 发布标签、工作树和外部固定摘要是不同来源，不用 App 自身版本冒充模板标签。 */
public record SourceProvenance(String origin, String commit, String tag, String sha256) {

	private static final String COMMIT = "[0-9a-f]{40}(?:[0-9a-f]{24})?";

	static SourceProvenance local(String head) {
		return new SourceProvenance("local", head.matches(COMMIT) ? head : "unknown", "", "");
	}

	static SourceProvenance read(Path archive, String repo, String version, String catalogVersion, String pinned,
			String trustedRelease)
			throws IOException {
		Path manifest = Path.of(archive + ".manifest");
		if (!Files.exists(manifest)) {
			if (!trustedRelease.isEmpty()) {
				// 远程直链没有旁置清单时只采信独立映射，随后仍须验证压缩包的实际摘要。
				String[] pin = trustedRelease.split(":", -1);
				if (pin.length != 3 || !version.equals(pin[0]) || !pin[1].matches(COMMIT) || !pin[2].matches("[0-9a-f]{64}")) {
					throw new IOException("Invalid trusted release");
				}
				return new SourceProvenance("release", pin[1], "v" + version, pin[2]);
			}
			// remote-url 和旧归档仅接受运维显式固定的 SHA；自动生成的 .sha256 不能证明发布身份。
			if (pinned != null && pinned.matches("(?i)[0-9a-f]{64}")) {
				return new SourceProvenance("pinned", "unknown", "", pinned.toLowerCase(java.util.Locale.ROOT));
			}
			throw new IOException("Missing source manifest or SHA-256 pin");
		}
		Properties fields = new Properties();
		try (var reader = Files.newBufferedReader(manifest)) {
			fields.load(reader);
		}
		catch (IllegalArgumentException ex) {
			throw new IOException("Invalid source manifest", ex);
		}
		String origin = fields.getProperty("origin", "");
		String commit = fields.getProperty("commit", "");
		String tag = fields.getProperty("tag", "");
		String hash = fields.getProperty("sha256", "");
		boolean release = "release".equals(origin) && ("v" + version).equals(tag) && commit.matches(COMMIT);
		boolean local = "local".equals(origin) && tag.isEmpty() && ("unknown".equals(commit) || commit.matches(COMMIT));
		if (!(release || local) || !repo.equals(fields.getProperty("repo"))
				|| !catalogVersion.equals(fields.getProperty("catalogVersion"))
				|| !version.equals(fields.getProperty("version")) || !hash.matches("[0-9a-f]{64}")) {
			throw new IOException("Source manifest mismatch");
		}
		// 配置过发布身份后禁止用 local 声明降级，发布声明也不能仅靠伴随文件自证。
		if (release ? !trustedRelease.equals(version + ":" + commit + ":" + hash) : !trustedRelease.isEmpty()) {
			throw new IOException("Untrusted source release");
		}
		return new SourceProvenance(origin, commit, tag, hash);
	}

	/** 本地 HEAD 不能反映未提交改动。按源条目 POSIX 顺序摘要路径、执行位、长度及原始字节。 */
	static String treeDigest(List<SourceEntry> entries) {
		try {
			var digest = MessageDigest.getInstance("SHA-256");
			var sink = new DigestOutputStream(java.io.OutputStream.nullOutputStream(), digest);
			for (SourceEntry entry : entries) {
				String header = entry.path() + "\0" + (entry.executable() ? "1" : "0") + "\0" + entry.size() + "\0";
				digest.update(header.getBytes(StandardCharsets.UTF_8));
				try (var in = entry.openStream()) {
					in.transferTo(sink);
				}
			}
			return HexFormat.of().formatHex(digest.digest());
		}
		catch (IOException ex) {
			throw new UncheckedIOException(ex);
		}
		catch (NoSuchAlgorithmException ex) {
			throw new IllegalStateException(ex);
		}
	}

	public void appendTo(StringBuilder out, SourceArchive archive) {
		String prefix = archive.repo() + ".";
		out.append(prefix).append("version=").append(archive.version()).append('\n')
			.append(prefix).append("origin=").append(origin).append('\n')
			.append(prefix).append("commit=").append(commit).append('\n')
			.append(prefix).append("tag=").append(tag).append('\n')
			.append(prefix).append(sha256.isEmpty() ? "treeSha256=" : "archiveSha256=")
			.append(sha256.isEmpty() ? archive.treeDigest() : sha256).append('\n');
	}

}
