# Foohow POS — client demo

A "try it yourself" copy of the Foohow POS for prospective clients. It is the
same app as `zynique86/foohow-pos` (same screens, same buttons, same rules),
with one difference: **it never connects to Supabase**. Every visitor gets a
private sample shop that lives in their own browser.

## What a visitor gets

- A sign-in page with one-tap **Owner** (everything, including Admin) and
  **Staff** (shop screens only) buttons. Any email + password also works.
- A sample shop, "Golden Dumpling House", with a 35-item menu (modifiers,
  hot/cold drinks, portion sizes, drinks grouped in one card, sold-by-piece,
  "no kitchen ticket" items), five weeks of sales history, today's open shift,
  two tables eating and a take away waiting, a pending restock request,
  expenses and a full order log.
- Everything works: ordering, kitchen / bar / front-kitchen screens, cashier
  (cash with 5 sen rounding, DuitNow, card, split bill, discounts, remove
  item, change table / combine bills, full or partial refunds, pay outs, close shift), test
  printers, restock, and every Admin page and report.
- Open the Kitchen screen in a second tab and it updates live as orders are
  sent from the Order tab.

## What is safe

- No Supabase URL or key is used or needed. No real shop data can be read or
  changed.
- Nothing is printed. Print jobs are marked printed by a simulator, and
  "Test printers" shows "demo printer (simulated)".
- No real payments: the cashier only records sample payments.
- Data is per browser and per visitor. It starts fresh every day, and the
  **DEMO · Reset** button (bottom left) restores the sample shop at any time.

## How it works

`lib/demo/` holds a small stand-in for the Supabase client:

| File | What it does |
| --- | --- |
| `config.ts` | Demo switch (on by default in this repo) and the demo sign-ins |
| `client.ts` | Answers `from().select()...`, `rpc()`, auth, realtime and storage calls |
| `db.ts` | In-browser tables saved to `localStorage`, plus the database triggers (order numbers, shift close, menu log, ...) |
| `rpc.ts` | JavaScript copies of the database functions in `migrations/*.sql` (`send_order`, `record_payment`, `refund_order`, ...) |
| `seed.ts` | The sample shop |

`lib/supabase.ts`, `lib/supabase-server.ts` and `middleware.ts` pick the demo
client when demo mode is on. The rest of the app is unchanged.

## Deploy

Import this repository as a **new** Vercel project (do not reuse the shop's
project). No environment variables are needed. Build command and output are
the Next.js defaults.

Run locally: `npm ci && npm run dev`, then open http://localhost:3000.

## Update the demo when foohow-pos gets new features

This repository shares its history with `foohow-pos`, so updating is a merge:

```sh
git remote add upstream https://github.com/zynique86/foohow-pos.git  # once
git fetch upstream
git merge upstream/main
```

If the new version adds or changes a database function (a new `rpc('...')`
call or a changed `migrations/*.sql` function), add or update its copy in
`lib/demo/rpc.ts`. An unknown function shows "… is not available in the
demo." instead of failing silently. New tables or columns usually need no
change; add sample rows in `lib/demo/seed.ts` if a new screen should start
with data.
