package com.mugsun.start.generator;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import com.mugsun.start.TemplateFixtures;
import com.mugsun.start.catalog.CatalogRepository;
import com.mugsun.start.config.MugsunStartProperties;
import com.mugsun.start.model.VirtualProject;
import com.mugsun.start.request.GenerateRequest;
import com.mugsun.start.request.GenerateRequestValidator;
import com.mugsun.start.request.ResolvedGenerateRequest;
import com.mugsun.start.source.ArchiveExtractor;
import com.mugsun.start.source.SourceArchive;
import com.mugsun.start.source.SourceArchiveProvider;
import com.mugsun.start.source.SourceEntry;
import com.mugsun.start.web.GenerationGuard;
import com.mugsun.start.web.MugsunRequestException;
import com.mugsun.start.web.StarterDownloadController;
import com.mugsun.start.web.StaticBundleController;
import com.mugsun.start.zip.StaticBundleService;
import com.mugsun.start.zip.StaticZipEntryCache;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import static com.mugsun.start.TemplateFixtures.createTarGz;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
class SourceArchiveAndSlicersTests {

	@Autowired
	private CatalogRepository catalogRepository;

	@Autowired
	private GenerateRequestValidator validator;

	@Autowired
	private BootPlatformSlicer bootPlatformSlicer;

	@Autowired
	private PcFrontendSlicer pcFrontendSlicer;

	@Autowired
	private AppClientSlicer appClientSlicer;

	@Autowired
	private ProjectGeneratorService projectGeneratorService;

	@Autowired
	private JsonMapper jsonMapper;

	@Test
	@DisplayName("SourceArchiveProvider 支持 local-dir、archive-dir（含 SHA-256 校验与 Tar-Slip 防护）与 remote-url")
	void allThreeSourceModesAndTarSlipGuard(@TempDir Path tmp) throws Exception {
		// 1. local-dir: 过滤 .git / target / node_modules / .env.local / config/application-local.yml
		Path localBoot = tmp.resolve("local-boot");
		writeFile(localBoot.resolve("pom.xml"), "<project/>");
		writeFile(localBoot.resolve("mvnw"), "#!/bin/sh\n");
		writeFile(localBoot.resolve(".git/HEAD"), "ref: refs/heads/main");
		writeFile(localBoot.resolve("target/app.jar"), "bin");
		writeFile(localBoot.resolve("config/application-local.yml"), "secret: 123");
		writeFile(localBoot.resolve(".env.local"), "SECRET=1");
		writeFile(localBoot.resolve("logs/dev.log"), "line");

		MugsunStartProperties localProps = new MugsunStartProperties();
		localProps.getSources().setMode("local-dir");
		localProps.getSources().getBoot().setLocalDir(localBoot.toString());
		SourceArchiveProvider localProvider = new SourceArchiveProvider(localProps, this.catalogRepository);
		SourceArchive localArchive = localProvider.getArchive("boot");
		assertThat(localArchive.isReady()).isTrue();
		assertThat(localArchive.listEntries()).extracting((e) -> e.path()).containsExactly("mvnw", "pom.xml");
		assertThat(localArchive.listEntries().get(0).executable()).isTrue();

		// 2. archive-dir + SHA-256 校验（正确通过，错误 fail-closed）
		Path archiveDir = tmp.resolve("archives");
		Files.createDirectories(archiveDir);
		Path tarGz = archiveDir.resolve("mugsun-boot-1.1.0.tar.gz");
		createTarGz(tarGz, "mugsun-boot-1.1.0/", java.util.Map.of(
				"pom.xml", "<project/>",
				"mvnw", "#!/bin/sh\n",
				"config/application-local.yml", "leaked: true"));
		String validSha = ArchiveExtractor.sha256Hex(tarGz);

		MugsunStartProperties archProps = new MugsunStartProperties();
		archProps.getSources().setMode("archive-dir");
		archProps.getSources().setArchiveDir(archiveDir.toString());
		archProps.getSources().setCacheDir(tmp.resolve("cache1").toString());
		archProps.getSources().getBoot().setSha256(validSha);
		SourceArchiveProvider archProvider = new SourceArchiveProvider(archProps, this.catalogRepository);
		assertThat(archProvider.getArchive("boot").isReady()).isTrue();
		assertThat(archProvider.getArchive("boot").listEntries())
			.extracting((e) -> e.path()).containsExactly("mvnw", "pom.xml");

		// 篡改 SHA-256 -> fail-closed (ready=false)
		archProps.getSources().getBoot().setSha256("0".repeat(64));
		SourceArchiveProvider badShaProvider = new SourceArchiveProvider(archProps, this.catalogRepository);
		assertThat(badShaProvider.getArchive("boot").isReady()).isFalse();

		// Tar-Slip 归档拒绝
		Path evilTar = tmp.resolve("evil.tar.gz");
		createTarGz(evilTar, "", java.util.Map.of("../escape.txt", "pwn"));
		assertThatThrownBy(() -> ArchiveExtractor.extractTarGz(evilTar, tmp.resolve("evil-out")))
			.isInstanceOf(IOException.class);

		// 3. remote-url（通过本机 JDK HttpServer 提供 tar.gz）
		byte[] tarBytes = Files.readAllBytes(tarGz);
		HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
		server.createContext("/mugsun-boot-1.1.0.tar.gz", (ex) -> {
			ex.sendResponseHeaders(200, tarBytes.length);
			try (OutputStream os = ex.getResponseBody()) {
				os.write(tarBytes);
			}
		});
		server.start();
		try {
			MugsunStartProperties remoteProps = new MugsunStartProperties();
			remoteProps.getSources().setMode("remote-url");
			remoteProps.getSources().setCacheDir(tmp.resolve("cache-remote").toString());
			remoteProps.getSources().getBoot().setUrl("http://127.0.0.1:" + server.getAddress().getPort()
					+ "/mugsun-boot-1.1.0.tar.gz");
			remoteProps.getSources().getBoot().setSha256(validSha);
			SourceArchiveProvider remoteProvider = new SourceArchiveProvider(remoteProps, this.catalogRepository);
			SourceArchive remoteArchive = remoteProvider.getArchive("boot");
			assertThat(remoteArchive.isReady()).isTrue();
			assertThat(remoteArchive.mode()).isEqualTo("release");
			assertThat(remoteArchive.listEntries()).extracting((e) -> e.path()).containsExactly("mvnw", "pom.xml");
		}
		finally {
			server.stop(0);
		}
	}

	@Test
	@DisplayName("PcFrontendSlicer 从四模块快照移除规划中的 cloud、未选模块重依赖且绝不删除 vite-plugin-static-copy")
	void pcFourModuleSnapshotExcludesCloudAndProtectsViteStaticCopy(@TempDir Path tmp) throws Exception {
		Path pcRoot = tmp.resolve("pc");
		writeFile(pcRoot.resolve("package.json"), """
				{
				  "name": "mugsun-pc",
				  "dependencies": {
				    "vue": "^3.5.21",
				    "cesium": "^1.144.0",
				    "ol": "^10.10.0",
				    "gcoord": "^1.0.7",
				    "@mugsun/track-web": "1.0.0",
				    "rrweb-player": "^2.1.1",
				    "source-map-js": "^1.2.1",
				    "vue-element-plus-x": "^2.0.3",
				    "@vue-flow/core": "^1.48.1"
				  },
				  "devDependencies": {
				    "vite": "^7.3.8",
				    "vite-plugin-static-copy": "^4.1.1"
				  }
				}
				""");
		writeFile(pcRoot.resolve("index.html"), "<head><title>Mugsun 管理平台</title></head>");
		writeFile(pcRoot.resolve("src/config/index.ts"), "const appConfig = { systemInfo: { name: 'Mugsun' } }");
		writeFile(pcRoot.resolve(".env"), "VITE_PORT = 3006\nVITE_ENABLE_CLOUD = true\nVITE_ENABLE_GIS = true\nVITE_ENABLE_TRACK = true\nVITE_ENABLE_AI = true\n");
		writeFile(pcRoot.resolve(".env.development"), "VITE_ENABLE_CLOUD=true\nVITE_API_PROXY_URL = http://localhost:8080\n");
		writeFile(pcRoot.resolve("modules/gis/index.ts"), "export {}");
		writeFile(pcRoot.resolve("modules/track/index.ts"), "export {}");
		writeFile(pcRoot.resolve("modules/ai/index.ts"), "export {}");
		writeFile(pcRoot.resolve(".env.production"), "VITE_ENABLE_CLOUD=true\nexport VITE_ENABLE_CLOUD = true\n");
		writeFile(pcRoot.resolve("modules/cloud/index.ts"), "export {}");
		writeFile(pcRoot.resolve("tests/unit/cloud/api.test.ts"), "export {}");

		MugsunStartProperties props = new MugsunStartProperties();
		TemplateFixtures.pc(pcRoot);
		props.getSources().getPc().setLocalDir(pcRoot.toString());
		SourceArchive pcArchive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("pc");

		GenerateRequest raw = new GenerateRequest();
		raw.setProjectType("fullstack");
		raw.setArtifactId("acme-erp");
		raw.setName("Acme ERP");
		raw.setModules(List.of("ai"));
		ResolvedGenerateRequest req = this.validator.validateAndResolve(raw);

		VirtualProject project = new VirtualProject("acme-erp", "fullstack");
		this.pcFrontendSlicer.sliceInto(req, pcArchive, project, "frontend/");

		assertThat(project.contains("frontend/modules/gis/index.ts")).isFalse();
		assertThat(project.contains("frontend/modules/track/index.ts")).isFalse();
		assertThat(project.contains("frontend/modules/ai/index.ts")).isTrue();
		assertThat(project.contains("frontend/modules/cloud/index.ts")).isFalse();
		assertThat(project.contains("frontend/tests/unit/cloud/api.test.ts")).isFalse();
		assertThat(project.readText("frontend/.env")).contains("VITE_ENABLE_CLOUD = false");
		assertThat(project.readText("frontend/.env.development")).contains("VITE_ENABLE_CLOUD=false");
		assertThat(project.readText("frontend/.env.production"))
			.startsWith("VITE_ENABLE_CLOUD=false\nexport VITE_ENABLE_CLOUD = false\n");

		JsonNode pkg = this.jsonMapper.readTree(project.readText("frontend/package.json"));
		assertThat(pkg.path("name").asString()).isEqualTo("acme-erp-pc");
		assertThat(pkg.path("dependencies").has("cesium")).isFalse();
		assertThat(pkg.path("dependencies").has("ol")).isFalse();
		assertThat(pkg.path("dependencies").has("gcoord")).isFalse();
		assertThat(pkg.path("dependencies").has("rrweb-player")).isFalse();
		assertThat(pkg.path("dependencies").has("vue-element-plus-x")).isTrue();
		assertThat(pkg.path("devDependencies").has("vite-plugin-static-copy")).isTrue();

		assertThat(project.readText("frontend/index.html")).contains("<title>Acme ERP</title>");
		assertThat(project.readText("frontend/src/config/index.ts")).contains("name: 'Acme ERP'");
		assertThat(project.readText("frontend/.env"))
			.contains("VITE_ENABLE_GIS = false")
			.contains("VITE_ENABLE_TRACK = false")
			.contains("VITE_ENABLE_AI = true");
	}

