// robots.txt evaluation shared by the AI readiness audit (checks.ts), the
// technical audit's AI-crawler block (crawl.ts via aiCrawlerAccess), and
// the free AI Crawler Checker and llms.txt validator.
//
// Pure and client-safe: no server imports, because the llms.txt Paste
// validator bundles pathAllowed into the browser.
//
// Ported from the WordPress plugin (wp-plugin/auditae/includes/
// robots-audit.php): parse (:121-169), evaluate (:175-227), status
// handling (:293-334), fix snippet (:66-73). One deliberate difference: the
// plugin matches agents by substring, which lets `User-agent: bot` claim
// GPTBot. Here there are two group selections, both case-insensitive:
//   spec    = exact product token → `*` (RFC 9309)
//   lenient = exact → the first group (file order) whose whole
//             User-agent value is a prefix of the bot's name → `*` (the
//             audit's long-standing rule: `User-agent: claude` applies to
//             ClaudeBot, `User-agent: Google Favicon` to nothing)
// They differ only when there's no exact group and a prefix group exists;
// then the bot is "unclear" and both lines are quoted. The audit scores
// from `lenient`; the checker states `spec` as fact unless unclear.

import { HEADLINE_BOTS, AI_BOT_CATALOG, TRAINING_BOTS, type AiBot } from "../ai-bots"

export type RobotsRule = { kind: "allow" | "disallow"; value: string; line: number }

export type RobotsGroup = {
  /** Product token of each User-agent value (agentToken), in file order: spec matching. */
  agents: string[]
  /**
   * Each User-agent value as written (trimmed), parallel to agents. Lenient
   * partial-name matching compares the whole lowercased value, as the audit
   * always did, so `Google Favicon` never claims Google-Extended; the UI
   * quotes it.
   */
  values: string[]
  /** 1-based line number of each User-agent line (parallel to agents). */
  agentLines: number[]
  /** Raw Disallow values (empty values included). */
  disallow: string[]
  /** Raw Allow values (empty values included). */
  allow: string[]
  /** Allow/Disallow in file order, with line numbers. */
  rules: RobotsRule[]
}

export type RobotsVerdict = "allowed" | "limited" | "blocked"
export type MatchKind = "exact" | "prefix" | "wildcard" | "none"

export type Evaluation = {
  verdict: RobotsVerdict
  matchKind: MatchKind
  /**
   * The User-agent value that was applied, as written in the file ("*" for
   * wildcard, null for none).
   */
  matchedAgent: string | null
  /** First User-agent line naming matchedAgent. */
  agentLine: number | null
  /** Rules of every group naming matchedAgent, merged (RFC 9309 §2.2.1). */
  rules: RobotsRule[]
  /** The rule that decided the verdict, when one did. */
  decidingRule: RobotsRule | null
}

export type BotEvaluation = {
  label: string
  spec: Evaluation
  lenient: Evaluation
  /** spec and lenient disagree: a partial-name group decides one of them. */
  unclear: boolean
}

// ------------------------------------------------------------------ parse

// Lines are split on CR/LF only, so a line can still hold U+2028/U+2029,
// which `.` doesn't match: a `\s*(.*)$` or `#.*$` tail would then backtrack
// through every space (or `#`) before one, quadratic in the line. Values are
// `[\s\S]*` and comments are cut with indexOf, so each line is read once.
const FIELD_RE = /^([A-Za-z-]+)\s*:\s*([\s\S]*)$/

/** A robots.txt line without its `#` comment, trimmed. */
function stripComment(line: string): string {
  const hash = line.indexOf("#")
  return (hash < 0 ? line : line.slice(0, hash)).trim()
}

/**
 * The product token of a User-agent value, lowercased: its leading
 * letters, digits, `-` and `_`, so `GPTBot/1.0` names GPTBot, as in
 * Google's reference parser (RFC 9309 §2.2.1 allows only letters, `-` and
 * `_`, but real tokens such as AI2Bot carry digits). `*` stays `*`; a value
 * with no token is kept as written (it can't name a catalog bot).
 */
export function agentToken(value: string): string {
  const v = value.trim()
  if (v.startsWith("*")) return "*"
  const m = /^[A-Za-z0-9_-]+/.exec(v)
  return (m ? m[0] : v).toLowerCase()
}

