// The AI crawler catalog: every bot the free AI Crawler Checker reports on,
// ported from the WordPress plugin's crawler signatures
// (wp-plugin/auditae/includes/crawler-log.php auditae_crawler_signatures).
//
// Plain module with no imports, so it's safe in client bundles (the
// robots.txt evaluator and the checker's result UI both read it).
//
// `purpose` is our own classification, sourced from the vendor page in
// `docsUrl` and checked on the `verified` date. Entries whose vendor
// documentation we couldn't find, or which the vendor no longer documents,
// sit in "other" with `docsUrl: null` or a note: they're listed with a
// verdict but never counted and never colour the banner. Every count shown
// anywhere (metadata, page copy, headline) derives from this array, so
// moving or cutting an entry can't leave a stale number.
//
// The plugin's "citation-critical" list (robots-audit.php
// auditae_robots_citation_critical_bots) includes training bots, so it is
// NOT the headline set; it survives only as `pluginCritical` for parity
// notes. The headline set is purpose search + user.

export type BotPurpose = "search" | "user" | "training" | "other"

export type AiBot = {
  /** The robots.txt product token, spelled as the vendor documents it. */
  label: string
  /** Case-insensitive substrings that identify it in a User-Agent header. */
  needles: string[]
  owner: string
  purpose: BotPurpose
  /** Blocking it takes a major engine (OpenAI, Anthropic, Perplexity, Microsoft) out of AI answers: red banner. */
  headline: boolean
  /** Vendor documentation for the token and its purpose. null = none found. */
  docsUrl: string | null
  /** Date (YYYY-MM-DD) the docsUrl was last checked against the purpose. */
  verified: string
  /** Short qualifier shown under the name (e.g. why Bingbot is here). */
  subLabel?: string
  /** Source for the subLabel claim, when it isn't the docsUrl. */
  subLabelSource?: string
  /** Why an "other" entry isn't counted. */
  note?: string
  /** In the plugin's citation-critical list (robots-audit.php:98-111). */
  pluginCritical?: boolean
  /** Not in the plugin's signature list (added from vendor docs). */
  notInPlugin?: boolean
  /** Heading anchor in /blog/ai-crawlers-explained, when one exists. */
  blogAnchor?: string
}

const CHECKED = "2026-09-30"

const OPENAI_DOCS = "https://developers.openai.com/api/docs/bots"
const ANTHROPIC_DOCS =
  "https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler"
const PERPLEXITY_DOCS = "https://docs.perplexity.ai/docs/resources/perplexity-crawlers"
const META_DOCS = "https://developers.facebook.com/docs/sharing/webmasters/web-crawlers"
const AMAZON_DOCS = "https://developer.amazon.com/amazonbot"

