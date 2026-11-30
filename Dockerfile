# ---------- Stage 1: install, build, pre-download the Whisper model ----------
FROM node:20-slim AS build
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
# CPU-only inference: skip onnxruntime-node's optional CUDA binary download.
ENV npm_config_onnxruntime_node_install_cuda=skip ONNXRUNTIME_NODE_INSTALL_CUDA=skip
RUN npm ci

# Model download is its own layer so code changes don't re-download it.
# Failure is tolerated: the app still boots and reports local STT as "unavailable".
ENV MODELS_DIR=/models WHISPER_MODEL=Xenova/whisper-small
COPY server/scripts server/scripts
RUN mkdir -p /models \
 && (npm run fetch-model -w server \
     || echo "WARN: Whisper model download failed; local STT will report 'unavailable'")

# Offline voices (Piper) for Tamil, Hindi and English: own layer, failure tolerated (browser voices then).
ENV PIPER_VOICES_DIR=/models/piper
RUN npm run fetch-voices -w server \
    || echo "WARN: Piper voice download failed; the app will use browser voices"

COPY . .
RUN npm run build && npm prune --omit=dev \
 # transformers.js's Node build imports only onnxruntime-node/common: drop the browser runtime and
 # the macOS/Windows native binaries a Linux container never loads (~225 MB).
 && rm -rf node_modules/onnxruntime-web \
           node_modules/onnxruntime-node/bin/napi-v*/darwin \
           node_modules/onnxruntime-node/bin/napi-v*/win32

# ---------- Stage 2: slim runtime ----------
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data MODELS_DIR=/models WHISPER_MODEL=Xenova/whisper-small PIPER_VOICES_DIR=/models/piper

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/server/package.json server/
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/server/migrations server/migrations
COPY --from=build /app/client/dist client/dist
COPY --from=build /models /models

# Piper TTS runtime (GPL-3.0, run as a separate process). Failure is tolerated: the app then uses browser voices.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3-venv \
 && rm -rf /var/lib/apt/lists/* \
 && (python3 -m venv /opt/piper \
     && /opt/piper/bin/pip install --no-cache-dir piper-tts==1.8.0 \
     || echo "WARN: Piper install failed; the app will use browser voices")
COPY server/piper server/piper

# Run as the image's unprivileged "node" user (uid 1000, also what Hugging Face Spaces uses).
# /data is owned by it; still group/world-writable for hosts that pick another uid.
RUN mkdir -p /data \
 && chown -R node:node /data /app \
 && chmod 777 /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/dist/index.js"]