export function parseRobots(body: string): RobotsGroup[] {
  const groups: RobotsGroup[] = []
  let current: RobotsGroup | null = null
  let lastWasAgent = false
  // A UTF-8 BOM glued to the first "User-agent" fails the field regex and
  // silently drops the whole first group.
  const lines = body.replace(/^﻿/, "").split(/\r\n|\r|\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = stripComment(lines[i])
    if (!line) continue
    const m = FIELD_RE.exec(line)
    if (!m) continue
    const field = m[1].toLowerCase()
    const value = m[2].trim()
    if (field === "user-agent") {
      // Consecutive User-agent lines share one group.
      if (!current || !lastWasAgent) {
        current = { agents: [], values: [], agentLines: [], disallow: [], allow: [], rules: [] }
        groups.push(current)
      }
      current.agents.push(agentToken(value))
      current.values.push(value)
      current.agentLines.push(i + 1)
      lastWasAgent = true
      continue
    }
    // Only a rule ends a run of User-agent lines. Other records between
    // them (Crawl-delay, Sitemap, unknown fields) are ignored, as in
    // Google's reference parser, so `User-agent: A`, `Crawl-delay: 5`,
    // `User-agent: B`, `Disallow: /` applies the Disallow to both.
    if (field !== "disallow" && field !== "allow") continue
    lastWasAgent = false
    // Rules before the first User-agent belong to no group.
    if (!current) continue
    current[field].push(value)
    current.rules.push({ kind: field, value, line: i + 1 })
  }
  return groups
}

/**
 * The first `Content-Signal:` value, read line by line (a multiline regex
 * with `^\s*` can cross newlines and goes quadratic on a body of blank
 * lines).
 */
export function contentSignalOf(body: string): string | null {
  for (const line of body.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const m = /^[ \t]*content-signal[ \t]*:[ \t]*([\s\S]+)$/i.exec(line)
    const v = m?.[1].trim()
    if (v) return v
  }
  return null
}

/** A 200 body that is really a web page (a CMS catch-all), not a robots.txt. */
export function isHtmlBody(body: string): boolean {
  return /^\s*<(!doctype|html)/i.test(body.replace(/^﻿/, ""))
}

// --------------------------------------------------------------- evaluate

type Selection = {
  kind: MatchKind
  /** The applied User-agent value as written ("*" for wildcard), null for none. */
  agent: string | null
  /** Its first User-agent line. */
  line: number | null
  groups: RobotsGroup[]
  /**
   * Names this set of groups within one parse: every bot with no group of
   * its own selects the same `*` groups, so they share a key ("*").
   */
  key: string
}

/**
 * Per parsed file (the groups array, which callers never change after
 * parsing): its `*` groups, and the merged rules and site-wide verdict of
 * each distinct selection. summarizeCatalog evaluates ~70 bots twice and
 * robotsFix repeats some; without this a 512 KiB file of `*` groups was
 * re-flattened and re-sorted for every one of them.
 */
type Merged = { rules: RobotsRule[]; verdict: RobotsVerdict; decidingRule: RobotsRule | null }
type GroupsMemo = { star: RobotsGroup[] | null; merged: Map<string, Merged> }
const groupsMemo = new WeakMap<RobotsGroup[], GroupsMemo>()

function memoOf(groups: RobotsGroup[]): GroupsMemo {
  let m = groupsMemo.get(groups)
  if (!m) {
    m = { star: null, merged: new Map() }
    groupsMemo.set(groups, m)
  }
  return m
}

function starGroups(groups: RobotsGroup[]): RobotsGroup[] {
  const memo = memoOf(groups)
  memo.star ??= groups.filter((g) => g.agents.includes("*"))
  return memo.star
}

function selectGroups(groups: RobotsGroup[], label: string, lenient: boolean): Selection {
  const name = label.toLowerCase()
  // Exact: the product token (spec). The first naming line is the one quoted.
  let line: number | null = null
  let agent: string | null = null
  const exact: RobotsGroup[] = []
  for (const g of groups) {
    const i = g.agents.indexOf(name)
    if (i < 0) continue
    if (exact.length === 0) {
      line = g.agentLines[i] ?? null
      agent = name === "*" ? "*" : (g.values[i] ?? name)
    }
    exact.push(g)
  }
  if (exact.length > 0) return { kind: name === "*" ? "wildcard" : "exact", agent, line, groups: exact, key: groupSetKey(exact) }
  if (lenient) {
    // The first partial name in file order, as the audit always chose it
    // (not the longest: that would move audit scores). The whole value is
    // compared, not its product token, so a multi-word value (`Google
    // Favicon`, `Y!J-ASR`) is never cut down to a new partial name.
    for (const g of groups) {
      const lower = lowerValues(g)
      const i = lower.findIndex((raw) => raw !== "" && raw !== "*" && name.startsWith(raw))
      if (i < 0) continue
      const raw = lower[i]
      const sel = groups.filter((x) => lowerValues(x).includes(raw))
      return {
        kind: "prefix",
        agent: g.values[i],
        line: g.agentLines[i] ?? null,
        groups: sel,
        key: groupSetKey(sel),
      }
    }
  }
  const star = starGroups(groups)
  if (star.length > 0) {
    const first = star[0]
    return { kind: "wildcard", agent: "*", line: first.agentLines[first.agents.indexOf("*")] ?? null, groups: star, key: groupSetKey(star) }
  }
  return { kind: "none", agent: null, line: null, groups: [], key: "" }
}

