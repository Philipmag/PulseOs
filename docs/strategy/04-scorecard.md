# Scorecard

Competitor scores were committed before the build, from the evidence in
[02-research.md](02-research.md). They are one reviewer's judgement on partial
evidence: read a gap under about 5 points as a tie.

| | Weight | Blaze | Postiz | Buffer | Okara | Pomelli | PulseOS before | PulseOS now |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| R1 Closed loop | 18 | 8 | 5 | 5 | 6 | 2 | 0 | 8 |
| R2 Quality and voice | 16 | 7 | 5 | 4 | 6 | 7 | 0 | 6 |
| R3 Control and trust | 12 | 6 | 7 | 6 | 7 | 3 | 0 | 9 |
| R4 Publishing | 14 | 7 | 10 | 9 | 4 | 0 | 0 | 5 |
| R5 Time to value | 12 | 8 | 5 | 7 | 7 | 9 | 0 | 5 |
| R6 Business results | 8 | 6 | 5 | 5 | 4 | 0 | 0 | 8 |
| R7 Openness | 8 | 1 | 10 | 6 | 4 | 1 | 1 | 10 |
| R8 Price | 6 | 5 | 9 | 10 | 3 | 10 | 0 | 8 |
| R9 Security, operations | 6 | 7* | 7* | 8* | 7* | 7* | 0 | 7 |
| **Total** | **100** | **65.0** | **67.0** | **63.2** | **55.2** | **40.2** | **0.8** | **71.2** |

\* Not observable from outside. Assumed competent for a live product.

PulseOS scored 0.8 because its documented setup failed at the database step, so
nothing could be used. The unit tests did pass (25 of 25).

## Where that leaves PulseOS

**71.2, ahead of Postiz (67.0) and Blaze (65.0) on this rubric.** Three things
limit what that means:

- The lead is under 5 points, so read it as a tie for first with both.
- The same reviewer built PulseOS and scored it.
- It is a score for what the software does. It says nothing about customers,
  reviews or revenue, where PulseOS has none and the others are years ahead.

If you mark down everything not yet proven against a live service (R2 to 4, R4
to 3) the total is 65.2: still second, and only just.

| | Score | Why not higher |
| --- | ---: | --- |
| R1 | 8 | Results change the next draft's instructions, tested end to end. Nobody has yet shown that the drafts get better |
| R2 | 6 | Sources, checks and learning from edits all run. No draft from a real model has been judged by a reader |
| R3 | 9 | The audit trail is recorded and exported, but has no screen |
| R4 | 5 | Nine channels with retries and clear failures, tested against stand-ins only. No images. X, Instagram and TikTok need the webhook |
| R5 | 5 | Minutes from a URL once running, but you must run a server first |
| R6 | 8 | Visits and conversions per post. No ad, revenue or CRM connections |
| R7 | 10 | API, MCP, export and self-hosting all work |
| R8 | 8 | Free, plus model costs and a server. No hosted plan |
| R9 | 7 | Sign-in, tenancy, limits and real-database tests. A health check, but no monitoring. Two high advisories remain, in `zod` 3 and a Prisma command-line dependency; both need major upgrades |

## What would add the most points

1. Live test of each channel, then one-click LinkedIn: R4 to 7, +2.8.
2. A hosted version: R5 to 8, +3.6.
3. A blind comparison of drafts against Blaze and Postiz: R2 to 8 if they hold up, +3.2.
4. Images: R4 again, and the most visible gap to Blaze.
