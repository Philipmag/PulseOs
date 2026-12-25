# Scoring rubric

Fixed before the competitor research was done, so the evidence could not
bend the criteria. Changes after this point are listed at the bottom.

**Category being ranked:** AI marketing systems that plan, write, publish and
improve content for solo founders and small teams (under about 10 people).
Not ranked: enterprise suites, pure design tools, general chatbots.

## Criteria (100 points)

| # | Criterion | Weight | 0 | 5 | 10 |
| --- | --- | ---: | --- | --- | --- |
| R1 | Closed loop: research, create, publish, measure, learn | 18 | One step only | Create + publish | All steps, and results demonstrably change the next output |
| R2 | Output quality and brand voice | 16 | Generic model output | Brand kit applied | Grounded in sources, checked before the user sees it, learns from edits |
| R3 | Control and trust | 12 | Posts blindly or cannot explain itself | Approval step | Approval, reasons and sources shown, audit trail, nothing published twice |
| R4 | Publishing reach and reliability | 14 | No channels | 3-5 channels | 8+ channels, retries, failure reported to the user |
| R5 | Time to first value | 12 | Needs a developer | Useful in 30 min | Useful in 5 min from a URL |
| R6 | Measurement tied to business results | 8 | None | Engagement | Clicks and conversions per post |
| R7 | Openness: API, MCP, export, self-host | 8 | Closed | API | API + MCP + export + self-host |
| R8 | Price fit for a solo founder | 6 | Over $200/mo | $30-100/mo | Free or under $30 entry |
| R9 | Security and operability | 6 | Open endpoints | Auth + tenancy | Plus rate limits, tests on a real DB, monitoring |

Score = sum(weight x score / 10).

## Evidence rules

1. PulseOS scores come only from code that runs. Schema, plans and README
   claims score zero.
2. Competitor scores need a citation. Vendor claims about themselves are
   marked as such; where nothing was found, the cell says so.
3. Market traction (users, revenue, reviews) is reported beside the score, not
   inside it. Code cannot earn it, and hiding that would flatter the result.

"Top 2" means a top-2 total on this rubric. It does not mean top 2 by market
share, which needs customers.