// Memo keys are the selected group set, not the bot name: a group naming
// all 33 catalog bots is merged and matched once, not 33 times. Ids are per
// group object, so robotsFix's combined list (original groups + a snippet)
// can't collide with the original file's line numbers.
const groupIds = new WeakMap<RobotsGroup, number>()
let nextGroupId = 0
// Keyed by the array too: the memoised `*` list (thousands of groups in a
// hostile file) is looked up for every bot, so its key is built once.
const setKeys = new WeakMap<RobotsGroup[], string>()
function groupSetKey(gs: RobotsGroup[]): string {
  const cached = setKeys.get(gs)
  if (cached !== undefined) return cached
  let key = ""
  for (const g of gs) {
    let id = groupIds.get(g)
    if (id === undefined) {
      id = nextGroupId++
      groupIds.set(g, id)
    }
    key += `${id},`
  }
  setKeys.set(gs, key)
  return key
}

// Each group's User-agent values lowercased once, not on every bot's lookup.
const lowerCache = new WeakMap<RobotsGroup, string[]>()
function lowerValues(g: RobotsGroup): string[] {
  let v = lowerCache.get(g)
  if (!v) {
    v = g.values.map((x) => x.toLowerCase())
    lowerCache.set(g, v)
  }
  return v
}

/** The selection's rules merged in file order, with their site-wide verdict: computed once per selection per file. */
function merged(groups: RobotsGroup[], sel: Selection): Merged {
  const memo = memoOf(groups).merged
  let hit = memo.get(sel.key)
  if (!hit) {
    const rules = sel.groups.flatMap((g) => g.rules).sort((a, b) => a.line - b.line)
    hit = { rules, ...verdictOf(rules) }
    memo.set(sel.key, hit)
  }
  return hit
}

// The site-wide verdict, by the same longest-match rule as pathDecision
// (RFC 9309 §2.2.2): only rules that match every path (`/`, `/*`, `*`, any
// mix of `/` and `*`) decide it. Blocked = the longest such Disallow is
// longer than the longest such Allow (an equal-length Allow wins). Limited =
// any other Disallow longer than that Allow. So `Disallow: /*` beats
// `Allow: /` (and pathDecision blocks every path the same way), and
// `Disallow: *` blocks everything.
function verdictOf(rules: RobotsRule[]): { verdict: RobotsVerdict; decidingRule: RobotsRule | null } {
  let disallow: CompiledRule | null = null
  let allow: CompiledRule | null = null
  for (const r of rules) {
    if (!r.value) continue
    const c = compileRule(r)
    if (!c.universal) continue
    if (r.kind === "disallow" && (!disallow || c.priority > disallow.priority)) disallow = c
    if (r.kind === "allow" && (!allow || c.priority > allow.priority)) allow = c
  }
  const allowLen = allow ? allow.priority : -1
  if (disallow && disallow.priority > allowLen) return { verdict: "blocked", decidingRule: disallow.rule }
  const partial = rules.find((r) => {
    if (r.kind !== "disallow" || !r.value) return false
    const c = compileRule(r)
    return !c.universal && c.priority > allowLen
  })
  if (partial) return { verdict: "limited", decidingRule: partial }
  return { verdict: "allowed", decidingRule: allow?.rule ?? null }
}

function evaluate(groups: RobotsGroup[], label: string, lenient: boolean): Evaluation {
  const sel = selectGroups(groups, label, lenient)
  const { rules, verdict, decidingRule } = merged(groups, sel)
  return { verdict, decidingRule, matchKind: sel.kind, matchedAgent: sel.agent, agentLine: sel.line, rules }
}

export function evaluateBot(groups: RobotsGroup[], label: string): BotEvaluation {
  const spec = evaluate(groups, label, false)
  const lenient = evaluate(groups, label, true)
  return { label, spec, lenient, unclear: spec.verdict !== lenient.verdict }
}

/**
 * The rules a crawl obeys when it follows `label`'s robots.txt group (Site
 * Audit crawl settings robots_agent, spec §6.2): the most specific matching
 * group (every group naming the bot's product token, merged, RFC 9309
 * §2.2.1), else the `*` groups, else none. Empty Allow / Disallow values
 * are dropped (an empty Disallow allows everything). `agent` is the
 * User-agent value applied, as written ("*" for the wildcard, null for none).
 * The crawler still identifies as itself; only the rules change.
 */
