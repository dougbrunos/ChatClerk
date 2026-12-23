FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force \
  && ln -s "$(find /app/node_modules/@anthropic-ai/claude-agent-sdk-linux-* -name claude -type f | grep -v musl | head -1)" /usr/local/bin/claude \
  && claude --version
COPY src ./src
COPY public ./public
COPY modelo ./modelo
RUN mkdir dados && chown node:node dados
USER node
ENV HOST=0.0.0.0 DADOS=/app/dados CLAUDE_CONFIG_DIR=/app/dados/claude
CMD ["node", "src/index.ts"]