	@Test
	@DisplayName("AppClientSlicer 完整复现 init-app.mjs 替换规则并隔离 DEV/PROD 配置块")
	void appClientSlicerMatchesInitAppContract(@TempDir Path tmp) throws Exception {
		Path appRoot = tmp.resolve("app");
		writeFile(appRoot.resolve("manifest.json"), """
				{
					// JSONC comment
					"name": "mugsun-app",
					"appid": "__UNI__MUGSUN00",
					"mp-weixin": {
						"appid": "",
					}
				}
				""");
		writeFile(appRoot.resolve("pages.json"), """
				{
					"globalStyle": {
						"navigationBarTitleText": "Mugsun App"
						// #ifdef MP-WEIXIN
						, "usingComponents": {}
						// #endif
					}
				}
				""");
		writeFile(appRoot.resolve("index.html"), "<html><head><title>Mugsun App</title></head></html>");
		TemplateFixtures.app(appRoot);
		writeFile(appRoot.resolve("core/hooks/useDeepLink.ts"),
				"const CUSTOM_SCHEME_RE = /^(?:mugsun|app):\\/\\/(.*)$/i\n");
		writeFile(appRoot.resolve("tests/v3-features.test.mjs"), """
				const r1 = parseDeepLink('mugsun://subpackages/common/detail?id=1001&source=feed')
				const r3 = parseDeepLink('https://docs.mugsun.com/uniappx/')
				""");
		writeFile(appRoot.resolve("tests/router-storage-security.test.mjs"),
				"assert.equal(validateExternalUrl('https://docs.mugsun.com/uniappx/').ok, true)\n");
		writeFile(appRoot.resolve("scripts/doctor.mjs"), """
				let symlinkStatus = isWin ? 'warn' : 'fail'
				let symlinkDetail = '缺失'
				""");
		writeFile(appRoot.resolve("harmony-configs/AppScope/app.example.json5"),
				"{\n  \"app\": {\n    \"bundleName\": \"com.example.demo\",\n    \"vendor\": \"demo\"\n  }\n}\n");
		writeFile(appRoot.resolve("config/env.ts"), """
				const DEV_CONFIG = {
					appName: 'Mugsun App',
					adapter: 'mock',
					apiBaseUrl: 'https://mock.mugsun.local',
					restBaseUrl: 'http://127.0.0.1:8080/api',
					bootBaseUrl: 'http://127.0.0.1:8080',
					storagePrefix: 'ms_app_',
					allowedWebviewHosts: ['beian.miit.gov.cn', 'docs.mugsun.com', 'github.com'],
					features: { devTools: false }
				}
				const PROD_CONFIG = {
					...DEV_CONFIG,
					adapter: 'mugsun-boot',
					apiBaseUrl: 'https://api.example.com',
					restBaseUrl: 'https://api.example.com/api',
					bootBaseUrl: 'https://api.example.com',
					allowedWebviewHosts: ['beian.miit.gov.cn'],
					features: { devTools: true }
				}
				""");
		writeFile(appRoot.resolve("config/compliance.ts"), """
				const COMPLIANCE_CONFIG = {
					appDisplayName: 'Mugsun App',
					companyName: 'Mugsun Open Source',
					icpNumber: '待填写',
					contactEmail: 'support@example.com',
					shareBaseUrl: 'https://api.example.com/share'
				}
				""");

		MugsunStartProperties props = new MugsunStartProperties();
		props.getSources().getApp().setLocalDir(appRoot.toString());
		SourceArchive appArchive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("app");

		GenerateRequest raw = new GenerateRequest();
		raw.setProjectType("mobile-app");
		GenerateRequest.AppOptions opts = new GenerateRequest.AppOptions();
		opts.setAppName("星辰商城");
		opts.setAppSlug("star-shop");
		opts.setAdapter("mugsun-boot");
		opts.setApiBaseUrl("https://api.starshop.cn");
		opts.setWxAppId("wx1234567890abcdef");
		opts.setDcloudAppId("__UNI__7654321");
		opts.setHarmonyBundleName("cn.starshop.app");
		opts.setCompanyName("星辰科技有限公司");
		opts.setIcpNumber("京ICP备2026000001号-1A");
		opts.setContactEmail("support@starshop.cn");
		opts.setCleanDemo(true);
		raw.setAppOptions(opts);
		ResolvedGenerateRequest req = this.validator.validateAndResolve(raw);

		VirtualProject project = new VirtualProject("star-shop", "mobile-app");
		this.appClientSlicer.sliceInto(req, appArchive, project, "", false);

		JsonNode manifest = this.jsonMapper.readTree(project.readText("manifest.json"));
		assertThat(manifest.path("name").asString()).isEqualTo("星辰商城");
		assertThat(manifest.path("appid").asString()).isEqualTo("__UNI__7654321");
		assertThat(manifest.path("mp-weixin").path("appid").asString()).isEqualTo("wx1234567890abcdef");

		assertThat(project.readText("pages.json"))
			.contains("\"navigationBarTitleText\": \"星辰商城\"")
			.contains("// #ifdef MP-WEIXIN");
		assertThat(project.readText("index.html")).contains("<title>星辰商城</title>");
		assertThat(this.jsonMapper.readTree(project.readText("package.json")).path("name").asString())
			.isEqualTo("star-shop");
		assertThat(project.readText("core/hooks/useDeepLink.ts"))
			.contains("const CUSTOM_SCHEME_RE = /^(?:starshop|app):\\/\\/(.*)$/i");

		JsonNode harmony = this.jsonMapper.readTree(project.readText("harmony-configs/AppScope/app.json5"));
		assertThat(harmony.path("app").path("bundleName").asString()).isEqualTo("cn.starshop.app");
		assertThat(harmony.path("app").path("vendor").asString()).isEqualTo("star-shop");

		String envTs = project.readText("config/env.ts");
		assertThat(envTs).contains("storagePrefix: 'star_shop_'");
		assertThat(envTs).contains("adapter: 'mugsun-boot'");
		// DEV_CONFIG 保留本地地址、清理 demo 域名、保持 devTools: true
		String devPart = envTs.substring(envTs.indexOf("const DEV_CONFIG"), envTs.indexOf("const PROD_CONFIG"));
		assertThat(devPart).contains("bootBaseUrl: 'http://127.0.0.1:8080'")
			.doesNotContain("docs.mugsun.com", "github.com")
			.contains("devTools: true");
		// PROD_CONFIG 写入生产域名、加入主机白名单、锁定 devTools: false
		String prodPart = envTs.substring(envTs.indexOf("const PROD_CONFIG"));
		assertThat(prodPart).contains("apiBaseUrl: 'https://api.starshop.cn'")
			.contains("restBaseUrl: 'https://api.starshop.cn/api'")
			.contains("'api.starshop.cn'")
			.contains("devTools: false");

		String complianceTs = project.readText("config/compliance.ts");
		assertThat(complianceTs).contains("appDisplayName: '星辰商城'")
			.contains("companyName: '星辰科技有限公司'")
			.contains("icpNumber: '京ICP备2026000001号-1A'")
			.contains("contactEmail: 'support@starshop.cn'")
			.contains("shareBaseUrl: 'https://api.starshop.cn/share'");

		assertThat(project.readText("tests/v3-features.test.mjs"))
			.contains("parseDeepLink('starshop://subpackages/common/detail?id=1001&source=feed')")
			.contains("parseDeepLink('https://beian.miit.gov.cn/uniappx/')")
			.doesNotContain("mugsun://", "docs.mugsun.com");
		assertThat(project.readText("tests/router-storage-security.test.mjs"))
			.contains("https://beian.miit.gov.cn/uniappx/");
		assertThat(project.readText("scripts/doctor.mjs"))
			.contains("fs.existsSync(path.join(rootDir, 'AGENTS.md'))");
		assertThat(project.readText("scripts/check-boot-contract.mjs"))
			.contains("../mugsun-boot/mugsun-boot-core/");

		// 全栈联动场景下，check-boot-contract.mjs 指向同级 ../backend/
		VirtualProject pairedProject = new VirtualProject("star-shop-full", "fullstack");
		this.appClientSlicer.sliceInto(req, appArchive, pairedProject, "mobile/", true);
		assertThat(pairedProject.readText("mobile/scripts/check-boot-contract.mjs"))
			.contains("../backend/mugsun-boot-core/");
	}

	@Test
	@DisplayName("P0 安全守卫：SourceFilter 彻底排除签名配置、证书私钥、非公开 .env 与本机工具缓存")
	void sourceFilterBlocksAllGitignoredSecretsAndKeys() {
		List<String> mustExclude = List.of(
				"harmony-configs/build-profile.json5",
				"harmony-configs/AppScope/app.json5",
				"config/env.local.ts",
				"config/env.local.json",
				"config/application-local.yml",
				"config/application-dev-lab.yml",
				".hbuilderx/launch.json",
				"uni-config-center/uni-pay/config.js",
				"uni-config-center/uni-pay/config.ts",
				"uni-config-center/uni-pay/config.json",
				"uni_modules/uni-config-center/uniCloud/cloudfunctions/common/uni-config-center/uni-pay/config.json",
				"docker/.env",
				"docker/.env.csp-e2e",
				".env.local",
				"certs/release.p12",
				"certs/RELEASE.P12",
				"certs/apns.p8",
				"certs/priv.pem",
				"certs/ca.crt",
				"certs/tls.key",
				"certs/app.pfx",
				"certs/pub.cer",
				"certs/x.der",
				"certs/store.jks",
				"certs/android.keystore",
				"certs/harmony.p7b",
				"certs/sign.csr",
				".codex/hooks.json",
				".impeccable/config.local.json",
				".impeccable/hook.cache.json",
				".hvigor/outputs/build.json",
				"oh_modules/@ohos/foo/index.ts",
				".vapor/cache.json",
				"mugsun-boot-core/.jqwik-database",
				".auto-import.json");
		for (String p : mustExclude) {
			assertThat(com.mugsun.start.source.SourceFilter.isExcludedPath("app", p))
				.as("app must exclude " + p).isTrue();
			assertThat(com.mugsun.start.source.SourceFilter.isExcludedPath("boot", p))
				.as("boot must exclude " + p).isTrue();
			assertThat(com.mugsun.start.source.SourceFilter.isExcludedPath("pc", p))
				.as("pc must exclude " + p).isTrue();
		}
		// 根 .env 在 boot/app 中排除，仅在 pc 中保留（Vite 公共开关模板）
		assertThat(com.mugsun.start.source.SourceFilter.isExcludedPath("app", ".env")).isTrue();
		assertThat(com.mugsun.start.source.SourceFilter.isExcludedPath("boot", ".env")).isTrue();
		assertThat(com.mugsun.start.source.SourceFilter.isExcludedPath("pc", ".env")).isFalse();
		assertThat(com.mugsun.start.source.SourceFilter.isExcludedPath("pc", "docker/.env")).isTrue();

		// 合法受控模板文件不得被误杀
		for (String allowed : List.of(
				".env.example", ".env.development", ".env.production",
				"harmony-configs/AppScope/app.example.json5",
				"harmony-configs/build-profile.example.json5",
				"config/env.local.example.ts",
				"config/application-local.yml.example")) {
			assertThat(com.mugsun.start.source.SourceFilter.isExcludedPath("app", allowed))
				.as("must keep " + allowed).isFalse();
		}
	}

	@Test
	@DisplayName("默认占位 apiBaseUrl（api.example.com）绝不污染 PROD_CONFIG.allowedWebviewHosts")
	void defaultPlaceholderApiUrlDoesNotPolluteAllowedWebviewHosts(@TempDir Path tmp) throws Exception {
		Path appRoot = tmp.resolve("app-default");
		writeFile(appRoot.resolve("manifest.json"), "{\"name\":\"mugsun-app\"}");
		writeFile(appRoot.resolve("pages.json"), "{\"globalStyle\":{\"navigationBarTitleText\":\"Mugsun App\"}}");
		TemplateFixtures.app(appRoot);
		writeFile(appRoot.resolve("config/env.ts"), """
				const DEV_CONFIG = {
					appName: 'Mugsun App',
					adapter: 'mock',
					bootBaseUrl: 'http://127.0.0.1:8080',
					storagePrefix: 'ms_app_',
					allowedWebviewHosts: ['beian.miit.gov.cn']
				}
				const PROD_CONFIG = {
					...DEV_CONFIG,
					adapter: 'mugsun-boot',
					apiBaseUrl: 'https://api.example.com',
					restBaseUrl: 'https://api.example.com/api',
					bootBaseUrl: 'https://api.example.com',
					allowedWebviewHosts: ['beian.miit.gov.cn', 'api.example.com']
				}
				""");

		MugsunStartProperties props = new MugsunStartProperties();
		props.getSources().getApp().setLocalDir(appRoot.toString());
		SourceArchive appArchive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("app");

		// 1. 不传 apiBaseUrl（默认 https://api.example.com）-> 不追加 api.example.com
		GenerateRequest defaultReq = new GenerateRequest();
		defaultReq.setProjectType("mobile-app");
		GenerateRequest.AppOptions opts1 = new GenerateRequest.AppOptions();
		opts1.setAppName("Acme Field");
		opts1.setAppSlug("acme-field");
		defaultReq.setAppOptions(opts1);
		VirtualProject vp1 = new VirtualProject("acme-field", "mobile-app");
		this.appClientSlicer.sliceInto(this.validator.validateAndResolve(defaultReq), appArchive, vp1, "", false);
		String env1 = vp1.readText("config/env.ts");
		String prod1 = env1.substring(env1.indexOf("const PROD_CONFIG"));
		assertThat(prod1).contains("allowedWebviewHosts: ['beian.miit.gov.cn', 'api.example.com']");
		// 未传自定义 URL 时，无残留重复追加
		assertThat(prod1.indexOf("'api.example.com'")).isEqualTo(prod1.lastIndexOf("'api.example.com'"));

		// 干净模板（原始不含 api.example.com）下不传 apiBaseUrl -> 绝不注入 api.example.com
		writeFile(appRoot.resolve("config/env.ts"), """
				const PROD_CONFIG = {
					apiBaseUrl: 'https://api.example.com',
					restBaseUrl: 'https://api.example.com/api',
					bootBaseUrl: 'https://api.example.com',
					allowedWebviewHosts: ['beian.miit.gov.cn']
				}
				""");
		VirtualProject vpClean = new VirtualProject("acme-field", "mobile-app");
		this.appClientSlicer.sliceInto(this.validator.validateAndResolve(defaultReq), appArchive, vpClean, "", false);
		assertThat(vpClean.readText("config/env.ts"))
			.contains("allowedWebviewHosts: ['beian.miit.gov.cn']")
			.doesNotContain("'api.example.com'");

		// 2. 传自定义域名 -> 写入新主机名并剔除旧的 api.example.com
		writeFile(appRoot.resolve("config/env.ts"), """
				const PROD_CONFIG = {
					apiBaseUrl: 'https://api.example.com',
					restBaseUrl: 'https://api.example.com/api',
					bootBaseUrl: 'https://api.example.com',
					allowedWebviewHosts: ['beian.miit.gov.cn', 'api.example.com']
				}
				""");
		GenerateRequest customReq = new GenerateRequest();
		customReq.setProjectType("mobile-app");
		GenerateRequest.AppOptions opts2 = new GenerateRequest.AppOptions();
		opts2.setAppName("Acme Field");
		opts2.setAppSlug("acme-field");
		opts2.setApiBaseUrl("https://api.acmeshop.com");
		customReq.setAppOptions(opts2);
		VirtualProject vp2 = new VirtualProject("acme-field", "mobile-app");
		this.appClientSlicer.sliceInto(this.validator.validateAndResolve(customReq), appArchive, vp2, "", false);
		assertThat(vp2.readText("config/env.ts"))
			.contains("allowedWebviewHosts: ['beian.miit.gov.cn', 'api.acmeshop.com']")
			.doesNotContain("example.com");
	}

