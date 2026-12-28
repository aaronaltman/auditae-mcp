// Deterministic JSON-LD generator for the schema.org types AuditAE's
// Schema Autopilot supports. Pure function, no network, no LLM tokens —
// produces a payload shaped to satisfy lib/schema/validator.ts on the
// first try.
//
// Used by three surfaces:
//   - chat / MCP tool `generate_schema` (the agent builds JSON-LD before
//     writing it via wp_set_*_schema)
//   - public /schema-generator page (lead-gen — visitor inputs become
//     copy-pasteable JSON-LD)
//   - WP plugin admin tab (Organization quick-builder)
//
// Inputs are intentionally small. The generator fills in @context and
// @type, resolves relative URLs against data.siteUrl (or the entity's
// own url) and rejects values it can't turn into a real URL — a bare
// "/pricing" or "@handle" never becomes "https://pricing". Any other
// key that is a schema.org property of the type passes through as-is;
// everything else comes back in ignored_fields so a typo is visible
// instead of silently dropped.

import {
  AVAILABILITY_VALUES,
  closestMatch,
  isIsoDuration,
  ISO_DATE_RE,
  knownPropertiesFor,
  propertyKind,
  schemaEnumName,
  schemaTypeFor,
  urlProblem,
  type SupportedSchemaType,
} from "./validator"

export type GeneratorSchemaType = SupportedSchemaType | "SoftwareApplication" | "Service" | "LocalBusiness"

export type GenerateInput =
  | { type: "Article" | "BlogPosting"; data: ArticleInput }
  | { type: "HowTo"; data: HowToInput }
  | { type: "FAQPage"; data: FAQPageInput }
  | { type: "Product"; data: ProductInput }
  | { type: "Organization"; data: OrganizationInput }
  | { type: "BreadcrumbList"; data: BreadcrumbInput }
  | { type: "WebSite"; data: WebSiteInput }
  | { type: "SoftwareApplication"; data: SoftwareApplicationInput }
  | { type: "Service"; data: ServiceInput }
  | { type: "LocalBusiness"; data: LocalBusinessInput }

// Accepted by every type. Any other schema.org property of the type
// (alternateName, contactPoint, address, featureList…) passes through.
type CommonInput = {
  // Absolute base URL that relative paths ("/pricing",
  // "/wp-content/…") are resolved against. Defaults to the entity's url.
  siteUrl?: string
  "@id"?: string
}

export type ArticleInput = CommonInput & {
  headline: string
  url?: string
  authorName: string
  authorUrl?: string
  datePublished?: string
  dateModified?: string
  image?: string | string[]
  publisherName?: string
  publisherUrl?: string
  publisherLogo?: string
  // @id of the site-wide Organization node, e.g. https://example.com/#organization
  publisherId?: string
  description?: string
}

export type HowToInput = CommonInput & {
  name: string
  description?: string
  image?: string
  totalTime?: string // ISO 8601 duration, e.g. PT15M ("15 minutes" is converted)
  steps: Array<{ name?: string; text: string; image?: string; url?: string } | string>
}

export type FAQPageInput = CommonInput & {
  faqs: Array<{ question: string; answer: string }>
}

export type Availability = (typeof AVAILABILITY_VALUES)[number]

export type ProductInput = CommonInput & {
  name: string
  description?: string
  image?: string | string[]
  brandName?: string
  sku?: string
  price?: string | number
  currency?: string
  // Bare name ("InStock") or the full https://schema.org/InStock URL.
  availability?: Availability | string
  url?: string
}

export type OrganizationInput = CommonInput & {
  name: string
  url: string
  logo?: string
  description?: string
  sameAs?: string[] | string
}

export type BreadcrumbInput = CommonInput & {
  // url may be relative ("/pricing") when siteUrl or an earlier item's
  // absolute url gives a base; the last item may omit it.
  items: Array<{ name: string; url?: string }>
}

export type WebSiteInput = CommonInput & {
  name: string
  url: string
  publisherName?: string
  publisherId?: string
  searchUrlTemplate?: string // e.g. https://example.com/?s={search_term_string}
}

export type SoftwareApplicationInput = CommonInput & {
  name: string
  url?: string
  description?: string
  // SoftwareApplication (default), WebApplication or MobileApplication.
  applicationType?: string
  applicationCategory?: string
  operatingSystem?: string
  image?: string | string[]
  price?: string | number
  currency?: string
  publisherName?: string
  publisherId?: string
}

export type ServiceInput = CommonInput & {
  name: string
  url?: string
  description?: string
  serviceType?: string
  providerName?: string
  providerId?: string
  price?: string | number
  currency?: string
  image?: string | string[]
}

export type LocalBusinessInput = CommonInput & {
  name: string
  url?: string
  // A LocalBusiness subtype such as Plumber, Dentist or Restaurant.
  businessType?: string
  description?: string
  address: {
    streetAddress?: string
    addressLocality?: string
    addressRegion?: string
    postalCode?: string
    addressCountry?: string
  }
  telephone?: string
  email?: string
  priceRange?: string
  logo?: string
  image?: string | string[]
  sameAs?: string[] | string
  geo?: { latitude: number | string; longitude: number | string }
}

