FROM node:24-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json ./web/
RUN npm ci --ignore-scripts
COPY web ./web
RUN npm run build

FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --workspaces=false && npm cache clean --force \
  && ln -s "$(find /app/node_modules/@anthropic-ai/claude-agent-sdk-linux-* -name claude -type f | grep -v musl | head -1)" /usr/local/bin/claude \
  && claude --version
COPY src ./src
COPY --from=web /app/dist ./dist
COPY templates ./templates
RUN mkdir data && chown node:node data
USER node
ENV HOST=0.0.0.0 DATA_DIR=/app/data CLAUDE_CONFIG_DIR=/app/data/claude
CMD ["node", "src/index.ts"]