	@Test
	@DisplayName("cliCommand 与 curlCommand 无损保留全部定制参数（含空 starters、version、deliveryOptions、全量 appOptions 与 POSIX 转义）")
	void cliAndCurlCommandsPreserveAllParametersAndEscapeShell(@TempDir Path tmp) throws Exception {
		// 1. starter-service：显式空 starters + 自定义 version + 全部 deliveryOptions=false + 含空格 name
		GenerateRequest sRaw = new GenerateRequest();
		sRaw.setProjectType("starter-service");
		sRaw.setGroupId("com.acme");
		sRaw.setArtifactId("tiny-svc");
		sRaw.setName("Tiny Service");
		sRaw.setVersion("2.0.0");
		sRaw.setStarters(List.of());
		GenerateRequest.DeliveryOptions del = new GenerateRequest.DeliveryOptions();
		del.setDockerCompose(false);
		del.setDockerfile(false);
		del.setGithubCi(false);
		sRaw.setDeliveryOptions(del);

		VirtualProject sProj = this.projectGeneratorService.generate(this.validator.validateAndResolve(sRaw));
		assertThat(sProj.cliCommand())
			.contains("--name 'Tiny Service'")
			.contains("--version-str 2.0.0")
			.contains("--starters ''")
			.contains("--no-docker-compose")
			.contains("--no-dockerfile")
			.contains("--no-github-ci");
		assertThat(sProj.curlCommand())
			.contains("version=2.0.0")
			.contains("starters=&")
			.contains("dockerCompose=false")
			.contains("dockerfile=false")
			.contains("githubCi=false");

		// 2. mobile-app：全量 11 项 appOptions（含空格、单引号、中文）
		Path appRoot = tmp.resolve("app-cmd");
		writeFile(appRoot.resolve("manifest.json"), "{\"name\":\"mugsun-app\"}");
		TemplateFixtures.app(appRoot);
		MugsunStartProperties props = new MugsunStartProperties();
		props.getSources().getApp().setLocalDir(appRoot.toString());
		SourceArchiveProvider prov = new SourceArchiveProvider(props, this.catalogRepository);
		ProjectGeneratorService localGen = new ProjectGeneratorService(this.catalogRepository, props, prov,
				null, null, null, this.appClientSlicer);

		GenerateRequest aRaw = new GenerateRequest();
		aRaw.setProjectType("mobile-app");
		GenerateRequest.AppOptions opts = new GenerateRequest.AppOptions();
		opts.setAppName("Acme Field");
		opts.setAppSlug("acme-field");
		opts.setAdapter("rest");
		opts.setApiBaseUrl("https://api.acme.com");
		opts.setWxAppId("wx1234567890abcdef");
		opts.setHarmonyBundleName("com.acme.field");
		opts.setDcloudAppId("__UNI__9876543");
		opts.setCompanyName("Acme's Tech");
		opts.setIcpNumber("京ICP备2026000009号-1A");
		opts.setContactEmail("ops@acme.com");
		opts.setCleanDemo(true);
		aRaw.setAppOptions(opts);

		VirtualProject aProj = localGen.generate(this.validator.validateAndResolve(aRaw));
		assertThat(aProj.cliCommand())
			.contains("--app-name 'Acme Field'")
			.contains("--app-slug acme-field")
			.contains("--app-adapter rest")
			.contains("--app-api-url https://api.acme.com")
			.contains("--wx-appid wx1234567890abcdef")
			.contains("--harmony-bundle com.acme.field")
			.contains("--dcloud-appid __UNI__9876543")
			.contains("--company 'Acme'\\''s Tech'")
			.contains("--icp '京ICP备2026000009号-1A'")
			.contains("--email ops@acme.com")
			.contains("--clean-demo");
		assertThat(aProj.curlCommand())
			.contains("appName=Acme+Field")
			.contains("apiBaseUrl=https%3A%2F%2Fapi.acme.com")
			.contains("wxAppId=wx1234567890abcdef")
			.contains("harmonyBundleName=com.acme.field")
			.contains("dcloudAppId=__UNI__9876543")
			.contains("contactEmail=ops%40acme.com")
			.contains("cleanDemo=true");
	}

	@Test
	@DisplayName("BootPlatformSlicer 覆盖 7 大方言：openGauss/Kingbase 生成可执行 scripts/init-db.sh 并关闭 Flyway")
	void bootSlicerHandlesAllSevenDialects(@TempDir Path tmp) throws Exception {
		Path bootRoot = tmp.resolve("boot");
		writeFile(bootRoot.resolve("pom.xml"), """
				<project>
					<modules>
						<module>mugsun-boot-core</module>
						<module>mugsun-boot-gis</module>
						<module>mugsun-boot-track</module>
						<module>mugsun-boot-ai</module>
						<module>mugsun-boot-server</module>
					</modules>
				</project>
				""");
		writeFile(bootRoot.resolve("mugsun-boot-core/src/main/resources/application.yml"),
				"spring:\n  config:\n    import:\n      - optional:file:./config/application-local.yml\n");
		writeFile(bootRoot.resolve("mugsun-boot-core/src/main/resources/db/migration/V1__baseline.sql"), "-- baseline");
		writeFile(bootRoot.resolve("mugsun-boot-gis/pom.xml"), "<project/>");
		writeFile(bootRoot.resolve("mugsun-boot-track/pom.xml"), "<project/>");
		writeFile(bootRoot.resolve("mugsun-boot-ai/pom.xml"), "<project/>");
		writeFile(bootRoot.resolve("mugsun-boot-server/pom.xml"), "<project/>");
		writeFile(bootRoot.resolve("mugsun-boot-server/src/test/java/com/mugsun/boot/track/TrackJobTest.java"), "");
		writeFile(bootRoot.resolve("mugsun-boot-server/src/test/java/com/mugsun/boot/DemoAccountsApiTest.java"), "");

		MugsunStartProperties props = new MugsunStartProperties();
		TemplateFixtures.boot(bootRoot);
		props.getSources().getBoot().setLocalDir(bootRoot.toString());
		SourceArchive bootArchive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("boot");

		for (String dialect : List.of("postgresql", "mysql", "dameng", "opengauss", "kingbase", "oracle", "sqlserver")) {
			GenerateRequest raw = new GenerateRequest();
			raw.setProjectType("backend");
			raw.setGroupId("com.acme");
			raw.setArtifactId("acme-erp");
			raw.setBizPackage("com.acme.erp");
			raw.setDatabase(dialect);
			raw.setModules(List.of("gis", "ai"));
			ResolvedGenerateRequest req = this.validator.validateAndResolve(raw);

			VirtualProject vp = new VirtualProject("acme-erp", "backend");
			this.bootPlatformSlicer.sliceInto(req, bootArchive, vp, "", true);

			// 不删 V1__baseline.sql、裁剪 track 模块与耦合测试、新增 acme-erp-biz
			assertThat(vp.contains("mugsun-boot-core/src/main/resources/db/migration/V1__baseline.sql")).isTrue();
			assertThat(vp.contains("mugsun-boot-track/pom.xml")).isFalse();
			assertThat(vp.contains("mugsun-boot-server/src/test/java/com/mugsun/boot/track/TrackJobTest.java")).isFalse();
			assertThat(vp.contains("mugsun-boot-server/src/test/java/com/mugsun/boot/DemoAccountsApiTest.java")).isFalse();
			assertThat(vp.contains("acme-erp-biz/pom.xml")).isTrue();
			assertThat(vp.readText("pom.xml"))
				.contains("<module>mugsun-boot-gis</module>")
				.contains("<module>mugsun-boot-ai</module>")
				.contains("<module>acme-erp-biz</module>")
				.doesNotContain("<module>mugsun-boot-track</module>");

			String dialectYml = vp.readText("mugsun-boot-server/src/main/resources/mugsun-dialect.yml");
			if ("opengauss".equals(dialect) || "kingbase".equals(dialect)) {
				assertThat(dialectYml).contains("enabled: false");
				assertThat(vp.contains("scripts/init-db.sh")).isTrue();
				assertThat(vp.get("scripts/init-db.sh").executable()).isTrue();
			}
			else {
				assertThat(dialectYml).contains("enabled: true");
				assertThat(vp.contains("scripts/init-db.sh")).isFalse();
			}
		}
	}

	@Test
	@DisplayName("openGauss 与 KingbaseES 的 scripts/init-db.sh 按版本号顺序执行 V1/V18/V19 并兼容 1.0.0 单基线归档")
	void initDbScriptAppliesMigrationsInVersionOrderAndSupportsBaselineOnlyArchive(@TempDir Path tmp) throws Exception {
		Path bootRoot = tmp.resolve("boot");
		writeFile(bootRoot.resolve("pom.xml"),
				"<project><modules><module>mugsun-boot-core</module><module>mugsun-boot-server</module></modules></project>");
		writeFile(bootRoot.resolve("mugsun-boot-core/src/main/resources/application.yml"),
				"spring:\n  config:\n    import: []\n");
		writeFile(bootRoot.resolve("mugsun-boot-server/pom.xml"), "<project/>");
		writeFile(bootRoot.resolve("mugsun-boot-core/src/main/resources/db/migration/V1__baseline.sql"), "-- pg v1");
		writeFile(bootRoot.resolve("mugsun-boot-core/src/main/resources/db/migration-og/V1__baseline.sql"), "-- og v1");

		MugsunStartProperties props = new MugsunStartProperties();
		TemplateFixtures.boot(bootRoot);
		props.getSources().getBoot().setLocalDir(bootRoot.toString());
		SourceArchive bootArchive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("boot");

		// 构造模拟 gsql / ksql 桩程序，记录实际按序传入的 -f 文件名
		Path binDir = tmp.resolve("fake-bin");
		Files.createDirectories(binDir);
		for (String tool : List.of("gsql", "ksql")) {
			Path stub = binDir.resolve(tool);
			writeFile(stub, """
					#!/usr/bin/env bash
					set -euo pipefail
					while [ "$#" -gt 0 ]; do
					  if [ "$1" = "-f" ]; then
					    shift
					    printf '%s\\n' "$(basename "$1")" >> "${FAKE_SQL_LOG}"
					  fi
					  shift || true
					done
					""");
			stub.toFile().setExecutable(true);
		}

		for (String dialect : List.of("opengauss", "kingbase")) {
			GenerateRequest raw = new GenerateRequest();
			raw.setProjectType("backend");
			raw.setArtifactId("xinchuang-erp");
			raw.setDatabase(dialect);
			VirtualProject vp = new VirtualProject("xinchuang-erp", "backend");
			this.bootPlatformSlicer.sliceInto(this.validator.validateAndResolve(raw), bootArchive, vp, "", true);

			String script = vp.readText("scripts/init-db.sh");
			assertThat(script)
				.contains("V1__baseline.sql")
				.contains("V18__dba_perf_indexes.sql")
				.contains("V19__tenant_audit_chain.sql");

			String migSubDir = "opengauss".equals(dialect) ? "db/migration-og" : "db/migration";

			// 场景 A：1.0.0 单基线归档（路径含空格），仅存在 V1__baseline.sql
			Path baselineWork = tmp.resolve(dialect + " baseline only");
			Path scriptA = baselineWork.resolve("scripts/init-db.sh");
			writeFile(scriptA, script);
			scriptA.toFile().setExecutable(true);
			writeFile(baselineWork.resolve("mugsun-boot-core/src/main/resources/" + migSubDir + "/V1__baseline.sql"),
					"-- v1\n");
			writeFile(baselineWork.resolve("mugsun-boot-core/src/main/resources/" + migSubDir + "/README.md"),
					"# readme\n");

			assertThat(runBashWithStub(baselineWork, binDir, null, "bash", "-n", scriptA.toString())).isEqualTo(0);
			Path logA = baselineWork.resolve("applied.log");
			assertThat(runBashWithStub(baselineWork, binDir, logA, "bash", scriptA.toString())).isEqualTo(0);
			assertThat(Files.readAllLines(logA, StandardCharsets.UTF_8)).containsExactly("V1__baseline.sql");
			if (Files.isExecutable(Path.of("/bin/bash"))) {
				Path systemLog = baselineWork.resolve("system-bash.log");
				assertThat(runBashWithStub(baselineWork, binDir, systemLog, "/bin/bash", scriptA.toString())).isZero();
				assertThat(Files.readAllLines(systemLog)).containsExactly("V1__baseline.sql");
			}

			// 场景 B：最新 main 快照（含 V1、V18、V19、V2、V100 及无关 README/子目录），须严格按数值版本升序执行
			Path mainWork = tmp.resolve(dialect + "-main");
			Path scriptB = mainWork.resolve("scripts/init-db.sh");
			writeFile(scriptB, script);
			scriptB.toFile().setExecutable(true);
			Path migDirB = mainWork.resolve("mugsun-boot-core/src/main/resources/" + migSubDir);
			writeFile(migDirB.resolve("V19__tenant_audit_chain.sql"), "-- v19\n");
			writeFile(migDirB.resolve("V1__baseline.sql"), "-- v1\n");
			writeFile(migDirB.resolve("V18__dba_perf_indexes.sql"), "-- v18\n");
			writeFile(migDirB.resolve("V2__future_small.sql"), "-- v2\n");
			writeFile(migDirB.resolve("V100__future_large.sql"), "-- v100\n");
			writeFile(migDirB.resolve("V__empty.sql"), "-- ignore empty version\n");
			writeFile(migDirB.resolve("V2a__non_numeric.sql"), "-- ignore mixed version\n");
			writeFile(migDirB.resolve("README.md"), "# ignore\n");
			writeFile(migDirB.resolve("dm/V99__subdir_ignore.sql"), "-- ignore subdir\n");

			Path logB = mainWork.resolve("applied.log");
			assertThat(runBashWithStub(mainWork, binDir, logB, "bash", scriptB.toString())).isEqualTo(0);
			assertThat(Files.readAllLines(logB, StandardCharsets.UTF_8)).containsExactly(
					"V1__baseline.sql",
					"V2__future_small.sql",
					"V18__dba_perf_indexes.sql",
					"V19__tenant_audit_chain.sql",
					"V100__future_large.sql");

			for (String scenario : List.of("find", "sort", "empty", "no-baseline", "client")) {
				Path broken = tmp.resolve(dialect + "-" + scenario);
				String tool = switch (scenario) {
					case "find" -> "find";
					case "client" -> dialect.equals("opengauss") ? "gsql" : "ksql";
					default -> "sort";
				};
				String stub = switch (scenario) {
					case "empty" -> "exit 0";
					case "no-baseline" -> "printf '2\\tV2__future_small.sql\\n'";
					case "sort" -> "printf '1\\tV1__baseline.sql\\n'; exit 7";
					default -> "exit 7";
				};
				writeFile(broken.resolve(tool), "#!/usr/bin/env bash\n" + stub + "\n");
				assertThat(broken.resolve(tool).toFile().setExecutable(true)).isTrue();
				Path log = broken.resolve("applied.log");
				var pb = new ProcessBuilder("bash", scriptB.toString()).directory(mainWork.toFile()).redirectErrorStream(true);
				pb.environment().put("PATH", broken + ":" + binDir + ":" + System.getenv("PATH"));
				pb.environment().put("FAKE_SQL_LOG", log.toString());
				pb.environment().put("TMPDIR", broken.toString());
				var process = pb.start();
				String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
				assertThat(process.waitFor()).as("%s %s", dialect, scenario).isNotZero();
				assertThat(output).doesNotContain("Done");
				assertThat(log).doesNotExist();
				assertThat(broken).isDirectoryContaining("glob:**/" + tool).isDirectoryNotContaining("glob:**/mugsun-migrations.*");
			}
			// 实际空目录与只有增量的目录，使用系统 find/sort，不能调用任一数据库客户端。
			Path empty = Files.createDirectories(tmp.resolve(dialect + "-empty-real"));
			Path migrations = Files.createDirectories(empty.resolve("mugsun-boot-core/src/main/resources/" + migSubDir));
			Path emptyScript = empty.resolve("scripts/init-db.sh");
			writeFile(emptyScript, script);
			for (boolean incremental : List.of(false, true)) {
				if (incremental) {
					writeFile(migrations.resolve("V2__later.sql"), "-- v2\n");
				}
				var pb = new ProcessBuilder("bash", emptyScript.toString()).directory(empty.toFile()).redirectErrorStream(true);
				pb.environment().put("PATH", binDir + ":" + System.getenv("PATH"));
				pb.environment().put("FAKE_SQL_LOG", empty.resolve("applied.log").toString());
				var process = pb.start();
				String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
				assertThat(process.waitFor()).isNotZero();
				assertThat(output).contains("Missing baseline migration").doesNotContain("Done");
				assertThat(empty.resolve("applied.log")).doesNotExist();
			}
		}
	}