export function effectiveRulesFor(
  groups: RobotsGroup[],
  label: string,
): { agent: string | null; allow: string[]; disallow: string[] } {
  const sel = selectGroups(groups, label, false)
  const allow: string[] = []
  const disallow: string[] = []
  for (const r of merged(groups, sel).rules) {
    if (!r.value) continue
    ;(r.kind === "allow" ? allow : disallow).push(r.value)
  }
  return { agent: sel.agent, allow, disallow }
}

/**
 * The Crawl-delay (seconds) that applies to `label`: from its own group
 * when it has one (null if that group sets none), else the `*` group's, else
 * null. parseRobots ignores Crawl-delay, so the body
 * is read again here, group by group as parseRobots reads it (consecutive
 * User-agent lines share a group; only a rule ends a run of them).
 */
export function crawlDelayFor(body: string, label: string): number | null {
  const name = label.toLowerCase()
  let agents: string[] = []
  let lastWasAgent = false
  let own: number | null = null
  let hasOwn = false
  let star: number | null = null
  for (const raw of body.replace(/^﻿/, "").split(/\r\n|\r|\n/)) {
    const m = FIELD_RE.exec(stripComment(raw))
    if (!m) continue
    const field = m[1].toLowerCase()
    const value = m[2].trim()
    if (field === "user-agent") {
      if (!lastWasAgent) agents = []
      agents.push(agentToken(value))
      if (name !== "*" && agents[agents.length - 1] === name) hasOwn = true
      lastWasAgent = true
      continue
    }
    if (field === "disallow" || field === "allow") {
      lastWasAgent = false
      continue
    }
    if (field !== "crawl-delay") continue
    const n = Number(value)
    if (!Number.isFinite(n) || n < 0) continue
    if (name !== "*" && agents.includes(name) && own === null) own = n
    if (agents.includes("*") && star === null) star = n
  }
  return hasOwn ? own : star
}

/** The audit's rule: blocked from the whole site under lenient matching. */
export function botBlockedSiteWide(groups: RobotsGroup[], bot: string): boolean {
  return evaluateBot(groups, bot).lenient.verdict === "blocked"
}

function blocksPhrase(v: RobotsVerdict): string {
  return v === "blocked" ? "blocks it from the whole site" : v === "limited" ? "blocks it from some paths" : "allows it"
}

/**
 * One sentence for a bot whose spec and lenient verdicts differ. The audit's
 * detail text and the checker's "Unclear" row both use it, so the two never
 * describe the same file differently. null when the evaluation is clear.
 */
export function describeUnclear(ev: BotEvaluation): string | null {
  if (!ev.unclear) return null
  const partial = ev.lenient
  const spec = ev.spec
  const specClause =
    spec.matchKind === "wildcard"
      ? `follow \`User-agent: *\`${spec.agentLine ? ` (line ${spec.agentLine})` : ""}, which ${blocksPhrase(spec.verdict)}`
      : "find no rule for it, so it is allowed"
  return (
    `${ev.label}: line ${partial.agentLine ?? "?"} \`User-agent: ${partial.matchedAgent}\` ${blocksPhrase(partial.verdict)} by partial name. ` +
    `Crawlers that match partial names would apply it; crawlers that follow the robots.txt standard match the full name and would ${specClause}. ` +
    `Name ${ev.label} in full to be sure.`
  )
}

/** Which of our checks scores a bot's robots.txt access (lenient matching). */
export type AuditScope = "readiness_audit" | "agent_check"

/**
 * The checker's extra sentence under an Unclear row, naming how our own
 * check scores it. Null for a bot none of our checks scores (the caller
 * passes the scope: CITATION_BOTS → the AI readiness audit, AGENT_FETCHERS
 * → the agent readiness check), so the row never claims a score that
 * doesn't exist.
 */
export function auditReadingOf(ev: BotEvaluation, scope: AuditScope | null): string | null {
  if (!scope) return null
  const who = scope === "readiness_audit" ? "Our AI readiness audit" : "Our agent readiness check"
  return ev.lenient.verdict === "blocked" ? `${who} counts this as blocked, to be safe.` : `${who} counts this as not blocked.`
}

// ------------------------------------------------------------------ paths

const UNRESERVED = /^[A-Za-z0-9\-._~]$/

/**
 * RFC 9309 §2.2.2 comparison form: `%XX` of an unreserved character is
 * decoded, other `%XX` get upper-case hex, and non-ASCII characters (and
 * spaces/controls) are percent-encoded as UTF-8. Applied to both the rule
 * and the path, so `/%7Efoo` matches `/~foo` and `/ツ` matches `/%E3%83%84`.
 */
