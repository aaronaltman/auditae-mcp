// The four checks that run on the user's machine, with no AuditAE account.
// The logic (schema validator and generator, robots.txt and llms.txt
// parsers) is the same code the hosted AuditAE server runs.

import { z } from "zod"
import { validateSchema } from "./lib/schema/validator.js"
import {
  generateSchemaWithReport,
  GENERATE_DATA_FIELDS,
  SchemaInputError,
  SUPPORTED_GENERATOR_TYPES,
  type GenerateInput,
} from "./lib/schema/generate.js"
import {
  contentSignalOf,
  groupsForStatus,
  isHtmlBody,
  robotsFix,
  robotsStatusMessage,
  robotsStatusVerdict,
  ROBOTS_FIX_PRESETS,
  summarizeCatalog,
  type RobotsGroup,
} from "./lib/readiness/robots.js"
import { looksLikeHtml, validateLlmsTxt } from "./lib/readiness/llms-txt.js"
import { getText, originOf } from "./fetch.js"

export type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean }
export type LocalTool = {
  name: string
  title: string
  description: string
  schema: z.ZodObject<z.ZodRawShape>
  run: (args: Record<string, unknown>) => Promise<ToolResult>
}

const json = (value: unknown, isError = false): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  ...(isError ? { isError: true } : {}),
})

const HOSTED_NOTE =
  "Ran locally. With AUDITAE_API_KEY set, AuditAE's hosted tools add Search Console and GA4 data, crawls, rank tracking and AI citation checks."

async function readRobots(origin: string): Promise<{ status: number | null; groups: RobotsGroup[] | null; message: string | null; body: string; error: string | null }> {
  const r = await getText(`${origin}/robots.txt`)
  if (r.status === null) return { status: null, groups: null, message: `Couldn't fetch robots.txt: ${r.error}`, body: "", error: r.error }
  const html = isHtmlBody(r.body)
  const verdict = robotsStatusVerdict(r.status, html)
  return { status: r.status, groups: groupsForStatus(verdict, r.body), message: robotsStatusMessage(r.status, html), body: r.body, error: null }
}

