package com.mugsun.start.config;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Locale;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.servlet.LocaleResolver;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;

/**
 * Web 层全局配置：CORS 白名单、{@code Accept-Language} 简体中文/英文解析与可选单容器 SPA 静态资源托管。
 */
@Configuration(proxyBeanMethods = false)
public class WebConfig implements WebMvcConfigurer {

	private static final String[] EXPOSED_HEADERS = {
			HttpHeaders.CONTENT_DISPOSITION,
			HttpHeaders.ETAG,
			"X-Request-Id",
			HttpHeaders.RETRY_AFTER,
			"Server-Timing",
			"X-RateLimit-Limit",
			"X-RateLimit-Remaining"
	};

	private static final List<String> ALLOWED_METHODS = List.of("GET", "POST", "OPTIONS", "HEAD");

	private final MugsunStartProperties properties;

	public WebConfig(MugsunStartProperties properties) {
		this.properties = properties;
	}

	/**
	 * 在 {@link com.mugsun.start.web.IpRateLimitFilter}（{@code HIGHEST_PRECEDENCE + 10}）之前注册
	 * {@link CorsFilter}（{@code HIGHEST_PRECEDENCE + 5}），确保 429 限流短路响应同样携带
	 * {@code Access-Control-Allow-Origin} 与 {@code Access-Control-Expose-Headers: Retry-After}。
	 */
	@Bean
	public FilterRegistrationBean<CorsFilter> corsFilterRegistration() {
		UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
		List<String> origins = this.properties.getCors().allowedOriginList();
		if (!origins.isEmpty()) {
			CorsConfiguration config = new CorsConfiguration();
			config.setAllowedOrigins(origins);
			config.setAllowedMethods(ALLOWED_METHODS);
			config.setAllowedHeaders(List.of("*"));
			config.setExposedHeaders(List.of(EXPOSED_HEADERS));
			config.setMaxAge(3600L);
			source.registerCorsConfiguration("/**", config);
		}
		FilterRegistrationBean<CorsFilter> registration = new FilterRegistrationBean<>(new CorsFilter(source));
		registration.setOrder(Ordered.HIGHEST_PRECEDENCE + 5);
		return registration;
	}

	@Override
	public void addCorsMappings(CorsRegistry registry) {
		List<String> origins = this.properties.getCors().allowedOriginList();
		if (origins.isEmpty()) {
			return;
		}
		registry.addMapping("/**")
			.allowedOrigins(origins.toArray(String[]::new))
			.allowedMethods(ALLOWED_METHODS.toArray(String[]::new))
			.allowedHeaders("*")
			.exposedHeaders(EXPOSED_HEADERS)
			.maxAge(3600);
	}

	@Override
	public void addViewControllers(ViewControllerRegistry registry) {
		if (resolveStaticIndex() != null) {
			registry.addViewController("/").setViewName("forward:/index.html");
		}
	}

	@Override
	public void addResourceHandlers(ResourceHandlerRegistry registry) {
		Path indexHtml = resolveStaticIndex();
		if (indexHtml == null) {
			return;
		}
		Path root = indexHtml.getParent();
		String location = root.toUri().toString();
		if (!location.endsWith("/")) {
			location = location + "/";
		}
		Resource indexResource = new FileSystemResource(indexHtml);
		registry.addResourceHandler("/assets/**")
			.addResourceLocations(location + "assets/")
			.setCacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());
		registry.addResourceHandler("/**")
			.addResourceLocations(location)
			.setCacheControl(CacheControl.noCache())
			.resourceChain(true)
			.addResolver(new PathResourceResolver() {
				@Override
				protected Resource getResource(String resourcePath, Resource locationResource) throws IOException {
					if (isApiPath(resourcePath)) {
						return null;
					}
					if (resourcePath == null || resourcePath.isBlank()) {
						return indexResource;
					}
					Resource requested = super.getResource(resourcePath, locationResource);
					if (requested != null && requested.exists() && requested.isReadable()) {
						return requested;
					}
					return indexResource;
				}
			});
	}

	private Path resolveStaticIndex() {
		String staticDir = this.properties.getStaticDir();
		if (staticDir == null || staticDir.isBlank()) {
			return null;
		}
		Path root = Path.of(staticDir).toAbsolutePath().normalize();
		Path indexHtml = root.resolve("index.html");
		return Files.isRegularFile(indexHtml) ? indexHtml : null;
	}

	private static boolean isApiPath(String path) {
		if (path == null) {
			return false;
		}
		String p = path.startsWith("/") ? path.substring(1) : path;
		return p.equals("api") || p.startsWith("api/")
				|| p.equals("starter.zip") || p.startsWith("starter.")
				|| p.equals("healthz") || p.equals("error");
	}

	/**
	 * 按请求头 {@code Accept-Language} 解析中英文语言，供 Spring MVC {@link LocaleResolver}
	 * 与前置过滤器（如 {@link com.mugsun.start.web.IpRateLimitFilter}）复用，避免受 JVM 默认 Locale 影响。
	 */
	public static Locale resolveAcceptLanguage(HttpServletRequest request) {
		if (request == null) {
			return Locale.SIMPLIFIED_CHINESE;
		}
		String header = request.getHeader(HttpHeaders.ACCEPT_LANGUAGE);
		if (header == null || header.isBlank()) {
			return Locale.SIMPLIFIED_CHINESE;
		}
		try {
			List<Locale.LanguageRange> ranges = Locale.LanguageRange.parse(header);
			for (Locale.LanguageRange range : ranges) {
				String tag = range.getRange().toLowerCase(Locale.ROOT);
				if ("en".equals(tag) || tag.startsWith("en-")) {
					return Locale.ENGLISH;
				}
				if ("zh".equals(tag) || tag.startsWith("zh-")) {
					return Locale.SIMPLIFIED_CHINESE;
				}
			}
		}
		catch (IllegalArgumentException ignored) {
			// 非法 Accept-Language 头时回落默认中文
		}
		return Locale.SIMPLIFIED_CHINESE;
	}

	@Bean
	public LocaleResolver localeResolver() {
		return new LocaleResolver() {
			@Override
			public Locale resolveLocale(HttpServletRequest request) {
				return resolveAcceptLanguage(request);
			}

			@Override
			public void setLocale(HttpServletRequest request, HttpServletResponse response, Locale locale) {
				// 无状态服务不支持修改会话语言
			}
		};
	}

}