type JsonLd = Record<string, unknown>

export type IgnoredField = { field: string; reason: string }

export type GenerateResult = {
  schema: JsonLd
  // Input keys that weren't used: neither a generator field for this
  // type nor a schema.org property of it. Usually a typo.
  ignored_fields: IgnoredField[]
  // Values the generator rewrote or defaulted (e.g. "15 minutes" → PT15M).
  notes: string[]
}

// Thrown when the input can't produce valid JSON-LD (missing required
// field, relative URL with no base, @handle in sameAs…). The message
// lists every problem at once.
export class SchemaInputError extends Error {
  readonly problems: string[]
  readonly ignored_fields: IgnoredField[]
  constructor(type: string, problems: string[], ignored: IgnoredField[]) {
    const hint = ignored.length
      ? ` Ignored fields: ${ignored.map((f) => `${f.field} (${f.reason})`).join("; ")}.`
      : ""
    super(`Can't build ${type}: ${problems.join(" ")}${hint}`)
    this.name = "SchemaInputError"
    this.problems = problems
    this.ignored_fields = ignored
  }
}

const CTX = "https://schema.org"

const COMMON_FIELDS = ["siteUrl", "@id"]
const ARTICLE_FIELDS = [
  "headline",
  "url",
  "authorName",
  "authorUrl",
  "datePublished",
  "dateModified",
  "image",
  "publisherName",
  "publisherUrl",
  "publisherLogo",
  "publisherId",
  "description",
]

// The generator's own input keys per type (on top of COMMON_FIELDS and
// any schema.org property of the type).
export const GENERATOR_FIELDS: Record<GeneratorSchemaType, string[]> = {
  Article: ARTICLE_FIELDS,
  BlogPosting: ARTICLE_FIELDS,
  HowTo: ["name", "description", "image", "totalTime", "steps"],
  FAQPage: ["faqs"],
  Product: ["name", "description", "image", "brandName", "sku", "price", "currency", "availability", "url"],
  Organization: ["name", "url", "logo", "description", "sameAs"],
  BreadcrumbList: ["items"],
  WebSite: ["name", "url", "publisherName", "publisherId", "searchUrlTemplate"],
  SoftwareApplication: [
    "name",
    "url",
    "description",
    "applicationType",
    "applicationCategory",
    "operatingSystem",
    "image",
    "price",
    "currency",
    "publisherName",
    "publisherId",
  ],
  Service: ["name", "url", "description", "serviceType", "providerName", "providerId", "price", "currency", "image"],
  LocalBusiness: [
    "name",
    "url",
    "businessType",
    "description",
    "address",
    "telephone",
    "email",
    "priceRange",
    "logo",
    "image",
    "sameAs",
    "geo",
  ],
}

// @type added to pass-through objects that don't carry one.
const DEFAULT_NESTED_TYPES: Record<string, string> = {
  address: "PostalAddress",
  contactPoint: "ContactPoint",
  geo: "GeoCoordinates",
  aggregateRating: "AggregateRating",
  openingHoursSpecification: "OpeningHoursSpecification",
  offers: "Offer",
  review: "Review",
}

