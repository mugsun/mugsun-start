package com.mugsun.start.generator;

import java.io.IOException;
import java.io.InputStream;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * 加载内置 Maven Wrapper 资源，写入独立业务服务产物（保持 {@code mvnw} 可执行）。
 */
@Component
public class MavenWrapperResources {

	private final byte[] mvnw;

	private final byte[] mvnwCmd;

	private final byte[] properties;

	public MavenWrapperResources() {
		this.mvnw = load("wrapper/mvnw");
		this.mvnwCmd = load("wrapper/mvnw.cmd");
		this.properties = load("wrapper/.mvn/wrapper/maven-wrapper.properties");
	}

	public byte[] mvnw() {
		return this.mvnw;
	}

	public byte[] mvnwCmd() {
		return this.mvnwCmd;
	}

	public byte[] properties() {
		return this.properties;
	}

	private static byte[] load(String path) {
		ClassPathResource resource = new ClassPathResource(path);
		try (InputStream in = resource.getInputStream()) {
			return in.readAllBytes();
		}
		catch (IOException ex) {
			throw new IllegalStateException("Missing embedded wrapper resource: " + path, ex);
		}
	}

}
