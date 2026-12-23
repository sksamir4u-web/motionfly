FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium ffmpeg fonts-noto-core fonts-noto-color-emoji ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY cloud/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
COPY cloud ./cloud
RUN ./node_modules/.bin/esbuild cloud/page.js --bundle --outfile=cloud/bundle.js
ENV NODE_ENV=production
USER node
CMD ["node","cloud/server.mjs"]