type Ctx = {
  type: GeneratorSchemaType
  data: Record<string, unknown>
  base: string | null
  used: Set<string>
  problems: string[]
  notes: string[]
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

function clean<T extends JsonLd>(obj: T): T {
  for (const k of Object.keys(obj)) {
    const v = obj[k]
    if (v === undefined || v === null || v === "") delete obj[k]
    else if (Array.isArray(v) && v.length === 0) delete obj[k]
  }
  return obj
}

// Mark `key` as consumed and return its value ("" and null count as unset).
function take(c: Ctx, key: string): unknown {
  c.used.add(key)
  const v = c.data[key]
  return v === null || v === "" ? undefined : v
}

function text(c: Ctx, key: string, requiredMsg?: string): string | undefined {
  const v = take(c, key)
  if (typeof v === "number") return String(v)
  if (v !== undefined && typeof v !== "string") {
    c.problems.push(`data.${key} should be a string.`)
    return undefined
  }
  const s = typeof v === "string" ? v.trim() : ""
  if (!s && requiredMsg) c.problems.push(requiredMsg)
  return s || undefined
}

const FILE_EXT_TLD = /^(png|jpe?g|gif|svg|webp|avif|ico|bmp|pdf|html?|php|aspx?|jsp|js|css|json|xml|txt|mp4|webm)$/i

// "example.com", "www.example.com/pricing" — a host with a real TLD and
// no scheme. "logo.png" and "wp-content/…" are paths, not domains.
function looksLikeBareDomain(s: string): boolean {
  const host = s.split(/[/?#]/, 1)[0]
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?$/i.test(host)) return false
  const tld = host.replace(/:\d+$/, "").split(".").pop() ?? ""
  return /^[a-z]{2,63}$/i.test(tld) && !FILE_EXT_TLD.test(tld)
}

// An absolute URL for `raw`, or undefined with a problem recorded.
function resolveUrl(c: Ctx, raw: unknown, field: string): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined
  if (typeof raw !== "string") {
    c.problems.push(`${field} should be a URL string.`)
    return undefined
  }
  const s = raw.trim()
  if (!s) return undefined
  let out: string
  if (s.startsWith("@")) {
    c.problems.push(
      `${field} '${s}' is a social handle, not a URL — pass the full profile URL (e.g. https://x.com/${s.slice(1)}).`,
    )
    return undefined
  } else if (/^https?:\/\//i.test(s)) {
    out = s
  } else if (s.startsWith("//")) {
    out = `https:${s}`
  } else if (looksLikeBareDomain(s)) {
    out = `https://${s}`
  } else if (/^[a-z][a-z0-9+-]*:/i.test(s)) {
    c.problems.push(`${field} '${s}' must be an http(s) URL.`)
    return undefined
  } else if (c.base) {
    out = new URL(s, c.base).href
    c.notes.push(`${field} '${s}' resolved to ${out}.`)
  } else {
    const example = s.startsWith("/") ? s : `/${s}`
    c.problems.push(
      `${field} '${s}' is a relative path — pass an absolute URL (https://your-site.com${example}) or set data.siteUrl so relative paths can be resolved.`,
    )
    return undefined
  }
  const problem = urlProblem(out)
  if (problem) {
    c.problems.push(`${field} ${problem}.`)
    return undefined
  }
  return out
}

function link(c: Ctx, key: string, requiredMsg?: string): string | undefined {
  const v = take(c, key)
  if (v === undefined && requiredMsg) {
    c.problems.push(requiredMsg)
    return undefined
  }
  return resolveUrl(c, v, `data.${key}`)
}

function urlList(c: Ctx, key: string, raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined
  const list = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : null
  if (!list) {
    c.problems.push(`data.${key} should be an array of URLs.`)
    return undefined
  }
  const out: string[] = []
  const seen = new Set<string>()
  list.forEach((entry, i) => {
    const u = resolveUrl(c, entry, `data.${key}[${i}]`)
    if (u && !seen.has(u)) {
      seen.add(u)
      out.push(u)
    }
  })
  return out.length ? out : undefined
}

function images(c: Ctx, key: string): string | string[] | undefined {
  const v = take(c, key)
  if (Array.isArray(v)) {
    const arr = v.map((s, i) => resolveUrl(c, s, `data.${key}[${i}]`)).filter((s): s is string => Boolean(s))
    return arr.length ? arr : undefined
  }
  return resolveUrl(c, v, `data.${key}`)
}

// First absolute URL among the candidates: what relative paths resolve against.
function baseFrom(candidates: unknown[]): string | null {
  for (const raw of candidates) {
    if (typeof raw !== "string") continue
    const s = raw.trim()
    const abs = /^https?:\/\//i.test(s) ? s : s.startsWith("//") ? `https:${s}` : looksLikeBareDomain(s) ? `https://${s}` : null
    if (abs && !urlProblem(abs)) return abs
  }
  return null
}

function price(c: Ctx): string | undefined {
  const v = take(c, "price")
  if (v === undefined) return undefined
  if (typeof v === "number") {
    if (v >= 0) return v.toString()
  } else if (typeof v === "string") {
    const s = v.trim()
    if (/^\d+(\.\d+)?$/.test(s)) return s
    // "$1,299.00" → "1299.00": Google wants a plain number.
    const m = s.match(/^[^\d-]{0,4}\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*[A-Za-z]{0,3}$/)
    if (m) {
      const n = `${m[1].replace(/,/g, "")}${m[2] ?? ""}`
      c.notes.push(`price '${s}' written as ${n} (Google wants a plain number; the currency goes in priceCurrency).`)
      return n
    }
  }
  c.problems.push(`data.price should be a plain number like 49.99 (use 0 for free).`)
  return undefined
}

function currency(c: Ctx): string | undefined {
  const v = text(c, "currency")
  if (v === undefined) return undefined
  if (!/^[A-Za-z]{3}$/.test(v)) {
    c.problems.push(`data.currency '${v}' should be a 3-letter ISO 4217 code such as USD or EUR.`)
    return undefined
  }
  return v.toUpperCase()
}

function availability(c: Ctx): string | undefined {
  const v = text(c, "availability")
  if (v === undefined) return undefined
  const name = schemaEnumName(v, AVAILABILITY_VALUES)
  if (!name) {
    c.problems.push(`data.availability '${v}' isn't a schema.org ItemAvailability value. Use one of: ${AVAILABILITY_VALUES.join(", ")}.`)
    return undefined
  }
  return `https://schema.org/${name}`
}

// An Offer from price / currency / availability, or undefined when no
// price was given.
function offer(c: Ctx, url: string | undefined, withAvailability: boolean): JsonLd | undefined {
  const p = price(c)
  const cur = currency(c)
  const avail = withAvailability ? availability(c) : undefined
  if (p === undefined) {
    if (avail) c.problems.push("data.availability needs data.price too — Google requires a price on every offer (0 for free).")
    else if (cur) c.notes.push("data.currency was not used: there is no data.price.")
    return undefined
  }
  if (!cur) c.notes.push("priceCurrency defaulted to USD; pass data.currency if that's wrong.")
  return clean<JsonLd>({ "@type": "Offer", price: p, priceCurrency: cur ?? "USD", availability: avail, url })
}

// "15 minutes", "1 hour 30 min", "2h15m" → ISO 8601 (PT15M, PT1H30M…).
export function toIsoDuration(raw: string): string | null {
  const s = raw.trim()
  if (isIsoDuration(s)) return s
  const units: Record<string, "D" | "H" | "M" | "S"> = { d: "D", h: "H", m: "M", s: "S" }
  const totals: Record<string, number> = {}
  const re = /(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|hr|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])/gi
  let consumed = s
  for (const m of s.matchAll(re)) {
    const unit = units[m[2][0].toLowerCase()]
    totals[unit] = (totals[unit] ?? 0) + Number(m[1])
    consumed = consumed.replace(m[0], "")
  }
  if (!Object.keys(totals).length || consumed.replace(/\b(and)\b|[\s,+&]/gi, "") !== "") return null
  const time = ["H", "M", "S"].map((u) => (totals[u] ? `${totals[u]}${u}` : "")).join("")
  return `P${totals.D ? `${totals.D}D` : ""}${time ? `T${time}` : ""}`
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]