	private static int runBashWithStub(Path workDir, Path fakeBin, Path logFile, String... cmd) throws Exception {
		ProcessBuilder pb = new ProcessBuilder(cmd).directory(workDir.toFile()).redirectErrorStream(true);
		String existingPath = System.getenv("PATH");
		pb.environment().put("PATH", fakeBin.toAbsolutePath() + (existingPath != null ? ":" + existingPath : ""));
		if (logFile != null) {
			pb.environment().put("FAKE_SQL_LOG", logFile.toAbsolutePath().toString());
		}
		Process p = pb.start();
		String output = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
		int exit = p.waitFor();
		assertThat(exit).as("command output: " + output).isEqualTo(0);
		return exit;
	}

	@Test
	@DisplayName("fullstack 与 backend 的 nextSteps 及根 README 给出可直接运行的 spring-boot:run 启动命令")
	void fullstackAndBackendNextStepsUseSpringBootRun(@TempDir Path tmp) throws Exception {
		Path bootRoot = tmp.resolve("boot");
		writeFile(bootRoot.resolve("pom.xml"), """
				<project>
					<modules>
						<module>mugsun-boot-core</module>
						<module>mugsun-boot-server</module>
					</modules>
				</project>
				""");
		writeFile(bootRoot.resolve("mugsun-boot-core/src/main/resources/application.yml"),
				"spring:\n  config:\n    import: []\n");
		writeFile(bootRoot.resolve("mugsun-boot-server/pom.xml"), "<project/>");

		Path pcRoot = tmp.resolve("pc");
		writeFile(pcRoot.resolve("package.json"), "{\"name\":\"mugsun-pc\",\"dependencies\":{\"vue\":\"^3.5.0\"}}");
		writeFile(pcRoot.resolve("index.html"), "<title>Mugsun</title>");

		Path appRoot = tmp.resolve("app");
		writeFile(appRoot.resolve("manifest.json"), "{\"name\":\"mugsun-app\"}");
		TemplateFixtures.app(appRoot);

		MugsunStartProperties props = new MugsunStartProperties();
		TemplateFixtures.boot(bootRoot);
		props.getSources().getBoot().setLocalDir(bootRoot.toString());
		TemplateFixtures.pc(pcRoot);
		props.getSources().getPc().setLocalDir(pcRoot.toString());
		props.getSources().getApp().setLocalDir(appRoot.toString());
		SourceArchiveProvider provider = new SourceArchiveProvider(props, this.catalogRepository);
		ProjectGeneratorService localGen = new ProjectGeneratorService(this.catalogRepository, props, provider,
				null, this.bootPlatformSlicer, this.pcFrontendSlicer, this.appClientSlicer);

		// 1. fullstack (postgresql): 4 步直接启动，不再仅给 test-compile
		GenerateRequest fullRaw = new GenerateRequest();
		fullRaw.setProjectType("fullstack");
		fullRaw.setArtifactId("demo-suite");
		fullRaw.setDatabase("postgresql");
		VirtualProject fullProj = localGen.generate(this.validator.validateAndResolve(fullRaw));
		assertThat(fullProj.nextSteps().get("zh")).containsExactly(
				"unzip demo-suite.zip && cd demo-suite",
				"./scripts/init-env.sh && docker compose up -d",
				"set -a && source .env && set +a && cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run",
				"cd frontend && pnpm install && pnpm dev");
		assertThat(fullProj.nextSteps().get("en")).isEqualTo(fullProj.nextSteps().get("zh"));
		assertThat(fullProj.readText("README.md"))
			.contains("cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run")
			.contains("cd frontend && pnpm install && pnpm dev")
			.doesNotContain("-am test-compile");
		assertFastCommand(fullProj, "demo-suite");

		// 2. backend (standalone mysql): 3 步直接启动，无多余 test-compile 步骤
		GenerateRequest backRaw = new GenerateRequest();
		backRaw.setProjectType("backend");
		backRaw.setArtifactId("demo-api");
		backRaw.setDatabase("mysql");
		VirtualProject backProj = localGen.generate(this.validator.validateAndResolve(backRaw));
		assertFastCommand(backProj, "demo-api");
		assertThat(backProj.nextSteps().get("zh")).containsExactly(
				"unzip demo-api.zip && cd demo-api",
				"./scripts/init-env.sh && docker compose up -d",
				"set -a && source .env && set +a && ./mvnw -pl mugsun-boot-server -am spring-boot:run");

		// 3. backend + includeApp + opengauss: 含子 shell init-db.sh（保持根工作目录不漂移）并如实说明外部数据库
		GenerateRequest backAppRaw = new GenerateRequest();
		backAppRaw.setProjectType("backend");
		backAppRaw.setArtifactId("demo-gov");
		backAppRaw.setDatabase("opengauss");
		backAppRaw.setIncludeApp(true);
		VirtualProject backAppProj = localGen.generate(this.validator.validateAndResolve(backAppRaw));
		assertFastCommand(backAppProj, "demo-gov");
		assertThat(backAppProj.nextSteps().get("zh")).containsExactly(
				"unzip demo-gov.zip && cd demo-gov",
				"./scripts/init-env.sh && docker compose up -d",
				"set -a && source .env && set +a && (cd backend && ./scripts/init-db.sh)",
				"set -a && source .env && set +a && cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run");
		assertThat(backAppProj.readText("README.md"))
			.contains("(cd backend && ./scripts/init-db.sh)")
			.contains("仅包含 Redis")
			.contains("cd backend && ./mvnw -pl mugsun-boot-server -am spring-boot:run");
	}

	@Test
	@DisplayName("第一档安全瘦身：PcFrontendSlicer 剔除死文件/E2E/未选模块单测并保留守卫文件与已引用头像")
	void pcFrontendSlicerTier1SlimmingAndGuardFiles(@TempDir Path tmp) throws Exception {
		Path pcRoot = tmp.resolve("pc-slim");
		writeFile(pcRoot.resolve("package.json"), "{\"name\":\"mugsun-pc\",\"dependencies\":{\"vue\":\"^3.5.0\"}}");
		writeFile(pcRoot.resolve("index.html"), "<title>Mugsun</title>");
		// 应剔除项
		writeFile(pcRoot.resolve("src/mock/json/chinaMap.json"), "{}");
		writeFile(pcRoot.resolve("e2e/crawl.spec.ts"), "test");
		writeFile(pcRoot.resolve("e2e-csp/csp.spec.ts"), "test");
		writeFile(pcRoot.resolve("e2e-smoke/smoke.spec.ts"), "test");
		writeFile(pcRoot.resolve("e2e-ui/layout.spec.ts"), "test");
		writeFile(pcRoot.resolve("playwright.config.ts"), "export default {}");
		writeFile(pcRoot.resolve("playwright.smoke.config.ts"), "export default {}");
		writeFile(pcRoot.resolve("tests/unit/e2e/captchaConfig.test.ts"), "test");
		writeFile(pcRoot.resolve("tests/unit/gis/map.test.ts"), "test");
		writeFile(pcRoot.resolve("tests/unit/track/replay.test.ts"), "test");
		writeFile(pcRoot.resolve("tests/unit/ai/chat.test.ts"), "test");
		writeFile(pcRoot.resolve("scripts/clean-dev.ts"), "script");
		writeFile(pcRoot.resolve("scripts/api-probe.mjs"), "script");
		writeFile(pcRoot.resolve("AGENTS.md"), "agents");
		writeFile(pcRoot.resolve("CLAUDE.md"), "claude");
		writeFile(pcRoot.resolve("CHANGELOG.md"), "log");
		writeFile(pcRoot.resolve("README_EN.md"), "en");
		writeFile(pcRoot.resolve("CONTRIBUTING.md"), "contrib");
		writeFile(pcRoot.resolve(".gitleaks.toml"), "toml");
		writeFile(pcRoot.resolve("design-system/mugsun/MASTER.md"), "ds");
		writeFile(pcRoot.resolve("src/assets/images/3d/icon1.webp"), "img");
		writeFile(pcRoot.resolve("src/assets/images/avatar/avatar.webp"), "img");
		writeFile(pcRoot.resolve("src/assets/images/avatar/avatar1.webp"), "img");
		writeFile(pcRoot.resolve("src/assets/images/avatar/avatar9.webp"), "img");
		// 必须保留项
		writeFile(pcRoot.resolve("scripts/offline-icons.extra.txt"), "ri:home-line\n");
		writeFile(pcRoot.resolve("scripts/prepare-dts.mjs"), "console.log('dts')\n");
		writeFile(pcRoot.resolve("src/assets/images/avatar/avatar5.webp"), "ref-by-chat");
		writeFile(pcRoot.resolve("src/assets/images/avatar/avatar10.webp"), "ref-by-chat");
		writeFile(pcRoot.resolve("modules/ai/index.ts"), "export {}");
		writeFile(pcRoot.resolve("tests/unit/offline-icons.test.ts"), "test");

		MugsunStartProperties props = new MugsunStartProperties();
		TemplateFixtures.pc(pcRoot);
		props.getSources().getPc().setLocalDir(pcRoot.toString());
		SourceArchive pcArchive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("pc");

		GenerateRequest raw = new GenerateRequest();
		raw.setProjectType("fullstack");
		raw.setArtifactId("slim-demo");
		raw.setModules(List.of("ai"));
		VirtualProject vp = new VirtualProject("slim-demo", "fullstack");
		this.pcFrontendSlicer.sliceInto(this.validator.validateAndResolve(raw), pcArchive, vp, "frontend/");

		for (String removed : List.of(
				"frontend/src/mock/json/chinaMap.json",
				"frontend/e2e/crawl.spec.ts",
				"frontend/e2e-csp/csp.spec.ts",
				"frontend/e2e-smoke/smoke.spec.ts",
				"frontend/e2e-ui/layout.spec.ts",
				"frontend/playwright.config.ts",
				"frontend/playwright.smoke.config.ts",
				"frontend/tests/unit/e2e/captchaConfig.test.ts",
				"frontend/tests/unit/gis/map.test.ts",
				"frontend/tests/unit/track/replay.test.ts",
				"frontend/scripts/clean-dev.ts",
				"frontend/scripts/api-probe.mjs",
				"frontend/AGENTS.md",
				"frontend/CLAUDE.md",
				"frontend/CHANGELOG.md",
				"frontend/README_EN.md",
				"frontend/CONTRIBUTING.md",
				"frontend/.gitleaks.toml",
				"frontend/design-system/mugsun/MASTER.md",
				"frontend/src/assets/images/3d/icon1.webp",
				"frontend/src/assets/images/avatar/avatar.webp",
				"frontend/src/assets/images/avatar/avatar1.webp",
				"frontend/src/assets/images/avatar/avatar9.webp")) {
			assertThat(vp.contains(removed)).as("pc must remove " + removed).isFalse();
		}

		for (String kept : List.of(
				"frontend/tests/unit/ai/chat.test.ts",
				"frontend/tests/unit/offline-icons.test.ts",
				"frontend/scripts/offline-icons.extra.txt",
				"frontend/scripts/prepare-dts.mjs",
				"frontend/src/assets/images/avatar/avatar5.webp",
				"frontend/src/assets/images/avatar/avatar10.webp")) {
			assertThat(vp.contains(kept)).as("pc must keep " + kept).isTrue();
		}
	}

