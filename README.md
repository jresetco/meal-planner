# Meal Planner

An AI-powered weekly meal planner built for real households — pulls recipes from Paprika, generates plans that respect your leftover rules, and produces grocery lists organized by store section.

> Built solo as a product exercise to show that modern PMs can ship real working software when they treat AI tools as an engineering force-multiplier.

---

## The Problem

Planning a week of meals for two adults is a surprisingly tough optimization problem:

- You want variety, but you also want to use up leftovers within a reasonable window.
- Some nights you have 20 minutes; others you have two hours.
- Every household has unspoken rules ("no fish twice in one week", "Friday is pizza") that a generic meal app can't learn.
- Grocery lists need to reflect the meals, the pantry staples you already have, and the store layout you actually shop in.

Most off-the-shelf meal planners solve one of these problems and ignore the rest. The existing meal-planning workflow in my household ran on Paprika + OneNote + a Costco spreadsheet and consumed **~2 hours every Sunday**.

---

## What This Product Does

- **AI-generated weekly plans** that honor soft rules (e.g. "prefer quick meals on weeknights", "no more than one fish meal per week") and hard constraints (dietary restrictions, leftover timing).
- **Paprika 3 integration** — syncs an existing Paprika recipe library instead of asking the user to re-enter 200 recipes.
- **Recipe-type awareness** — recipes are tagged STAPLE / REGULAR / SPECIAL so the AI doesn't put a three-hour braise on a Tuesday.
- **Smart leftovers** — automatically schedules a leftover day within 1–3 nights of the originating meal.
- **Grocery lists organized by store section** — Costco, Produce, Deli, Frozen — with each line item attributed to the meals that need it.
- **Pantry staples** — items marked as "always on hand" are excluded from grocery lists automatically.
- **Plan-level editing** — lock individual meals, swap one night, or regenerate a full day without losing the rest of the week.

## Screenshots & Walkthrough

<!--
TODO before making this repo public:
  1. Drop 3–5 PNG screenshots into ./screenshots/ (dashboard, weekly plan, grocery list, recipe detail, settings)
     and uncomment the <img> tags below.
  2. Record a 2–3 minute Loom walkthrough and replace the Loom link below with the real URL.
-->

<!--
<p align="center">
  <img src="screenshots/dashboard.png" alt="Dashboard" width="600" />
  <img src="screenshots/plan.png" alt="Weekly plan" width="600" />
  <img src="screenshots/grocery.png" alt="Grocery list" width="600" />
</p>

