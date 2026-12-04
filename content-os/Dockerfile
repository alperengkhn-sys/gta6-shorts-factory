FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libass9 fonts-liberation fontconfig python3 python3-pip ca-certificates tini \
 && pip3 install --no-cache-dir --break-system-packages yt-dlp \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/*

COPY dist/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY dist/server.mjs ./dist/server.mjs
COPY dist/worker.mjs ./dist/worker.mjs
COPY public ./public

RUN mkdir -p /app/data /app/media /app/tmp \
 && (fc-cache -f >/dev/null 2>&1 || true) \
 && chown -R node:node /app

USER node
EXPOSE 8787
ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","dist/server.mjs"]
