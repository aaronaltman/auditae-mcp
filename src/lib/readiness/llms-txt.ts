// llms.txt: one renderer, one validator and one repairer, shared by the AI
// readiness audit (checks.ts: draftLlmsTxt / checkLlmsTxt), the free
// llms.txt Generator/Validator, and its Paste tab, which runs in the
// browser. Pure and client-safe: no server imports (only robots.ts, which
// is pure too).
//
// Format: https://llmstxt.org/ — an H1 with the site name (the only
// required part), an optional `> ` summary, optional prose (no headings),
// then H2 sections of "file lists": `- [name](url)` with optional `: notes`.
// `## Optional` marks links an agent can skip. The rendered layout follows
// the WordPress plugin (wp-plugin/auditae/includes/llms-txt.php:355-396),
// except that `[`/`]` in titles become `(`/`)`: the reference llms_txt
// parser (AnswerDotAI/llms-txt, parse_link) reads a title as `[^\]]+` and
// doesn't unescape, so an escaped `\]` would still break it.
//
// Every regex here runs on an anonymous visitor's file (up to 1.5 MB), so
// none may backtrack super-linearly: trailing whitespace is trimmed with
// trimEnd(), headings and the loose item form are parsed by hand, and the
// parser reads at most LLMS_PARSE_MAX_CHARS of the file and
// LLMS_MAX_LINE_CHARS of any line.

import { pathAllowed, type RobotsGroup } from "./robots"

// ------------------------------------------------------------------ model

export type LlmsLink = { title: string; url: string; note?: string | null }
export type LlmsSection = {
  title: string
  links: LlmsLink[]
  /** Text lines kept verbatim above the links (repair keeps a file's notes). */
  text?: string[]
}
export type LlmsModel = {
  /** H1: the site or project name. */
  title: string
  /** The `> ` blockquote line. */
  summary?: string | null
  /** Prose lines between the summary and the first section, kept verbatim. */
  intro?: string[]
  sections: LlmsSection[]
}

/** Above this the plugin warns; agents start ignoring giant manifests. */
export const LLMS_MAX_BYTES = 200 * 1024
/** Items per section before the validator warns (the plugin's hard cap). */
export const LLMS_MAX_SECTION_ITEMS = 100
/** The parser reads at most this much of a file; the validator says when it stopped. */
export const LLMS_PARSE_MAX_CHARS = 256 * 1024
/** ...and at most this much of one line. */
export const LLMS_MAX_LINE_CHARS = 8 * 1024
/** Findings listed per code, and overall; `counts` always cover every finding. */
export const FINDINGS_PER_CODE = 50
export const FINDINGS_MAX = 500
/** Note length caps, as in the plugin: 40 words for descriptions, 22 for page text. */
export const NOTE_MAX_WORDS = 40
export const TEXT_NOTE_MAX_WORDS = 22

const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim()

/**
 * Link text safe for every reader: `[`/`]` become `(`/`)`, so a title can't
 * end the link early in Markdown or in the reference llms_txt parser.
 */
export function escapeLinkText(title: string): string {
  return oneLine(title).replace(/\[/g, "(").replace(/\]/g, ")")
}

/** Trailing "\n"s removed with a loop (`/\n+$/` is quadratic on "\n\n…x"). */
function trimNewlines(s: string): string {
  let end = s.length
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--
  return s.slice(0, end)
}

/** Trailing "/" removed with a loop (`/\/+$/` is quadratic on "////…x"). */
// URLs and titles echoed into findings and repair rows. Percent-encoding
// turns one 8 KB line of CJK into a 72K-character URL; capping keeps a 256 KB
// file from returning megabytes of JSON.
const ECHO_MAX = 200
export function shortText(s: string, max = ECHO_MAX): string {
  return s.length > max ? `${s.slice(0, max)}…` : s
}

export function stripTrailingSlashes(s: string): string {
  let end = s.length
  while (end > 0 && s.charCodeAt(end - 1) === 47) end--
  return end === s.length ? s : s.slice(0, end)
}

function unescapeLinkText(s: string): string {
  return s.replace(/\\([\\[\]()])/g, "$1")
}

/** Parentheses and whitespace in a link target would break `(url)`. */
function escapeLinkUrl(url: string): string {
  return url.trim().replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29")
}

/** Trim to `max` words, adding an ellipsis when cut. */
export function trimWords(text: string, max: number): string {
  const words = oneLine(text).split(" ").filter(Boolean)
  return words.length <= max ? words.join(" ") : `${words.slice(0, max).join(" ")}…`
}

/** A readable title from a URL's last path segment: /blog/how-to-x → "How to x". */
export function titleFromSlug(url: string): string {
  let path = url
  try {
    path = new URL(url).pathname
  } catch {
    /* already a path */
  }
  const seg = stripTrailingSlashes(path).split("/").pop() ?? ""
  let words = seg
  try {
    words = decodeURIComponent(seg)
  } catch {
    /* keep raw */
  }
  words = words.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_+]+/g, " ").trim()
  if (!words) return "Home"
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Render in the plugin's layout: `# title`, blank, `> summary`, blank,
 * intro, then each non-empty section as `## name`, blank, items, blank.
 * Lines joined with "\n".
 */
export function renderLlmsTxt(model: LlmsModel): string {
  const lines: string[] = [`# ${oneLine(model.title) || "Site"}`, ""]
  const summary = model.summary ? oneLine(model.summary) : ""
  if (summary) lines.push(`> ${summary}`, "")
  const intro = (model.intro ?? []).map((l) => l.trimEnd())
  while (intro.length && !intro[intro.length - 1].trim()) intro.pop()
  while (intro.length && !intro[0].trim()) intro.shift()
  // Loops, not push(...arr): a file of ~130K short lines overflows the
  // argument stack.
  if (intro.length) {
    for (const l of intro) lines.push(l)
    lines.push("")
  }
  for (const section of model.sections) {
    const text = (section.text ?? []).filter((l) => l.trim())
    if (section.links.length === 0 && text.length === 0) continue
    lines.push(`## ${oneLine(section.title)}`, "")
    if (text.length) {
      for (const l of text) lines.push(l)
      lines.push("")
    }
    for (const link of section.links) {
      const note = link.note ? oneLine(link.note) : ""
      lines.push(`- [${escapeLinkText(link.title)}](${escapeLinkUrl(link.url)})${note ? `: ${note}` : ""}`)
    }
    if (section.links.length) lines.push("")
  }
  return lines.join("\n")
}

