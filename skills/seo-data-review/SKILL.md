---
name: seo-data-review
description: Reviews a website's SEO from its real data (Google Search Console, a crawl, live Google results) through the AuditAE MCP server, then names the few changes worth making and records them so the result can be read later. Use when the user asks what to work on for SEO, why a page or site lost search traffic, to audit a page or a site, or to check whether an earlier SEO change worked.
---

# SEO data review

Works from measured data, never from memory. Every number in the answer comes from a tool call made in this conversation.

## Before starting

This skill needs the AuditAE MCP server (`https://auditae.app/api/mcp`). Its tools are named below as `AuditAE:tool_name`; if the connection has another name (for example `auditae`), use that name.

If no AuditAE tool is available, stop and tell the user how to connect it:

- Claude apps: Customize → Connectors → Add custom connector, paste the server URL, sign in.
- Claude Code: `claude mcp add --transport http --scope user auditae "https://auditae.app/api/mcp"`, then `/mcp` → Authenticate.

Do not carry on without it and do not estimate.

## Rules

1. **No invented numbers.** Search volume, rankings, clicks, impressions, Core Web Vitals and index status are only stated when a tool returned them. If a tool cannot return one, say so.
2. **Say the price before a paid call.** Each tool's description states its price and each paid result returns what it charged. Tell the user the price of the next paid call (one sentence covers a batch) and wait for a yes, unless they already approved spending.
3. **Cheapest sufficient call.** Free calls first (`AuditAE:list_sites`, `AuditAE:get_site_brief`, `AuditAE:get_changes`, `AuditAE:get_audit`). One ranked call instead of many raw ones.
4. **At most five recommendations**, ordered by the clicks at stake. Each names the page, the evidence (the rows), the exact change and how it will be checked.
5. **Never edit a live site without showing the change first.**

## Steps

### 1. Find the site and what is already known

- `AuditAE:list_sites` → the site's `site_id`, and whether Search Console and Analytics are connected. If the site is missing, ask for the domain and offer `AuditAE:add_site`. If Search Console is not connected, give the user the `connect_url` from the result and stop here: the review needs it.
- `AuditAE:get_site_brief` → decisions and context saved from earlier sessions. Read it before recommending anything it already rules out.
- `AuditAE:get_changes` → edits on record and what Search Console showed after each. If an earlier change has a result, report it first.

### 2. Rank what to work on

- `AuditAE:find_search_opportunities` for the site. It reads 28 days of Search Console against the 28 before and returns pages ranked by the clicks each could win, with one action per page: technical, consolidate, refresh, rewrite the title, expand, or check the results page first.
- Read its notes. When it says a share of impressions is not people (rank trackers, AI Overview citations), do not recommend title rewrites for those rows.

Use `AuditAE:query_search_console` only for a follow-up the ranked list does not answer (one page's queries, a date trend, a country split). Ask for the rows needed, not the maximum.

### 3. Check the top items before recommending

For each of the top three to five items:

- Action is **check the results page**, or the page ranks in the top five with no clicks: `AuditAE:get_serp` for the query with the site as `target_domain`. If the site is cited in an AI Overview and absent from the organic results, say that plainly: a title change will not win those clicks.
- Action is **technical**, or the page lost clicks with no change in position: `AuditAE:run_technical_audit` on the page, and `AuditAE:inspect_url` for how Google indexed it.
- Action is **expand** or **rewrite the title**: `AuditAE:get_serp` for the main query to see what the first page holds (articles, product pages, videos, forums) before proposing copy.
- A whole-site technical question: `AuditAE:crawl_site`, then `AuditAE:get_crawl_issue` for each failing check worth fixing.

Only call `AuditAE:get_keyword_metrics` when a recommendation depends on demand for a query the site does not rank for yet.

### 4. Report

Use this shape:

    ## What the data says
    Two or three sentences: clicks and impressions for the period against the one before, and the one thing that explains most of the change.

    ## Do these, in order
    1. <page> — <change in one line>
       Evidence: <the rows: query, position, impressions, clicks>
       Why this first: <clicks at stake, from the tool>
       Check: <what to read, and on what date>
    (up to five)

    ## Not worth doing now
    <items the data ruled out, one line each, with the reason>

    ## What this cost
    <sum of charged cents from the calls made>

### 5. Record what gets changed

When the user makes or approves a change:

- On a WordPress site paired with the AuditAE plugin, the `AuditAE:wp_*` tools make the edit and record it. Show the before and after and get a yes first.
- Anywhere else, give the exact text and where it goes. Once it is live, call `AuditAE:record_change` (free) with the URL and a one-line summary, and `AuditAE:submit_urls` (free) so search engines are told.
- Save any decision worth keeping ("we do not target X", "pricing page is being rebuilt in January") with `AuditAE:update_site_brief`.

Tell the user the date the first result is due (the tool returns it). On a later review, step 1 reports it.

## What this skill does not do

- It does not write articles in bulk.
- It does not guess at data the server cannot read. No Search Console connection means no review.
- It does not promise a ranking. A result shows what happened after a change, next to the whole site; it is not proof the change caused it.
