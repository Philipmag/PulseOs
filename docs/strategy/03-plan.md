# Plan

Each step has a check that must pass before the next one starts.

| Step | Work | Factors | Done when |
| --- | --- | --- | --- |
| 1 | Make it run: migration, `.env`, timeouts, one key is enough | 2, 16 | Fresh database migrates; app boots from `.env` |
| 2 | Accounts, tenancy, API keys, rate limits, safe outbound requests | 20 | One user cannot reach another's brand |
| 3 | Brand from a URL, with no scraping key | 2, 4 | A URL yields a filled profile |
| 4 | Ideas from real customer signals | 13, 14 | Each idea cites its signal |
| 5 | Drafts with fact, voice and duplicate checks | 3, 4, 5, 7 | An invented number is blocked |
| 6 | Approve, schedule, publish to 9 channels | 6, 10, 11, 12 | No double post under concurrency |
| 7 | Clicks, conversions, metrics, learning | 1, 8, 9 | Results change the next draft's instructions |
| 8 | MCP server and export | 15, 16 | An official MCP client can use it |
| 9 | Web app | all | A new user goes from URL to scheduled post in the browser |
| 10 | One-command self-host, CI on a real database | 16, 20 | CI runs the integration tests |

## Needs the owner, not code

These cannot be finished in this repo without accounts or decisions.

1. **LinkedIn, Meta, TikTok and X apps.** One-click connect needs developer
   apps in your name; company pages, Instagram and TikTok also need review.
   X charges about $0.015 a post and $0.20 with a link.
2. **Billing.** Needs a Stripe account and a price. Suggested: free self-host,
   $29 hosted, no charge per draft.
3. **Images and video.** The largest remaining gap to Blaze.
4. **Reply inbox** (factor 19).
5. **Customers.** No amount of code earns reviews or retention.