// ------------------------------------------------------------------ parse

export type ParsedItem = {
  line: number
  raw: string
  /** Unescaped link text; null when the line isn't a well-formed item. */
  title: string | null
  /** The link target as written (angle brackets removed). */
  url: string | null
  note: string | null
  wellFormed: boolean
  /** The list marker: `-`, `*` or `+`. */
  bullet: string
  /** Link text written with backslash-escaped brackets (`\]`). */
  escapedBrackets: boolean
}

export type ParsedSection = { title: string; line: number; optional: boolean; items: ParsedItem[] }

export type ParsedLlms = {
  bom: boolean
  lineEndings: "lf" | "crlf" | "cr" | "mixed" | "none"
  /** Every H1, in order. The first is the title. */
  h1s: { text: string; line: number }[]
  /** The `> ` blockquote under the title; consecutive `>` lines are joined. */
  summary: { text: string; line: number; endLine: number } | null
  /** Prose lines (with line numbers) before the first H2, minus H1s and the summary. */
  intro: { text: string; line: number }[]
  sections: ParsedSection[]
  /** H3+ headings. */
  deepHeadings: { text: string; line: number; level: number }[]
  /** Non-item text inside an H2 section (including bullets of plain text). */
  sectionProse: { text: string; line: number }[]
  /** Bullets in a section with a link that isn't at the start (readers skip them). */
  inlineLinks: { text: string; line: number }[]
  /** 1-based line number of the first non-empty line after any generator preamble, and its text. */
  firstLine: { text: string; line: number } | null
  /** Generator notes above the title (isLlmsPreambleLine): not the title, and not content. */
  preamble: { text: string; line: number }[]
  /** Lines cut at LLMS_MAX_LINE_CHARS. */
  longLines: number[]
  /** The file was cut at LLMS_PARSE_MAX_CHARS; nothing after it was read. */
  truncated: boolean
}

/**
 * A note an SEO plugin or generator writes above the llms.txt title:
 * "Generated by Rank Math SEO, this is an llms.txt file…", "Generated by
 * Yoast SEO v25.3, …", "# Generated by All in One SEO", "<!-- … -->",
 * "// generated with …". Only lines before the first other line count.
 */
