// @auditae/mcp: a local stdio MCP server.
//
// Four checks run on this machine with no account (validate_schema,
// generate_schema, check_ai_crawlers, check_llms_txt). With AUDITAE_API_KEY
// set, the server also lists AuditAE's hosted tools (Search Console, GA4,
// crawls, rank tracking, AI citation checks, WordPress edits) and forwards
// those calls to https://auditae.app/api/mcp.
//
// stdout carries JSON-RPC. All logging goes to stderr.

import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from "@modelcontextprotocol/sdk/types.js"
import { z } from "zod"
import { LOCAL_TOOLS } from "./local-tools.js"

const VERSION = "0.2.0"
const DEFAULT_ENDPOINT = "https://auditae.app/api/mcp"

const log = (...args: unknown[]) => console.error("[auditae-mcp]", ...args)

function endpoint(): URL {
  const full = process.env.AUDITAE_MCP_URL?.trim()
  const base = process.env.AUDITAE_API_BASE_URL?.trim()
  return new URL(full || (base ? `${base.replace(/\/+$/, "")}/api/mcp` : DEFAULT_ENDPOINT))
}

const localByName = new Map(LOCAL_TOOLS.map((t) => [t.name, t]))
const localDefs: Tool[] = LOCAL_TOOLS.map((t) => ({
  name: t.name,
  title: t.title,
  description: t.description,
  inputSchema: z.toJSONSchema(t.schema) as Tool["inputSchema"],
  annotations: { title: t.title, readOnlyHint: true, openWorldHint: t.name.startsWith("check_") },
}))

// The hosted connection is opened on first use, so a missing or bad key
// never blocks the local tools.
let remote: Promise<Client | null> | null = null
function hosted(): Promise<Client | null> {
  const key = process.env.AUDITAE_API_KEY?.trim()
  if (!key) return Promise.resolve(null)
  remote ??= (async () => {
    try {
      const client = new Client({ name: "auditae-mcp-local", version: VERSION })
      await client.connect(new StreamableHTTPClientTransport(endpoint(), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }))
      return client
    } catch (err) {
      log("hosted AuditAE unavailable:", err instanceof Error ? err.message : err)
      remote = null
      return null
    }
  })()
  return remote
}

async function main() {
  const server = new Server(
    { name: "auditae", title: "AuditAE SEO", version: VERSION },
    {
      capabilities: { tools: {} },
      instructions:
        "AuditAE SEO tools. validate_schema, generate_schema, check_ai_crawlers and check_llms_txt run locally and are free. " +
        "Other tools appear when AUDITAE_API_KEY is set; they run on auditae.app and some are paid (each tool's Billing line says so): get the user's OK before paid calls.",
    },
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const client = await hosted()
    if (!client) return { tools: localDefs }
    try {
      const { tools } = await client.listTools()
      return { tools: [...localDefs, ...tools.filter((t) => !localByName.has(t.name))] }
    } catch (err) {
      log("couldn't list hosted tools:", err instanceof Error ? err.message : err)
      return { tools: localDefs }
    }
  })

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args = {} } = req.params
    const local = localByName.get(name)
    if (local) {
      const parsed = local.schema.safeParse(args)
      if (!parsed.success) {
        return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: "invalid_arguments", issues: parsed.error.issues }, null, 2) }] }
      }
      return local.run(parsed.data)
    }
    const client = await hosted()
    if (!client) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: process.env.AUDITAE_API_KEY?.trim()
              ? `"${name}" is a hosted AuditAE tool, and ${endpoint().host} couldn't be reached or rejected AUDITAE_API_KEY (check the key at https://auditae.app/dashboard/keys). The local tools still work: ${LOCAL_TOOLS.map((t) => t.name).join(", ")}.`
              : `"${name}" is a hosted AuditAE tool. Set AUDITAE_API_KEY (create one at https://auditae.app/dashboard/keys) to use it. The local tools are: ${LOCAL_TOOLS.map((t) => t.name).join(", ")}.`,
          },
        ],
      }
    }
    return client.callTool({ name, arguments: args })
  })

  const transport = new StdioServerTransport()
  await server.connect(transport)
  log(`ready: ${LOCAL_TOOLS.length} local tools${process.env.AUDITAE_API_KEY?.trim() ? ` + hosted tools from ${endpoint().href}` : " (set AUDITAE_API_KEY for hosted tools)"}`)
}

main().catch((err) => {
  log("fatal:", err instanceof Error ? err.stack : err)
  process.exit(1)
})
