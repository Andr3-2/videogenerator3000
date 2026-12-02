# One image for the web app and the Node worker (the worker just runs a different command).
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
# Libraries Remotion's headless Chrome needs to render videos.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg ca-certificates libnss3 libdbus-1-3 libatk1.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 \
      libxfixes3 libxcomposite1 libxdamage1 libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 \
    && rm -rf /var/lib/apt/lists/*
# yt-dlp fetches YouTube clips. The official build includes the YouTube challenge solver; it runs on this image's Node.
# The worker updates it on start, since YouTube changes often. Intel/AMD PCs and Apple-chip Macs need different builds.
ARG TARGETARCH
ADD https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux /tmp/yt-dlp-amd64
ADD https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux_aarch64 /tmp/yt-dlp-arm64
RUN install -m 755 /tmp/yt-dlp-${TARGETARCH:-amd64} /usr/local/bin/yt-dlp && rm -f /tmp/yt-dlp-*
COPY --from=build /app ./
# Download Remotion's headless browser at build time, so the first render doesn't wait for it.
RUN node -e "require('@remotion/renderer').ensureBrowser().then(() => console.log('Remotion browser ready'))"
EXPOSE 3000
CMD ["sh", "-c", "npm run db:push && npm run db:seed && npm start"]