const PREAMBLE_RE = /^\s{0,3}(?:#{1,6}\s+|\/\/\s*|<!--\s*|;\s*)?(?:this (?:llms\.txt )?file (?:is|was|has been) )?(?:auto(?:matically)?[- ]?)?generated\s+(?:by|with|using|automatically|on)\b/i
const HTML_COMMENT_LINE_RE = /^\s*<!--[\s\S]*-->\s*$/

export function isLlmsPreambleLine(text: string): boolean {
  return PREAMBLE_RE.test(text) || HTML_COMMENT_LINE_RE.test(text)
}

/** The non-empty lines of a file after any generator preamble (llmsTxtInfoOf and the readiness check). */
export function linesAfterPreamble(body: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = []
  let leading = true
  splitLines(body).forEach((raw, i) => {
    if (!raw.trim()) return
    if (leading && isLlmsPreambleLine(raw)) return
    leading = false
    out.push({ text: raw, line: i + 1 })
  })
  return out
}

const LIST_RE = /^\s{0,3}[-*+]\s+/
/** `> text`. `[\s\S]`, not `.`, for the same reason as ITEM_RE below. */
const BLOCKQUOTE_RE = /^\s{0,3}>\s?([\s\S]*)$/
/** Any list marker, numbered ones included ("1. ", "2) "). */
const ANY_LIST_RE = /^\s{0,3}(?:[-*+]|\d{1,9}[.)])\s+/
// `- [title](url)` + optional `: notes`. Title: escaped chars or anything
// but `\` / `]`. URL: `<…>`, or no whitespace with parentheses balanced one
// level deep; then an optional Markdown link title ("…" or '…'). Every
// part is deterministic, and no two whitespace quantifiers can share a
// run: the URL is non-empty when present (so the `\s*` after `(` is never
// followed by another one that could take the same spaces), and a title
// with no URL stands alone, after a one-character lookbehind for the
// whitespace that used to separate it. A failed match on `(` + 8,000
// spaces is linear. No `.` anywhere: lines are split on CR/LF only, so a
// line can hold U+2028/U+2029, which `.` doesn't match, and a `\s*(.*)$`
// tail then backtracks through every space before one (quadratic per line).
const ITEM_RE =
  /^\s{0,3}([-*+])\s+\[((?:\\[\s\S]|[^\\\]])*)\]\(\s*(?:(<[^<>\r\n]*>|(?:[^()\s]|\([^()\s]*\))+)(?:\s+(?:"[^"\r\n]*"|'[^'\r\n]*'))?\s*|(?<=\s)(?:"[^"\r\n]*"|'[^'\r\n]*')\s*)?\)\s*([\s\S]*)$/

type ItemParts = { bullet: string; title: string; url: string; rest: string; escaped: boolean }

const stripAngle = (u: string) => (u.startsWith("<") && u.endsWith(">") ? u.slice(1, -1).trim() : u)

function strictItem(line: string): ItemParts | null {
  const m = ITEM_RE.exec(line)
  if (!m) return null
  return { bullet: m[1], title: m[2], url: stripAngle(m[3] ?? ""), rest: m[4], escaped: /\\[[\]]/.test(m[2]) }
}

const isWs = (c: string | undefined) => c !== undefined && /\s/.test(c)

/**
 * The loose item form, `- [title](url) rest` with a greedy title (the last
 * `](` whose tail reads as a link), to explain a failed strict match and to
 * repair it. Parsed by hand: the equivalent regex,
 * `\[(.*)\]\(\s*([^\s)]*)\s*\)`, is quadratic on "](](](…".
 */
function looseItem(line: string): ItemParts | null {
  const lead = /^\s{0,3}([-*+])\s+\[/.exec(line)
  if (!lead) return null
  const start = lead[0].length
  const n = line.length
  // stop[i]: first index ≥ i that is whitespace or ")"; nonWs[i]: first
  // index ≥ i that isn't whitespace.
  const stop = new Int32Array(n + 1)
  const nonWs = new Int32Array(n + 1)
  stop[n] = n
  nonWs[n] = n
  for (let i = n - 1; i >= 0; i--) {
    const ws = isWs(line[i])
    stop[i] = ws || line[i] === ")" ? i : stop[i + 1]
    nonWs[i] = ws ? nonWs[i + 1] : i
  }
  for (let k = line.lastIndexOf("](", n); k >= start; k = line.lastIndexOf("](", k - 1)) {
    const urlStart = nonWs[k + 2]
    const urlEnd = stop[urlStart]
    const close = nonWs[urlEnd]
    if (line[close] !== ")") continue
    return { bullet: lead[1], title: line.slice(start, k), url: line.slice(urlStart, urlEnd), rest: line.slice(nonWs[close + 1]), escaped: false }
  }
  return null
}

/** An ATX heading, parsed by hand (the regex form backtracks on long space runs). */
function parseHeading(text: string): { level: number; text: string } | null {
  let i = 0
  while (i < 3 && isWs(text[i])) i++
  if (text[i] !== "#") return null
  let j = i
  while (text[j] === "#") j++
  const level = j - i
  if (level > 6 || !isWs(text[j])) return null
  let content = text.slice(j).trim()
  // A closing run of #s counts only after a space (CommonMark): "C#" stays.
  let k = content.length
  while (k > 0 && content[k - 1] === "#") k--
  if (k === 0) content = ""
  else if (k < content.length && isWs(content[k - 1])) content = content.slice(0, k).trim()
  return { level, text: content }
}

function detectLineEndings(body: string): ParsedLlms["lineEndings"] {
  const crlf = (body.match(/\r\n/g) ?? []).length
  const cr = (body.match(/\r(?!\n)/g) ?? []).length
  const lf = (body.match(/(?<!\r)\n/g) ?? []).length
  const kinds = [crlf, cr, lf].filter((n) => n > 0).length
  if (kinds === 0) return "none"
  if (kinds > 1) return "mixed"
  return crlf ? "crlf" : cr ? "cr" : "lf"
}

export function splitLines(body: string): string[] {
  return body.replace(/^﻿/, "").split(/\r\n|\r|\n/)
}

/** The part of a body the parser reads: at most LLMS_PARSE_MAX_CHARS, cut at a line end. */
function parseWindow(body: string): { text: string; truncated: boolean } {
  if (body.length <= LLMS_PARSE_MAX_CHARS) return { text: body, truncated: false }
  const cut = body.slice(0, LLMS_PARSE_MAX_CHARS)
  const nl = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf("\r"))
  return { text: nl > 0 ? cut.slice(0, nl) : cut, truncated: true }
}

export function parseLlmsTxt(body: string): ParsedLlms {
  const bom = body.startsWith("﻿")
  const window = parseWindow(body)
  const lines = splitLines(window.text)
  const out: ParsedLlms = {
    bom,
    lineEndings: detectLineEndings(body),
    h1s: [],
    summary: null,
    intro: [],
    sections: [],
    deepHeadings: [],
    sectionProse: [],
    inlineLinks: [],
    firstLine: null,
    preamble: [],
    longLines: [],
    truncated: window.truncated,
  }
  let current: ParsedSection | null = null
  let lastNonEmpty: "h1" | "summary" | "other" | null = null
  let inFence = false
  lines.forEach((raw, i) => {
    const line = i + 1
    let text = raw
    if (text.length > LLMS_MAX_LINE_CHARS) {
      text = text.slice(0, LLMS_MAX_LINE_CHARS)
      out.longLines.push(line)
    }
    text = text.trimEnd()
    if (!text.trim()) return
    // A generator's note above the title (Rank Math writes one it won't
    // let you remove) is neither the title nor content.
    if (!out.firstLine && !inFence && isLlmsPreambleLine(text)) {
      out.preamble.push({ text, line })
      return
    }
    if (!out.firstLine) out.firstLine = { text, line }
    if (/^\s{0,3}(```|~~~)/.test(text)) inFence = !inFence
    const heading = inFence ? null : parseHeading(text)
    if (heading) {
      const level = heading.level
      const htext = heading.text
      if (level === 1) {
        out.h1s.push({ text: htext, line })
        lastNonEmpty = "h1"
        return
      }
      if (level === 2) {
        current = { title: htext, line, optional: /^optional$/i.test(htext), items: [] }
        out.sections.push(current)
        lastNonEmpty = "other"
        return
      }
      out.deepHeadings.push({ text: htext, line, level })
      lastNonEmpty = "other"
      return
    }
    if (!current) {
      const quote = BLOCKQUOTE_RE.exec(text)
      if (quote && !out.summary && lastNonEmpty === "h1") {
        out.summary = { text: quote[1].trim(), line, endLine: line }
        lastNonEmpty = "summary"
        return
      }
      // "> line one" / "> line two" is one blockquote: one summary.
      if (quote && out.summary && lastNonEmpty === "summary" && out.summary.endLine === line - 1) {
        const more = quote[1].trim()
        if (more) out.summary.text = out.summary.text ? `${out.summary.text} ${more}` : more
        out.summary.endLine = line
        return
      }
      out.intro.push({ text, line })
      lastNonEmpty = "other"
      return
    }
    lastNonEmpty = "other"
    // A list item is a file-list entry when it opens with a link. Bullets of
    // plain text are prose (common in real files, and ignored by readers);
    // bullets with a link further in are flagged, since readers skip them.
    const listed = !inFence && LIST_RE.test(text) ? text.replace(LIST_RE, "") : null
    if (listed !== null && !listed.startsWith("[")) {
      if (/\]\(\s*(https?:|\/)/i.test(listed)) out.inlineLinks.push({ text, line })
      else out.sectionProse.push({ text, line })
      return
    }
    if (listed !== null) {
      const m = strictItem(text)
      const bullet = /^\s{0,3}([-*+])/.exec(text)?.[1] ?? "-"
      if (m) {
        const rest = m.rest.trim()
        const colon = /^:\s*([\s\S]*)$/.exec(rest)
        current.items.push({
          line,
          raw: text,
          title: unescapeLinkText(m.title),
          url: m.url,
          note: colon ? colon[1].trim() || null : rest || null,
          // Text after the link must start with ":" to be notes.
          wellFormed: !rest || !!colon,
          bullet,
          escapedBrackets: m.escaped,
        })
      } else {
        current.items.push({ line, raw: text, title: null, url: null, note: null, wellFormed: false, bullet, escapedBrackets: false })
      }
      return
    }
    out.sectionProse.push({ text, line })
  })
  return out
}

// --------------------------------------------------------------- validate

export type LlmsSeverity = "error" | "warn" | "info"

export type LlmsFinding = {
  /** 1-based line in the file; null for file-level findings. */
  line: number | null
  severity: LlmsSeverity
  code: string
  message: string
}

/** Error codes about how the file is served, not what's in it. */
export const SERVING_ERROR_CODES: readonly string[] = ["status", "robots_blocked"]

/** What only the server knows about how /llms.txt is served. */
export type LlmsServing = {
  status: number | null
  contentType: string | null
  /** parseRobots output; null when robots.txt couldn't be read. */
  robotsGroups: RobotsGroup[] | null
}

export type LlmsValidateOptions = {
  /** The site origin ("https://example.com"), to resolve relative links and tell same-site from off-site. Null in Paste mode when unknown. */
  origin: string | null
  serving?: LlmsServing
}

export type LlmsLinkInfo = {
  line: number
  title: string
  /** Resolved absolute URL; null when unusable. */
  url: string | null
  sameSite: boolean
}

export type LlmsValidation = {
  verdict: "pass" | "warn" | "fail"
  counts: Record<LlmsSeverity, number>
  findings: LlmsFinding[]
  /** Serving checks skipped because no `serving` was passed (Paste mode, the audit). */
  notChecked: { code: string; label: string }[]
  parsed: ParsedLlms
  /** Every item with a usable http(s) URL on a web port, in file order, first occurrence only. */
  links: LlmsLinkInfo[]
}

/** The serving checks Paste mode can't run. */
export const SERVING_CHECKS: readonly { code: string; label: string }[] = [
  { code: "status", label: "HTTP status of /llms.txt" },
  { code: "content_type", label: "Content-Type header" },
  { code: "robots", label: "Whether robots.txt blocks /llms.txt" },
]

/** Bots whose access to /llms.txt the serving check reports. */
export const LLMS_ROBOTS_BOTS = ["*", "GPTBot", "ClaudeBot"] as const

/** A 200 body that's really a web page (a CMS catch-all). Same rule as the audit. */
export function looksLikeHtml(body: string): boolean {
  return /^\s*<(!doctype|html)/i.test(body.replace(/^﻿/, ""))
}

const webPort = (u: URL) => u.port === "" || u.port === "80" || u.port === "443"
const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, "")

type Resolved =
  | { ok: true; url: URL; relative: boolean }
  | { ok: false; code: "link_invalid" | "link_scheme" | "link_port" | "link_relative_unresolved"; message: string }

function resolveLink(raw: string, origin: string | null): Resolved {
  const s = raw.trim()
  if (!s) return { ok: false, code: "link_invalid", message: "The link has no URL." }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s)
  if (scheme && !/^https?$/i.test(scheme[1])) {
    return { ok: false, code: "link_scheme", message: `Links must be http(s) URLs, not ${scheme[1].toLowerCase()}:.` }
  }
  let url: URL
  let relative = false
  if (scheme) {
    try {
      url = new URL(s)
    } catch {
      return { ok: false, code: "link_invalid", message: `"${s.slice(0, 80)}" isn't a valid URL.` }
    }
  } else {
    relative = true
    if (!origin) return { ok: false, code: "link_relative_unresolved", message: `"${s.slice(0, 80)}" is a relative link; use a full URL (https://…).` }
    try {
      url = new URL(s, `${origin.replace(/\/+$/, "")}/`)
    } catch {
      return { ok: false, code: "link_invalid", message: `"${s.slice(0, 80)}" isn't a valid URL.` }
    }
  }
  if (!webPort(url)) return { ok: false, code: "link_port", message: `${url.host} uses port ${url.port}; only ports 80 and 443 are checked or followed.` }
  return { ok: true, url, relative }
}

const dedupeKey = (u: URL) => {
  const c = new URL(u.toString())
  c.hash = ""
  return `${bareHost(c.hostname)}${stripTrailingSlashes(c.pathname) || "/"}${c.search}`
}

export function validateLlmsTxt(body: string, opts: LlmsValidateOptions): LlmsValidation {
  const findings: LlmsFinding[] = []
  const add = (line: number | null, severity: LlmsSeverity, code: string, message: string) => findings.push({ line, severity, code, message })
  const parsed = parseLlmsTxt(body)
  const links: LlmsLinkInfo[] = []
  const originHost = (() => {
    try {
      return opts.origin ? bareHost(new URL(opts.origin).hostname) : null
    } catch {
      return null
    }
  })()

  // ---- serving (only what the server passed in)
  const notChecked = opts.serving ? [] : [...SERVING_CHECKS]
  if (opts.serving) {
    const { status, contentType, robotsGroups } = opts.serving
    if (status !== 200) {
      add(null, "error", "status", status === null ? "/llms.txt couldn't be fetched." : `/llms.txt returned HTTP ${status}; it should return 200.`)
    }
    const ct = (contentType ?? "").split(";")[0].trim().toLowerCase()
    if (!ct) add(null, "warn", "content_type", "/llms.txt is served without a Content-Type; serve it as text/plain or text/markdown.")
    else if (ct !== "text/plain" && ct !== "text/markdown") {
      add(null, "warn", "content_type", `/llms.txt is served as ${ct}; serve it as text/plain or text/markdown.`)
    }
    if (robotsGroups === null) {
      add(null, "info", "robots_unknown", "We couldn't read robots.txt, so we couldn't check whether it blocks /llms.txt.")
    } else {
      const blocked = LLMS_ROBOTS_BOTS.filter((b) => !pathAllowed(robotsGroups, b, "/llms.txt"))
      if (blocked.length) {
        const who = blocked.map((b) => (b === "*" ? "all crawlers (User-agent: *)" : b)).join(", ")
        add(null, "error", "robots_blocked", `robots.txt blocks /llms.txt for ${who}, so crawlers that follow robots.txt won't read it.`)
      }
    }
  }

  // ---- body
  const text = body.replace(/^﻿/, "")
  if (!text.trim()) {
    add(null, "error", "empty", "The file is empty.")
    return finish()
  }
  if (looksLikeHtml(text)) {
    add(1, "error", "html_body", "This is a web page, not a text file: the server returns HTML at /llms.txt (often a CMS serving a page for every path).")
    return finish()
  }
  if (parsed.bom) add(1, "warn", "bom", "The file starts with a byte-order mark (BOM). The spec allows it, but some readers treat it as part of the title; save as UTF-8 without BOM.")
  if (text.includes("�")) add(null, "warn", "encoding", "The file contains characters that aren't valid UTF-8 (shown as �). Save it as UTF-8.")
  if (parsed.lineEndings === "crlf") add(null, "info", "line_endings", "Windows line endings (CRLF). Readers handle them; plain LF is the norm.")
  else if (parsed.lineEndings === "cr" || parsed.lineEndings === "mixed") {
    add(null, "warn", "line_endings", parsed.lineEndings === "cr" ? "Old Mac line endings (CR only); some readers will see one long line. Use LF." : "Mixed line endings; use LF throughout.")
  }
  const bytes = new TextEncoder().encode(text).byteLength
  if (bytes > LLMS_MAX_BYTES) add(null, "warn", "size", `The file is ${Math.round(bytes / 1024)} KB. Above about 200 KB, AI tools tend to truncate or skip it; move detail into llms-full.txt.`)
  if (parsed.truncated) add(null, "info", "truncated_check", `We checked the first ${Math.round(LLMS_PARSE_MAX_CHARS / 1024)} KB of the file; the rest wasn't checked.`)
  for (const l of parsed.longLines) add(l, "warn", "line_too_long", `This line is over ${LLMS_MAX_LINE_CHARS / 1024} KB; only the first ${LLMS_MAX_LINE_CHARS / 1024} KB were checked.`)

  // ---- structure
  // A generator's note above the title is the generator's, not a format
  // error the owner can fix (Rank Math hard-codes its line): info only.
  for (const pre of parsed.preamble) {
    add(
      pre.line,
      "info",
      "generator_preamble",
      `“${shortText(pre.text, 70)}” is a generator's note above the title. The format starts with the “# Site name” line, but readers such as the reference llms_txt parser find the title below it, so it's fine to leave.`,
    )
  }
  const first = parsed.firstLine
  const h1 = parsed.h1s[0] ?? null
  if (!h1) add(first?.line ?? 1, "error", "h1_missing", "The file must start with an H1 title line: “# Site name”.")
  else if (first && first.line !== h1.line) add(first.line, "error", "h1_not_first", `The first line must be the “# Site name” title; the title is on line ${h1.line}.`)
  if (h1 && !h1.text) add(h1.line, "error", "h1_empty", "The H1 title is empty.")
  for (const extra of parsed.h1s.slice(1)) add(extra.line, "error", "h1_multiple", "Only one H1 (“# ”) is allowed; use “## ” for sections.")
  if (h1 && !parsed.summary) add(h1.line, "info", "summary_missing", "No “> ” summary line after the title. It's optional, but it's the one-sentence description readers see first.")
  for (const d of parsed.deepHeadings) add(d.line, "warn", "deep_heading", `H${d.level} headings aren't part of the format; use “## ” sections with link lists.`)
  if (parsed.sections.length === 0) add(null, "info", "no_sections", "No “## ” sections with links. The format expects at least one list of key pages.")
  for (const p of parsed.sectionProse) {
    if (/^\s{0,3}\d{1,9}[.)]\s+\[/.test(p.text)) {
      add(p.line, "warn", "item_numbered", "Numbered list item. Use “- [name](url): notes”: the reference llms_txt parser only reads “-” bullets.")
    } else {
      add(p.line, "warn", "section_prose", "Text inside a section, not a link. The format's sections hold only “- [name](url): notes” lists, and the reference llms_txt parser rejects anything else there; move notes above the first “## ” section.")
    }
  }
  for (const p of parsed.inlineLinks) add(p.line, "warn", "item_link_inline", "This item's link isn't at the start, so readers won't list it as a page. Use “- [name](url): notes”.")

  // Section text lines in order, to tell empty sections from prose-only
  // ones in one pass (not sections × lines).
  const textLines = [...parsed.sectionProse, ...parsed.inlineLinks].map((p) => p.line).sort((a, b) => a - b)
  let tp = 0
  const seen = new Map<string, number>()
  parsed.sections.forEach((section, si) => {
    const next = parsed.sections[si + 1]?.line ?? Number.MAX_SAFE_INTEGER
    while (tp < textLines.length && textLines[tp] <= section.line) tp++
    const hasText = tp < textLines.length && textLines[tp] < next
    if (section.items.length === 0 && !hasText) add(section.line, "warn", "section_empty", `Section “${shortText(section.title, 80)}” is empty.`)
    if (section.items.length > LLMS_MAX_SECTION_ITEMS) {
      add(section.line, "warn", "section_too_long", `Section “${shortText(section.title, 80)}” has ${section.items.length} links; keep sections under ${LLMS_MAX_SECTION_ITEMS} (move extras to “## Optional”).`)
    }
    for (const item of section.items) {
      if (item.bullet !== "-") add(item.line, "warn", "item_bullet", `List item marked with “${item.bullet}”. Use “- ”: the reference llms_txt parser only reads “-” bullets.`)
      if (item.title === null || item.url === null) {
        const loose = looseItem(item.raw)
        if (loose && /[[\]]/.test(loose.title)) {
          add(item.line, "warn", "title_unescaped_bracket", "The link text contains “]” or “[”, which ends the link early. Use parentheses instead, e.g. “(beta)”.")
          checkLink(item.line, unescapeLinkText(loose.title), loose.url)
          continue
        }
        add(item.line, "error", "item_malformed", "This list item isn't in the “- [name](url): notes” form.")
        continue
      }
      if (item.escapedBrackets) {
        add(item.line, "warn", "title_escaped_bracket", "Escaped brackets (“\\]”) in link text work in Markdown but not in the reference llms_txt parser. Use parentheses instead.")
      }
      if (!item.wellFormed) add(item.line, "warn", "item_notes_separator", "Text after the link should follow a colon: “- [name](url): notes”.")
      if (!item.title.trim()) add(item.line, "warn", "item_empty_title", "The link text is empty; give the page a name.")
      if (!item.note) add(item.line, "warn", "item_no_notes", "No notes after the link. A short description helps readers pick the right page.")
      checkLink(item.line, item.title, item.url)
    }
  })
  return finish()

  function checkLink(line: number, title: string, rawUrl: string) {
    const r = resolveLink(rawUrl, opts.origin)
    if (!r.ok) {
      add(line, r.code === "link_relative_unresolved" ? "warn" : "error", r.code, r.message)
      return
    }
    if (r.relative) add(line, "warn", "link_relative", `Relative link; use the full URL ${shortText(r.url.toString())}.`)
    const key = dedupeKey(r.url)
    const firstLine = seen.get(key)
    if (firstLine !== undefined) {
      add(line, "warn", "link_duplicate", `Duplicate of the link on line ${firstLine}.`)
      return
    }
    seen.set(key, line)
    const same = originHost !== null && bareHost(r.url.hostname) === originHost
    if (originHost !== null && !same) add(line, "info", "link_offsite", `Links to another site (${r.url.hostname}); we don't check it.`)
    links.push({ line, title, url: r.url.toString(), sameSite: same })
  }

  function finish(): LlmsValidation {
    findings.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
    const counts: Record<LlmsSeverity, number> = { error: 0, warn: 0, info: 0 }
    for (const f of findings) counts[f.severity]++
    const verdict = counts.error ? "fail" : counts.warn ? "warn" : "pass"
    // Counts and verdict cover every finding; the list is capped, so a
    // huge file can't turn into megabytes of rows.
    return { verdict, counts, findings: capFindings(findings), notChecked, parsed, links }
  }
}

/**
 * At most FINDINGS_PER_CODE findings per code and FINDINGS_MAX overall (in
 * the given order), plus one "more:<code>" row per code saying how many
 * weren't listed. Rows already marked "more:" pass through, so capping
 * twice is harmless. Counts are the caller's, taken before capping.
 */
export function capFindings(all: readonly LlmsFinding[]): LlmsFinding[] {
  const perCode = new Map<string, number>()
  const dropped = new Map<string, { severity: LlmsSeverity; n: number; example: string }>()
  const kept: LlmsFinding[] = []
  const more: LlmsFinding[] = []
  for (const f of all) {
    if (f.code.startsWith("more:")) {
      more.push(f)
      continue
    }
    const n = (perCode.get(f.code) ?? 0) + 1
    perCode.set(f.code, n)
    if (n <= FINDINGS_PER_CODE) {
      kept.push(f)
      continue
    }
    const d = dropped.get(f.code)
    if (d) d.n++
    else dropped.set(f.code, { severity: f.severity, n: 1, example: f.message })
  }
  let overflow = 0
  if (kept.length > FINDINGS_MAX) {
    overflow = kept.length - FINDINGS_MAX
    kept.length = FINDINGS_MAX
  }
  for (const [code, d] of dropped) {
    const example = d.example.length > 90 ? `${d.example.slice(0, 90)}…` : d.example
    more.push({ line: null, severity: d.severity, code: `more:${code}`, message: `And ${d.n} more like “${example}”, not listed.` })
  }
  if (overflow > 0) more.push({ line: null, severity: "info", code: "more:all", message: `And ${overflow} more issues, not listed.` })
  return more.length ? [...kept, ...more] : kept
}

/** Format errors only (what the audit's detail line counts). */
export function llmsFormatErrors(body: string): number {
  return validateLlmsTxt(body, { origin: null }).counts.error
}

/**
 * Up to `max` unique same-site links to check for reachability: all of them
 * when they fit, else a sample spread evenly over the file (first and last
 * included), so every section is represented rather than only the first.
 */
export function linksToCheck(v: LlmsValidation, max = 10): string[] {
  const urls = [...new Set(v.links.filter((l) => l.sameSite && l.url).map((l) => l.url as string))]
  if (urls.length <= max) return urls
  if (max <= 1) return urls.slice(0, max)
  const picked = new Set<string>()
  for (let i = 0; i < max; i++) picked.add(urls[Math.round((i * (urls.length - 1)) / (max - 1))])
  return [...picked]
}

/**
 * The SEO plugin that generated an llms.txt, from the line it writes into
 * the file's opening ("Generated by Rank Math SEO, this is an llms.txt
 * file…", "Generated by Yoast SEO v25.3, …"); null when none says so. Its
 * fixes belong in that plugin's settings, not in a hand-edited file.
 */
export function llmsGeneratorOf(body: string): string | null {
  const head = body.slice(0, 2000)
  const m = /generated (?:by|with)\s+(rank math|yoast|all in one seo|aioseo|seopress|the seo framework|squirrly|auditae)\b/i.exec(head)
  return m ? (LLMS_GENERATORS[m[1].toLowerCase()] ?? null) : null
}

const LLMS_GENERATORS: Record<string, string> = {
  "rank math": "Rank Math SEO",
  yoast: "Yoast SEO",
  "all in one seo": "All in One SEO",
  aioseo: "All in One SEO",
  seopress: "SEOPress",
  "the seo framework": "The SEO Framework",
  squirrly: "Squirrly SEO",
  auditae: "AuditAE",
}

// ----------------------------------------------------------------- repair

export type LlmsRepair = {
  /** The repaired file, or null when there's nothing to repair (empty, an HTML page, or too large). */
  text: string | null
  /** Links dropped, with why (the server lists at most 200; see removedTotal). */
  removed: { line: number; url: string; reason: string }[]
  /** Every dropped link, when `removed` was shortened. */
  removedTotal?: number
  /** One line per kind of change made. */
  changes: string[]
  /** Over LLMS_PARSE_MAX_CHARS: too large to repair without losing its end. */
  tooLarge?: boolean
}

/**
 * Structural repair: one H1 on top (extra H1s and H3+ become sections), the
 * summary moved under it, link syntax and escaping fixed, relative links
 * made absolute, duplicates, unusable links and `deadLinks` removed, empty
 * sections dropped. Notes aren't filled in (a follow-up).
 */
export function repairLlmsTxt(
  body: string,
  opts: { origin: string | null; deadLinks?: readonly string[]; siteName?: string | null },
): LlmsRepair {
  const removed: LlmsRepair["removed"] = []
  const changes = new Set<string>()
  const text = body.replace(/^﻿/, "")
  if (!text.trim() || looksLikeHtml(text)) return { text: null, removed, changes: [] }
  // The parser stops at LLMS_PARSE_MAX_CHARS; a repair of the first part
  // would silently drop the rest of the file.
  if (body.length > LLMS_PARSE_MAX_CHARS) return { text: null, removed, changes: [], tooLarge: true }
  const parsed = parseLlmsTxt(body)
  const dead = new Set((opts.deadLinks ?? []).map((u) => {
    try {
      return dedupeKey(new URL(u))
    } catch {
      return u
    }
  }))

  if (parsed.bom) changes.add("Removed the byte-order mark.")
  if (parsed.lineEndings !== "lf" && parsed.lineEndings !== "none") changes.add("Normalised line endings to LF.")

  let title = parsed.h1s[0]?.text ?? ""
  if (!title) {
    title = opts.siteName?.trim() || (opts.origin ? bareHost(new URL(opts.origin).hostname) : "") || "Site"
    changes.add("Added the “# Site name” title line.")
  } else if (parsed.firstLine && parsed.firstLine.line !== parsed.h1s[0].line) {
    changes.add("Moved the title line to the top.")
  }

  // Re-read the file line by line so extra H1s and H3+ become sections in
  // file order, keeping their items.
  const lines = splitLines(body)
  const sections: LlmsSection[] = []
  const intro: string[] = []
  let summary = parsed.summary?.text ?? null
  let current: LlmsSection | null = null
  const seen = new Set<string>()
  let inFence = false
  const preambleLines = new Set(parsed.preamble.map((p) => p.line))
  if (preambleLines.size) changes.add("Dropped the generator's note above the title (a repaired copy isn't that generator's file).")
  lines.forEach((raw, i) => {
    const line = i + 1
    if (preambleLines.has(line)) return
    const t = (raw.length > LLMS_MAX_LINE_CHARS ? raw.slice(0, LLMS_MAX_LINE_CHARS) : raw).trimEnd()
    if (/^\s{0,3}(```|~~~)/.test(t)) inFence = !inFence
    const heading = inFence ? null : parseHeading(t)
    if (heading) {
      const level = heading.level
      if (level === 1 && line === parsed.h1s[0]?.line) return
      if (level !== 2) changes.add(level === 1 ? "Turned extra H1 titles into “## ” sections." : "Turned H3+ headings into “## ” sections.")
      current = { title: heading.text || "Links", links: [] }
      sections.push(current)
      return
    }
    if (!current) {
      if (parsed.summary && line >= parsed.summary.line && line <= parsed.summary.endLine) return
      if (!summary) {
        const q = BLOCKQUOTE_RE.exec(t)
        if (q && q[1].trim()) {
          summary = q[1].trim()
          changes.add("Moved the “> ” summary directly under the title.")
          return
        }
      }
      if (t.trim() || intro.length) intro.push(t)
      return
    }
    if (!t.trim()) return
    // A line that opens with a link (bulleted, numbered or bare) is an
    // item; anything else in a section (plain bullets, notes) is kept as
    // the section's text.
    const content = t.replace(ANY_LIST_RE, "").trim()
    if (inFence || !content.startsWith("[")) {
      ;(current.text ??= []).push(t)
      return
    }
    const asItem = `- ${content}`
    const m = strictItem(asItem) ?? looseItem(asItem)
    if (!m) {
      removed.push({ line, url: "", reason: `couldn't read the link in “${content.slice(0, 60)}”` })
      return
    }
    if (!ANY_LIST_RE.test(t)) changes.add("Turned bare links into list items.")
    else if (!/^\s{0,3}-\s/.test(t)) changes.add("Changed list markers to “- ”.")
    const rawTitle = unescapeLinkText(m.title).trim()
    const rest = m.rest.trim()
    const note = rest ? rest.replace(/^[:\-–—]\s*/, "").trim() || null : null
    if (rest && !rest.startsWith(":")) changes.add("Put a colon between links and their notes.")
    const r = resolveLink(m.url, opts.origin)
    if (!r.ok) {
      removed.push({ line, url: shortText(m.url), reason: r.message })
      return
    }
    if (r.relative) changes.add("Made relative links absolute.")
    const key = dedupeKey(r.url)
    if (seen.has(key)) {
      removed.push({ line, url: shortText(r.url.toString()), reason: "duplicate" })
      return
    }
    if (dead.has(key)) {
      removed.push({ line, url: shortText(r.url.toString()), reason: "dead link" })
      return
    }
    seen.add(key)
    if (!rawTitle) changes.add("Named links that had empty text.")
    if (/[[\]]/.test(rawTitle)) changes.add("Replaced brackets in link text with parentheses.")
    current.links.push({ title: rawTitle || titleFromSlug(r.url.toString()), url: r.url.toString(), note })
  })

  const kept = sections.filter((s) => s.links.length > 0 || (s.text?.length ?? 0) > 0)
  if (kept.length < sections.length) changes.add("Dropped empty sections.")
  if (removed.length) changes.add(`Removed ${removed.length} link${removed.length === 1 ? "" : "s"} (listed below).`)
  // Keep "## Optional" last, as the convention expects.
  const isOptional = (x: LlmsSection) => /^optional$/i.test(x.title)
  const firstOptional = kept.findIndex(isOptional)
  const optionalWasLast = firstOptional === -1 || kept.slice(firstOptional).every(isOptional)
  kept.sort((a, b) => Number(isOptional(a)) - Number(isOptional(b)))
  if (!optionalWasLast) changes.add("Moved “## Optional” to the end.")
  const out = renderLlmsTxt({ title, summary, intro, sections: kept })
  if (trimNewlines(out) === trimNewlines(text.replace(/\r\n?/g, "\n")) && changes.size === 0) {
    return { text: out, removed, changes: [] }
  }
  if (changes.size === 0) changes.add("Normalised spacing and link syntax.")
  return { text: out, removed, changes: [...changes] }
}

// ---------------------------------------------------------- Generate model

export type GenEntry = {
  url: string
  title: string
  note?: string | null
  lastmod?: string | null
  /** Child sitemap the URL came from (readSitemap with maxChildren > 1); null for nav links. */
  source?: string | null
}

/** Section order: these first, then the rest A–Z, then Optional. */
export const GEN_SECTION_ORDER = ["Pages", "Docs", "Products", "Blog"] as const
export const GEN_MAX_ITEMS = 30
export const GEN_MAX_PER_SECTION = 20

/** Section name for an entry: from its sitemap file, else its first path segment. */
export function sectionForEntry(url: string, source?: string | null): string {
  const src = (source ?? "").toLowerCase()
  if (/(^|\/)page-sitemap|wp-sitemap-posts-page-|\/sitemap-pages?\b/.test(src)) return "Pages"
  if (/(^|\/)post-sitemap|wp-sitemap-posts-post-|\/sitemap-posts?\b/.test(src)) return "Blog"
  if (/(^|\/)product-sitemap|wp-sitemap-posts-product-|\/sitemap-products?\b/.test(src)) return "Products"
  let path = "/"
  try {
    path = new URL(url).pathname
  } catch {
    /* keep "/" */
  }
  const segs = path.split("/").filter(Boolean)
  if (segs.length <= 1) return "Pages"
  const seg = segs[0].toLowerCase()
  if (/^(blog|news|articles?|posts?|insights|resources)$/.test(seg)) return "Blog"
  if (/^(docs?|documentation|guides?|help|kb|support)$/.test(seg)) return "Docs"
  if (/^(products?|shop|store)$/.test(seg)) return "Products"
  return titleFromSlug(`/${seg}`)
}

/**
 * Group Generate entries into sections: at most GEN_MAX_PER_SECTION per
 * section and GEN_MAX_ITEMS overall; per-section overflow goes to
 * “## Optional” while room remains. Within a section, newest lastmod first;
 * entries without one (nav links) keep their order.
 */
export function groupEntries(entries: readonly GenEntry[]): { sections: LlmsSection[]; included: number; left: number } {
  const bySection = new Map<string, { e: GenEntry; i: number }[]>()
  entries.forEach((e, i) => {
    const name = sectionForEntry(e.url, e.source)
    const list = bySection.get(name) ?? []
    list.push({ e, i })
    bySection.set(name, list)
  })
  const rank = (name: string) => {
    const k = (GEN_SECTION_ORDER as readonly string[]).indexOf(name)
    return k === -1 ? GEN_SECTION_ORDER.length : k
  }
  const names = [...bySection.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const toLink = ({ e }: { e: GenEntry }): LlmsLink => ({ title: e.title, url: e.url, note: e.note ?? null })
  let room = GEN_MAX_ITEMS
  const sections: LlmsSection[] = []
  const overflow: { e: GenEntry; i: number }[] = []
  for (const name of names) {
    const list = [...bySection.get(name)!].sort((a, b) => {
      const la = a.e.lastmod ? Date.parse(a.e.lastmod) : NaN
      const lb = b.e.lastmod ? Date.parse(b.e.lastmod) : NaN
      if (!Number.isNaN(la) && !Number.isNaN(lb) && la !== lb) return lb - la
      if (Number.isNaN(la) !== Number.isNaN(lb)) return Number.isNaN(la) ? 1 : -1
      return a.i - b.i
    })
    const take = Math.min(GEN_MAX_PER_SECTION, room, list.length)
    if (take > 0) sections.push({ title: name, links: list.slice(0, take).map(toLink) })
    room -= take
    for (let i = take; i < list.length; i++) overflow.push(list[i])
  }
  if (room > 0 && overflow.length) {
    const extra = overflow.slice(0, room)
    sections.push({ title: "Optional", links: extra.map(toLink) })
    room -= extra.length
  }
  const included = GEN_MAX_ITEMS - room
  return { sections, included, left: entries.length - included }
}
