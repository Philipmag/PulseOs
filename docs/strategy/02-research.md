# Market research and the 20 success factors

Researched 25 December 2026.

**How far to trust this.** Vendor sites were blocked by this environment's
network policy, so vendor pages were read through search extracts, not opened.
Tags: **[V]** vendor describing itself, **[S]** secondary source such as a
review site, **[D]** checked directly. Re-check prices before quoting them.

## Who is in the category

| Product | What it does well | Entry price | Where it falls short |
| --- | --- | --- | --- |
| Blaze | Autopilot plans, writes, posts; learns from engagement and edits [V]. 4.6 on Trustpilot over ~1,290 reviews [S] | $79/mo, 3 accounts, 600 credits [S] | Closed. Reviewers report paying credits to regenerate inaccurate drafts [S] |
| Postiz | Open source, 44,487 GitHub stars [D], 14-30+ networks, API, MCP, CLI [S] | $29/mo cloud, or self-host [S] | Learning loop is something you build with an agent, not a feature [V] |
| Buffer | Cheapest and most trusted; API and MCP on the free plan [V] | Free, then about $5-6 per channel [V] | AI is a writing helper; learns posting times, not content [S] |
| Okara | "AI CMO" with SEO, Reddit, X and LinkedIn agents; draft-first; MCP [V] | $129/mo; LinkedIn needs the $249 plan [S] | Price; its own pages disagree on auto-publish [V] |
| Google Pomelli | Brand profile from a URL, free [S] | Free in beta [S] | No scheduling, no publishing, no calendar [S] |

Not scored for lack of evidence: Jasper, Hootsuite, Metricool, Predis,
Ocoya, Social Agent, Klipsy.

## Two findings that change the strategy

1. **The Brand Brain is not a moat.** Google gives away "paste a URL, get a
   brand profile". The README's main claim needs to go.
2. **The learning loop alone is not unique either.** Blaze already says it
   learns from engagement and edits. What was not found in any product: a loop
   that is open, tied to clicks and conversions, and shows its evidence.

## The 20 factors

"Before" is this repo at the start of the work, "Now" at the end.

| # | What makes products here win | Evidence | Before | Now |
| ---: | --- | --- | --- | --- |
| 1 | The whole loop closes without glue | Blaze sells exactly this [V] | Missing | Done |
| 2 | Value within minutes from a URL | Pomelli, Blaze and Okara all start there [V] | Needs Docker, 2+ keys, and still fails | Done once the server runs |
| 3 | Output does not read as generic AI | 47% of go-to-market teams name voice and quality as a top challenge [S] | Missing | Checks and clichés list; not judged with a real model |
| 4 | Voice is earned, not assumed | Only 6% of 350 US small business owners highly trust AI with their brand voice (Bluehost, June 2026) [S] | Tone adjectives only | Voice rules, plus examples from your edits |
| 5 | Facts are right | Accuracy was owners' top concern at 32% in the same study [S]; only 54% of marketers fact-check AI content [S] | Missing | Numbers and quotes checked against your material |
| 6 | A human approves before anything goes out | Okara, Blaze and Postiz are all approval-first [V] | Missing | Done |
| 7 | Edits teach the system | Blaze learns from edits [V] | Column exists, unused | Done |
| 8 | Results teach the system | Blaze [V]; Postiz only via an agent [V] | Tables exist, unused | Done |
| 9 | Results mean clicks and customers, not likes | No scored competitor documents conversions driving content | Missing | Done |
| 10 | Broad channel coverage | Postiz 14-30+, Buffer about 12 [S] | Zero | 9, untested live; X and Instagram by webhook |
| 11 | Publishing never doubles or silently fails | The basic promise of a scheduler; inferred, not cited | Missing | Done |
| 12 | Consistency over volume | Buffer, 100K+ users over 26 weeks: consistency tracks with engagement [V] | Missing | **Not done** |
| 13 | One clear next action, not a list of tactics | Repeated founder complaint [S] | Missing | Done: the Today page |
| 14 | Grounded in what customers really say | Generic output traced to thin context [S] | Table exists, unused | Done |
| 15 | Works from other AI tools (MCP) | Buffer, Postiz and Okara all ship one [V] | Missing | Done |
| 16 | Open and self-hostable | Postiz's 44K stars [D] | MIT licence, but does not run | Done |
| 17 | Fair price, no charge for bad drafts | Blaze reviewers complain about paid regenerations [S] | No product | Free; no hosted plan |
| 18 | Retention | AI tools under $50/mo keep 23% of revenue a year; over $250, 70% (ChartMogul) [S] | Nothing to retain | **Unknown until there are users** |
| 19 | Replying, not only posting | Buffer: replies go with 30% more engagement on LinkedIn, 42% on Threads; correlation [V] | Missing | **Not done** |
| 20 | Safe with accounts and data | Holding posting tokens for many brands | Every endpoint is open | Done |

## Defects found by running the repo

These were checked by running the code, not by reading it.

- `pnpm db:migrate` fails on an empty database: the only migration alters a
  table that nothing creates.
- `.env` is never read. The app stops with `DATABASE_URL: Required` when the
  README's steps are followed.
- The app would still stop after that: `main.ts` turns on Nest's `ValidationPipe`,
  which needs `class-validator`, and that was never installed.
- Brand creation defaults to a user id that does not exist.
- Any caller can read or change any brand.
- With only an Anthropic key the app boots, then every brand build fails,
  because embeddings need OpenAI.
- Re-syncing a brand duplicates all its stored text.

## Where the opening is

**The marketing loop you can check.** Every draft shows its sources, bad drafts
cost nothing, learning runs on clicks and signups, and you can host it yourself.

- Against Blaze: open, evidence shown, no credit meter.
- Against Postiz and Buffer: it learns, and it writes from your facts.
- Against Okara: a fraction of the price.
- Against Pomelli: it publishes and measures.

## Sources

Blaze: [autopilot vs copilot](https://help.blaze.ai/en/articles/12313537-what-is-the-difference-between-blaze-autopilot-and-blaze-copilot),
[pricing](https://costbench.com/software/marketing-automation/blaze-ai/),
[Trustpilot](https://www.trustpilot.com/review/blaze.ai).
Postiz: [repository](https://github.com/gitroomhq/postiz-app),
[review](https://smartkeys.org/postiz-review/),
[agent loop post](https://postiz.com/blog/ai-builders-postiz-98k-month-millions-views).
Buffer: [plans](https://buffer.com/resources/buffer-vs-hootsuite/),
[MCP](https://buffer.com/mcp),
[replies](https://buffer.com/resources/replying-to-comments-boosts-engagement/),
[consistency](https://buffer.com/resources/consistent-posting-study).
Okara: [product](https://okara.ai/blog/introducing-okara-ai-cmo),
[MCP](https://okara.ai/mcp),
[review](https://digitalmarketingsupermarket.com/blog/okara-review-2026/).
Pomelli: [overview](https://www.dataslayer.ai/blog/google-pomelli-ai).
Trust: [Bluehost release](https://www.prnewswire.com/news-releases/bluehost-launches-inaugural-market-study-on-state-of-small-business-ai-confidence-in-the-us-302810857.html),
[voice vs accuracy](https://ailedgrowth.com/reports/brand-voice-vs-accuracy).
Retention: [ChartMogul](https://chartmogul.com/reports/saas-retention-the-ai-churn-wave/).
Platform rules: [X and LinkedIn API costs](https://postfa.st/blog/social-media-api-pricing).