export const LOCAL_TOOLS: LocalTool[] = [
  {
    name: "validate_schema",
    title: "Validate a schema.org JSON-LD payload",
    description:
      "Check a schema.org JSON-LD object before it ships: every node and the nested items search and AI engines read (FAQ answers, breadcrumbs, HowTo steps, Product offers and ratings, addresses), each issue with a property path.\n\n" +
      "Runs locally: no network, no account.\n\n" +
      "Types: Article, BlogPosting, HowTo, FAQPage, Product, Organization, BreadcrumbList, WebSite, SoftwareApplication, Service, LocalBusiness, WebPage, Person and subtypes.\n\n" +
      "Returns { valid, type, checked_types, issues: [{ severity: error|warning|info, property, message }], suggestions }. Fix every error and re-validate.",
    schema: z.object({
      payload: z.record(z.string(), z.unknown()).describe("The full JSON-LD object, including @context and @type (or a @graph array)."),
    }),
    run: async ({ payload }) => json(validateSchema(payload)),
  },
  {
    name: "generate_schema",
    title: "Build a valid JSON-LD payload from a few fields",
    description:
      "Build a complete schema.org JSON-LD object (Article, BlogPosting, HowTo, FAQPage, Product, Organization, BreadcrumbList, WebSite, SoftwareApplication, Service, LocalBusiness) from a few fields, then validate it.\n\n" +
      "Runs locally: no network, no account.\n\n" +
      "Returns { schema, validation, ignored_fields (likely typos), notes (rewritten values, e.g. '15 minutes' → PT15M) }. Relative URLs resolve against data.siteUrl. Bad input: isError listing every problem.",
    schema: z.object({
      type: z.enum(SUPPORTED_GENERATOR_TYPES as [string, ...string[]]).describe("The schema.org type to build."),
      data: z.record(z.string(), z.unknown()).describe(GENERATE_DATA_FIELDS),
    }),
    run: async ({ type, data }) => {
      try {
        const { schema, ignored_fields, notes } = generateSchemaWithReport({ type, data } as GenerateInput)
        return json({ schema, validation: validateSchema(schema), ignored_fields, notes })
      } catch (err) {
        if (err instanceof SchemaInputError) {
          return json({ error: "invalid_input", message: err.message, problems: err.problems, ignored_fields: err.ignored_fields }, true)
        }
        return json({ error: "generate_failed", message: err instanceof Error ? err.message : "Could not generate schema." }, true)
      }
    },
  },
  {
    name: "check_ai_crawlers",
    title: "Check which AI crawlers a site's robots.txt lets in",
    description:
      "Which AI crawlers and assistants (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-User, PerplexityBot, Perplexity-User, Google-Extended, Applebot-Extended…) a site's robots.txt allows, each with the deciding rule, plus paste-ready robots.txt fixes.\n\n" +
      "Runs locally: fetches the site's /robots.txt from this machine, no account. (The hosted version, used when AUDITAE_API_KEY is set, also probes the homepage as AI bots to catch firewall and CDN blocks.)\n\n" +
      "Returns { domain, robots_txt: { url, status, note }, summary: { blocked, limited, training_blocked, unclear, banner }, bots: [{ bot, owner, purpose, verdict, rule }], fixes: [{ title, how: append, robots_txt, bots }] }. fixes are lines to append, never a replacement.",
    schema: z.object({ domain: z.string().min(1).describe('Hostname or URL of the site, e.g. "acme.com".') }),
    run: async ({ domain }) => {
      const o = originOf(String(domain))
      if (!o) return json({ error: "invalid_domain", message: `"${domain}" isn't a hostname or URL.` }, true)
      const robots = await readRobots(o.origin)
      const s = summarizeCatalog(robots.groups)
      const bots = s.rows
        .filter((r) => r.bot.purpose !== "other")
        .map((r) => {
          const rule = r.evaluation?.spec.decidingRule
          return {
            bot: r.bot.label,
            owner: r.bot.owner,
            purpose: r.bot.purpose,
            verdict: r.verdict,
            rule: rule ? `${rule.kind === "allow" ? "Allow" : "Disallow"}: ${rule.value} (line ${rule.line}, User-agent: ${r.evaluation?.spec.matchedAgent})` : null,
          }
        })
      const signal = robots.body ? contentSignalOf(robots.body) : null
      const fixes = robots.groups
        ? ROBOTS_FIX_PRESETS.map(({ preset, title }) => ({ title, fix: robotsFix(preset, robots.groups as RobotsGroup[], undefined, { contentSignal: signal }) }))
            .filter((f) => f.fix.text && (f.fix.preset !== "reallow_search" || s.headlineBlocked.length > 0))
            .map((f) => ({ title: f.title, how: "append", robots_txt: f.fix.text, bots: f.fix.bots, conflicts: f.fix.conflicts }))
        : []
      return json({
        domain: o.host,
        robots_txt: { url: `${o.origin}/robots.txt`, status: robots.status, ...(robots.message ? { note: robots.message } : {}) },
        summary: {
          blocked: s.headlineBlocked.map((r) => r.bot.label),
          limited: s.headline.filter((r) => r.verdict === "limited").map((r) => r.bot.label),
          training_blocked: s.trainingBlocked.map((r) => r.bot.label),
          unclear: s.unclear.map((r) => r.bot.label),
          banner: s.banner,
        },
        bots,
        fixes,
        note: HOSTED_NOTE,
      })
    },
  },
  {
    name: "check_llms_txt",
    title: "Validate a site's llms.txt",
    description:
      "Validate a site's /llms.txt against the llms.txt format (plain text, H1 title, summary, link sections with descriptions), how it's served (status, Content-Type) and whether robots.txt blocks it; each finding by line and severity.\n\n" +
      "Runs locally: fetches /llms.txt and /robots.txt from this machine, no account. Links in the file aren't opened.\n\n" +
      "Returns { url, status, missing, verdict: pass|warn|fail, counts, findings: [{ line, severity, code, message }], links }.",
    schema: z.object({ domain: z.string().min(1).describe('Hostname or URL of the site, e.g. "acme.com".') }),
    run: async ({ domain }) => {
      const o = originOf(String(domain))
      if (!o) return json({ error: "invalid_domain", message: `"${domain}" isn't a hostname or URL.` }, true)
      const url = `${o.origin}/llms.txt`
      const [file, robots] = await Promise.all([getText(url, { maxBytes: 256 * 1024 }), readRobots(o.origin)])
      const missing = file.status === null || file.status >= 400 || looksLikeHtml(file.body)
      if (missing) {
        return json({
          url,
          status: file.status,
          ...(file.error ? { fetch_error: file.error } : {}),
          missing: file.status === null ? null : true,
          verdict: file.status === null ? "unknown" : "fail",
          message:
            file.status === null
              ? `Couldn't fetch /llms.txt: ${file.error}.`
              : [401, 403, 429, 503].includes(file.status)
              ? `The site refused the request (HTTP ${file.status}); bot protection may hide a file that crawlers can still read.`
              : looksLikeHtml(file.body)
                ? "/llms.txt returns a web page, not a text file."
                : "No llms.txt at the site root.",
          note: HOSTED_NOTE,
        })
      }
      const v = validateLlmsTxt(file.body, {
        origin: o.origin,
        serving: { status: file.status, contentType: file.contentType, robotsGroups: robots.groups },
      })
      return json({
        url,
        status: file.status,
        missing: false,
        verdict: v.verdict,
        counts: v.counts,
        findings: v.findings.slice(0, 60),
        links: v.links.length,
        note: HOSTED_NOTE,
      })
    },
  },
]
