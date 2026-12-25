# PulseOS

Marketing for solo founders that you can check. Give it your website. It finds
something worth saying, writes the post, shows where every claim comes from,
publishes it once you approve, and counts the customers it brings. What worked
shapes the next draft.

![A draft with its sources](docs/images/draft.png)

## Run it

You need Docker and an API key from Anthropic or OpenAI.

```bash
cp .env.example .env       # add one model key and an ENCRYPTION_KEY
docker compose up -d
```

Open http://localhost:4000. The first account you create owns the server. Set
`PUBLIC_URL` to a public address when you want visits and conversions counted.

## What it does

| Step | What happens |
| --- | --- |
| Learn the brand | Reads up to six pages of your site, and any files you add. Fills in what you sell and how you write. |
| Find ideas | Uses your material, customer comments you paste, and Hacker News search. Each idea links to the comments behind it. |
| Write | One draft per channel, in your voice, from your facts. |
| Check | Blocks numbers that are not in your material, phrases on your never-say list, unfilled placeholders, near repeats and posts that are too long. This is plain code, not a model marking its own work. |
| Approve | You publish, schedule, edit or reject. Edits and reasons are given to later drafts. |
| Publish | LinkedIn, Bluesky, Mastodon, Telegram, Discord, Slack, DEV, WordPress, or a webhook for anything else. |
| Measure | Visits and conversions per post, without cookies. Likes, replies and shares where the channel reports them. |
| Learn | Compares each hook, format, topic and length with your usual result. New drafts are told what worked. One in four tries something else. |

### Never posted twice

Each post is claimed by one worker. If a channel certainly did not receive it,
it is tried again. If the answer was unclear, PulseOS stops and asks you to look.

### Use it from Claude, Cursor or code

Create a key under Settings and paste the MCP configuration it gives you. Keys
can write drafts. They cannot publish unless you allow it, and they can never
override the checks. The same key works with the REST API under `/api/v1`.

### Count sign-ups and sales

```html
<script src="https://your-pulseos-address/pulse.js"></script>
<script>pulse("signup", 19)</script> <!-- when it happens; the value is optional -->
```

## Limits today

- **No live channel or model has been tested yet.** Every channel is written
  against its published API and tested with stand-in servers.
- LinkedIn needs an access token that you create and renew, and posts to a
  personal profile. One-click connection needs a LinkedIn app in your name.
- X, Instagram and TikTok only work through the webhook.
- Text only. No images or video, no reply inbox, no billing.
- One owner per brand. No teams or password reset by email.
- Checks catch wrong numbers and missing quotes. They cannot tell whether a
  sentence without a number is true, so read before you approve.

## Develop

Node 22, pnpm 9 and Docker.

```bash
pnpm install
cp .env.example .env
pnpm infra:up              # Postgres and Redis
pnpm db:generate && pnpm --filter @pulseos/database build
pnpm db:migrate
pnpm --filter @pulseos/api start:dev      # :4000
pnpm --filter @pulseos/web dev            # :5173, forwards /api to :4000
```

```bash
pnpm -r typecheck
pnpm -r test               # unit tests, no services needed
TEST_DATABASE_URL=postgresql://pulseos:pulseos@localhost:5432/pulseos_test \
REDIS_URL=redis://localhost:6379 pnpm test:int
```

The integration tests delete every user in their database, so they refuse to
run unless its name contains "test". Create it and run `pnpm db:migrate`
against it first.

```
apps/api        NestJS. One build, run as api, worker or both (PROCESS_ROLE)
  auth/         accounts, sessions, API keys
  brands/       what we know about a company, and searching it
  content/      ideas, drafts, the quality checks, the publisher
  channels/     one definition per channel
  links/        tracked links and conversions
  learning/     what works for this brand
  mcp/          tools for AI assistants
apps/web        React
packages/database   Prisma schema and migrations
docs/strategy   the rubric, market research, plan and scorecard behind all this
```

To add a channel, add one entry to `apps/api/src/channels/channels.ts`. The
settings form, limits, scheduling and retries come from that entry.

## Author

Built by Philip Magok — Trent University, B.Sc. Computer Science and
Business Administration, GPA 3.3, graduating May 2027.
