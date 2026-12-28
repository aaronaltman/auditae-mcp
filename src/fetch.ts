// Small, bounded HTTP GET used by the local checks. Runs on the user's own
// machine: no proxy, no AuditAE account. Follows up to 5 redirects, stops
// after `maxBytes`, and gives up after `timeoutMs`.

export type Fetched = {
  url: string
  status: number | null
  contentType: string | null
  body: string
  error: string | null
}

const UA = "Mozilla/5.0 (compatible; AuditAE-MCP-local/0.2; +https://github.com/aaronaltman/auditae-mcp)"

export async function getText(url: string, { timeoutMs = 10_000, maxBytes = 512 * 1024 } = {}): Promise<Fetched> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { redirect: "follow", signal: ctrl.signal, headers: { "user-agent": UA, accept: "text/plain,*/*;q=0.8" } })
    const reader = res.body?.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    if (reader) {
      while (size < maxBytes) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        size += value.byteLength
      }
      await reader.cancel().catch(() => {})
    }
    const buf = Buffer.concat(chunks).subarray(0, maxBytes)
    return { url: res.url || url, status: res.status, contentType: res.headers.get("content-type"), body: buf.toString("utf8"), error: null }
  } catch (err) {
    const msg = ctrl.signal.aborted ? `timed out after ${timeoutMs / 1000}s` : err instanceof Error ? err.message : String(err)
    return { url, status: null, contentType: null, body: "", error: msg }
  } finally {
    clearTimeout(timer)
  }
}

/** "acme.com", "https://www.acme.com/x" → https origin; null when unusable. */
export function originOf(input: string): { origin: string; host: string } | null {
  const raw = input.trim()
  if (!raw) return null
  let u: URL
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null
  if (!u.hostname.includes(".")) return null
  return { origin: `${u.protocol}//${u.host}`, host: u.hostname.toLowerCase().replace(/^www\./, "") }
}