// "October 2, 2026", "2 Oct 2026", "Oct. 2nd, 2026", "2026/10/02" →
// 2026-10-02. All-number day/month orders (10/02/2026) are ambiguous and
// left alone (the caller is told to pass ISO 8601).
export function toIsoDate(raw: string): string | null {
  const s = raw.trim()
  if (ISO_DATE_RE.test(s)) return s
  const ymd = (y: number, m: number, d: number): string | null => {
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1000 || y > 9999) return null
    const dt = new Date(Date.UTC(y, m - 1, d))
    if (dt.getUTCMonth() !== m - 1) return null // Feb 30
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
  }
  const slashed = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(s)
  if (slashed) return ymd(Number(slashed[1]), Number(slashed[2]), Number(slashed[3]))
  const month = (w: string) => {
    const i = MONTHS.indexOf(w.slice(0, 3).toLowerCase())
    return i >= 0 && /^[a-z]+\.?$/i.test(w) ? i + 1 : 0
  }
  const day = (w: string) => Number(/^(\d{1,2})(?:st|nd|rd|th)?$/i.exec(w)?.[1] ?? NaN)
  const parts = s.replace(/,/g, " ").split(/\s+/).filter(Boolean)
  if (parts.length !== 3) return null
  const [a, b, y] = parts
  if (!/^\d{4}$/.test(y)) return null
  if (month(a) && Number.isFinite(day(b))) return ymd(Number(y), month(a), day(b))
  if (month(b) && Number.isFinite(day(a))) return ymd(Number(y), month(b), day(a))
  return null
}

/** A date field as ISO 8601, a human date converted (with a note); a problem when it can't be read. */
function isoDate(c: Ctx, key: string): string | undefined {
  const raw = text(c, key)
  if (!raw) return undefined
  const iso = toIsoDate(raw)
  if (iso) {
    if (iso !== raw.trim()) c.notes.push(`${key} '${raw}' written as ${iso} (ISO 8601 date).`)
    return iso
  }
  c.problems.push(`data.${key} should be an ISO 8601 date like 2026-10-02 (or 2026-10-02T09:00:00Z); '${raw}' couldn't be read as one.`)
  return undefined
}

function duration(c: Ctx, key: string, raw: unknown): string | undefined {
  if (raw === undefined) return undefined
  if (typeof raw === "string") {
    const iso = toIsoDuration(raw)
    if (iso) {
      if (iso !== raw.trim()) c.notes.push(`${key} '${raw}' written as ${iso} (ISO 8601 duration).`)
      return iso
    }
  }
  c.problems.push(`data.${key} should be an ISO 8601 duration like PT15M or PT1H30M.`)
  return undefined
}

