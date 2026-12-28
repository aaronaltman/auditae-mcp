# AuditAE SEO MCP server (stdio).
# The four local tools (validate_schema, generate_schema, check_ai_crawlers,
# check_llms_txt) need no key. Set AUDITAE_API_KEY to add the hosted tools
# (create one at https://auditae.app/dashboard/keys).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run typecheck && npm run build

FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
ENTRYPOINT ["node", "dist/auditae-mcp.js"]
