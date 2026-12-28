# Stdio bridge to the hosted AuditAE MCP server (https://auditae.app/api/mcp).
# Needs AUDITAE_API_KEY (create one at https://auditae.app/dashboard/keys).
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY bin ./bin
ENTRYPOINT ["node", "bin/auditae-mcp.mjs"]