// An Organization reference from <prefix>Id / <prefix>Name / <prefix>Url /
// <prefix>Logo. An id alone becomes a bare {"@id"} pointer to the
// site-wide node, the way Yoast and Rank Math link their graphs.
function orgRef(c: Ctx, prefix: "publisher" | "provider"): JsonLd | undefined {
  const id = link(c, `${prefix}Id`)
  const name = text(c, `${prefix}Name`)
  const url = c.data[`${prefix}Url`] !== undefined ? link(c, `${prefix}Url`) : undefined
  const logo = c.data[`${prefix}Logo`] !== undefined ? link(c, `${prefix}Logo`) : undefined
  if (!id && !name) {
    if (url || logo) c.problems.push(`data.${prefix}Name (or ${prefix}Id) is required when ${prefix}Url or ${prefix}Logo is set.`)
    return undefined
  }
  if (id && !name && !url && !logo) return { "@id": id }
  return clean<JsonLd>({
    "@type": "Organization",
    "@id": id,
    name,
    url,
    logo: logo ? { "@type": "ImageObject", url: logo } : undefined,
  })
}

function withDefaultType(v: unknown, type: string | undefined): unknown {
  if (!type) return v
  if (Array.isArray(v)) return v.map((x) => withDefaultType(x, type))
  if (isPlainObject(v) && v["@type"] === undefined && !(v["@id"] !== undefined && Object.keys(v).length === 1)) {
    return { "@type": type, ...v }
  }
  return v
}

function passValue(c: Ctx, key: string, value: unknown): unknown {
  const kind = propertyKind(key)
  if (kind === "urlList") return urlList(c, key, value)
  if (kind === "url") {
    if (typeof value === "string") return resolveUrl(c, value, `data.${key}`)
    if (Array.isArray(value)) {
      return value.map((v, i) => (typeof v === "string" ? resolveUrl(c, v, `data.${key}[${i}]`) : v)).filter((v) => v !== undefined)
    }
  }
  if (kind === "duration") return duration(c, key, value)
  if (kind === "date" && typeof value === "string") {
    const iso = toIsoDate(value)
    if (iso && iso !== value.trim()) c.notes.push(`${key} '${value}' written as ${iso} (ISO 8601 date).`)
    return iso ?? value
  }
  return withDefaultType(value, DEFAULT_NESTED_TYPES[key])
}

// Copy unused keys that are schema.org properties of `schemaType` onto
// `out`; report the rest.
function passThrough(c: Ctx, out: JsonLd, schemaType: string): IgnoredField[] {
  const known = knownPropertiesFor(schemaType) ?? new Set<string>()
  const ignored: IgnoredField[] = []
  for (const [key, value] of Object.entries(c.data)) {
    if (c.used.has(key) || value === undefined || value === null || value === "") continue
    if (key === "@context" || key === "@type") {
      ignored.push({ field: key, reason: "set by the generator from `type`" })
      continue
    }
    if (known.has(key)) {
      if (out[key] !== undefined) {
        ignored.push({ field: key, reason: `${key} is already set from another input` })
        continue
      }
      const v = passValue(c, key, value)
      if (v !== undefined) out[key] = v
      continue
    }
    const guess = closestMatch(key, [...COMMON_FIELDS, ...GENERATOR_FIELDS[c.type], ...known])
    ignored.push({
      field: key,
      reason: guess ? `did you mean '${guess}'?` : `not a ${c.type} input or schema.org ${schemaType} property`,
    })
  }
  return ignored
}

export function generateSchemaWithReport(input: GenerateInput): GenerateResult {
  const type = input.type as GeneratorSchemaType
  if (!Object.prototype.hasOwnProperty.call(GENERATOR_FIELDS, type)) {
    throw new SchemaInputError(String(input.type), [`type must be one of: ${SUPPORTED_GENERATOR_TYPES.join(", ")}.`], [])
  }
  if (!isPlainObject(input.data)) {
    throw new SchemaInputError(type, ["data must be an object."], [])
  }
  const data = input.data as Record<string, unknown>
  const c: Ctx = { type, data, base: null, used: new Set(), problems: [], notes: [] }

  // Base for relative paths: siteUrl, else the entity's own url (for a
  // breadcrumb, the first absolute item url).
  if (data.siteUrl !== undefined) {
    c.used.add("siteUrl")
    c.base = baseFrom([data.siteUrl])
    if (!c.base) c.problems.push(`data.siteUrl '${String(data.siteUrl)}' must be an absolute URL such as https://example.com.`)
  }
  if (!c.base) {
    const items = Array.isArray(data.items) ? data.items : []
    c.base = baseFrom([data.url, ...items.map((it) => (isPlainObject(it) ? it.url : undefined))])
  }

  const body = buildBody(c)
  const schemaType = typeof body["@type"] === "string" ? body["@type"] : type
  const id = link(c, "@id")
  const schema = clean<JsonLd>({ "@context": CTX, "@type": schemaType, "@id": id, ...body })
  const ignored = passThrough(c, schema, schemaType)

  if (c.problems.length) throw new SchemaInputError(type, c.problems, ignored)
  return { schema, ignored_fields: ignored, notes: c.notes }
}

// Throws SchemaInputError on unusable input; see generateSchemaWithReport
// for the ignored-field report.
export function generateSchema(input: GenerateInput): JsonLd {
  return generateSchemaWithReport(input).schema
}