📹 **[Watch the 3-minute walkthrough →](https://www.loom.com/share/YOUR-LOOM-ID)**
-->

---

## Key Product Decisions

A few tradeoffs worth naming, because they'd be the first questions in an interview:

### Why integrate Paprika instead of building a recipe database?

Recipes are the highest-friction onboarding surface in any meal app. Asking a new user to type in 50+ recipes before they get any value is a ~0% completion funnel. Paprika is where ~80% of serious home cooks already keep their library. Shipping a sync client was faster than building a recipe editor that would still need a migration path.

### Why AI-generated plans instead of rules-based scheduling?

I tried a rules engine first. It produced technically-correct plans that a human would never actually cook. The AI prompt approach gave me two things a rules engine couldn't: **taste** (avoiding four chicken meals in a row without being told to) and **soft-rule respect** (natural-language preferences like "Friday is pizza night" working without special-casing). The tradeoff is non-determinism, which I handled by making individual meals lock-and-regenerate-able.

### Why single-household scope for v1?

Multi-household with real auth would have doubled the surface area (tenancy, invites, permissioning) without changing whether the *planning* loop worked. I shipped a single household scoped behind passwordless magic-link auth with a fail-closed email allowlist, so the data model is already tenancy-aware (everything is `householdId`-scoped) — multi-tenancy is an incremental step, not a rewrite.

### Why structured output from the LLM instead of free-text?

All AI responses use Vercel AI SDK's `generateObject` with a Zod schema. This turns "the model sometimes forgets to include Thursday" from a user-visible bug into a retry. It also makes the grocery-list AI categorization step reliable enough to use in production.

---

## Building with AI — A PM's Approach

This project is built with heavy use of Claude Code and Cursor. I kept both `.cursorrules` and `CLAUDE.md` in the repo intentionally — they document the conventions, file structure, and API patterns I want every AI session to respect. The interesting work wasn't "prompt the AI to generate features"; it was:

- **Deciding what to build, in what order, at what fidelity** — classic PM work, just faster.
- **Designing the data model and state boundaries** — so the AI had a solid substrate to generate against.
- **Reviewing every significant change** — catching AI mistakes (over-engineered abstractions, missing auth checks, silent error swallowing) before they landed.
- **Writing the prompts and rules that capture product taste** — the meal-planner prompt in `src/lib/ai/meal-planner.ts` is the product's beating heart, and it went through 30+ iterations.

For PMs thinking about whether AI-assisted coding is "real": the bottleneck in building a product like this isn't typing speed. It's knowing what to build and knowing when what the tool generated is wrong. That's the job I already do.

---

## Tech Stack

- **Framework**: Next.js 16 (App Router, TypeScript, React 19)
- **Database**: Neon PostgreSQL via Prisma 7 with the `@prisma/adapter-pg` driver adapter
- **AI**: Vercel AI SDK with OpenAI (GPT-5.2 primary) and Anthropic Claude (fallback)
- **Auth**: Passwordless magic-link sign-in (Resend email) gated by a fail-closed `ALLOWED_EMAILS` allowlist
- **UI**: Tailwind CSS v4 + shadcn/ui
- **Integrations**: Paprika 3 Cloud Sync (custom client — requires iOS User-Agent)
- **Security**: AES-256-GCM at rest for third-party credentials (Paprika passwords)
- **Testing/CI**: Vitest (`npm test`); GitHub Actions runs type-check, tests, build, and a Docker build
- **Deploy**: Railway (Dockerfile build) with a `prisma db push` pre-deploy command

## Running Locally

### Prerequisites

- Node.js >= 20.19 (`.nvmrc` pins 24; engines allow `^20.19 || ^22.12 || >=24`)
- A Neon (or any Postgres) database
- An OpenAI API key
- Optionally: Anthropic API key, a Resend API key (for magic-link email), a Paprika account

### Required environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Neon/Postgres connection string |
| `ENCRYPTION_KEY` | yes | 64-char hex (32 bytes); AES-256-GCM key for credentials at rest |
| `OPENAI_API_KEY` | yes | LLM access for plan + grocery generation |
| `APP_AUTH_SECRET` | yes | 64-char hex; signs magic-link tokens and session cookies |
| `ALLOWED_EMAILS` *(or `APP_AUTH_EMAIL`)* | yes | Email allowlist. Sign-in **fails closed** if neither is set |
| `RESEND_API_KEY` | yes (prod) | Sends magic-link emails via Resend |
| `ANTHROPIC_API_KEY` | optional | Anthropic Claude fallback provider |
| `AI_PROVIDER` | optional | `openai` (default) or `anthropic` |

See `.env.example` for the full list (including `APP_AUTH_FROM_EMAIL`, `APP_BASE_URL`).

### Setup

```bash
# 1. Install
npm install

# 2. Configure env
cp .env.example .env
# Fill in DATABASE_URL, OPENAI_API_KEY, ENCRYPTION_KEY, APP_AUTH_SECRET, and an allowlist

# Generate an encryption key (and, separately, an auth secret):
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
# or: openssl rand -hex 32

# 3. Push schema
npx prisma db push

# 4. Run
npm run dev
```

App runs at `http://localhost:3000`.

### Tests

```bash
npm test          # Vitest, run once
npm run test:watch
```

### Authentication

Sign-in is passwordless: a magic link and an 8-digit code are emailed (via Resend),
and either one is exchanged for a session cookie signed by `APP_AUTH_SECRET`. The
code is for an app added to an iPhone Home Screen, which doesn't share Safari's
cookies. Access is gated by a **fail-closed** allowlist — if neither
`ALLOWED_EMAILS` (comma-separated) nor `APP_AUTH_EMAIL` (single email, which wins
when both are set) is configured, no one can sign in. There is no demo /
single-user bypass mode. Everyone shares one household and has a user record of
their own, made at the first sign-in.

The rules, in `src/lib/sign-in/`:

- Using the link or the code turns off both. Opening the link isn't using it: that takes a press of "Sign in", so a mail scanner can't use it up. The link expires after 30 minutes, the code after 10.
- One IP can have 5 emails an hour sent to an address, and has 10 code tries an hour and 20 a day for it. The totals for an address over all IPs are 20 emails an hour and 60 tries a day, so one IP can't lock the owner out. Without a known visitor IP only the totals apply. One IP has 20 requests and 20 tries an hour over all addresses.
- A code is void after 25 wrong tries; the link keeps working. The chance of guessing a code for one address in a whole year is under 0.5% (worked out in `limits.ts`).
- The allowlist is checked at every request: an address taken off it is signed out.
- Answers are the same whether or not an address is allowed. Problems with sending are only in the server log.
- Codes are stored as keyed hashes, and all counting is in the database, so several server processes can run.

## Repo Layout

```
src/
├── app/
│   ├── (app)/          # Authenticated UI routes
│   └── api/            # REST endpoints (all householdId-scoped)
├── components/
│   ├── ui/             # shadcn/ui primitives
│   ├── plans/          # Meal-plan UI components
│   ├── grocery/        # Grocery list components
│   └── settings/       # Settings components
├── lib/
│   ├── ai/             # AI providers, prompts, meal-planner, grocery-generator
│   ├── allowlist.ts    # Fail-closed email allowlist
│   ├── auth.ts         # Sessions
│   ├── sign-in/        # Emailed link and code, rate limits
│   ├── users.ts        # The household and its people
│   ├── crypto.ts       # AES-256-GCM for credential encryption at rest
│   └── paprika/        # Paprika Cloud Sync client
└── types/

prisma/schema.prisma    # Database schema (Household, MealPlan, Recipe, etc.)
docs/                   # Product specs, architecture notes, security guide
```

## Documentation

- [Product requirements & specs](docs/product/)
- [Secrets management guide](docs/SECRETS.md)

## License

[MIT](LICENSE)