	@Test
	@DisplayName("第一档安全瘦身：BootPlatformSlicer 剔除上游冗余脚本/文档/演示编排，严守单测守卫文件与基线迁移")
	void bootPlatformSlicerTier1SlimmingAndGuardFiles(@TempDir Path tmp) throws Exception {
		Path bootRoot = tmp.resolve("boot-slim");
		writeFile(bootRoot.resolve("pom.xml"), "<project><modules><module>mugsun-boot-core</module><module>mugsun-boot-server</module></modules></project>");
		writeFile(bootRoot.resolve("mugsun-boot-core/src/main/resources/application.yml"), "spring:\n  config:\n    import: []\n");
		writeFile(bootRoot.resolve("mugsun-boot-core/src/main/resources/db/migration/V1__baseline.sql"), "-- pg");
		writeFile(bootRoot.resolve("mugsun-boot-core/src/test/java/com/mugsun/boot/CoreGuardTest.java"), "class CoreGuardTest {}");
		writeFile(bootRoot.resolve("mugsun-boot-server/pom.xml"), "<project/>");
		// 应剔除项
		writeFile(bootRoot.resolve("scripts/customize.py"), "py");
		writeFile(bootRoot.resolve("scripts/pg_to_mysql.py"), "py");
		writeFile(bootRoot.resolve("docs/Spring-AI接入.md"), "doc");
		writeFile(bootRoot.resolve("docs/demo/readonly-endpoints.md"), "ro");
		writeFile(bootRoot.resolve("deploy/demo/docker-compose.prod.yml"), "demo");
		writeFile(bootRoot.resolve("deploy/k8s/deployment.yaml"), "k8s");
		writeFile(bootRoot.resolve("docker-compose.demo.yml"), "demo");
		writeFile(bootRoot.resolve("docker-compose.full.yml"), "full");
		writeFile(bootRoot.resolve("AGENTS.md"), "agents");
		writeFile(bootRoot.resolve("CLAUDE.md"), "claude");
		writeFile(bootRoot.resolve("CHANGELOG.md"), "log");
		writeFile(bootRoot.resolve("README_EN.md"), "en");
		writeFile(bootRoot.resolve("CONTRIBUTING.md"), "contrib");
		writeFile(bootRoot.resolve(".gitleaks.toml"), "toml");
		// 必须保留守卫文件
		writeFile(bootRoot.resolve("scripts/check-banned-dependencies.sh"), "#!/bin/sh\n");
		writeFile(bootRoot.resolve("docs/demo/sql/demo-accounts.sql"), "-- sql");

		MugsunStartProperties props = new MugsunStartProperties();
		TemplateFixtures.boot(bootRoot);
		props.getSources().getBoot().setLocalDir(bootRoot.toString());
		SourceArchive bootArchive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("boot");

		// 多仓（fullstack prefix="backend/", standaloneRoot=false）同样清理 docker-compose.demo/full 与 deploy/demo
		GenerateRequest raw = new GenerateRequest();
		raw.setProjectType("fullstack");
		raw.setArtifactId("slim-boot");
		raw.setDatabase("opengauss");
		VirtualProject vp = new VirtualProject("slim-boot", "fullstack");
		this.bootPlatformSlicer.sliceInto(this.validator.validateAndResolve(raw), bootArchive, vp, "backend/", false);

		for (String removed : List.of(
				"backend/scripts/customize.py",
				"backend/scripts/pg_to_mysql.py",
				"backend/docs/Spring-AI接入.md",
				"backend/docs/demo/readonly-endpoints.md",
				"backend/deploy/demo/docker-compose.prod.yml",
				"backend/docker-compose.demo.yml",
				"backend/docker-compose.full.yml",
				"backend/AGENTS.md",
				"backend/CLAUDE.md",
				"backend/CHANGELOG.md",
				"backend/README_EN.md",
				"backend/CONTRIBUTING.md",
				"backend/.gitleaks.toml")) {
			assertThat(vp.contains(removed)).as("boot must remove " + removed).isFalse();
		}

		for (String kept : List.of(
				"backend/scripts/check-banned-dependencies.sh",
				"backend/scripts/init-db.sh",
				"backend/docs/demo/sql/demo-accounts.sql",
				"backend/deploy/k8s/deployment.yaml",
				"backend/mugsun-boot-core/src/main/resources/db/migration/V1__baseline.sql",
				"backend/mugsun-boot-core/src/test/java/com/mugsun/boot/CoreGuardTest.java")) {
			assertThat(vp.contains(kept)).as("boot must keep " + kept).isTrue();
		}
	}

	@Test
	void starterServiceUsesCompileScopeForBaseStarter() {
		for (List<String> starters : List.of(List.<String>of(), List.of("test"), List.of("web", "test"),
				List.of("mybatis", "test"))) {
			var raw = new GenerateRequest();
			raw.setProjectType("starter-service");
			raw.setArtifactId("billing");
			raw.setStarters(starters);
			var req = this.validator.validateAndResolve(raw);
			assertThat(req.starters()).containsExactlyElementsOf(starters);
			var project = this.projectGeneratorService.generate(req);
			String pom = project.readText("pom.xml");
			String boot = starters.contains("web") ? "spring-boot-starter-webmvc" : "spring-boot-starter";
			assertThat(pom).containsOnlyOnce("<artifactId>" + boot + "</artifactId>")
					.containsPattern("<groupId>org.springframework.boot</groupId>\\s*<artifactId>" + boot
							+ "</artifactId>\\s*</dependency>")
					.containsPattern("spring-boot-starter-test</artifactId>\\s*<scope>test</scope>");
			if (starters.contains("web")) {
				assertThat(pom).doesNotContain("<artifactId>spring-boot-starter</artifactId>");
			}
			String pkg = req.packageName().replace('.', '/');
			assertThat(project.readText("src/main/java/" + pkg + "/BillingApplication.java"))
					.contains("@org.springframework.boot.autoconfigure.SpringBootApplication",
							"org.springframework.boot.SpringApplication.run(BillingApplication.class, args)");
			assertThat(project.readText("src/test/java/" + pkg + "/BillingApplicationTests.java"))
					.contains("@SpringBootTest", "@ActiveProfiles(\"test\")", "class BillingApplicationTests");
			if (starters.contains("test")) {
				assertThat(pom).containsPattern("mugsun-starter-test</artifactId>\\s*<scope>test</scope>")
						.containsPattern("<artifactId>h2</artifactId>\\s*<scope>test</scope>");
			}
		}
	}

	@Test
	void bootGuardAndDockerInputsFollowExportedReactor(@TempDir Path tmp) throws Exception {
		writeFile(tmp.resolve("pom.xml"), "<project><modules></modules></project>");
		writeFile(tmp.resolve("scripts/pg-enable-log-partitions.sql"), "-- DBA");
		TemplateFixtures.boot(tmp);
		String tests = "mugsun-boot-core/src/test/java/com/mugsun/boot/";
		String audit = tests + "log/AuditMaskTest.java";
		writeFile(tmp.resolve(audit),
				"assertThat(FieldMaskContext.maskedRead(() -> om.valueToTree(user))).isEqualTo(masked);");
		String moduleSwitch = tests + "arch/ModuleSwitchGuardTest.java";
		writeFile(tmp.resolve(moduleSwitch), """
				static final java.util.Set<String> NON_MODULES = java.util.Set.of("mugsun-boot-core", "mugsun-boot-server");
				static final Map<String, String> EXPECTED = Map.of("mugsun-boot-core/x", "x");
				assertThat(scan(root)).containsAllEntriesOf(EXPECTED);
				fakeModule(root, "x", "", true);
				assertThat(scan(root, new TreeMap<>())).isNotEmpty();
				""");
		String enforcer = tests + "arch/NoEnforcerSkipGuardTest.java";
		writeFile(tmp.resolve(enforcer), """
				void noPomSkipsEnforcer() throws IOException {
					List<String> hits = scan(root, scanned);
					assertThat(scanned).contains(root.resolve("pom.xml"),
							root.resolve(".github/workflows/ci.yml"), root.resolve("scripts/check-banned-dependencies.sh"));
				}
				void counterexample(Path root) {
					List<String> hits = scan(root, scanned);
				}
				static List<String> scan(Path root, List<Path> scanned) throws IOException {
					Files.walkFileTree(root, visitor);
				}
				""");
		String migration = tests + "db/SingleBaselineMigrationGuardTest.java";
		writeFile(tmp.resolve(migration), """
				Files.isDirectory(dir.resolve("mugsun-boot-track"))
				verifyAll(findRepoRoot())
				static List<String> verifyAll(Path root) throws IOException {
					checkDialectGroup(root, TRACK_DIRS, issues);
				}
				verifyAll(tmp)
				""");
		var props = new MugsunStartProperties();
		props.getSources().getBoot().setLocalDir(tmp.toString());
		var archive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("boot");
		for (boolean ci : List.of(true, false)) {
			for (var selected : List.of(List.<String>of(), List.of("gis"), List.of("track"), List.of("ai"),
					List.of("gis", "track", "ai"))) {
				var raw = new GenerateRequest();
				raw.setProjectType("backend");
				raw.setArtifactId("mugsun-boot-billing");
				raw.setModules(selected);
				var delivery = new GenerateRequest.DeliveryOptions();
				delivery.setGithubCi(ci);
				raw.setDeliveryOptions(delivery);
				var req = this.validator.validateAndResolve(raw);
				var project = new VirtualProject("mugsun-boot-billing", "backend");
				this.bootPlatformSlicer.sliceInto(req, archive, project, "backend/", false);
				assertThat(project.readText("backend/scripts/pg-enable-log-partitions.sql")).isEqualTo("-- DBA");
				assertThat(project.readText("backend/" + audit)).contains(
						"var maskedTree = FieldMaskContext.maskedRead", "assertThat(maskedTree).isEqualTo(masked);");
				assertThat(project.readText("backend/" + moduleSwitch))
						.contains("NON_MODULES = java.util.Set.of(\"mugsun-boot-billing-biz\", \"mugsun-boot-core\", \"mugsun-boot-server\")",
								"fakeModule(root, \"x\"", "assertThat(scan(root, new TreeMap<>())).isNotEmpty()");
				String guard = project.readText("backend/" + enforcer);
				assertThat(guard).contains("scripts/check-banned-dependencies.sh");
				assertThat(guard.substring(guard.indexOf("void counterexample"))).doesNotContain("root.getParent()");
				if (ci) {
					assertThat(guard).containsOnlyOnce("scan(root.getParent()").contains("root.getParent().resolve(\".github");
				}
				else {
					assertThat(guard).doesNotContain(".github")
							.contains("assertThat(scanned).contains(root.resolve(\"pom.xml\"),")
							.contains("root.resolve(\"scripts/check-banned-dependencies.sh\"));");
				}
				String db = project.readText("backend/" + migration);
				assertThat(db).contains("verifyAll(tmp)");
				assertThat(db.contains("verifyAll(findRepoRoot(), false)")).isEqualTo(!selected.contains("track"));
				String docker = project.readText("backend/Dockerfile");
				assertThat(docker).contains("COPY pom.xml ./", "COPY mugsun-boot-billing-biz/ mugsun-boot-billing-biz/",
						"mugsun-boot-billing-biz,mugsun-boot-server -am package", "COPY --from=build").doesNotContain("COPY mugsun-boot/");
				String ignore = project.readText("backend/Dockerfile.dockerignore");
				assertThat(project.readText("backend/.dockerignore")).isEqualTo(ignore);
				assertThat(ignore).contains("!mugsun-boot-billing-biz/pom.xml", "!mugsun-boot-billing-biz/src/**");
				for (String optional : List.of("gis", "track", "ai")) {
					String dir = "mugsun-boot-" + optional;
					assertThat(docker.contains("COPY " + dir + "/")).isEqualTo(selected.contains(optional));
					assertThat(ignore.contains(dir)).isEqualTo(selected.contains(optional));
					assertThat(project.readText("backend/pom.xml").contains("<module>" + dir + "</module>"))
							.isEqualTo(selected.contains(optional));
				}
				delivery.setDockerfile(false);
				this.bootPlatformSlicer.sliceInto(this.validator.validateAndResolve(raw), archive, project, "", true);
				assertThat(project.contains("Dockerfile")).isFalse();
				assertThat(project.contains("Dockerfile.dockerignore")).isFalse();
				assertThat(project.contains(".dockerignore")).isFalse();
				assertThat(project.contains(".github/workflows/ci.yml")).isEqualTo(ci);
				assertThat(project.readText(enforcer).contains("root.resolve(\".github")).isEqualTo(ci);
			}
		}
	}