export function normalizeRobotsPath(s: string): string {
  let out = ""
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === "%" && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3))) {
      const hex = s.slice(i + 1, i + 3).toUpperCase()
      const ch = String.fromCharCode(parseInt(hex, 16))
      out += UNRESERVED.test(ch) ? ch : `%${hex}`
      i += 2
      continue
    }
    const code = c.charCodeAt(0)
    if (code <= 0x20 || code >= 0x7f) {
      const cp = s.codePointAt(i) ?? code
      const chr = String.fromCodePoint(cp)
      try {
        out += encodeURIComponent(chr)
      } catch {
        // A lone surrogate can't be encoded; drop it.
      }
      i += chr.length - 1
      continue
    }
    out += c
  }
  return out
}

type CompiledRule = {
  rule: RobotsRule
  /** Normalised pattern with runs of `*` collapsed and any trailing `$` removed. */
  pattern: string
  /** The literal runs between `*`s; the first must start the path. */
  segments: string[]
  anchored: boolean
  /** Characters other than `*` (a path shorter than this can't match). */
  literals: number
  /** Longest-match priority: the normalised rule's length. */
  priority: number
  /** Matches every path: only `/` and `*`, at most one `/`, no end anchor (or `*$`). */
  universal: boolean
}

const compiledCache = new WeakMap<RobotsRule, CompiledRule>()

function compileRule(rule: RobotsRule): CompiledRule {
  const hit = compiledCache.get(rule)
  if (hit) return hit
  const norm = normalizeRobotsPath(rule.value)
  const anchored = norm.endsWith("$")
  const body = anchored ? norm.slice(0, -1) : norm
  // Collapse runs of "*" while building. Tracks the last character instead
  // of pattern.endsWith(): on a growing rope string every endsWith flattens
  // it, which made one 512 KiB "*a*a…" rule cost seconds.
  const parts: string[] = []
  let lastStar = false
  let literals = 0
  for (const ch of body) {
    if (ch === "*") {
      if (!lastStar) parts.push("*")
      lastStar = true
    } else {
      parts.push(ch)
      literals++
      lastStar = false
    }
  }
  const pattern = parts.join("")
  const bare = pattern.replace(/\*/g, "")
  const universal = (bare === "" || bare === "/") && (!anchored || pattern.endsWith("*"))
  const c: CompiledRule = { rule, pattern, segments: pattern.split("*"), anchored, literals, priority: norm.length, universal }
  compiledCache.set(rule, c)
  return c
}

/** Thrown when a path test runs out of matching steps (see pathTester). */
export class PathTooComplexError extends Error {
  constructor() {
    super("robots.txt is too complex to test this path")
  }
}

/** Path characters the matcher may still scan, shared across every rule of one path test. */
type Budget = { steps: number }

function charge(budget: Budget | undefined, n: number): void {
  if (!budget) return
  budget.steps -= n
  if (budget.steps < 0) throw new PathTooComplexError()
}

/**
 * Robots glob match without RegExp (a rule like `/*a*a*a…b` backtracks
 * exponentially in a regex engine). `*` matches any run of characters;
 * without an end anchor the rule only has to match a prefix of the path.
 * The literal run before the first `*` must start the path (one
 * startsWith rejects most rules); each later run is found leftmost with
 * indexOf from where the previous one ended, which is exact for `*`-only
 * globs and scans the path about once per rule, so the cost is
 * O(path + pattern), not O(path × pattern). A budget, when given, caps the
 * characters scanned across a whole path test.
 */
function ruleMatches(c: CompiledRule, path: string, budget?: Budget): boolean {
  if (c.literals > path.length) return false
  const segs = c.segments
  const head = segs[0]
  if (!path.startsWith(head)) return false
  if (segs.length === 1) return !c.anchored || path.length === head.length
  let pos = head.length
  const lastAt = segs.length - 1
  for (let k = 1; k < lastAt; k++) {
    const seg = segs[k]
    if (!seg) continue
    const at = path.indexOf(seg, pos)
    charge(budget, (at < 0 ? path.length : at + seg.length) - pos + 1)
    if (at < 0) return false
    pos = at + seg.length
  }
  const last = segs[lastAt]
  // Anchored: the last run ends the path, after everything matched so far.
  if (c.anchored) return path.length - last.length >= pos && path.endsWith(last)
  if (!last) return true
  const at = path.indexOf(last, pos)
  charge(budget, (at < 0 ? path.length : at + last.length) - pos + 1)
  return at >= 0
}