function buildBody(c: Ctx): JsonLd {
  switch (c.type) {
    case "Article":
    case "BlogPosting":
      return buildArticle(c)
    case "HowTo":
      return buildHowTo(c)
    case "FAQPage":
      return buildFAQ(c)
    case "Product":
      return buildProduct(c)
    case "Organization":
      return buildOrganization(c)
    case "BreadcrumbList":
      return buildBreadcrumb(c)
    case "WebSite":
      return buildWebSite(c)
    case "SoftwareApplication":
      return buildSoftwareApplication(c)
    case "Service":
      return buildService(c)
    case "LocalBusiness":
      return buildLocalBusiness(c)
  }
}

function buildArticle(c: Ctx): JsonLd {
  const headline = text(c, "headline", "data.headline is required (the article title).")
  const hasAuthorObject = c.data.author !== undefined && c.data.author !== null
  const authorName = text(c, "authorName", hasAuthorObject ? undefined : "data.authorName is required.")
  const authorUrl = link(c, "authorUrl")
  const url = link(c, "url")
  const datePublished = isoDate(c, "datePublished")
  const modified = isoDate(c, "dateModified")
  if (!modified && datePublished && c.data.dateModified === undefined) {
    c.notes.push("dateModified copied from datePublished (no data.dateModified); pass the real date whenever the article is updated.")
  }
  return clean<JsonLd>({
    headline,
    description: text(c, "description"),
    image: images(c, "image"),
    author: authorName ? clean<JsonLd>({ "@type": "Person", name: authorName, url: authorUrl }) : undefined,
    publisher: orgRef(c, "publisher"),
    datePublished,
    dateModified: modified || datePublished,
    mainEntityOfPage: url ? { "@type": "WebPage", "@id": url } : undefined,
    url,
  })
}

// The caller passed the schema.org list property itself (step,
// mainEntity, itemListElement): it passes through and gets validated.
function hasRawList(c: Ctx, prop: string): boolean {
  const v = c.data[prop]
  return (Array.isArray(v) && v.length > 0) || isPlainObject(v)
}

function buildHowTo(c: Ctx): JsonLd {
  const name = text(c, "name", "data.name is required.")
  const steps = take(c, "steps")
  const step: JsonLd[] = []
  if (!Array.isArray(steps) || steps.length === 0) {
    if (!hasRawList(c, "step")) c.problems.push("data.steps is required: a non-empty array of {text, name?, image?, url?}.")
  } else {
    steps.forEach((s, i) => {
      if (typeof s === "string" && s.trim()) {
        step.push({ "@type": "HowToStep", position: i + 1, text: s.trim() })
        return
      }
      if (!isPlainObject(s) || typeof s.text !== "string" || !s.text.trim()) {
        c.problems.push(`data.steps[${i}].text is required (the instruction itself).`)
        return
      }
      step.push(
        clean<JsonLd>({
          "@type": "HowToStep",
          position: i + 1,
          name: typeof s.name === "string" ? s.name : undefined,
          text: s.text,
          image: resolveUrl(c, s.image, `data.steps[${i}].image`),
          url: resolveUrl(c, s.url, `data.steps[${i}].url`),
        }),
      )
    })
  }
  return clean<JsonLd>({
    name,
    description: text(c, "description"),
    image: images(c, "image"),
    totalTime: duration(c, "totalTime", take(c, "totalTime")),
    step,
  })
}

function buildFAQ(c: Ctx): JsonLd {
  const faqs = take(c, "faqs")
  const mainEntity: JsonLd[] = []
  if (!Array.isArray(faqs) || faqs.length === 0) {
    if (!hasRawList(c, "mainEntity")) c.problems.push("data.faqs is required: a non-empty array of {question, answer}.")
  } else {
    faqs.forEach((f, i) => {
      const q = isPlainObject(f) && typeof f.question === "string" ? f.question.trim() : ""
      const a = isPlainObject(f) && typeof f.answer === "string" ? f.answer.trim() : ""
      if (!q) c.problems.push(`data.faqs[${i}].question is required.`)
      if (!a) c.problems.push(`data.faqs[${i}].answer is required.`)
      if (q && a) mainEntity.push({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })
    })
  }
  return clean<JsonLd>({ mainEntity })
}

function buildProduct(c: Ctx): JsonLd {
  const name = text(c, "name", "data.name is required.")
  const url = link(c, "url")
  const brandName = text(c, "brandName")
  return clean<JsonLd>({
    name,
    description: text(c, "description"),
    image: images(c, "image"),
    sku: text(c, "sku"),
    brand: brandName ? { "@type": "Brand", name: brandName } : undefined,
    offers: offer(c, url, true),
    url,
  })
}

function buildOrganization(c: Ctx): JsonLd {
  const logo = link(c, "logo")
  return clean<JsonLd>({
    name: text(c, "name", "data.name is required."),
    url: link(c, "url", "data.url is required (the brand's homepage)."),
    description: text(c, "description"),
    logo: logo ? { "@type": "ImageObject", url: logo } : undefined,
    sameAs: urlList(c, "sameAs", take(c, "sameAs")),
  })
}

