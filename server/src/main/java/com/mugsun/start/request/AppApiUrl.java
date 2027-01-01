package com.mugsun.start.request;

import java.net.URI;

/** The validated production endpoint. Empty input is handled separately as "keep upstream". */
public final class AppApiUrl {

	private AppApiUrl() {
	}

	public static URI parse(String value) {
		URI uri = URI.create(value);
		String host = uri.getHost();
		// URI accepts an empty port and IPv6 literals. The cross-client contract allows DNS and IPv4 only.
		if (!("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))
				|| host == null || host.startsWith("[") || uri.getRawUserInfo() != null
				|| uri.getRawQuery() != null || uri.getRawFragment() != null
				|| uri.getRawAuthority().endsWith(":") || uri.getPort() == 0 || uri.getPort() > 65535) {
			throw new IllegalArgumentException("Invalid production endpoint");
		}
		// URI.getHost() checks DNS syntax but does not enforce the label length limit.
		for (String label : host.split("\\.")) {
			if (label.length() > 63) {
				throw new IllegalArgumentException("Invalid host label");
			}
		}
		if (host.matches("[0-9.]+")) {
			String[] octets = host.split("\\.", -1);
			if (octets.length != 4) {
				throw new IllegalArgumentException("Invalid IPv4 address");
			}
			for (String octet : octets) {
				if (octet.isEmpty() || octet.length() > 3 || (octet.length() > 1 && octet.startsWith("0"))
						|| Integer.parseInt(octet) > 255) {
					throw new IllegalArgumentException("Invalid IPv4 octet");
				}
			}
		}
		return uri;
	}
}