function toPath(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) {
    try {
      const u = new URL(pathOrUrl)
      return u.pathname + u.search
    } catch {
      return "/"
    }
  }
  return pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`
}

export type PathDecision = {
  allowed: boolean
  /** The longest matching rule; null when none matched (allowed). */
  rule: RobotsRule | null
  matchKind: MatchKind
  matchedAgent: string | null
}

/** Longest matching pattern wins; Allow wins ties. */
function decide(rules: RobotsRule[], path: string, budget?: Budget): Pick<PathDecision, "allowed" | "rule"> {
  let best: CompiledRule | null = null
  for (const rule of rules) {
    if (!rule.value) continue
    const c = compileRule(rule)
    if (!ruleMatches(c, path, budget)) continue
    const bestLen = best ? best.priority : -1
    if (c.priority > bestLen || (c.priority === bestLen && rule.kind === "allow" && best?.rule.kind === "disallow")) best = c
  }
  return { allowed: !best || best.rule.kind === "allow", rule: best?.rule ?? null }
}

/**
 * Whether `label` may fetch `path` (a path or absolute URL). Longest
 * matching pattern wins, Allow wins ties, `*` and `$` supported. Group
 * selection is spec by default; pass "lenient" for the audit's reading.
 * Label "*" evaluates the wildcard group. For a user-supplied path over
 * many bots use pathTester, which is memoised and bounded.
 */
export function pathDecision(
  groups: RobotsGroup[],
  label: string,
  pathOrUrl: string,
  matching: "spec" | "lenient" = "spec",
): PathDecision {
  const sel = selectGroups(groups, label, matching === "lenient")
  const path = normalizeRobotsPath(toPath(pathOrUrl))
  return { ...decide(merged(groups, sel).rules, path), matchKind: sel.kind, matchedAgent: sel.agent }
}

export function pathAllowed(groups: RobotsGroup[], label: string, pathOrUrl: string): boolean {
  return pathDecision(groups, label, pathOrUrl).allowed
}

/**
 * Path characters one path test may scan across every rule it matches.
 * indexOf on a short self-overlapping segment costs ~10 ns per character,
 * so 6M steps is ~60 ms worst case (64M was ~600 ms). Past it the test
 * stops with PathTooComplexError rather than burning CPU.
 */
export const PATH_TEST_STEPS = 6_000_000

/**
 * pathDecision for one path across many bots and both readings. Each
 * distinct set of selected groups is matched once (most bots fall back to
 * the same `*` group), and all matching shares one budget of characters
 * scanned: when it runs out the call throws PathTooComplexError.
 */
export function pathTester(
  groups: RobotsGroup[],
  pathOrUrl: string,
  maxSteps: number = PATH_TEST_STEPS,
): (label: string, matching?: "spec" | "lenient") => PathDecision {
  const path = normalizeRobotsPath(toPath(pathOrUrl))
  const budget: Budget = { steps: maxSteps }
  const memo = new Map<string, Pick<PathDecision, "allowed" | "rule">>()
  return (label, matching = "spec") => {
    const sel = selectGroups(groups, label, matching === "lenient")
    let hit = memo.get(sel.key)
    if (!hit) {
      hit = decide(merged(groups, sel).rules, path, budget)
      memo.set(sel.key, hit)
    }
    return { ...hit, matchKind: sel.kind, matchedAgent: sel.agent }
  }
}

// ----------------------------------------------------------------- status

export type RobotsStatusVerdict = "parse" | "allow_all" | "block_all" | "unknown"

/**
 * How a robots.txt response is treated (RFC 9309 plus the plugin's rules).
 * A fetch error (no status) is the caller's error state.
 */
export function robotsStatusVerdict(status: number, isHtml: boolean): RobotsStatusVerdict {
  if (status >= 200 && status < 300) return isHtml ? "allow_all" : "parse"
  // Only reached when redirects weren't followed to the end (hop cap).
  if (status >= 300 && status < 400) return "unknown"
  // Answers to our own request (HTTP auth, a WAF), not what crawlers see.
  if (status === 401 || status === 403 || status === 429) return "unknown"
  // RFC 9309 "unavailable": 404, 410, 400, 451… mean no restrictions.
  if (status >= 400 && status < 500) return "allow_all"
  // RFC 9309 "unreachable": crawlers assume everything is disallowed.
  if (status >= 500) return "block_all"
  return "unknown"
}

/** The sentence shown with a status verdict, or null for a normal parse / 404. */
export function robotsStatusMessage(status: number, isHtml: boolean): string | null {
  const v = robotsStatusVerdict(status, isHtml)
  if (v === "parse") return null
  if (status >= 200 && status < 300 && isHtml)
    return "Your server returns a web page at /robots.txt, not a robots.txt file, so crawlers treat it as having no rules."
  if (status >= 300 && status < 400) return "robots.txt redirects too many times, so we can't tell what AI crawlers see."
  if (v === "unknown")
    return `robots.txt returned HTTP ${status} to our request (HTTP auth, a firewall or a bot rule?), so we can't tell what AI crawlers see.`
  if (v === "block_all") return `robots.txt returned HTTP ${status}. Crawlers treat a server error as "block everything" until it recovers.`
  return null
}

