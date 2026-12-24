# Handoff

For whoever, or whatever, works on this next. The README says what the app is and how to run it.

## Where things stand

- The demo runs with `npm install` and `npm run dev`, on port 3100.
- 184 tests, the type check, the linter and the production build pass. `npm audit` was clean on 24 December 2026.
- Not tested in this copy: a real Supabase project, notifications, the AI features with a key, and any deployment.

## Rules to keep

- **Nothing personal, ever.** Every name, place, date and goal is invented. New examples, tests and screenshots must be too.
- **The demo never talks to a real service.** `src/lib/env.ts` hides outside keys from it and `src/lib/demo/flag.ts` lists them. A new service's key belongs on that list and in the blank values in `vitest.config.ts`.
- **The demo never reaches production.** Load demo code only inside `process.env.NODE_ENV === "development" && DEMO`, with the import inside the branch. To check, run `npm run build` and search `.next/server` and `.next/static` for `demo.invalid`: there should be no match.
- **The engine stays pure.** `src/lib/engine` takes values and returns values. For the time, use `src/lib/clock.ts`, never `new Date()`: the demo's day is not today.
- **The schema is in two places.** Change `supabase/migrations` and `src/lib/db/types.ts` together (a test compares them). The demo reads the migration itself.

## Good to know

- `package.json` overrides two nested packages (`postcss` in Next, `semver` in Serwist) with patched releases. Drop the overrides once those packages catch up.
- `src/lib/demo/rest.ts` refuses any query form it does not know and prints which one. If a page breaks only in the demo, look at the dev server's output first.
- The demo's history is laid out as the server starts, in `src/instrumentation.ts`. Doing it inside the first page took much longer.
- Tests that need the database start their own and take a few seconds.
- The version of the plan is `PLAN_VERSION` in `src/lib/db/today.ts`. Raise it when the plan's text changes, and today's list is laid out again.

## Decided

- The licence is MIT (`LICENSE`).
- The repository goes to `github.com/gautam-kri/1826-public`.
