# Installing the AuditAE MCP server

AuditAE is a hosted (remote) MCP server. There is nothing to clone, build or run locally.

1. Ask the user to create an API key at https://auditae.app/dashboard/keys. A new account needs no card and starts with free credit.
2. Add this entry to the MCP settings file (for Cline: `cline_mcp_settings.json`):

```json
{
  "mcpServers": {
    "auditae": {
      "type": "streamableHttp",
      "url": "https://auditae.app/api/mcp",
      "headers": {
        "Authorization": "Bearer <API_KEY>"
      },
      "timeout": 300
    }
  }
}
```

3. Replace `<API_KEY>` with the user's key (it starts with `ae_live_`).
4. Check the connection by calling `get_balance` (free). Then `list_sites` (free) shows the user's sites.

Paid tools state their price in their description; ask the user before calling one. Crawls and multi-engine citation checks can take a few minutes, which is why the timeout is 300 seconds.
