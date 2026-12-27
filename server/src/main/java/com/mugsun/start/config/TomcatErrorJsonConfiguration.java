package com.mugsun.start.config;

import java.io.IOException;
import java.io.OutputStream;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import com.mugsun.start.web.ErrorCode;
import com.mugsun.start.web.ErrorResponses;
import com.mugsun.start.web.FieldProblem;
import com.mugsun.start.web.RequestIds;
import org.apache.catalina.Container;
import org.apache.catalina.Context;
import org.apache.catalina.Lifecycle;
import org.apache.catalina.Valve;
import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.ErrorReportValve;
import org.apache.coyote.ActionCode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.i18n.LocaleContextHolder;
import org.springframework.http.HttpHeaders;
import tools.jackson.databind.json.JsonMapper;

/**
 * 替换 Tomcat 默认 {@link ErrorReportValve}，确保容器层直接拒绝的畸形请求也返回统一 JSON 错误体与 {@code X-Request-Id}。
 */
@Configuration(proxyBeanMethods = false)
public class TomcatErrorJsonConfiguration {

	@Bean
	public WebServerFactoryCustomizer<TomcatServletWebServerFactory> jsonErrorReportValveCustomizer(
			ObjectProvider<ErrorResponses> errors, JsonMapper jsonMapper) {
		return (factory) -> factory.addContextCustomizers((context) -> context.addLifecycleListener((event) -> {
			if (Lifecycle.BEFORE_START_EVENT.equals(event.getType())) {
				replaceErrorReportValve(context, new JsonErrorReportValve(errors, jsonMapper));
			}
		}));
	}

	static void replaceErrorReportValve(Context context, JsonErrorReportValve replacement) {
		Container host = context.getParent();
		if (host == null) {
			return;
		}
		for (Valve valve : host.getPipeline().getValves()) {
			if (valve instanceof JsonErrorReportValve) {
				return;
			}
			if (valve instanceof ErrorReportValve) {
				host.getPipeline().removeValve(valve);
			}
		}
		host.getPipeline().addValve(replacement);
	}

	static class JsonErrorReportValve extends ErrorReportValve {

		private static final Logger log = LoggerFactory.getLogger(JsonErrorReportValve.class);

		private final ObjectProvider<ErrorResponses> errors;

		private final JsonMapper jsonMapper;

		JsonErrorReportValve(ObjectProvider<ErrorResponses> errors, JsonMapper jsonMapper) {
			this.errors = errors;
			this.jsonMapper = jsonMapper;
			setShowReport(false);
			setShowServerInfo(false);
		}

		@Override
		protected void report(Request request, Response response, Throwable throwable) {
			int status = response.getStatus();
			if (status < 400 || response.getContentWritten() > 0 || !response.setErrorReported()) {
				return;
			}
			AtomicBoolean ioAllowed = new AtomicBoolean(false);
			response.getCoyoteResponse().action(ActionCode.IS_IO_ALLOWED, ioAllowed);
			if (!ioAllowed.get()) {
				return;
			}
			ErrorResponses responses = this.errors.getIfAvailable();
			if (responses == null) {
				super.report(request, response, throwable);
				return;
			}
			Object existing = request.getAttribute(RequestIds.ATTRIBUTE);
			String id = (existing != null) ? existing.toString() : RequestIds.ulid();
			Locale previous = LocaleContextHolder.getLocale();
			try {
				Locale reqLocale = request.getLocale();
				Locale effective = (reqLocale != null && "en".equalsIgnoreCase(reqLocale.getLanguage()))
						? Locale.ENGLISH : Locale.SIMPLIFIED_CHINESE;
				LocaleContextHolder.setLocale(effective);
				request.setAttribute(RequestIds.ATTRIBUTE, id);
				ErrorCode code = ErrorResponses.codeFor(status);
				Long retry = ErrorResponses.retryAfter(code, null);
				Object[] args = (code == ErrorCode.INVALID_PARAMETER) ? null
						: (retry != null) ? new Object[] { retry.toString() } : new Object[0];
				List<FieldProblem> problems = (code == ErrorCode.INVALID_PARAMETER)
						? List.of(new FieldProblem("request", "invalid")) : List.of();
				Map<String, Object> body = responses.body(code, problems, args, id);
				if (retry != null) {
					response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(retry));
				}
				byte[] bytes = this.jsonMapper.writeValueAsBytes(body);
				response.setContentType(ErrorResponses.JSON_UTF8.toString());
				response.setHeader(RequestIds.HEADER, id);
				response.setContentLength(bytes.length);
				OutputStream out = response.getOutputStream();
				out.write(bytes);
				response.finishResponse();
				log.info("Tomcat 层拒绝请求 requestId={} status={}", id, status);
			}
			catch (IOException | IllegalStateException ex) {
				log.debug("写容器层错误 JSON 失败 requestId={}", id, ex);
			}
			finally {
				LocaleContextHolder.setLocale(previous);
			}
		}

	}

}