export const AI_BOT_CATALOG: readonly AiBot[] = [
  // ---------------------------------------------------------- AI search
  { label: "OAI-SearchBot", needles: ["OAI-SearchBot"], owner: "OpenAI", purpose: "search", headline: true, docsUrl: OPENAI_DOCS, verified: CHECKED, pluginCritical: true },
  { label: "Claude-SearchBot", needles: ["Claude-SearchBot"], owner: "Anthropic", purpose: "search", headline: true, docsUrl: ANTHROPIC_DOCS, verified: CHECKED, pluginCritical: true },
  { label: "PerplexityBot", needles: ["PerplexityBot"], owner: "Perplexity", purpose: "search", headline: true, docsUrl: PERPLEXITY_DOCS, verified: CHECKED, pluginCritical: true },
  {
    label: "Bingbot", needles: ["Bingbot"], owner: "Microsoft", purpose: "search", headline: true,
    docsUrl: "https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0", verified: CHECKED,
    subLabel: "Search index behind Microsoft Copilot",
    // "Copilot generates a search query that it sends to the Bing search service"
    subLabelSource: "https://learn.microsoft.com/en-us/microsoft-365/copilot/manage-public-web-access",
    pluginCritical: true,
  },
  { label: "DuckAssistBot", needles: ["DuckAssistBot"], owner: "DuckDuckGo", purpose: "search", headline: false, docsUrl: "https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot", verified: CHECKED },
  { label: "YouBot", needles: ["YouBot"], owner: "You.com", purpose: "search", headline: false, docsUrl: "https://you.com/docs/youbot", verified: CHECKED },
  { label: "Amzn-SearchBot", needles: ["Amzn-SearchBot"], owner: "Amazon", purpose: "search", headline: false, docsUrl: AMAZON_DOCS, verified: CHECKED, notInPlugin: true },
  { label: "Meta-WebIndexer", needles: ["Meta-WebIndexer"], owner: "Meta", purpose: "search", headline: false, docsUrl: META_DOCS, verified: CHECKED, notInPlugin: true },

  // ---------------------------------------------- user-triggered fetchers
  { label: "ChatGPT-User", needles: ["ChatGPT-User"], owner: "OpenAI", purpose: "user", headline: true, docsUrl: OPENAI_DOCS, verified: CHECKED, pluginCritical: true },
  { label: "Claude-User", needles: ["Claude-User"], owner: "Anthropic", purpose: "user", headline: true, docsUrl: ANTHROPIC_DOCS, verified: CHECKED, pluginCritical: true },
  { label: "Perplexity-User", needles: ["Perplexity-User"], owner: "Perplexity", purpose: "user", headline: true, docsUrl: PERPLEXITY_DOCS, verified: CHECKED, pluginCritical: true },
  { label: "MistralAI-User", needles: ["MistralAI-User"], owner: "Mistral", purpose: "user", headline: false, docsUrl: "https://docs.mistral.ai/robots", verified: CHECKED },
  { label: "Meta-ExternalFetcher", needles: ["Meta-ExternalFetcher"], owner: "Meta", purpose: "user", headline: false, docsUrl: META_DOCS, verified: CHECKED },
  { label: "Amzn-User", needles: ["Amzn-User"], owner: "Amazon", purpose: "user", headline: false, docsUrl: AMAZON_DOCS, verified: CHECKED, notInPlugin: true },

  // ------------------------------------------------------------ training
  { label: "GPTBot", needles: ["GPTBot"], owner: "OpenAI", purpose: "training", headline: false, docsUrl: OPENAI_DOCS, verified: CHECKED, pluginCritical: true },
  { label: "ClaudeBot", needles: ["ClaudeBot"], owner: "Anthropic", purpose: "training", headline: false, docsUrl: ANTHROPIC_DOCS, verified: CHECKED, pluginCritical: true },
  {
    label: "Google-Extended", needles: ["Google-Extended", "Googlebot-Extended"], owner: "Google", purpose: "training", headline: false,
    docsUrl: "https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers#google-extended", verified: CHECKED,
    subLabel: "A robots.txt token, not a crawler",
    pluginCritical: true,
  },
  { label: "Applebot-Extended", needles: ["Applebot-Extended"], owner: "Apple", purpose: "training", headline: false, docsUrl: "https://support.apple.com/en-us/119829", verified: CHECKED, subLabel: "A robots.txt token, not a crawler" },
  { label: "CCBot", needles: ["CCBot"], owner: "Common Crawl", purpose: "training", headline: false, docsUrl: "https://commoncrawl.org/ccbot", verified: CHECKED },
  { label: "Meta-ExternalAgent", needles: ["Meta-ExternalAgent"], owner: "Meta", purpose: "training", headline: false, docsUrl: META_DOCS, verified: CHECKED },
  { label: "AI2Bot", needles: ["AI2Bot"], owner: "Allen Institute for AI", purpose: "training", headline: false, docsUrl: "https://allenai.org/crawler", verified: CHECKED },
  // Amazon's page: Amazonbot "may be used to train Amazon AI models"; its
  // search crawler is Amzn-SearchBot.
  { label: "Amazonbot", needles: ["Amazonbot"], owner: "Amazon", purpose: "training", headline: false, docsUrl: AMAZON_DOCS, verified: CHECKED },

  // ---------------------------------------------- other: listed, not counted
  { label: "anthropic-ai", needles: ["anthropic-ai"], owner: "Anthropic", purpose: "other", headline: false, docsUrl: null, verified: CHECKED, note: "Legacy token, not in Anthropic's current crawler documentation" },
  { label: "Claude-Web", needles: ["Claude-Web"], owner: "Anthropic", purpose: "other", headline: false, docsUrl: null, verified: CHECKED, note: "Legacy token, not in Anthropic's current crawler documentation" },
  { label: "FacebookBot", needles: ["FacebookBot"], owner: "Meta", purpose: "other", headline: false, docsUrl: null, verified: CHECKED, note: "Not in Meta's current crawler documentation" },
  { label: "cohere-ai", needles: ["cohere-ai"], owner: "Cohere", purpose: "other", headline: false, docsUrl: "https://docs.cohere.com/docs/cohere-web-crawlers", verified: CHECKED, note: "Cohere lists no active crawler under this name" },
  { label: "Bytespider", needles: ["Bytespider"], owner: "ByteDance", purpose: "other", headline: false, docsUrl: null, verified: CHECKED, note: "No current vendor documentation found" },
  { label: "PetalBot", needles: ["PetalBot"], owner: "Huawei", purpose: "other", headline: false, docsUrl: null, verified: CHECKED, note: "No readable vendor documentation found" },
  { label: "TimpiBot", needles: ["TimpiBot"], owner: "Timpi", purpose: "other", headline: false, docsUrl: null, verified: CHECKED, note: "No vendor documentation found" },
  { label: "iaskspider", needles: ["iaskspider"], owner: "iAsk.ai", purpose: "other", headline: false, docsUrl: null, verified: CHECKED, note: "No vendor documentation found" },
  { label: "Diffbot", needles: ["Diffbot"], owner: "Diffbot", purpose: "other", headline: false, docsUrl: "https://www.diffbot.com/products/crawl/", verified: CHECKED, note: "A web data crawler, not an AI answer engine" },
  { label: "AwarioRssBot", needles: ["AwarioRssBot"], owner: "Awario", purpose: "other", headline: false, docsUrl: "https://awario.com/bots.html", verified: CHECKED, note: "A brand-monitoring crawler, not an AI engine" },
  { label: "AwarioSmartBot", needles: ["AwarioSmartBot"], owner: "Awario", purpose: "other", headline: false, docsUrl: "https://awario.com/bots.html", verified: CHECKED, note: "A brand-monitoring crawler, not an AI engine" },
]