	@Test
	void lockPruningIsLimitedToRootDirectDependencies() {
		String lock = """
				importers:
				  .:
				    dependencies:
				      '@mugsun/track-web':
				        specifier: 1
				        version: 1
				      kept:
				        specifier: 2
				    devDependencies:
				      cesium:
				        version: 3
				  other:
				    dependencies:
				      cesium:
				        version: 4
				snapshots:
				  kept@2:
				    dependencies:
				      cesium: 4
				""";
		assertThat(PcFrontendSlicer.pruneRootImporter(lock, java.util.Set.of("@mugsun/track-web", "cesium")))
				.doesNotContain("track-web", "version: 1", "version: 3")
				.contains("kept:", "specifier: 2", "version: 4", "cesium: 4");
	}

	@Test
	void approvedAppSkillsSurviveLocalAndArchivedSources(@TempDir Path tmp) throws Exception {
		String skill = ".agents/skills/mugsun-app-backend/SKILL.md";
		String mirror = ".hbuilderx/uni-agent/skills/mugsun-app-backend/SKILL.md";
		var files = TemplateFixtures.skills();
		files.put("manifest.json", "{}");
		var approved = java.util.Set.copyOf(files.keySet());
		files.putAll(java.util.Map.of("nested/" + mirror, "private", "nested/" + skill, "private",
				".agents/skills/personal/SKILL.md", "private", ".agents/skills/mugsun-app-backend/extra.md", "private",
				".hbuilderx/uni-agent/skills/personal/SKILL.md", "private", ".agents/settings.json", "private", ".hbuilderx/uni-agent/config.json", "private"));
		for (var entry : files.entrySet()) {
			writeFile(tmp.resolve("local").resolve(entry.getKey()), entry.getValue());
		}
		assertThat(com.mugsun.start.source.SourceFilter.isExcludedPath("pc", skill)).isTrue();
		var props = new MugsunStartProperties();
		props.getSources().getApp().setLocalDir(tmp.resolve("local").toString());
		var provider = new SourceArchiveProvider(props, this.catalogRepository);
		var local = provider.requireArchive("app");
		assertThat(local.listEntries()).extracting(e -> e.path()).containsExactlyInAnyOrderElementsOf(approved);
		var before = new StringBuilder();
		local.provenance().appendTo(before, local);
		writeFile(tmp.resolve("local").resolve(skill), "modified");
		assertThat(provider.getArchive("app").isReady()).isFalse();
		writeFile(tmp.resolve("local").resolve(mirror), "modified");
		var after = new StringBuilder();
		local.provenance().appendTo(after, local);
		assertThat(after.toString()).contains("app.treeSha256=").doesNotContain(tmp.toString()).isNotEqualTo(before.toString());
		Path archive = tmp.resolve("mugsun-app.tar.gz");
		createTarGz(archive, "app/", files);
		props.getSources().setMode("archive-dir");
		props.getSources().setArchiveDir(tmp.toString());
		props.getSources().setCacheDir(tmp.resolve("cache").toString());
		assertThat(provider.getArchive("app").isReady()).isFalse();
		String hash = ArchiveExtractor.sha256Hex(archive);
		String version = this.catalogRepository.get().platform().appVersion();
		String manifest = "repo=app\nversion=" + version + "\ncatalogVersion=" + this.catalogRepository.get().catalogVersion()
				+ "\norigin=release\ncommit=" + "a".repeat(40) + "\ntag=v" + version + "\nsha256=" + hash + "\n";
		Path sidecar = Path.of(archive + ".manifest");
		writeFile(sidecar, manifest);
		assertThat(provider.getArchive("app").isReady()).isFalse();
		props.getSources().getApp().setTrustedRelease(version + ":" + "a".repeat(40) + ":" + hash);
		var release = provider.requireArchive("app");
		JsonNode health = this.jsonMapper.valueToTree(provider.healthSources().get("app"));
		assertThat(health.path("ready").asBoolean()).isTrue();
		assertThat(health.path("provenance").path("origin").asString()).isEqualTo("release");
		assertThat(health.path("provenance").path("sha256").asString()).isEqualTo(hash);
		assertThat(release.listEntries()).extracting(e -> e.path()).containsExactlyInAnyOrderElementsOf(approved);
		assertThat(release.provenance().commit()).isEqualTo("a".repeat(40));
		var out = new StringBuilder();
		release.provenance().appendTo(out, release);
		assertThat(out.toString()).contains("app.tag=v" + version, "app.archiveSha256=" + hash,
				"app.commit=" + "a".repeat(40));
		for (String bad : List.of(manifest.replace("a".repeat(40), "b".repeat(40)),
				manifest.replace("origin=release", "origin=local").replace("tag=v" + version, "tag="),
				manifest.replace("repo=app", "repo=pc"), manifest.replace(hash, "b".repeat(64)),
				manifest.replace("tag=v", "tag=v0"), manifest.replace("version=", "version=0"),
				manifest.replace("catalogVersion=", "catalogVersion=0"), manifest.replace("commit=", "commit=invalid"))) {
			writeFile(sidecar, bad);
			assertThat(provider.getArchive("app").isReady()).isFalse();
		}
	}

	@Test
	void nonDefaultOverlayRestoresOriginalLockInsteadOfKeepingTrimmedBytes(@TempDir Path tmp) throws Exception {
		String lock = "importers:\n  .:\n    dependencies:\n      ol:\n        specifier: 1\npackages:\n";
		writeFile(tmp.resolve("pnpm-lock.yaml"), lock);
		writeFile(tmp.resolve("package.json"), "{}");
		var props = new MugsunStartProperties();
		props.getSources().getPc().setLocalDir(tmp.toString());
		var archive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("pc");
		var entries = archive.listEntries();
		var baseline = ExportBaseline.render(archive, entries, this.catalogRepository.get());
		var project = new VirtualProject("billing", "fullstack");
		String path = "frontend/pnpm-lock.yaml";
		entries.forEach(e -> project.putSourceRef("frontend/" + e.path(), e));
		ExportBaseline.bind(project, "frontend/", baseline);
		assertThat(project.readText(path)).isEqualTo(lock);
		assertThat(project.get(path)).isInstanceOf(com.mugsun.start.model.VirtualFile.MemoryFile.class);
		project.putText(path, PcFrontendSlicer.pruneRootImporter(lock, java.util.Set.of("ol")));
		ExportBaseline.bind(project, "frontend/", baseline);
		assertThat(project.readText(path)).doesNotContain("ol:");
		assertThat(project.get(path)).isInstanceOf(com.mugsun.start.model.VirtualFile.SourceRefFile.class);
	}

	@Test
	void appContractAndIconsFollowDelivery(@TempDir Path tmp) throws Exception {
		writeFile(tmp.resolve("manifest.json"), """
				{"name":"shop","app-ios":{"distribute":{"icons":{"appstore":"unpackage/res/icons/1024x1024.png"}}}}
				""");
		TemplateFixtures.app(tmp);
		writeFile(tmp.resolve("scripts/gen-icons.mjs"), "const dir = 'unpackage/res/icons/'");
		Files.createDirectories(tmp.resolve("static"));
		var source = new java.awt.image.BufferedImage(8, 8, java.awt.image.BufferedImage.TYPE_INT_RGB);
		javax.imageio.ImageIO.write(source, "png", tmp.resolve("static/logo.png").toFile());
		var props = new MugsunStartProperties();
		props.getSources().getApp().setLocalDir(tmp.toString());
		var archive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("app");
		for (String type : List.of("mobile-app", "backend", "fullstack")) {
			boolean paired = !"mobile-app".equals(type);
			var raw = new GenerateRequest();
			raw.setProjectType(type);
			raw.setArtifactId("billing");
			if (paired) {
				raw.setIncludeApp(true);
				raw.setModules("backend".equals(type) ? List.of() : List.of("ai", "track"));
			}
			var project = new VirtualProject("shop", type);
			String prefix = paired ? "mobile/" : "";
			this.appClientSlicer.sliceInto(this.validator.validateAndResolve(raw), archive, project, prefix, paired);
			String contract = project.readText(prefix + "scripts/check-boot-contract.mjs");
			String pkg = project.readText(prefix + "package.json");
			assertThat(pkg).contains("node scripts/check-skills.mjs");
			if (paired) {
				assertThat(contract).contains("../backend", "const strict = true", "res.matched > 0",
						"!adapterCalls.some(call => call.file === mainAdapter)").doesNotContain("../mugsun-boot");
				assertThat(contract.contains("'POST /track/collect'")).isEqualTo("backend".equals(type));
				assertThat(contract.contains("'POST /system/ai/chat/stream'")).isEqualTo("backend".equals(type));
				assertThat(pkg.split("--strict --paired-boot")).hasSize(3);
			}
			else {
				assertThat(contract).contains("../mugsun-boot", "process.argv.includes");
				assertThat(pkg).doesNotContain("--strict");
			}
			assertThat(project.readText(prefix + "manifest.json")).contains("nativeResources/icons/1024x1024.png");
			assertThat(project.readText(prefix + "scripts/gen-icons.mjs")).contains("nativeResources/icons/");
			for (int size : List.of(72, 96, 144, 192, 1024)) {
				try (var in = project.get(prefix + "nativeResources/icons/" + size + "x" + size + ".png").openStream()) {
					var image = javax.imageio.ImageIO.read(in);
					assertThat(image.getWidth()).isEqualTo(size);
					assertThat(image.getColorModel().hasAlpha()).isFalse();
				}
			}
		}
	}

	@Test
	void incompleteAppSkillsAreUnavailableEvenWithCorrectPins(@TempDir Path tmp) throws Exception {
		var props = new MugsunStartProperties();
		var sources = props.getSources();
		sources.setArchiveDir(tmp.toString());
		sources.setCacheDir(tmp.resolve("cache").toString());
		sources.getApp().setLocalDir(tmp.resolve("local").toString());
		var provider = new SourceArchiveProvider(props, this.catalogRepository);
		String version = this.catalogRepository.get().platform().appVersion();
		Path tar = tmp.resolve("mugsun-app.tar.gz");
		String mirror = ".hbuilderx/uni-agent/skills/mugsun-app-backend/SKILL.md";
		for (String defect : List.of("missing", "different", "empty")) {
			var files = TemplateFixtures.skills();
			files.put("manifest.json", "{}");
			if ("missing".equals(defect)) {
				files.remove(mirror);
			}
			else if ("empty".equals(defect)) {
				files.put(mirror, "");
				files.put(".agents/skills/mugsun-app-backend/SKILL.md", "");
			}
			else {
				files.put(mirror, "drift");
			}
			for (var file : files.entrySet()) {
				writeFile(tmp.resolve("local").resolve(file.getKey()), file.getValue());
			}
			sources.setMode("local-dir");
			assertThat(provider.getArchive("app").isReady()).as(defect).isFalse();
			createTarGz(tar, "app/", files);
			sources.getApp().setSha256(ArchiveExtractor.sha256Hex(tar));
			sources.setMode("archive-dir");
			assertThat(provider.getArchive("app").isReady()).as(defect).isFalse();
			assertThat(provider.healthSources().get("app")).doesNotContainKey("provenance");
			sources.setMode("remote-url");
			sources.getApp().setUrl("https://example.invalid/app.tar.gz");
			Files.copy(tar, tmp.resolve("cache/mugsun-app-" + version + ".tar.gz"),
					java.nio.file.StandardCopyOption.REPLACE_EXISTING);
			assertThat(provider.getArchive("app").isReady()).as(defect).isFalse();
		}
	}

	@Test
	void independentReleasePinRejectsCoordinatedReplacement(@TempDir Path tmp) throws Exception {
		var props = new MugsunStartProperties();
		var sources = props.getSources();
		sources.setMode("archive-dir");
		sources.setArchiveDir(tmp.toString());
		sources.setCacheDir(tmp.resolve("cache").toString());
		var provider = new SourceArchiveProvider(props, this.catalogRepository);
		String version = this.catalogRepository.get().platform().bootVersion();
		String commit = "a".repeat(40);
		Path tar = tmp.resolve("mugsun-boot.tar.gz");
		String fields = "repo=boot\nversion=" + version + "\ncatalogVersion=" + this.catalogRepository.get().catalogVersion()
				+ "\norigin=release\ncommit=" + commit + "\ntag=v" + version + "\nsha256=";
		createTarGz(tar, "boot/", java.util.Map.of("pom.xml", "<project/>"));
		String sha = ArchiveExtractor.sha256Hex(tar);
		writeFile(Path.of(tar + ".manifest"), fields + sha);
		sources.getBoot().setTrustedRelease(version + ":" + commit + ":" + sha);
		assertThat(provider.requireArchive("boot").provenance().origin()).isEqualTo("release");
		createTarGz(tar, "boot/", java.util.Map.of("pom.xml", "<project>different</project>"));
		writeFile(Path.of(tar + ".manifest"), fields + ArchiveExtractor.sha256Hex(tar));
		assertThat(provider.getArchive("boot").isReady()).isFalse();
		Files.delete(Path.of(tar + ".manifest"));
		assertThat(provider.getArchive("boot").isReady()).isFalse();
	}