/** Groups to evaluate for a status verdict; null when the answer is unknown. */
export function groupsForStatus(verdict: RobotsStatusVerdict, body: string): RobotsGroup[] | null {
  if (verdict === "unknown") return null
  if (verdict === "allow_all") return []
  if (verdict === "block_all") return [{ agents: ["*"], values: ["*"], agentLines: [0], disallow: ["/"], allow: [], rules: [{ kind: "disallow", value: "/", line: 0 }] }]
  return parseRobots(body)
}

// ---------------------------------------------------------------- summary

export type BotRowVerdict = RobotsVerdict | "unclear" | "unknown"

export type BotRow = { bot: AiBot; verdict: BotRowVerdict; evaluation: BotEvaluation | null }

export type CatalogSummary = {
  rows: BotRow[]
  /** Search + user rows (the headline set). */
  headline: BotRow[]
  headlineBlocked: BotRow[]
  /** Headline rows with `headline: true` that are blocked: these turn the banner red. */
  redBlocked: BotRow[]
  trainingBlocked: BotRow[]
  /** Counted rows (not "other") whose verdict is unclear. */
  unclear: BotRow[]
  /** Of those, the headline (search + user) ones: only these colour the banner. */
  headlineUnclear: BotRow[]
  /** Of those, the training ones: mentioned beside the neutral training count. */
  trainingUnclear: BotRow[]
  banner: "success" | "warn" | "danger"
}

/**
 * Verdict for every catalog bot. `groups` null = robots.txt status unknown.
 * Banner: red if a `headline: true` bot is blocked; amber for any other
 * search/user block, any unclear search/user bot, or an unknown robots.txt;
 * green otherwise. Training blocks and training "unclear" are neutral;
 * "other" rows never count and never colour the banner. (The checker also
 * turns green to amber when its firewall probe finds a likely block.)
 */
export function summarizeCatalog(groups: RobotsGroup[] | null, catalog: readonly AiBot[] = AI_BOT_CATALOG): CatalogSummary {
  const rows: BotRow[] = catalog.map((bot) => {
    if (!groups) return { bot, verdict: "unknown", evaluation: null }
    const evaluation = evaluateBot(groups, bot.label)
    return { bot, verdict: evaluation.unclear ? "unclear" : evaluation.spec.verdict, evaluation }
  })
  const counted = rows.filter((r) => r.bot.purpose !== "other")
  const headline = rows.filter((r) => r.bot.purpose === "search" || r.bot.purpose === "user")
  const headlineBlocked = headline.filter((r) => r.verdict === "blocked")
  const redBlocked = headlineBlocked.filter((r) => r.bot.headline)
  const trainingBlocked = rows.filter((r) => r.bot.purpose === "training" && r.verdict === "blocked")
  const unclear = counted.filter((r) => r.verdict === "unclear")
  const headlineUnclear = unclear.filter((r) => r.bot.purpose === "search" || r.bot.purpose === "user")
  const trainingUnclear = unclear.filter((r) => r.bot.purpose === "training")
  const banner =
    redBlocked.length > 0 ? "danger" : headlineBlocked.length > 0 || headlineUnclear.length > 0 || !groups ? "warn" : "success"
  return { rows, headline, headlineBlocked, redBlocked, trainingBlocked, unclear, headlineUnclear, trainingUnclear, banner }
}

// -------------------------------------------------------------------- fix

export type RobotsFixPreset = "reallow_search" | "block_training" | "allow_all"

export type RobotsFix = {
  preset: RobotsFixPreset
  /** Lines to add to robots.txt; null when there's nothing to fix. */
  text: string | null
  /** Bots the snippet names. */
  bots: string[]
  /**
   * Bots whose existing group in the file would still override the snippet
   * once it's added (e.g. `User-agent: GPTBot` / `Allow: /` against a
   * training block). The line is that group's User-agent line.
   */
  conflicts: { bot: string; line: number | null }[]
  /**
   * `*` path rules left out of the Allow group (past STAR_COPY_MAX_RULES /
   * STAR_COPY_MAX_BYTES); 0 when every one was copied or there's no Allow group.
   */
  omittedStarRules: number
}

export const ROBOTS_FIX_PRESETS: readonly { preset: RobotsFixPreset; title: string }[] = [
  { preset: "reallow_search", title: "Re-allow blocked AI search bots" },
  { preset: "block_training", title: "Block training, keep AI search access" },
  { preset: "allow_all", title: "Allow all AI bots" },
]

