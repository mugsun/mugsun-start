# syntax=docker/dockerfile:1@sha256:4edf897a3ffa55b89f906fc8cc78afdb3f1834cc9c7083565e611a8a7d5fe99e
# ============================================================
# mugsun-start 极简零数据库单容器镜像（多阶段构建）
#
# 构建上下文为仓库根目录：
#   docker build -f deploy/Dockerfile -t mugsun/start:latest .
#
# Stage 1: Node 22 + pnpm 构建 web/（VITE_API_BASE=/ 同源部署）
# Stage 2: JDK 25 + Maven 构建 server/（打包 ../catalog/catalog.json）
# Stage 3: 轻量 JRE 25 运行时（非 root 用户 mugsun，兼容只读根文件系统）
# ============================================================

# ---------- Stage 1: Web 前端构建 ----------
FROM --platform=$BUILDPLATFORM node:22-alpine@sha256:0a7108bf6c7bf5de370ffb1a3ed6be93d405b43ff159f681a8d18c0e2bc2e402 AS web-build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN corepack enable && corepack prepare pnpm@11.28.2 --activate

WORKDIR /src/web
COPY web/package.json web/pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts

COPY web/ ./
ARG VITE_API_BASE=/
ARG VITE_LA51_ID=""
ARG VITE_LA51_CK=""
ARG VITE_CLARITY_ID=""
ENV VITE_API_BASE=$VITE_API_BASE \
    VITE_LA51_ID=$VITE_LA51_ID \
    VITE_LA51_CK=$VITE_LA51_CK \
    VITE_CLARITY_ID=$VITE_CLARITY_ID
RUN pnpm build

# ---------- Stage 2: 后端生成服务构建 ----------
FROM --platform=$BUILDPLATFORM maven:3.9-eclipse-temurin-25@sha256:93b8a14ea2f412782e4e842651273b4d903e35cc496284f178fbbe2d67d00976 AS server-build
WORKDIR /build
COPY catalog/catalog.json ./catalog/catalog.json
COPY server/pom.xml ./server/pom.xml
COPY server/src ./server/src

WORKDIR /build/server
RUN --mount=type=cache,target=/root/.m2 \
    mvn -B -ntp -q package -DskipTests \
    && jar="$(find target -maxdepth 1 -type f -name '*.jar' ! -name '*.jar.original' ! -name '*-sources.jar' ! -name '*-javadoc.jar' | head -n 1)" \
    && test -n "$jar" \
    && cp "$jar" /build/server.jar

# ---------- Stage 3: 精简 JRE 25 运行时（非 root，只读根文件系统友好） ----------
FROM eclipse-temurin:25-jre-noble@sha256:e1f573688f5faf6da5726c0edc3a52bfd8b160f512532ba3aa5a37a79d5c9ffb

LABEL org.opencontainers.image.title="mugsun-start" \
      org.opencontainers.image.description="Mugsun official project scaffolding generator (start.mugsun.com)" \
      org.opencontainers.image.source="https://github.com/mugsun/mugsun-start" \
      org.opencontainers.image.licenses="MIT"

RUN groupadd -r -g 10001 mugsun \
    && useradd -r -u 10001 -g mugsun -d /app -s /sbin/nologin mugsun \
    && mkdir -p /app/static /app/archives \
    && chown -R mugsun:mugsun /app

COPY --from=server-build --chown=mugsun:mugsun /build/server.jar /app/server.jar
COPY --from=web-build --chown=mugsun:mugsun /src/web/dist /app/static

USER mugsun
WORKDIR /app

ENV MUGSUN_START_PORT=8090 \
    MUGSUN_START_STATIC_DIR=/app/static \
    MUGSUN_START_SOURCES_MODE=archive-dir \
    MUGSUN_START_ARCHIVE_DIR=/app/archives \
    HOME=/tmp \
    JAVA_OPTS="-XX:MaxRAMPercentage=75.0 -Djava.security.egd=file:/dev/./urandom" \
    TZ=Asia/Shanghai

EXPOSE 8090

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=3 \
    CMD ["bash", "-c", "port=\"${MUGSUN_START_PORT:-8090}\"; exec 3<>\"/dev/tcp/127.0.0.1/${port}\" && printf 'GET /healthz HTTP/1.0\\r\\nHost: 127.0.0.1\\r\\n\\r\\n' >&3 && head -n 1 <&3 | grep -q ' 200 '"]

# exec 使 java 成为 PID 1 接收 SIGTERM；强制 tmpdir/tomcat basedir 指向 /tmp 以兼容 read_only: true
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -Djava.io.tmpdir=/tmp -Dserver.tomcat.basedir=/tmp/tomcat -jar /app/server.jar"]
