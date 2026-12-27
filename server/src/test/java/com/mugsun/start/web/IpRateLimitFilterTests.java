package com.mugsun.start.web;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.core.Ordered;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.filter.CorsFilter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
class IpRateLimitFilterTests {

	@Autowired
	private WebApplicationContext wac;

	@Autowired
	private RequestIdFilter requestIdFilter;

	@Autowired
	private SecurityHeadersFilter securityHeadersFilter;

	@Autowired
	private FilterRegistrationBean<CorsFilter> corsFilterRegistration;

	@Autowired
	private IpRateLimitFilter ipRateLimitFilter;

	@Autowired
	private ErrorResponses errorResponses;

	@Autowired
	private JsonMapper jsonMapper;

	@Test
	@DisplayName("动态生成接口单 IP 超过阈值返回 429 RATE_LIMITED，不同 IP 与静态端点互不干扰")
	void rateLimitsGeneratePerIpAndSkipsStaticEndpoints() throws Exception {
		MutableClock clock = new MutableClock(Instant.parse("2026-12-27T09:00:00Z"));
		IpRateLimitFilter filter = new IpRateLimitFilter(
				true, IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, 60, 2, 3, 1000,
				this.errorResponses, this.jsonMapper, clock);
		FilterChain okChain = (req, res) -> ((MockHttpServletResponse) res).setStatus(200);

		// IP A: 2 次允许，第 3 次 429
		for (int i = 1; i <= 2; i++) {
			MockHttpServletRequest req = post("/api/v1/generate/prepare", "203.0.113.10");
			MockHttpServletResponse res = new MockHttpServletResponse();
			filter.doFilter(req, res, okChain);
			assertThat(res.getStatus()).isEqualTo(200);
			assertThat(res.getHeader("X-RateLimit-Limit")).isEqualTo("2");
			assertThat(res.getHeader("X-RateLimit-Remaining")).isEqualTo(Integer.toString(2 - i));
		}

		MockHttpServletRequest blockedReq = post("/starter.zip", "203.0.113.10");
		MockHttpServletResponse blockedRes = new MockHttpServletResponse();
		filter.doFilter(blockedReq, blockedRes, okChain);
		assertThat(blockedRes.getStatus()).isEqualTo(429);
		assertThat(blockedRes.getHeader("Retry-After")).isEqualTo("60");
		assertThat(blockedRes.getHeader("X-RateLimit-Remaining")).isEqualTo("0");
		JsonNode body = this.jsonMapper.readTree(blockedRes.getContentAsString());
		assertThat(body.path("code").asString()).isEqualTo("RATE_LIMITED");
		assertThat(body.path("requestId").asString()).isNotBlank();

		// 同一时间 IP B 正常放行
		MockHttpServletResponse ipBRes = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/generate/overlay", "203.0.113.20"), ipBRes, okChain);
		assertThat(ipBRes.getStatus()).isEqualTo(200);

		// IP A 的 /api/v1/preview 使用独立配额（3/min），不受 generate 耗尽影响
		MockHttpServletResponse previewRes = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/preview", "203.0.113.10"), previewRes, okChain);
		assertThat(previewRes.getStatus()).isEqualTo(200);
		assertThat(previewRes.getHeader("X-RateLimit-Limit")).isEqualTo("3");

		// 静态分片、元数据与健康检查完全跳过限流
		for (String path : new String[] { "/", "/healthz", "/api/v1/metadata", "/api/v1/bundles/boot/abc123456789.zip" }) {
			MockHttpServletRequest getReq = new MockHttpServletRequest("GET", path);
			getReq.addHeader(IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, "203.0.113.10");
			MockHttpServletResponse getRes = new MockHttpServletResponse();
			filter.doFilter(getReq, getRes, okChain);
			assertThat(getRes.getStatus()).isEqualTo(200);
			assertThat(getRes.getHeader("X-RateLimit-Limit")).isNull();
		}

		// 窗口期过后 IP A 自动恢复
		clock.advanceSeconds(60);
		MockHttpServletResponse recovered = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/generate/prepare", "203.0.113.10"), recovered, okChain);
		assertThat(recovered.getStatus()).isEqualTo(200);
	}