function buildBreadcrumb(c: Ctx): JsonLd {
  const items = take(c, "items")
  const itemListElement: JsonLd[] = []
  if (!Array.isArray(items) || items.length === 0) {
    if (!hasRawList(c, "itemListElement")) c.problems.push("data.items is required: a non-empty array of {name, url}.")
  } else {
    items.forEach((it, i) => {
      const name = isPlainObject(it) && typeof it.name === "string" ? it.name.trim() : ""
      if (!name) c.problems.push(`data.items[${i}].name is required.`)
      const raw = isPlainObject(it) ? it.url : undefined
      const isLast = i === items.length - 1
      if ((raw === undefined || raw === "") && !isLast) c.problems.push(`data.items[${i}].url is required (only the last crumb may omit it).`)
      itemListElement.push(
        clean<JsonLd>({ "@type": "ListItem", position: i + 1, name, item: resolveUrl(c, raw, `data.items[${i}].url`) }),
      )
    })
  }
  return clean<JsonLd>({ itemListElement })
}

function buildWebSite(c: Ctx): JsonLd {
  const url = link(c, "url", "data.url is required (the homepage).")
  const template = text(c, "searchUrlTemplate")
  let potentialAction: JsonLd | undefined
  if (template) {
    const absolute = template.startsWith("/") && c.base ? `${new URL(c.base).origin}${template}` : template
    if (!absolute.includes("{search_term_string}") || urlProblem(absolute.replace("{search_term_string}", "x"))) {
      c.problems.push("data.searchUrlTemplate must be an absolute URL containing {search_term_string}.")
    } else {
      c.notes.push("Google retired the sitelinks search box in 2024; potentialAction is harmless but no longer earns a rich result.")
      potentialAction = {
        "@type": "SearchAction",
        target: { "@type": "EntryPoint", urlTemplate: absolute },
        "query-input": "required name=search_term_string",
      }
    }
  }
  return clean<JsonLd>({
    name: text(c, "name", "data.name is required."),
    url,
    publisher: orgRef(c, "publisher"),
    potentialAction,
  })
}

const APP_TYPES = ["SoftwareApplication", "WebApplication", "MobileApplication"]

function buildSoftwareApplication(c: Ctx): JsonLd {
  const appType = text(c, "applicationType")
  let type = "SoftwareApplication"
  if (appType) {
    if (APP_TYPES.includes(appType)) type = appType
    else c.problems.push(`data.applicationType must be one of: ${APP_TYPES.join(", ")}.`)
  }
  const url = link(c, "url")
  return clean<JsonLd>({
    "@type": type,
    name: text(c, "name", "data.name is required."),
    description: text(c, "description"),
    url,
    image: images(c, "image"),
    applicationCategory: text(c, "applicationCategory"),
    operatingSystem: text(c, "operatingSystem"),
    offers: offer(c, url, false),
    publisher: orgRef(c, "publisher"),
  })
}

function buildService(c: Ctx): JsonLd {
  const url = link(c, "url")
  return clean<JsonLd>({
    name: text(c, "name", "data.name is required."),
    serviceType: text(c, "serviceType"),
    description: text(c, "description"),
    url,
    image: images(c, "image"),
    provider: orgRef(c, "provider"),
    offers: offer(c, url, false),
  })
}

const ADDRESS_FIELDS = ["streetAddress", "addressLocality", "addressRegion", "postalCode", "addressCountry"]
const POSTAL_PROPS = knownPropertiesFor("PostalAddress") ?? new Set<string>(ADDRESS_FIELDS)

function buildLocalBusiness(c: Ctx): JsonLd {
  const businessType = text(c, "businessType")
  let type = "LocalBusiness"
  if (businessType) {
    if (schemaTypeFor(businessType) === "LocalBusiness") type = businessType
    else c.problems.push(`data.businessType '${businessType}' isn't a LocalBusiness subtype (e.g. Plumber, Dentist, Restaurant, ProfessionalService).`)
  }
  const rawAddress = take(c, "address")
  let address: JsonLd | undefined
  if (isPlainObject(rawAddress)) {
    address = clean<JsonLd>({ "@type": "PostalAddress", ...rawAddress })
    const unknown = Object.keys(rawAddress).filter((k) => !k.startsWith("@") && !POSTAL_PROPS.has(k))
    for (const k of unknown) {
      const guess = closestMatch(k, POSTAL_PROPS)
      c.problems.push(`data.address.${k} isn't an address field${guess ? ` — did you mean ${guess}?` : ` (use ${ADDRESS_FIELDS.join(", ")})`}.`)
    }
  } else {
    c.problems.push(`data.address is required: {${ADDRESS_FIELDS.join(", ")}} (Google's local business guide requires it).`)
  }
  const rawGeo = take(c, "geo")
  let geo: JsonLd | undefined
  if (rawGeo !== undefined) {
    const lat = isPlainObject(rawGeo) ? Number(rawGeo.latitude) : NaN
    const lng = isPlainObject(rawGeo) ? Number(rawGeo.longitude) : NaN
    if (Number.isFinite(lat) && Number.isFinite(lng)) geo = { "@type": "GeoCoordinates", latitude: lat, longitude: lng }
    else c.problems.push("data.geo should be {latitude, longitude} as numbers.")
  }
  const logo = link(c, "logo")
  return clean<JsonLd>({
    "@type": type,
    name: text(c, "name", "data.name is required."),
    url: link(c, "url"),
    description: text(c, "description"),
    image: images(c, "image"),
    logo: logo ? { "@type": "ImageObject", url: logo } : undefined,
    telephone: text(c, "telephone"),
    email: text(c, "email"),
    priceRange: text(c, "priceRange"),
    address,
    geo,
    sameAs: urlList(c, "sameAs", take(c, "sameAs")),
  })
}