/** Result groups, in display order. One constant shared by the result UI, "Bots we check" and the metadata. */
export const BOT_GROUPS: readonly { purposes: readonly BotPurpose[]; key: string; label: string }[] = [
  // Not "AI and search bots": that term means the headline set (search +
  // user) everywhere, via HEADLINE_SET_LABEL.
  { key: "search", purposes: ["search"], label: "AI search bots" },
  { key: "user", purposes: ["user"], label: "User-triggered fetchers" },
  { key: "training", purposes: ["training"], label: "Training bots (policy choice)" },
  { key: "other", purposes: ["other"], label: "Other bots, not counted" },
]

/** The name for the headline set (search + user) everywhere it appears. */
export const HEADLINE_SET_LABEL = "AI and search bots"

export function botsByPurpose(purpose: BotPurpose): AiBot[] {
  return AI_BOT_CATALOG.filter((b) => b.purpose === purpose)
}

/** Search + user-fetch bots: what the headline counts. */
export const HEADLINE_BOTS: readonly AiBot[] = AI_BOT_CATALOG.filter((b) => b.purpose === "search" || b.purpose === "user")
/** Of those, the ones whose block turns the banner red. */
export const RED_FLAG_BOTS: readonly AiBot[] = AI_BOT_CATALOG.filter((b) => b.headline)
export const TRAINING_BOTS: readonly AiBot[] = botsByPurpose("training")

/** Counts for copy. Derived, never hard-coded. */
export const BOT_COUNTS = {
  headline: HEADLINE_BOTS.length,
  search: botsByPurpose("search").length,
  user: botsByPurpose("user").length,
  training: TRAINING_BOTS.length,
  other: botsByPurpose("other").length,
  /** Every entry that gets a counted verdict (excludes "other"). */
  counted: AI_BOT_CATALOG.filter((b) => b.purpose !== "other").length,
  total: AI_BOT_CATALOG.length,
} as const

export function findBot(label: string): AiBot | undefined {
  const l = label.toLowerCase()
  return AI_BOT_CATALOG.find((b) => b.label.toLowerCase() === l)
}

/** Canonical label for a User-Agent header, or null when no catalog bot matches. */
export function detectBot(userAgent: string): string | null {
  const ua = userAgent.toLowerCase()
  for (const b of AI_BOT_CATALOG) if (b.needles.some((n) => ua.includes(n.toLowerCase()))) return b.label
  return null
}

// ------------------------------------------------------------ firewall probe

const PROBE_SUFFIX = "AuditAE-Probe (+https://auditae.app/about-bot)"

/**
 * The four user agents the crawler checker's firewall probe sends. Each is
 * the vendor's documented string (docs checked on CHECKED) plus our own
 * labelled suffix, so a site owner reading logs can tell it's us.
 * Anthropic documents the ClaudeBot token and its claudebot@anthropic.com
 * contact but not the full header, so that one follows the same shape.
 */
export const PROBE_BOTS: readonly { label: string; userAgent: string }[] = [
  { label: "GPTBot", userAgent: `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.4; +https://openai.com/gptbot ${PROBE_SUFFIX}` },
  { label: "ClaudeBot", userAgent: `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com) ${PROBE_SUFFIX}` },
  { label: "PerplexityBot", userAgent: `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot) ${PROBE_SUFFIX}` },
  { label: "ChatGPT-User", userAgent: `Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot ${PROBE_SUFFIX}` },
]

/**
 * The probe's control: Googlebot's documented user-agent sent from our own
 * IP, a request no site means to refuse unless it checks that a crawler
 * really comes from its vendor's addresses (WordPress.com / Pressable,
 * Cloudflare verified bots, Akamai). When this is refused too, the AI-bot
 * refusals say nothing about the real (verified) crawlers.
 */
export const PROBE_CONTROL: { label: string; userAgent: string } = {
  label: "Googlebot",
  userAgent: `Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html) ${PROBE_SUFFIX}`,
}
