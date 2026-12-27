package com.mugsun.start;

import com.mugsun.start.config.MugsunStartProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;

/**
 * Mugsun Start 无状态项目脚手架生成服务入口。
 */
@SpringBootApplication
@EnableConfigurationProperties(MugsunStartProperties.class)
public class MugsunStartApplication {

	public static void main(String[] args) {
		SpringApplication.run(MugsunStartApplication.class, args);
	}

}
