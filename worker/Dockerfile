FROM node:22-bookworm-slim

# Install FFmpeg, ffprobe, Cairo/Pango (for node-canvas), and Devanagari + Latin fonts
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    fonts-noto-core \
    fonts-noto-ui-core \
    libcairo2 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libjpeg62-turbo \
    libgif7 \
    librsvg2-2 \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package manifests and install worker dependencies
COPY package.json ./
RUN npm install --omit=dev && npm install --no-save canvas tsx

# Copy shared deterministic scene schema & 2D renderer + local worker module
COPY src/shared ./src/shared
COPY worker ./worker

ENV NODE_ENV=production

# Library module exposing renderLocalMp4 and probeMp4 (no exposed HTTP server)
CMD ["node", "-e", "console.log('MotionFly local FFmpeg worker ready. Import renderLocalMp4/probeMp4 from worker/worker.ts.')"]
