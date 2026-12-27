package com.mugsun.start.web;

import java.io.IOException;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.UriUtils;
import tools.jackson.databind.json.JsonMapper;

/**
 * 动态回源接口单 IP 频次限流过滤器：
 * <ul>
 * <li>仅保护消耗源站 CPU/出口带宽的动态接口（{@code /starter.zip}、{@code /api/v1/generate/*}、{@code /api/v1/preview*}），
 * 不拦截静态分片、前端资源、元数据与健康检查；</li>
 * <li>优先读取经边缘网关注入并受回源密钥保护的受控客户端 IP 头（默认 {@code X-Mugsun-Client-IP}），
 * IPv6 按 {@code /64} 归并防止同网段轮换绕过；</li>
 * <li>基于有界 Caffeine 缓存（默认上限 20,000 条、5 分钟空闲淘汰），防止分布式泛洪打爆容器内存。</li>
 * </ul>
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class IpRateLimitFilter extends OncePerRequestFilter {

	public static final String DEFAULT_CLIENT_IP_HEADER = "X-Mugsun-Client-IP";

	public static final String DEFAULT_TRUSTED_PROXIES =
			"127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16";

	private final boolean enabled;

	private final String clientIpHeader;

	private final List<CidrRange> trustedProxies;

	private final long windowSeconds;

	private final int generateLimit;

	private final int previewLimit;

	private final int previewFileLimit;

	private final ErrorResponses errorResponses;

	private final JsonMapper jsonMapper;

	private final Clock clock;

	private final Cache<String, WindowBucket> buckets;

	@Autowired
	public IpRateLimitFilter(
			@Value("${mugsun.start.rate-limit.enabled:true}") boolean enabled,
			@Value("${mugsun.start.rate-limit.client-ip-header:" + DEFAULT_CLIENT_IP_HEADER + "}") String clientIpHeader,
			@Value("${mugsun.start.rate-limit.trusted-proxies:" + DEFAULT_TRUSTED_PROXIES + "}") String trustedProxies,
			@Value("${mugsun.start.rate-limit.window-seconds:60}") long windowSeconds,
			@Value("${mugsun.start.rate-limit.generate-per-window:20}") int generateLimit,
			@Value("${mugsun.start.rate-limit.preview-per-window:60}") int previewLimit,
			@Value("${mugsun.start.rate-limit.preview-file-per-window:240}") int previewFileLimit,
			@Value("${mugsun.start.rate-limit.max-tracked-ips:20000}") long maxTrackedIps,
			ErrorResponses errorResponses,
			JsonMapper jsonMapper) {
		this(enabled, clientIpHeader, trustedProxies, windowSeconds, generateLimit, previewLimit, previewFileLimit,
				maxTrackedIps, errorResponses, jsonMapper, Clock.systemUTC());
	}

	IpRateLimitFilter(boolean enabled, String clientIpHeader, long windowSeconds, int generateLimit,
			int previewLimit, long maxTrackedIps, ErrorResponses errorResponses, JsonMapper jsonMapper, Clock clock) {
		this(enabled, clientIpHeader, DEFAULT_TRUSTED_PROXIES, windowSeconds, generateLimit, previewLimit,
				Math.max(previewLimit * 4, 240), maxTrackedIps, errorResponses, jsonMapper, clock);
	}

	IpRateLimitFilter(boolean enabled, String clientIpHeader, long windowSeconds, int generateLimit,
			int previewLimit, int previewFileLimit, long maxTrackedIps, ErrorResponses errorResponses,
			JsonMapper jsonMapper, Clock clock) {
		this(enabled, clientIpHeader, DEFAULT_TRUSTED_PROXIES, windowSeconds, generateLimit, previewLimit,
				previewFileLimit, maxTrackedIps, errorResponses, jsonMapper, clock);
	}

	IpRateLimitFilter(boolean enabled, String clientIpHeader, String trustedProxies, long windowSeconds,
			int generateLimit, int previewLimit, int previewFileLimit, long maxTrackedIps,
			ErrorResponses errorResponses, JsonMapper jsonMapper, Clock clock) {
		this.enabled = enabled;
		this.clientIpHeader = (clientIpHeader == null) ? "" : clientIpHeader.trim();
		this.trustedProxies = parseTrustedProxies(trustedProxies);
		this.windowSeconds = Math.max(1L, windowSeconds);
		this.generateLimit = Math.max(1, generateLimit);
		this.previewLimit = Math.max(1, previewLimit);
		this.previewFileLimit = Math.max(1, previewFileLimit);
		this.errorResponses = errorResponses;
		this.jsonMapper = jsonMapper;
		this.clock = clock;
		this.buckets = Caffeine.newBuilder()
			.maximumSize(Math.max(100L, maxTrackedIps))
			.expireAfterAccess(Duration.ofSeconds(Math.max(300L, this.windowSeconds * 5L)))
			.build();
	}

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
			throws ServletException, IOException {
		if (!this.enabled || HttpMethod.OPTIONS.matches(request.getMethod())) {
			chain.doFilter(request, response);
			return;
		}
		String path = request.getRequestURI();
		BucketSpec spec = classify(path);
		if (spec == null) {
			chain.doFilter(request, response);
			return;
		}

		String clientKey = resolveClientKey(request);
		String cacheKey = spec.name() + ":" + clientKey;
		long nowSec = this.clock.instant().getEpochSecond();

		WindowBucket bucket = this.buckets.get(cacheKey, (k) -> new WindowBucket(nowSec));
		Decision decision = bucket.tryAcquire(nowSec, this.windowSeconds, spec.limit());

		response.setHeader("X-RateLimit-Limit", Integer.toString(spec.limit()));
		response.setHeader("X-RateLimit-Remaining", Integer.toString(decision.remaining()));

		if (!decision.allowed()) {
			writeRateLimited(request, response, decision.retryAfterSeconds());
			return;
		}
		chain.doFilter(request, response);
	}

	private void writeRateLimited(HttpServletRequest request, HttpServletResponse response, long retryAfterSeconds)
			throws IOException {
		long retry = Math.max(1L, retryAfterSeconds);
		String reqId = ErrorResponses.requestId(request);
		if (reqId == null || reqId.isBlank()) {
			reqId = RequestIds.ulid();
		}
		response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
		response.setContentType(ErrorResponses.JSON_UTF8.toString());
		response.setCharacterEncoding(StandardCharsets.UTF_8.name());
		response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(retry));
		response.setHeader(RequestIds.HEADER, reqId);
		var payload = this.errorResponses.body(
				request, ErrorCode.RATE_LIMITED, List.of(), new Object[] { Long.toString(retry) }, reqId);
		response.getWriter().write(this.jsonMapper.writeValueAsString(payload));
		response.getWriter().flush();
	}

	BucketSpec classify(String rawPath) {
		String path = normalizeRoutePath(rawPath);
		if (path.isEmpty()) {
			return null;
		}
		if ("/starter.zip".equals(path) || path.startsWith("/api/v1/generate/")) {
			return new BucketSpec("gen", this.generateLimit);
		}
		if ("/api/v1/preview/file".equals(path)) {
			return new BucketSpec("preview-file", this.previewFileLimit);
		}
		if ("/api/v1/preview".equals(path) || path.startsWith("/api/v1/preview/")) {
			return new BucketSpec("preview", this.previewLimit);
		}
		return null;
	}

	/**
	 * 归一化路由路径：按路径段剥离矩阵参数（{@code ;...}）、执行 RFC 3986 百分号解码并消解
	 * 重复斜杠与点段（{@code .} / {@code ..}），防止利用 Tomcat/Spring MVC 路径解析差异绕过或误分限流桶。
	 */
	static String normalizeRoutePath(String rawPath) {
		if (rawPath == null || rawPath.isEmpty()) {
			return "";
		}
		int queryIdx = rawPath.indexOf('?');
		String pathOnly = (queryIdx >= 0) ? rawPath.substring(0, queryIdx) : rawPath;
		List<String> segments = new ArrayList<>();
		int start = 0;
		int len = pathOnly.length();
		while (start <= len) {
			int slash = pathOnly.indexOf('/', start);
			String rawSeg = (slash >= 0) ? pathOnly.substring(start, slash) : pathOnly.substring(start);
			start = (slash >= 0) ? (slash + 1) : (len + 1);
			if (rawSeg.isEmpty()) {
				continue;
			}
			int semi = rawSeg.indexOf(';');
			String noMatrix = (semi >= 0) ? rawSeg.substring(0, semi) : rawSeg;
			if (noMatrix.isEmpty()) {
				continue;
			}
			String decoded = decodeSegment(noMatrix);
			if (decoded.isEmpty() || ".".equals(decoded)) {
				continue;
			}
			if ("..".equals(decoded)) {
				if (!segments.isEmpty()) {
					segments.remove(segments.size() - 1);
				}
				continue;
			}
			segments.add(decoded);
		}
		return segments.isEmpty() ? "/" : "/" + String.join("/", segments);
	}

	private static String decodeSegment(String segment) {
		if (segment.indexOf('%') < 0) {
			return segment;
		}
		try {
			return UriUtils.decode(segment, StandardCharsets.UTF_8);
		}
		catch (IllegalArgumentException ignored) {
			return segment;
		}
	}

	String resolveClientKey(HttpServletRequest request) {
		String remoteAddr = request.getRemoteAddr();
		String raw = null;
		if (!this.clientIpHeader.isEmpty() && isTrustedProxy(remoteAddr)) {
			String headerVal = request.getHeader(this.clientIpHeader);
			if (headerVal != null && !headerVal.isBlank() && headerVal.length() <= 64) {
				int comma = headerVal.indexOf(',');
				raw = (comma > 0 ? headerVal.substring(0, comma) : headerVal).trim();
			}
		}
		if (raw == null || raw.isEmpty()) {
			raw = remoteAddr;
		}
		return normalizeIpKey(raw);
	}

	boolean isTrustedProxy(String remoteAddr) {
		if (this.trustedProxies.isEmpty()) {
			return false;
		}
		byte[] bytes = parseIpLiteralBytes(remoteAddr);
		if (bytes == null) {
			return false;
		}
		for (CidrRange range : this.trustedProxies) {
			if (range.matches(bytes)) {
				return true;
			}
		}
		return false;
	}

	private static List<CidrRange> parseTrustedProxies(String csv) {
		if (csv == null || csv.isBlank()) {
			return List.of();
		}
		List<CidrRange> ranges = new ArrayList<>();
		for (String token : csv.split(",")) {
			String trimmed = token.trim();
			if (trimmed.isEmpty()) {
				continue;
			}
			CidrRange parsed = CidrRange.parse(trimmed);
			if (parsed != null) {
				ranges.add(parsed);
			}
		}
		return List.copyOf(ranges);
	}

	private static byte[] parseIpLiteralBytes(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		String s = raw.trim();
		if (s.startsWith("[") && s.endsWith("]") && s.length() > 2) {
			s = s.substring(1, s.length() - 1);
		}
		int zone = s.indexOf('%');
		if (zone > 0) {
			s = s.substring(0, zone);
		}
		if (!(isIpv4Literal(s) || (s.contains(":") && isIpv6Literal(s)))) {
			return null;
		}
		try {
			return InetAddress.getByName(s).getAddress();
		}
		catch (Exception ignored) {
			return null;
		}
	}

	private static boolean isIpv4Literal(String s) {
		int dots = 0;
		int partLen = 0;
		int val = 0;
		for (int i = 0; i < s.length(); i++) {
			char c = s.charAt(i);
			if (c == '.') {
				if (partLen == 0 || val > 255) {
					return false;
				}
				dots++;
				partLen = 0;
				val = 0;
			}
			else if (c >= '0' && c <= '9') {
				partLen++;
				if (partLen > 3) {
					return false;
				}
				val = val * 10 + (c - '0');
			}
			else {
				return false;
			}
		}
		return dots == 3 && partLen > 0 && val <= 255;
	}

	private record CidrRange(byte[] network, int prefixLength) {

		static CidrRange parse(String spec) {
			int slash = spec.indexOf('/');
			String ipPart = (slash >= 0) ? spec.substring(0, slash).trim() : spec;
			byte[] bytes = parseIpLiteralBytes(ipPart);
			if (bytes == null) {
				return null;
			}
			int maxBits = bytes.length * 8;
			int prefix = maxBits;
			if (slash >= 0) {
				try {
					prefix = Integer.parseInt(spec.substring(slash + 1).trim());
				}
				catch (NumberFormatException ex) {
					return null;
				}
				if (prefix < 0 || prefix > maxBits) {
					return null;
				}
			}
			return new CidrRange(bytes, prefix);
		}

		boolean matches(byte[] addr) {
			if (addr.length != this.network.length) {
				return false;
			}
			int fullBytes = this.prefixLength / 8;
			for (int i = 0; i < fullBytes; i++) {
				if (addr[i] != this.network[i]) {
					return false;
				}
			}
			int remBits = this.prefixLength % 8;
			if (remBits > 0) {
				int mask = (0xFF << (8 - remBits)) & 0xFF;
				return (addr[fullBytes] & mask) == (this.network[fullBytes] & mask);
			}
			return true;
		}

	}

	/** 归一化客户端地址：IPv6 归并到 /64 前缀防止同网段轮换绕过；不做任何 DNS 反查 */
	static String normalizeIpKey(String raw) {
		if (raw == null || raw.isBlank()) {
			return "unknown";
		}
		String s = raw.trim();
		if (s.startsWith("[") && s.endsWith("]") && s.length() > 2) {
			s = s.substring(1, s.length() - 1);
		}
		int zone = s.indexOf('%');
		if (zone > 0) {
			s = s.substring(0, zone);
		}
		if (!s.contains(":")) {
			return s.toLowerCase(Locale.ROOT);
		}
		// 仅对字面 IPv6 调用 InetAddress（不含主机名，避免 DNS 解析）
		if (!isIpv6Literal(s)) {
			return s.toLowerCase(Locale.ROOT);
		}
		try {
			InetAddress addr = InetAddress.getByName(s);
			if (addr instanceof Inet6Address) {
				byte[] b = addr.getAddress();
				return String.format(Locale.ROOT, "%02x%02x:%02x%02x:%02x%02x:%02x%02x::/64",
						b[0] & 0xFF, b[1] & 0xFF, b[2] & 0xFF, b[3] & 0xFF,
						b[4] & 0xFF, b[5] & 0xFF, b[6] & 0xFF, b[7] & 0xFF);
			}
		}
		catch (Exception ignored) {
			// 回退原始规范串
		}
		return s.toLowerCase(Locale.ROOT);
	}

	private static boolean isIpv6Literal(String s) {
		for (int i = 0; i < s.length(); i++) {
			char c = s.charAt(i);
			boolean ok = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
					|| c == ':' || c == '.';
			if (!ok) {
				return false;
			}
		}
		return true;
	}

	record BucketSpec(String name, int limit) {
	}

	private record Decision(boolean allowed, int remaining, long retryAfterSeconds) {
	}

	private static final class WindowBucket {

		private long windowStartSec;

		private int count;

		WindowBucket(long startSec) {
			this.windowStartSec = startSec;
		}

		synchronized Decision tryAcquire(long nowSec, long windowSeconds, int limit) {
			long elapsed = nowSec - this.windowStartSec;
			if (elapsed < 0 || elapsed >= windowSeconds) {
				this.windowStartSec = nowSec;
				this.count = 0;
				elapsed = 0;
			}
			if (this.count >= limit) {
				long retryAfter = Math.max(1L, windowSeconds - elapsed);
				return new Decision(false, 0, retryAfter);
			}
			this.count++;
			return new Decision(true, Math.max(0, limit - this.count), 0L);
		}

	}

}