	@Test
	@DisplayName("IPv6 同 /64 网段轮换后缀归并同一限流桶")
	void ipv6SameSlash64SharesRateLimitBucket() throws Exception {
		MutableClock clock = new MutableClock(Instant.parse("2026-12-27T09:00:00Z"));
		IpRateLimitFilter filter = new IpRateLimitFilter(
				true, IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, 60, 1, 10, 1000,
				this.errorResponses, this.jsonMapper, clock);
		FilterChain okChain = (req, res) -> ((MockHttpServletResponse) res).setStatus(200);

		MockHttpServletResponse r1 = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/generate/prepare", "2409:8a00:1234:5678::1"), r1, okChain);
		assertThat(r1.getStatus()).isEqualTo(200);

		MockHttpServletResponse r2 = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/generate/prepare", "2409:8a00:1234:5678:abcd:ef01::99"), r2, okChain);
		assertThat(r2.getStatus()).isEqualTo(429);
	}

	@Test
	@DisplayName("/api/v1/preview/file 使用独立高频桶（默认 240/min），不挤占 /api/v1/preview 配额")
	void previewFileUsesDedicatedHigherRateLimitBucket() throws Exception {
		assertThat(this.ipRateLimitFilter.classify("/api/v1/preview")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview", 60));
		assertThat(this.ipRateLimitFilter.classify("/api/v1/preview/file")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview-file", 240));

		MutableClock clock = new MutableClock(Instant.parse("2026-12-27T09:00:00Z"));
		IpRateLimitFilter filter = new IpRateLimitFilter(
				true, IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, 60, 2, 2, 5, 1000,
				this.errorResponses, this.jsonMapper, clock);
		FilterChain okChain = (req, res) -> ((MockHttpServletResponse) res).setStatus(200);

		// 耗尽 /api/v1/preview (2/min)
		for (int i = 0; i < 2; i++) {
			MockHttpServletResponse res = new MockHttpServletResponse();
			filter.doFilter(post("/api/v1/preview", "198.51.100.5"), res, okChain);
			assertThat(res.getStatus()).isEqualTo(200);
			assertThat(res.getHeader("X-RateLimit-Limit")).isEqualTo("2");
		}
		MockHttpServletResponse previewBlocked = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/preview", "198.51.100.5"), previewBlocked, okChain);
		assertThat(previewBlocked.getStatus()).isEqualTo(429);

		// 同 IP 的 /api/v1/preview/file 走独立 preview-file 桶（5/min），连续 5 次成功，第 6 次才 429
		for (int i = 1; i <= 5; i++) {
			MockHttpServletResponse fileRes = new MockHttpServletResponse();
			filter.doFilter(post("/api/v1/preview/file", "198.51.100.5"), fileRes, okChain);
			assertThat(fileRes.getStatus()).isEqualTo(200);
			assertThat(fileRes.getHeader("X-RateLimit-Limit")).isEqualTo("5");
			assertThat(fileRes.getHeader("X-RateLimit-Remaining")).isEqualTo(Integer.toString(5 - i));
		}
		MockHttpServletResponse fileBlocked = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/preview/file", "198.51.100.5"), fileBlocked, okChain);
		assertThat(fileBlocked.getStatus()).isEqualTo(429);
		assertThat(fileBlocked.getHeader("Retry-After")).isEqualTo("60");
	}

	@Test
	@DisplayName("CorsFilter 注册在 IpRateLimitFilter 之前：跨域 429 短路仍带 CORS 头与 Retry-After 暴露，正常 200 不重复写头")
	void corsFilterWrapsRateLimited429AndAvoidsDuplicateHeadersOn200() throws Exception {
		assertThat(this.corsFilterRegistration.getOrder())
			.isGreaterThan(Ordered.HIGHEST_PRECEDENCE)
			.isLessThan(Ordered.HIGHEST_PRECEDENCE + 10);

		MutableClock clock = new MutableClock(Instant.parse("2026-12-27T09:00:00Z"));
		IpRateLimitFilter strictRateLimit = new IpRateLimitFilter(
				true, IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, 60, 1, 1, 1, 1000,
				this.errorResponses, this.jsonMapper, clock);
		MockMvc mvc = MockMvcBuilders.webAppContextSetup(this.wac)
			.addFilters(this.requestIdFilter, this.corsFilterRegistration.getFilter(), strictRateLimit)
			.build();

		// 1. 正常跨域 200 请求：单一 Access-Control-Allow-Origin，无重复
		MvcResult ok = mvc.perform(get("/api/v1/metadata")
				.header(HttpHeaders.ORIGIN, "http://localhost:3093"))
			.andExpect(status().isOk())
			.andReturn();
		assertThat(ok.getResponse().getHeaders(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN))
			.containsExactly("http://localhost:3093");

		// 2. 第 1 次 POST /api/v1/preview 放行（即使业务参数为空返回 400 也已消耗配额）
		mvc.perform(MockMvcRequestBuilders.post("/api/v1/preview")
				.header(HttpHeaders.ORIGIN, "http://localhost:3093")
				.header(IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, "198.51.100.99")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"projectType\":\"mobile-app\"}"))
			.andReturn();

		// 3. 第 2 次 POST /api/v1/preview 被 IpRateLimitFilter 短路返回 429，必须携带 CORS 与 Retry-After
		MvcResult limited = mvc.perform(MockMvcRequestBuilders.post("/api/v1/preview")
				.header(HttpHeaders.ORIGIN, "http://localhost:3093")
				.header(IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, "198.51.100.99")
				.contentType(MediaType.APPLICATION_JSON)
				.content("{\"projectType\":\"mobile-app\"}"))
			.andExpect(status().isTooManyRequests())
			.andReturn();
		assertThat(limited.getResponse().getHeaders(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN))
			.containsExactly("http://localhost:3093");
		assertThat(limited.getResponse().getHeader(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS))
			.contains("Retry-After")
			.contains("X-Request-Id")
			.contains("X-RateLimit-Limit")
			.contains("X-RateLimit-Remaining");
		assertThat(limited.getResponse().getHeader(HttpHeaders.RETRY_AFTER)).isEqualTo("60");
		assertThat(limited.getResponse().getHeader(RequestIds.HEADER)).isNotBlank();
		JsonNode err = this.jsonMapper.readTree(limited.getResponse().getContentAsString());
		assertThat(err.path("code").asString()).isEqualTo("RATE_LIMITED");
	}

	@Test
	@DisplayName("矩阵参数、百分号编码、点段与重复/尾部斜杠无法绕过或误分限流桶，非法 % 编码不抛异常")
	void matrixParametersAndPercentEncodingCannotBypassRateLimit() throws Exception {
		MutableClock clock = new MutableClock(Instant.parse("2026-12-27T09:00:00Z"));
		IpRateLimitFilter filter = new IpRateLimitFilter(
				true, IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, 60, 1, 1, 2, 1000,
				this.errorResponses, this.jsonMapper, clock);
		FilterChain okChain = (req, res) -> ((MockHttpServletResponse) res).setStatus(200);

		assertThat(filter.classify("/starter.zip;bypass=1")).isEqualTo(new IpRateLimitFilter.BucketSpec("gen", 1));
		assertThat(filter.classify("/starter%2ezip")).isEqualTo(new IpRateLimitFilter.BucketSpec("gen", 1));
		assertThat(filter.classify("/starter%2ezip;a=1")).isEqualTo(new IpRateLimitFilter.BucketSpec("gen", 1));
		assertThat(filter.classify("/api/v1/generate;a=1/prepare;b=2")).isEqualTo(new IpRateLimitFilter.BucketSpec("gen", 1));
		assertThat(filter.classify("/api/v1/preview;bypass=1")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview", 1));
		assertThat(filter.classify("/api/v1/%70review")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview", 1));
		assertThat(filter.classify("/api/v1/./foo/../%70review/")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview", 1));
		assertThat(filter.classify("//api//v1//preview/")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview", 1));
		assertThat(filter.classify("/api/v1/preview/file;bypass=1")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview-file", 2));
		assertThat(filter.classify("/api/v1/preview/%66ile")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview-file", 2));
		assertThat(filter.classify("/api/v1/preview;x=1/file;y=2/")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview-file", 2));
		// 非法 %ZZ 编码安全回落，不抛异常
		assertThat(filter.classify("/api/v1/%ZZinvalid")).isNull();
		assertThat(filter.classify("/api/v1/preview/%ZZ")).isEqualTo(new IpRateLimitFilter.BucketSpec("preview", 1));

		// 先正常打满 /api/v1/preview，再用矩阵参数与百分号编码绕过探针 -> 必须命中同一桶返回 429
		MockHttpServletResponse p1 = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/preview", "198.51.100.31"), p1, okChain);
		assertThat(p1.getStatus()).isEqualTo(200);

		MockHttpServletResponse p2 = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/preview;bypass=1", "198.51.100.31"), p2, okChain);
		assertThat(p2.getStatus()).isEqualTo(429);

		MockHttpServletResponse p3 = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/%70review", "198.51.100.31"), p3, okChain);
		assertThat(p3.getStatus()).isEqualTo(429);

		// /starter%2ezip 与 /starter.zip;bypass=1 共享 gen 桶
		MockHttpServletResponse g1 = new MockHttpServletResponse();
		filter.doFilter(post("/starter%2ezip;a=1", "198.51.100.31"), g1, okChain);
		assertThat(g1.getStatus()).isEqualTo(200);

		MockHttpServletResponse g2 = new MockHttpServletResponse();
		filter.doFilter(post("/starter.zip", "198.51.100.31"), g2, okChain);
		assertThat(g2.getStatus()).isEqualTo(429);

		// /api/v1/preview/%66ile 命中 preview-file 桶（2/min），而非误落 preview 桶
		MockHttpServletResponse f1 = new MockHttpServletResponse();
		filter.doFilter(post("/api/v1/preview/%66ile", "198.51.100.31"), f1, okChain);
		assertThat(f1.getStatus()).isEqualTo(200);
		assertThat(f1.getHeader("X-RateLimit-Limit")).isEqualTo("2");
	}

	@Test
	@DisplayName("非受信代理来源的 X-Mugsun-Client-IP 头被忽略，防止伪造头轮换绕过限流")
	void untrustedRemoteAddrCannotSpoofClientIpHeader() throws Exception {
		MutableClock clock = new MutableClock(Instant.parse("2026-12-27T09:00:00Z"));
		IpRateLimitFilter filter = new IpRateLimitFilter(
				true, IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, IpRateLimitFilter.DEFAULT_TRUSTED_PROXIES,
				60, 1, 1, 5, 1000, this.errorResponses, this.jsonMapper, clock);
		FilterChain okChain = (req, res) -> ((MockHttpServletResponse) res).setStatus(200);

		// 直连公网 IP 伪造不同 X-Mugsun-Client-IP -> 必须忽略头、按真实 remoteAddr 计入同一桶
		MockHttpServletRequest direct1 = post("/api/v1/preview", "1.1.1.1");
		direct1.setRemoteAddr("198.51.100.77");
		MockHttpServletResponse res1 = new MockHttpServletResponse();
		filter.doFilter(direct1, res1, okChain);
		assertThat(res1.getStatus()).isEqualTo(200);

		MockHttpServletRequest direct2 = post("/api/v1/preview", "2.2.2.2");
		direct2.setRemoteAddr("198.51.100.77");
		MockHttpServletResponse res2 = new MockHttpServletResponse();
		filter.doFilter(direct2, res2, okChain);
		assertThat(res2.getStatus()).isEqualTo(429);

		// 来自受信内网反代（10.0.1.5）则按 X-Mugsun-Client-IP 区分不同终端用户
		MockHttpServletRequest proxiedA = post("/api/v1/preview", "203.0.113.1");
		proxiedA.setRemoteAddr("10.0.1.5");
		MockHttpServletResponse proxiedResA = new MockHttpServletResponse();
		filter.doFilter(proxiedA, proxiedResA, okChain);
		assertThat(proxiedResA.getStatus()).isEqualTo(200);

		MockHttpServletRequest proxiedB = post("/api/v1/preview", "203.0.113.2");
		proxiedB.setRemoteAddr("10.0.1.5");
		MockHttpServletResponse proxiedResB = new MockHttpServletResponse();
		filter.doFilter(proxiedB, proxiedResB, okChain);
		assertThat(proxiedResB.getStatus()).isEqualTo(200);

		// 当 trustedProxies 置空时，即使 127.0.0.1 也不信任客户端 IP 头
		IpRateLimitFilter trustNone = new IpRateLimitFilter(
				true, IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, "",
				60, 1, 1, 5, 1000, this.errorResponses, this.jsonMapper, clock);
		assertThat(trustNone.isTrustedProxy("127.0.0.1")).isFalse();
	}

	@Test
	@DisplayName("429 RATE_LIMITED 响应直接按请求头 Accept-Language 返回中英文文案，不受 JVM 默认 Locale 干扰")
	void rateLimited429RespectsAcceptLanguageHeaderRegardlessOfJvmLocale() throws Exception {
		MutableClock clock = new MutableClock(Instant.parse("2026-12-27T09:00:00Z"));
		IpRateLimitFilter filter = new IpRateLimitFilter(
				true, IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, 60, 1, 1, 5, 1000,
				this.errorResponses, this.jsonMapper, clock);
		FilterChain okChain = (req, res) -> ((MockHttpServletResponse) res).setStatus(200);

		// 先消耗唯一配额
		filter.doFilter(post("/api/v1/preview", "198.51.100.88"), new MockHttpServletResponse(), okChain);

		Locale prevHolder = LocaleContextHolder.getLocale();
		Locale prevJvm = Locale.getDefault();
		try {
			// 模拟 Linux/Docker 英文 JVM 环境
			Locale.setDefault(Locale.US);
			LocaleContextHolder.setLocale(Locale.ENGLISH);

			MockHttpServletRequest zhReq = post("/api/v1/preview", "198.51.100.88");
			zhReq.addHeader(HttpHeaders.ACCEPT_LANGUAGE, "zh-CN,zh;q=0.9,en;q=0.8");
			MockHttpServletResponse zhRes = new MockHttpServletResponse();
			filter.doFilter(zhReq, zhRes, okChain);
			assertThat(zhRes.getStatus()).isEqualTo(429);
			String zhMsg = this.jsonMapper.readTree(zhRes.getContentAsString()).path("message").asString();
			assertThat(zhMsg).contains("当前生成请求过多").contains("60");

			MockHttpServletRequest enReq = post("/api/v1/preview", "198.51.100.88");
			enReq.addHeader(HttpHeaders.ACCEPT_LANGUAGE, "en-US,en;q=0.9");
			MockHttpServletResponse enRes = new MockHttpServletResponse();
			filter.doFilter(enReq, enRes, okChain);
			assertThat(enRes.getStatus()).isEqualTo(429);
			String enMsg = this.jsonMapper.readTree(enRes.getContentAsString()).path("message").asString();
			assertThat(enMsg).contains("Too many").contains("60");
		}
		finally {
			Locale.setDefault(prevJvm);
			LocaleContextHolder.setLocale(prevHolder);
		}
	}

	@Test
	@DisplayName("SecurityHeadersFilter 为所有响应附带安全头且不与 /starter.zip 重复写 nosniff")
	void securityHeadersAppliedWithoutDuplication() throws Exception {
		MockMvc mvc = MockMvcBuilders.webAppContextSetup(this.wac)
			.addFilters(this.requestIdFilter, this.securityHeadersFilter, this.corsFilterRegistration.getFilter())
			.build();

		MvcResult meta = mvc.perform(get("/api/v1/metadata"))
			.andExpect(status().isOk())
			.andReturn();
		assertThat(meta.getResponse().getHeaders("X-Content-Type-Options")).containsExactly("nosniff");
		assertThat(meta.getResponse().getHeader("X-Frame-Options")).isEqualTo("DENY");
		assertThat(meta.getResponse().getHeader("Referrer-Policy")).isEqualTo("strict-origin-when-cross-origin");

		MvcResult zip = mvc.perform(get("/starter.zip")
				.param("type", "starter-service")
				.param("starters", "web"))
			.andExpect(status().isOk())
			.andReturn();
		assertThat(zip.getResponse().getHeaders("X-Content-Type-Options")).containsExactly("nosniff");
		assertThat(zip.getResponse().getHeader("X-Frame-Options")).isEqualTo("DENY");
		assertThat(zip.getResponse().getHeader("Referrer-Policy")).isEqualTo("strict-origin-when-cross-origin");
	}

	private static MockHttpServletRequest post(String uri, String clientIp) {
		MockHttpServletRequest req = new MockHttpServletRequest("POST", uri);
		req.addHeader(IpRateLimitFilter.DEFAULT_CLIENT_IP_HEADER, clientIp);
		return req;
	}

	private static final class MutableClock extends Clock {

		private final AtomicReference<Instant> current;

		MutableClock(Instant initial) {
			this.current = new AtomicReference<>(initial);
		}

		void advanceSeconds(long seconds) {
			this.current.updateAndGet((i) -> i.plusSeconds(seconds));
		}

		@Override
		public ZoneId getZone() {
			return ZoneId.of("UTC");
		}

		@Override
		public Clock withZone(ZoneId zone) {
			return this;
		}

		@Override
		public Instant instant() {
			return this.current.get();
		}

	}

}
