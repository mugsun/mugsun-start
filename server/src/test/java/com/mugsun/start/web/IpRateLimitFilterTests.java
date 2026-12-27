package com.mugsun.start.web;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.concurrent.atomic.AtomicReference;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
class IpRateLimitFilterTests {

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