export const SUPPORTED_GENERATOR_TYPES: GeneratorSchemaType[] = [
  "Article",
  "BlogPosting",
  "HowTo",
  "FAQPage",
  "Product",
  "Organization",
  "BreadcrumbList",
  "WebSite",
  "SoftwareApplication",
  "Service",
  "LocalBusiness",
]

// Per-type `data` fields, for the generate_schema tool (MCP and AEBOT).
// Lives on the data input's description so the tool description stays
// under the MCP client's ~2,048-char cutoff.
export const GENERATE_DATA_FIELDS =
  "Type-specific fields. Every type also takes siteUrl (absolute base for relative paths like /pricing), @id (e.g. https://example.com/#organization), and any other schema.org property of the type, passed through as-is (alternateName, disambiguatingDescription, contactPoint, address, featureList…). " +
  "Article/BlogPosting: {headline, authorName, url?, authorUrl?, datePublished?, dateModified?, image?, publisherId?, publisherName?, publisherUrl?, publisherLogo?, description?}. " +
  "HowTo: {name, steps:[{text, name?, image?, url?}], description?, image?, totalTime? (ISO 8601 like PT15M; '15 minutes' is converted)}. " +
  "FAQPage: {faqs:[{question, answer}]}. " +
  "Product: {name, description?, image?, brandName?, sku?, price?, currency? (ISO 4217, default USD), availability? (InStock, OutOfStock, PreOrder, PreSale, BackOrder, Discontinued, SoldOut, LimitedAvailability, InStoreOnly, OnlineOnly, MadeToOrder, Reserved — bare name or https://schema.org/ URL), url?}. " +
  "Organization: {name, url, logo?, description?, sameAs?:[full profile URLs]}. " +
  "BreadcrumbList: {items:[{name, url}]} — url may be relative when siteUrl or an earlier absolute item url gives the base; the last item may omit it. " +
  "WebSite: {name, url, publisherId?, publisherName?, searchUrlTemplate?}. " +
  "SoftwareApplication: {name, url?, description?, applicationType? (WebApplication, MobileApplication), applicationCategory?, operatingSystem?, image?, price?, currency?, publisherId?, publisherName?}. " +
  "Service: {name, url?, description?, serviceType?, providerId?, providerName?, price?, currency?, image?}. " +
  "LocalBusiness: {name, address:{streetAddress, addressLocality, addressRegion, postalCode, addressCountry}, businessType? (e.g. Plumber, Dentist), url?, telephone?, email?, priceRange?, logo?, image?, sameAs?, geo?:{latitude, longitude}}."

// Convenience for the public-page form / WP admin form: human-readable
// description per type so we don't repeat the copy across surfaces.
export const TYPE_BLURBS: Record<GeneratorSchemaType, string> = {
  Article:
    "News-style or editorial pieces. AI engines weight Article schema heavily when citing publishers.",
  BlogPosting:
    "Blog posts. Same shape as Article — use this for opinion/how-to-style company blog content.",
  HowTo:
    "Step-by-step instructions. Google retired HowTo rich results in 2023, but the step structure still helps AI engines quote your steps.",
  FAQPage:
    "Question/answer pairs. Google limited FAQ rich results to government and health sites in 2023; AI engines still read the markup.",
  Product:
    "Product pages. Price + availability help AI-assistant shopping answers reference your listing.",
  Organization:
    "Site-wide brand entity. The single highest-ROI block — pin your name, logo, and authoritative sameAs URLs.",
  BreadcrumbList:
    "Page hierarchy. Helps engines understand site structure and category context.",
  WebSite:
    "Site-wide signal that pairs with Organization. Google reads WebSite.name for the site name shown in results.",
  SoftwareApplication:
    "Apps and SaaS products. Names the category and platform so engines can describe what the software does.",
  Service:
    "A service you sell. Names the service type, provider and area served so engines can match service queries.",
  LocalBusiness:
    "A business with a physical location. Address, hours and phone feed local answers and maps.",
}