/**
 * Most `*` path rules (and bytes of them) a fix copies. Real files have a
 * few dozen; a hostile 512 KiB file has tens of thousands, which would
 * make each snippet half a megabyte. Past either cap the rest are counted
 * in `omitted` and the UI asks the owner to copy them by hand.
 */
export const STAR_COPY_MAX_RULES = 200
export const STAR_COPY_MAX_BYTES = 16 * 1024

export type StarPathRules = {
  /** Distinct `Allow:`/`Disallow:` lines to copy, in file order. */
  lines: string[]
  /** Distinct path rules past the caps, not copied. */
  omitted: number
}

/**
 * The site's `*` path rules (not the site-wide ones), to copy into a new
 * group. Linear: a Set dedupes, and the copy stops at the caps above.
 * Compute it once per file and pass it to every robotsFix preset.
 */
export function starPathRules(groups: RobotsGroup[]): StarPathRules {
  const sel = selectGroups(groups, "*", false)
  const seen = new Set<string>()
  const lines: string[] = []
  let bytes = 0
  let omitted = 0
  for (const r of merged(groups, sel).rules) {
    if (!r.value || compileRule(r).universal) continue
    const line = `${r.kind === "allow" ? "Allow" : "Disallow"}: ${r.value}`
    if (seen.has(line)) continue
    seen.add(line)
    if (omitted === 0 && lines.length < STAR_COPY_MAX_RULES && bytes + line.length + 1 <= STAR_COPY_MAX_BYTES) {
      lines.push(line)
      bytes += line.length + 1
    } else {
      omitted++
    }
  }
  return { lines, omitted }
}

function group(labels: string[], rules: string[]): string {
  return [...labels.map((l) => `User-agent: ${l}`), ...rules].join("\n")
}

/**
 * Paste-ready groups for a preset, to append to the file (everything in it
 * stays, Sitemap lines included). A bot's own group replaces `*` for it,
 * so every Allow group copies the site's existing `*` path rules (e.g.
 * `Disallow: /wp-admin/`) and its Content-Signal; otherwise the fix would
 * open private paths.
 * Added to the file, groups for the same bot merge with any existing ones
 * (RFC 9309), so an `Allow: /` re-allows a bot its own group blocked.
 */
export function robotsFix(
  preset: RobotsFixPreset,
  groups: RobotsGroup[],
  star: StarPathRules = starPathRules(groups),
  opts: { contentSignal?: string | null } = {},
): RobotsFix {
  const headline = HEADLINE_BOTS.map((b) => b.label)
  const training = TRAINING_BOTS.map((b) => b.label)
  let allowBots: string[] = []
  let blockBots: string[] = []
  if (preset === "reallow_search") {
    allowBots = headline.filter((l) => {
      const ev = evaluateBot(groups, l)
      return ev.spec.verdict === "blocked" || ev.lenient.verdict === "blocked"
    })
  } else if (preset === "block_training") {
    allowBots = headline
    blockBots = training
  } else {
    allowBots = [...headline, ...training]
  }
  const parts: string[] = []
  if (blockBots.length > 0) parts.push(group(blockBots, ["Disallow: /"]))
  // The file's Content-Signal goes into the Allow group too: a bot that
  // gets its own group stops reading the `*` group it was declared in.
  const signal = opts.contentSignal ? [`Content-Signal: ${opts.contentSignal}`] : []
  if (allowBots.length > 0) parts.push(group(allowBots, [...signal, "Allow: /", ...star.lines]))
  const text = parts.length > 0 ? parts.join("\n\n") : null

  const conflicts: RobotsFix["conflicts"] = []
  if (text) {
    const combined = [...groups, ...parseRobots(text)]
    for (const l of allowBots) {
      const ev = evaluateBot(combined, l)
      if (ev.spec.verdict === "blocked" || ev.lenient.verdict === "blocked") conflicts.push({ bot: l, line: existingAgentLine(groups, l) })
    }
    for (const l of blockBots) {
      const ev = evaluateBot(combined, l)
      if (ev.spec.verdict !== "blocked" || ev.lenient.verdict !== "blocked") conflicts.push({ bot: l, line: existingAgentLine(groups, l) })
    }
  }
  return { preset, text, bots: [...blockBots, ...allowBots], conflicts, omittedStarRules: allowBots.length > 0 ? star.omitted : 0 }
}

function existingAgentLine(groups: RobotsGroup[], label: string): number | null {
  const name = label.toLowerCase()
  for (const g of groups) {
    const i = g.agents.indexOf(name)
    if (i >= 0) return g.agentLines[i] ?? null
  }
  return null
}