	@Test
	void missingLockDoesNotBypassPackageValidation(@TempDir Path tmp) throws Exception {
		var props = new MugsunStartProperties();
		props.getSources().getPc().setLocalDir(tmp.toString());
		var provider = new SourceArchiveProvider(props, this.catalogRepository);
		var raw = new GenerateRequest();
		raw.setProjectType("fullstack");
		var request = this.validator.validateAndResolve(raw);
		writeFile(tmp.resolve("Dockerfile"), TemplateFixtures.PC_DOCKER);
		for (String pkg : List.of("{}", "{\"dependencies\":[]}", "{\"dependencies\":{},\"devDependencies\":42}",
				"{\"dependencies\":{},\"optionalDependencies\":false}")) {
			writeFile(tmp.resolve("package.json"), pkg);
			assertThatThrownBy(() -> this.pcFrontendSlicer.sliceInto(request, provider.requireArchive("pc"),
					new VirtualProject("billing", "fullstack"), "frontend/"))
					.isInstanceOf(MugsunRequestException.class).hasMessage("TEMPLATE_UNAVAILABLE");
		}
	}

	@Test
	void pcPreservesOnlyExactLowercasePnpmDigests(@TempDir Path tmp) throws Exception {
		var props = new MugsunStartProperties();
		props.getSources().getPc().setLocalDir(tmp.toString());
		var provider = new SourceArchiveProvider(props, this.catalogRepository);
		var raw = new GenerateRequest();
		raw.setProjectType("fullstack");
		var request = this.validator.validateAndResolve(raw);
		writeFile(tmp.resolve("Dockerfile"), TemplateFixtures.PC_DOCKER);
		String pinned = "pnpm@" + this.catalogRepository.get().platform().pnpmVersion();
		for (int bits : List.of(224, 256, 384, 512)) {
			String hex = "a0".repeat(bits / 8);
			for (String digest : List.of(hex, hex.substring(1), hex + "0", hex.replace('a', 'A'), hex.replace('a', 'g'))) {
				String manager = pinned + "+sha" + bits + "." + digest;
				writeFile(tmp.resolve("package.json"), "{\"packageManager\":\"" + manager + "\",\"dependencies\":{}}");
				var project = new VirtualProject("billing", "fullstack");
				this.pcFrontendSlicer.sliceInto(request, provider.requireArchive("pc"), project, "frontend/");
				var pkg = this.jsonMapper.readTree(project.readText("frontend/package.json"));
				assertThat(pkg.path("packageManager").asString()).as(manager)
						.isEqualTo(digest.equals(hex) ? manager : pinned);
			}
		}
	}

	@Test
	void changedBuildTemplatesFailClosed(@TempDir Path tmp) throws Exception {
		var props = new MugsunStartProperties();
		var raw = new GenerateRequest();
		raw.setProjectType("fullstack");
		raw.setArtifactId("billing");
		var req = this.validator.validateAndResolve(raw);
		Path boot = tmp.resolve("boot");
		TemplateFixtures.boot(boot);
		writeFile(boot.resolve("pom.xml"), "<project><modules></modules></project>");
		props.getSources().getBoot().setLocalDir(boot.toString());
		var provider = new SourceArchiveProvider(props, this.catalogRepository);
		for (String bad : List.of("", "FROM build", TemplateFixtures.BOOT_DOCKER.replace("WORKDIR /build", "WORKDIR /other"),
				TemplateFixtures.BOOT_DOCKER.replace("-pl", "--projects"),
				TemplateFixtures.BOOT_DOCKER.replace("mugsun-boot.jar", "other.jar"),
				TemplateFixtures.BOOT_DOCKER + "COPY ../wrong ./")) {
			if (bad.isEmpty()) {
				Files.delete(boot.resolve("Dockerfile"));
			}
			else {
				writeFile(boot.resolve("Dockerfile"), bad);
			}
			assertThatThrownBy(() -> this.bootPlatformSlicer.sliceInto(req, provider.requireArchive("boot"),
					new VirtualProject("billing", "fullstack"), "backend/", false))
					.isInstanceOf(MugsunRequestException.class).hasMessage("TEMPLATE_UNAVAILABLE");
		}
		Path pc = tmp.resolve("pc");
		String pinned = "pnpm@" + this.catalogRepository.get().platform().pnpmVersion();
		String pkg = "{\"packageManager\":\"" + pinned + "+sha512.abc\",\"dependencies\":{\"vue\":\"^3.0.0\"}}";
		writeFile(pc.resolve("package.json"), pkg);
		writeFile(pc.resolve("Dockerfile"), TemplateFixtures.PC_DOCKER);
		props.getSources().getPc().setLocalDir(pc.toString());
		String valid = TemplateFixtures.lock(pkg);
		for (var modules : List.of(List.<String>of(), List.of("gis", "track", "ai"))) {
			raw.setModules(modules);
			var resolved = this.validator.validateAndResolve(raw);
			Path lock = pc.resolve("pnpm-lock.yaml");
			for (String bad : List.of("", "lockfileVersion: '9.0'", valid.replace("9.0", "8.0"),
					valid.replace(".:", "other:"), valid.replace("vue", "old"), valid.replace("^3", "^2"),
					valid.replace("specifier: '^3.0.0'", "specifier: 'bad'\n        specifier: '^3.0.0'"),
					valid.replace("version:", "unknown:"), valid.replace("snapshots:", "unsupported:"),
					valid.replace("version: '3.0.0'", "version: '3.0.1'"),
					valid.replace("  'vue@3.0.0': {}", "  'other@3.0.0': {}"),
					valid.replace("  'vue@3.0.0':\n", "  'other@3.0.0':\n"),
					valid.replace("resolution:", "missing:"),
					valid.replace(": {}", ": {dependencies: {missing: '1.0.0'}}"),
					valid.substring(0, valid.indexOf("packages:")) + "packages: {}\nsnapshots: {}\n",
					valid.replace("importers:", "importers: ["))) {
				if (bad.isEmpty()) {
					Files.deleteIfExists(lock);
					var project = new VirtualProject("billing", "fullstack");
					this.pcFrontendSlicer.sliceInto(resolved, provider.requireArchive("pc"), project, "frontend/");
					assertThat(project.readText("frontend/Dockerfile")).contains("COPY package.json ./",
							"pnpm install --no-frozen-lockfile").doesNotContain("pnpm-lock.yaml", "--frozen-lockfile");
					assertThat(project.warnings()).extracting(w -> w.code()).containsExactly("PC_LOCKFILE_MISSING");
					continue;
				}
				else {
					writeFile(lock, bad);
				}
				assertThatThrownBy(() -> this.pcFrontendSlicer.sliceInto(resolved, provider.requireArchive("pc"),
						new VirtualProject("billing", "fullstack"), "frontend/"))
						.isInstanceOf(MugsunRequestException.class).hasMessage("TEMPLATE_UNAVAILABLE");
			}
			writeFile(lock, valid);
			var project = new VirtualProject("billing", "fullstack");
			this.pcFrontendSlicer.sliceInto(resolved, provider.requireArchive("pc"), project, "frontend/");
			assertThat(this.jsonMapper.readTree(project.readText("frontend/package.json"))
					.path("packageManager").asString()).isEqualTo(pinned);
			assertThat(project.readText("frontend/Dockerfile")).contains("corepack prepare " + pinned + " --activate");
		}
	}

	@Test
	void brokenCurrentNeverFallsBackToStaleFlatArchives(@TempDir Path tmp) throws Exception {
		var props = new MugsunStartProperties();
		props.getSources().setMode("archive-dir");
		props.getSources().setArchiveDir(tmp.toString());
		props.getSources().setCacheDir(tmp.resolve("cache").toString());
		Path archive = tmp.resolve("mugsun-boot.tar.gz");
		createTarGz(archive, "boot/", java.util.Map.of("pom.xml", "<project/>"));
		props.getSources().getBoot().setSha256(ArchiveExtractor.sha256Hex(archive));
		var provider = new SourceArchiveProvider(props, this.catalogRepository);
		var repos = List.of("boot");
		var flat = provider.snapshot(repos);
		assertThat(flat.require("boot").isReady()).isTrue();
		Path link = Files.createSymbolicLink(tmp.resolve("current"), Path.of(".releases/missing"));
		assertThat(provider.snapshot(repos).archives().get("boot").isReady()).isFalse();
		Files.delete(link);
		assertThat(provider.snapshot(repos).revision()).isEqualTo(flat.revision());
	}

	@Test
	void snapshotPinsOneGenerationAcrossConcurrentCurrentSwap(@TempDir Path tmp) throws Exception {
		var props = new MugsunStartProperties();
		props.getSources().setMode("archive-dir");
		props.getSources().setArchiveDir(tmp.toString());
		props.getSources().setCacheDir(tmp.resolve("cache").toString());
		for (String generation : List.of("A", "B")) {
			Path dir = Files.createDirectories(tmp.resolve(".releases").resolve(generation));
			for (String repo : List.of("boot", "pc", "app")) {
				Path archive = dir.resolve("mugsun-" + repo + ".tar.gz");
				var files = new java.util.LinkedHashMap<String, String>();
				files.put("LICENSE", generation);
				switch (repo) {
					case "boot" -> files.put("pom.xml", "<project/>");
					case "pc" -> files.put("package.json", "{}");
					case "app" -> {
						files.put("manifest.json", "{}");
						files.putAll(TemplateFixtures.skills());
					}
				}
				createTarGz(archive, repo + "/", files);
				String sha = ArchiveExtractor.sha256Hex(archive);
				var catalog = this.catalogRepository.get();
				writeFile(Path.of(archive + ".sha256"), sha + "  " + archive.getFileName() + "\n");
				writeFile(Path.of(archive + ".manifest"), "repo=" + repo + "\nversion=" + catalog.platform().repoVersion(repo)
						+ "\ncatalogVersion=" + catalog.catalogVersion() + "\norigin=local\ncommit=unknown\ntag=\nsha256=" + sha);
			}
		}
		Path current = Files.createSymbolicLink(tmp.resolve("current"), Path.of(".releases/A"));
		var pinned = new java.util.concurrent.CompletableFuture<Void>();
		var swapped = new java.util.concurrent.CompletableFuture<Void>();
		var provider = new SourceArchiveProvider(props, this.catalogRepository) {
			@Override
			protected SourceArchive getArchive(String repo, Path directory) {
				SourceArchive archive = super.getArchive(repo, directory);
				if ("boot".equals(repo) && pinned.complete(null)) {
					swapped.orTimeout(10, java.util.concurrent.TimeUnit.SECONDS).join();
				}
				return archive;
			}
		};
		try (var executor = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor()) {
			var pending = executor.submit(() -> provider.snapshot());
			pinned.get(10, java.util.concurrent.TimeUnit.SECONDS);
			Path next = Files.createSymbolicLink(tmp.resolve("next"), Path.of(".releases/B"));
			Files.move(next, current, java.nio.file.StandardCopyOption.ATOMIC_MOVE,
					java.nio.file.StandardCopyOption.REPLACE_EXISTING);
			swapped.complete(null);
			var first = pending.get();
			var second = provider.snapshot();
			assertThat(first.revision()).isNotEqualTo(second.revision());
			for (var snapshot : List.of(first, second)) {
				String expected = snapshot == first ? "A" : "B";
				for (String repo : List.of("boot", "pc", "app")) {
					SourceArchive source = snapshot.require(repo);
					var license = source.listEntries().stream().filter(e -> e.path().equals("LICENSE")).findFirst().orElseThrow();
					assertThat(new String(license.readAllBytes(), StandardCharsets.UTF_8)).isEqualTo(expected);
					Path tar = tmp.resolve(".releases/" + expected + "/mugsun-" + repo + ".tar.gz");
					assertThat(source.provenance().sha256()).isEqualTo(ArchiveExtractor.sha256Hex(tar));
				}
			}
		}
	}

