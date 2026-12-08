---
name: get-started
description: Sets up AuditAE for a new user. Connects the account, adds their first site, and suggests Google Search Console and GA4 connection. Use right after AuditAE is installed, or when the user asks how to start with AuditAE.
---

# Get started with AuditAE

AuditAE is a hosted SEO server. Its tools read the user's own Google data, crawl and audit pages, check whether AI engines cite the user's brand, and edit WordPress sites that run the free AuditAE plugin.

## Steps

1. Call `list_sites` (free). If it fails with an authentication error, tell the user to finish signing in to AuditAE in the connector settings, then stop.
2. If the user has no sites, ask for their domain and call `add_site`. Before calling it, say that adding a site runs a starter audit if none has run, and state its price from the tool description. Wait for a yes.
3. If `list_sites` shows Search Console or GA4 as not connected, give the user the `connect_url` it returned and say what it unlocks: real clicks, impressions and traffic per page.
4. Offer one first question to try, such as "What should I work on for SEO this week?" or "Does ChatGPT cite my brand for the questions my buyers ask?"

## Rules

- Never quote a number a tool did not return.
- Say the price before every paid call and wait for the user's OK, unless they already approved spending.
- If a result says `out_of_credits`, offer `create_top_up_link` (free).
- Never edit a live site without showing the change first.
