#!/usr/bin/env node
// @auditae/mcp — a transparent stdio <-> Streamable-HTTP bridge.
//
// MCP clients that only speak the local stdio transport (classic Claude
// Desktop, some IDE clients) can't point at a remote URL directly. This
// shim spawns under `npx -y @auditae/mcp`, opens a stdio transport facing
// the client, opens a Streamable-HTTP transport to AuditAE's hosted MCP
// endpoint, and forwards JSON-RPC messages verbatim in both directions.
//
// Because it's a *transparent* proxy (no tool list baked in), it never
// needs republishing when AuditAE adds or changes tools — the live
// endpoint is the single source of truth.
//
// stdout is reserved for JSON-RPC framing. ALL logging goes to stderr.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

const DEFAULT_ENDPOINT = "https://auditae.app/api/mcp"

function log(...args) {
  // Never write to stdout — it carries the JSON-RPC stream.
  console.error("[auditae-mcp]", ...args)
}

function die(message) {
  log(message)
  process.exit(1)
}

function resolveEndpoint() {
  // Precedence: explicit full URL > base URL + /api/mcp > default.
  const full = process.env.AUDITAE_MCP_URL?.trim()
  if (full) return full
  const base = process.env.AUDITAE_API_BASE_URL?.trim()
  if (base) return `${base.replace(/\/+$/, "")}/api/mcp`
  return DEFAULT_ENDPOINT
}

async function main() {
  const apiKey = process.env.AUDITAE_API_KEY?.trim()
  if (!apiKey) {
    die(
      "Missing AUDITAE_API_KEY. Create an org-scoped key (ae_live_…) at " +
        "https://auditae.app/dashboard/keys and set it in your MCP client's " +
        '"env" block. See https://auditae.app/docs/mcp.',
    )
  }

  let endpoint
  try {
    endpoint = new URL(resolveEndpoint())
  } catch {
    die(`Invalid endpoint URL: ${resolveEndpoint()}`)
    return
  }

  const local = new StdioServerTransport()
  const remote = new StreamableHTTPClientTransport(endpoint, {
    requestInit: {
      headers: { Authorization: `Bearer ${apiKey}` },
    },
  })

  let closing = false
  const shutdown = async (reason) => {
    if (closing) return
    closing = true
    if (reason) log(reason)
    await Promise.allSettled([local.close(), remote.close()])
    process.exit(0)
  }

  // Forward every message verbatim in both directions.
  local.onmessage = (message) => {
    remote.send(message).catch((err) => {
      log("error forwarding client→server:", err?.message ?? err)
    })
  }
  remote.onmessage = (message) => {
    local.send(message).catch((err) => {
      log("error forwarding server→client:", err?.message ?? err)
    })
  }

  // If either side drops, tear the whole bridge down.
  local.onclose = () => void shutdown("client disconnected — shutting down")
  remote.onclose = () => void shutdown("server disconnected — shutting down")
  local.onerror = (err) => log("stdio transport error:", err?.message ?? err)
  remote.onerror = (err) => log("remote transport error:", err?.message ?? err)

  // Start the remote first so the client's `initialize` has somewhere to go.
  await remote.start()
  await local.start()

  log(`bridging stdio ↔ ${endpoint.href}`)

  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => void shutdown(`received ${sig}`))
  }
}

main().catch((err) => die(`fatal: ${err?.stack ?? err}`))