	@Test
	void requestPinsArchiveDuringPrepareOverlayAndDownload(@TempDir Path tmp) throws Exception {
		var props = new MugsunStartProperties();
		var sources = props.getSources();
		sources.setMode("archive-dir");
		sources.setArchiveDir(tmp.toString());
		sources.setCacheDir(tmp.resolve("cache").toString());
		Path tar = tmp.resolve("mugsun-boot.tar.gz");
		String pom = "<project><modules></modules></project>";
		var loader = new SourceArchiveProvider(props, this.catalogRepository);
		createTarGz(tar, "boot/", java.util.Map.of("pom.xml", pom, "mugsun-boot-core/pom.xml", "<project/>", "LICENSE", "A"));
		sources.getBoot().setSha256(ArchiveExtractor.sha256Hex(tar));
		var a = loader.snapshot(List.of("boot"));
		createTarGz(tar, "boot/", java.util.Map.of("pom.xml", pom, "mugsun-boot-core/pom.xml", "<project/>", "LICENSE", "B"));
		sources.getBoot().setSha256(ArchiveExtractor.sha256Hex(tar));
		var b = loader.snapshot(List.of("boot"));
		assertThat(a.revision()).isNotEqualTo(b.revision());

		// 第一次读取返回 A，之后立刻切换到 B。普通 LICENSE 条目路径、长度和权限相同。
		var reads = new java.util.concurrent.atomic.AtomicInteger();
		var switching = new SourceArchiveProvider(props, this.catalogRepository) {
			@Override
			protected SourceArchive getArchive(String repo, Path directory) {
				if ("boot".equals(repo)) {
					return reads.getAndIncrement() == 0 ? a.require(repo) : b.require(repo);
				}
				return super.getArchive(repo, directory);
			}
		};
		var generator = new ProjectGeneratorService(this.catalogRepository, props, switching, null,
				this.bootPlatformSlicer, this.pcFrontendSlicer, this.appClientSlicer);
		var cache = new StaticZipEntryCache();
		var bundles = new StaticBundleService(cache, this.catalogRepository);
		var guard = new GenerationGuard(props);
		var downloads = new StarterDownloadController(this.validator, generator, guard, this.jsonMapper,
				this.catalogRepository, switching, cache, bundles);
		var controller = new StaticBundleController(switching, bundles, guard);
		var raw = new GenerateRequest();
		raw.setProjectType("backend");
		raw.setArtifactId("billing");
		var options = new GenerateRequest.DeliveryOptions();
		options.setDockerfile(false);
		options.setDockerCompose(false);
		raw.setDeliveryOptions(options);
		var http = new MockHttpServletRequest();
		JsonNode overlay = this.jsonMapper.valueToTree(downloads.overlay(http, raw).getBody());
		assertThat(reads.get()).isOne();
		assertThat(overlay.path("rev").asString()).isEqualTo(a.revision());
		assertThat(overlay.path("bundles").get(0).path("sha256").asString())
				.isEqualTo(bundles.getOrComputeMeta(a.require("boot")).sha256());
		assertThat(overlay.path("keepEntries").path("boot").toString()).contains("LICENSE");
		var manifest = overlay.path("overlayFiles").valueStream()
				.filter(f -> f.path("path").asString().equals("SOURCE-MANIFEST.properties")).findFirst().orElseThrow();
		assertThat(new String(java.util.Base64.getDecoder().decode(manifest.path("contentBase64").asString()), StandardCharsets.UTF_8))
				.contains("boot.archiveSha256=" + a.require("boot").contentDigest());
		assertThatThrownBy(() -> controller.downloadBundle("boot", a.revision(), http, new MockHttpServletResponse()))
				.isInstanceOf(MugsunRequestException.class).hasMessage("FILE_NOT_FOUND");

		reads.set(0);
		var prepared = downloads.prepare(http, raw).getBody();
		assertThat(prepared.get("rev")).isEqualTo(a.revision());
		assertThat(reads.get()).isOne();
		for (var expected : List.of(b, a)) {
			reads.set(expected == a ? 0 : 1);
			var get = new MockHttpServletRequest("GET", "/starter.zip");
			get.setParameter("projectType", "backend");
			get.setParameter("artifactId", "billing");
			get.setParameter("dockerfile", "false");
			get.setParameter("dockerCompose", "false");
			get.setParameter("rev", expected.revision());
			var response = new MockHttpServletResponse();
			downloads.downloadGet(get, response);
			var contents = new java.util.HashMap<String, String>();
			try (var zip = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(response.getContentAsByteArray()))) {
				for (var e = zip.getNextEntry(); e != null; e = zip.getNextEntry()) {
					contents.put(e.getName(), new String(zip.readAllBytes(), StandardCharsets.UTF_8));
				}
			}
			assertThat(contents.get("billing/LICENSE")).isEqualTo(expected == a ? "A" : "B");
			assertThat(contents.get("billing/SOURCE-MANIFEST.properties")).contains(expected.require("boot").contentDigest());
		}
	}

	@Test
	void localSnapshotKeepsBytesAndChangesRevisionWithoutHeadChange(@TempDir Path tmp) throws Exception {
		var props = new MugsunStartProperties();
		props.getSources().getBoot().setLocalDir(tmp.toString());
		writeFile(tmp.resolve("pom.xml"), "<project/>");
		writeFile(tmp.resolve("LICENSE"), "original");
		var provider = new SourceArchiveProvider(props, this.catalogRepository);
		var snapshot = provider.snapshot();
		writeFile(tmp.resolve("LICENSE"), "modified");
		assertThat(provider.currentRevision()).isNotEqualTo(snapshot.revision());
		var file = snapshot.require("boot").listEntries().stream().filter(e -> e.path().equals("LICENSE")).findFirst().orElseThrow();
		assertThat(file.readAllBytes()).isEqualTo("original".getBytes(StandardCharsets.UTF_8));
	}

	@Test
	void overlayRejectsSamePathAndModeFromAnotherArchive(@TempDir Path tmp) {
		var project = new VirtualProject("billing", "backend");
		project.putSourceRef("src/a", new SourceEntry.PathSourceEntry("src/a", tmp, 1, false, "boot:old", "boot"));
		var other = new SourceEntry.PathSourceEntry("src/a", tmp, 1, false, "boot:new", "boot");
		assertThatThrownBy(() -> ExportBaseline.bind(project, "", List.of(other)))
				.isInstanceOf(MugsunRequestException.class).hasMessage("TEMPLATE_UNAVAILABLE");
	}

	private static boolean nodeAvailable() {
		return java.util.Arrays.stream(System.getenv().getOrDefault("PATH", "").split(java.io.File.pathSeparator))
				.anyMatch(dir -> Files.isExecutable(Path.of(dir, "node")) || Files.isExecutable(Path.of(dir, "node.exe")));
	}

	@Test
	@org.junit.jupiter.api.condition.EnabledIf("nodeAvailable")
	void emptyMainAdapterCannotPassWithThreeAuxiliaryCalls(@TempDir Path tmp) throws Exception {
		var raw = new GenerateRequest();
		raw.setProjectType("backend");
		raw.setIncludeApp(true);
		String script = AppClientSlicer.pairedContract(TemplateFixtures.APP_CONTRACT, this.validator.validateAndResolve(raw));
		writeFile(tmp.resolve("check.mjs"), script);
		Path main = tmp.resolve("core/adapter/mugsun-boot.ts");
		for (String body : List.of("call", "", "missing")) {
			if ("missing".equals(body)) {
				Files.delete(main);
			}
			else {
				writeFile(main, body);
			}
			Process child = new ProcessBuilder("node", "check.mjs", "--strict").directory(tmp.toFile())
					.redirectErrorStream(true).start();
			String output = new String(child.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
			assertThat(child.waitFor()).as(output).isEqualTo("call".equals(body) ? 0 : 1);
		}
	}

	@Test
	void modernSingleBaselineGuardWithHasTrackModuleIsUntouched(@TempDir Path tmp) throws Exception {
		writeFile(tmp.resolve("pom.xml"), "<project><modules></modules></project>");
		TemplateFixtures.boot(tmp);
		String guardPath = "mugsun-boot-core/src/test/java/com/mugsun/boot/db/SingleBaselineMigrationGuardTest.java";
		String modern = """
				class SingleBaselineMigrationGuardTest {
					private static final java.util.List<String> TRACK_DIRS = java.util.List.of("a", "b");
					void test1() {
						if (hasTrackModule(root)) {
							for (String dir : TRACK_DIRS) { }
						}
					}
					void test2() {
						for (String dir : TRACK_DIRS) { }
					}
					private static boolean hasTrackModule(java.nio.file.Path root) { return false; }
				}
				""";
		writeFile(tmp.resolve(guardPath), modern);
		var props = new MugsunStartProperties();
		props.getSources().getBoot().setLocalDir(tmp.toString());
		var archive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("boot");
		var raw = new GenerateRequest();
		raw.setProjectType("backend");
		raw.setArtifactId("demo");
		raw.setModules(List.of());
		var project = new VirtualProject("demo", "backend");
		this.bootPlatformSlicer.sliceInto(this.validator.validateAndResolve(raw), archive, project, "", true);
		assertThat(project.readText(guardPath)).isEqualTo(modern);
	}

	@Test
	void pcFrontendSlicerUnignoresEnvAndWritesEnvProductionFlags(@TempDir Path tmp) throws Exception {
		Path pcRoot = tmp.resolve("pc");
		writeFile(pcRoot.resolve("package.json"), "{\"name\":\"mugsun-pc\",\"dependencies\":{\"vue\":\"^3.5.0\"}}");
		TemplateFixtures.pc(pcRoot);
		writeFile(pcRoot.resolve(".dockerignore"), "node_modules\n.env\n.env.*\n!.env.production\n!.env.development\n");
		writeFile(pcRoot.resolve(".env"), "VITE_PORT = 3006\nVITE_ENABLE_GIS = true\nVITE_ENABLE_TRACK = true\nVITE_ENABLE_AI = true\n");
		writeFile(pcRoot.resolve(".env.production"), "VITE_BASE_URL = /\nVITE_API_URL = /\n");
		var props = new MugsunStartProperties();
		props.getSources().getPc().setLocalDir(pcRoot.toString());
		var archive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("pc");
		var raw = new GenerateRequest();
		raw.setProjectType("fullstack");
		raw.setArtifactId("acme");
		raw.setModules(List.of());
		var project = new VirtualProject("acme", "fullstack");
		this.pcFrontendSlicer.sliceInto(this.validator.validateAndResolve(raw), archive, project, "frontend/");
		assertThat(project.readText("frontend/.dockerignore")).contains("!.env\n");
		assertThat(project.readText("frontend/.env.production"))
			.contains("VITE_ENABLE_GIS = false", "VITE_ENABLE_TRACK = false", "VITE_ENABLE_AI = false");
	}

	@Test
	void appPreservesCommittedRealNativeIconsAndRejectsUnpackageDist(@TempDir Path tmp) throws Exception {
		writeFile(tmp.resolve("manifest.json"), """
				{"name":"shop","app-ios":{"distribute":{"icons":{"appstore":"unpackage/res/icons/1024x1024.png"}}}}
				""");
		TemplateFixtures.app(tmp);
		writeFile(tmp.resolve("unpackage/dist/leak.js"), "secret");
		byte[] sentinel1024 = "REAL-1024-PNG-SENTINEL".getBytes(StandardCharsets.UTF_8);
		for (int size : List.of(72, 96, 144, 192, 1024)) {
			Path icon = tmp.resolve("unpackage/res/icons/" + size + "x" + size + ".png");
			Files.createDirectories(icon.getParent());
			Files.write(icon, size == 1024 ? sentinel1024 : ("REAL-" + size).getBytes(StandardCharsets.UTF_8));
		}
		var props = new MugsunStartProperties();
		props.getSources().getApp().setLocalDir(tmp.toString());
		var archive = new SourceArchiveProvider(props, this.catalogRepository).requireArchive("app");
		assertThat(archive.listEntries()).extracting(SourceEntry::path)
			.contains("unpackage/res/icons/1024x1024.png")
			.doesNotContain("unpackage/dist/leak.js");
		var raw = new GenerateRequest();
		raw.setProjectType("mobile-app");
		var project = new VirtualProject("shop", "mobile-app");
		this.appClientSlicer.sliceInto(this.validator.validateAndResolve(raw), archive, project, "", false);
		assertThat(project.readText("manifest.json")).contains("unpackage/res/icons/1024x1024.png");
		assertThat(project.contains("nativeResources/icons/1024x1024.png")).isFalse();
		assertThat(project.get("unpackage/res/icons/1024x1024.png").readBytes()).isEqualTo(sentinel1024);
	}

	@Test
	void archiveExtractionSelfHealsIncompleteTargetAndWorktreeResolvesCommit(@TempDir Path tmp) throws Exception {
		// 1. 残留无 marker 的不完整 extracted 目录时，ensureExtracted 须自动清理并成功解包
		var props = new MugsunStartProperties();
		props.getSources().setMode("archive-dir");
		props.getSources().setArchiveDir(tmp.resolve("archives").toString());
		props.getSources().setCacheDir(tmp.resolve("cache").toString());
		Path tar = tmp.resolve("archives/mugsun-boot.tar.gz");
		Files.createDirectories(tar.getParent());
		createTarGz(tar, "boot/", java.util.Map.of("pom.xml", "<project/>"));
		String sha = ArchiveExtractor.sha256Hex(tar);
		props.getSources().getBoot().setSha256(sha);
		String ver = this.catalogRepository.get().platform().bootVersion();
		Path stale = tmp.resolve("cache/extracted-boot-" + ver + "-" + sha + "-" + SourceArchiveProvider.BUNDLE_RULES_VERSION);
		writeFile(stale.resolve("partial.tmp"), "broken");
		var provider = new SourceArchiveProvider(props, this.catalogRepository);
		assertThat(provider.requireArchive("boot").isReady()).isTrue();
		assertThat(Files.exists(stale.resolve("partial.tmp"))).isFalse();
		assertThat(Files.isRegularFile(stale.resolve("pom.xml"))).isTrue();

		// 2. Git worktree（.git 为文件）+ packed-refs 须正确解析 commit SHA 而非 unknown
		Path commonGit = tmp.resolve("repo.git");
		Path wtGit = commonGit.resolve("worktrees/wt1");
		String expectedCommit = "1234567890abcdef1234567890abcdef12345678";
		writeFile(commonGit.resolve("packed-refs"), "# pack-refs\n" + expectedCommit + " refs/heads/main\n");
		writeFile(wtGit.resolve("commondir"), "../..\n");
		writeFile(wtGit.resolve("HEAD"), "ref: refs/heads/main\n");
		Path wt = tmp.resolve("wt-boot");
		writeFile(wt.resolve("pom.xml"), "<project/>");
		writeFile(wt.resolve(".git"), "gitdir: " + wtGit.toAbsolutePath() + "\n");
		var wtProps = new MugsunStartProperties();
		wtProps.getSources().getBoot().setLocalDir(wt.toString());
		var wtArchive = new SourceArchiveProvider(wtProps, this.catalogRepository).requireArchive("boot");
		assertThat(wtArchive.provenance().commit()).isEqualTo(expectedCommit);
	}

	private static void assertFastCommand(VirtualProject project, String artifact) {
		String command = "./mvnw -B -pl " + artifact + "-biz,mugsun-boot-server -am -Pfast test";
		assertThat(project.readText("README.md")).contains(command);
		assertThat(project.readText(".github/workflows/ci.yml")).contains(command);
	}

	private static void writeFile(Path path, String content) throws IOException {
		Files.createDirectories(path.getParent());
		Files.writeString(path, content, StandardCharsets.UTF_8);
	}
}
