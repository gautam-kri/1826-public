# 1826

A planner for a plan that lasts 1,826 days: five years, one checklist at a time. Every morning it lays out a day that can actually be finished, carries over what was missed without losing it, and keeps score.

This is the public copy of an app its author built for himself. The plan in it belongs to **Tobias Quill, an invented apprentice map-maker**. He does not exist, and neither do the studios, courses and competitions in his plan. It runs as a demo with no accounts and no keys.

![Today: the day's checklist with its score, rating and streak](docs/screenshots/today.png)

## Run the demo

You need [Node.js](https://nodejs.org) 22.12 or newer (22, 24 or 26).

```bash
npm install
npm run dev
```

Open <http://localhost:3100>. The server takes about 20 seconds to say `Ready`, and each page a few seconds the first time it is opened.

It is always 24 July 2025 there, day 200 of Tobias's plan, at your computer's current time of day in his time zone. Tick tasks, add your own, edit goals, take leave. The bars, XP and rating move as they would for real. Everything you change is forgotten when the dev server stops.

What the demo does and does not do:

- It keeps its data in memory. It has no sign-in, and the server listens on `localhost` only.
- The AI features (Butler's replies, breaking a goal down, reading a sentence into the Fun tab) say that they need a key. The demo ignores AI keys even if your computer has them set, so it cannot spend anything.
- Next.js itself downloads two fonts from Google while compiling and asks the npm registry whether it is up to date. Nothing else leaves the computer.

If you have your own Supabase values in the environment, the demo refuses to start beside them.

## What it does

| | |
|---|---|
| **Home** | Days left, today's bar and all 1,826 days as coloured squares |
| **Today** | The day's checklist, fitted around waking, sleep, meals and classes |
| **Goals** | Goals made of goals; each bar is worked out from what was ticked |
| **Fun** | Trips and first times, which count too |
| **Rank** | XP, a chess-style rating, streaks and achievements |
| **Butler** | An assistant that knows the plan and can change the day (needs an AI key) |

![Goals: each bar with where it should be by now](docs/screenshots/goals.png)

## How a day is planned

1. **What does the plan say?** Each phase has its own shape: a sprint of long blocks, a gentler reset, a term, and so on (`src/lib/engine/desk.ts`, `ramp.ts`, `league.ts`, `hunt.ts`). Added to that are routines, classes and goals put on the timeline.
2. **What is owed?** Work that matters is never lost (`carry.ts`). A one-off task comes back until it is done. A sequence never skips ahead: miss lecture 3, and lecture 3 is next. If sliding would miss the deadline, the backlog is spread over the days before it. A routine that was missed is simply missed.
3. **How much is allowed?** A daily limit on work keeps catching up from producing a day nobody could finish (`workcap.ts`).
4. **When?** Fixed things keep their times. The rest goes into the gaps between waking and sleep, by priority (`plan.ts`). What does not fit is left off, not squeezed in.
5. **How did it go?** The score is replayed from the checklist every time (`game.ts`), so it cannot drift from what was ticked. A day is green when everything is done, blue from half, red below that. Your rating rises when you beat what is expected at your level.

## How it is built

- **Next.js 15** (App Router, server actions), **React 19**, **TypeScript**, **Tailwind 4**. It installs as a web app and has an offline page.
- **Supabase** (Postgres and sign-in) when run for real, with row-level security on every table.
- **`src/lib/engine`** is the planner and the game. It is pure: no database, no clock of its own, no network. That is where most of the tests are.
- **`src/lib/db`** reads and writes, and hands the engine plain values.
- **`src/lib/butler`** and **`src/lib/ai`** are the assistant: Claude or Gemini, tools that change the plan with an undo for each change, and a monthly spending cap for Claude.
- **`src/config/owner.ts`** holds whose plan it is: name, first day, number of days, time zone, phases.

### How the demo works

The demo runs the same pages, queries and database rules as the real app. In place of a Supabase server there is [PGlite](https://pglite.dev), which is Postgres compiled to WebAssembly, running inside the dev server.

- `src/lib/demo/database.ts` starts it and runs this repository's own migration and seed.
- `src/lib/demo/rest.ts` turns the Supabase client's requests into SQL with every value as a parameter. It knows only what this app uses and refuses the rest.
- `src/lib/demo/story.ts` plays Tobias's first weeks through the app's own planning and ticking code, so the levels on screen are worked out, not typed in.

It cannot leak into a real deployment. The switch needs a development build as well as `NEXT_PUBLIC_DEMO=1`, and a production build contains none of the demo's code.

## Tests

```bash
npm test            # 184 tests
npm run typecheck
npm run lint
npm run build
```

163 of them are the original app's tests for the planner and the game, moved to the invented plan's dates. The other 21 cover the demo: that the migration runs, that one person cannot read or write another's rows, that ticking a task moves the goal and the XP and unticking takes them back, and that the demo stays off in production.

## Run it with your own data

**These steps come from the original app and have not been tested again in this copy.** In particular, the database schema here is the original's many migrations rewritten as one. It is tested on PGlite, not on a real Supabase project.

1. Create a [Supabase](https://supabase.com) project. Turn off public sign-ups, and add yourself as a user with an email and password.
2. Copy `.env.example` to `.env.local` and fill in the Supabase values. Keep `NEXT_PUBLIC_DEMO=0`.
3. Create the tables: `npx supabase link --project-ref <your project>`, then `npm run db:push`.
4. Make the plan yours: `src/config/owner.ts` first, then the phases in `src/lib/engine` and the starting goals in `src/lib/life/seed.ts`. The tests describe Tobias's plan, so they will need to change with it.
5. Run `npm run dev` and sign in.

Optional: a Gemini or Claude key for the AI features, an ElevenLabs key for Butler's voice, and VAPID keys (`npm run gen:vapid`) for notifications. Notifications also need something to call `/api/cron/tick` every 15 minutes and `/api/cron/minute` every minute, with the header `Authorization: Bearer <CRON_SECRET>`.

## Limits

- It is built for one person. The tables keep users apart, but the plan is in the code, not in the database.
- The plan is written by hand. The app schedules it and adapts it; it does not invent it.
- The original also has small Android and Windows companion apps and a Google Classroom link. They are left out, because they are tied to its author's own accounts and could not be tested here.
- The demo's database layer covers this app's queries only. It is not a general replacement for Supabase.

## Who made it

Gautam designed 1826 for his own use and decided how it should behave. The code was written with AI coding tools, mainly Claude Code, under his direction. The invented plan, the demo mode and this public copy were made the same way.

## Licence

[MIT](LICENSE).
