FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force \
  && ln -s "$(find /app/node_modules/@anthropic-ai/claude-agent-sdk-linux-* -name claude -type f | grep -v musl | head -1)" /usr/local/bin/claude \
  && claude --version
COPY src ./src
COPY public ./public
COPY templates ./templates
RUN mkdir data && chown node:node data
USER node
ENV HOST=0.0.0.0 DATA_DIR=/app/data CLAUDE_CONFIG_DIR=/app/data/claude
CMD ["node", "src/index.ts"]
