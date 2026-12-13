# ADR 0023 — Expenses: schema, category budgets, cascades, money input and the sync savepoint

- **Status:** Accepted
- **Date:** 2026-12-13 (proposed and accepted)
- **Phase:** 9a — Expenses

## Context

Phase 9 spec, "In scope (9a — expenses)", asks for expenses per trip (amount + currency, category,
date, optional link to an item or stay), totals per currency / day / category and an optional budget.
The full plan with option tables is [09a-expenses-plan.md](../phases/09a-expenses-plan.md)
(revision 2). Existing decisions that shape it:

- ADR 0002 / `database-conventions`: money is integer minor units + ISO 4217 code, never floats.
- ADR 0017 (amended 2026-12-13): exclusive arc of nullable FK columns; a child created on an
  already-deleted target is kept live with the link dropped.
- ADR 0018: transport legs are `itinerary_items` rows; stays are their own table.
- ADR 0021 Part 6: a rule two offline devices can each satisfy locally but jointly violate cannot be
  a server constraint.
- 7a/7b/8 pattern: the server cascades child tombstones; the device hides children through a
  live-parent join and queues no separate child deletes.
- STATUS 7b leftover (a): a Postgres CHECK violation inside a push returns 500 for the whole batch
  and wedges the outbox.
- The current `toMinorUnits` rounds half-up and does not understand thousands separators
  (`12.500` JPY becomes 13).

## Part 1 — Multiple currencies

### Option A — Per-currency totals only (chosen)

- Every total, daily group, category breakdown and budget is computed per currency code. Amounts in
  different currencies are never added, never converted, and no "≈" total exists.
- Pros: no rates to enter or keep fresh, no rounding, nothing to be wrong offline. Cons: a
  mixed-currency trip has no single grand total.

### Option B — Home currency with user-entered rates (rejected)

- `trips.home_currency`, a per-expense `home_amount_minor` or a per-trip rate table, and an
  approximate grand total. Rejected for 9a: extra columns, rate entry UX, stale-rate questions and
  rounding rules for a value the user did not ask for. A live FX API was never an option without
  its own ADR.

## Part 2 — Budgets

### Option A — Per-category budgets in a synced table `expense_budgets` (chosen)

- One row per (trip, category, currency) with `amount_minor`. A category may carry budgets in
  several currencies. Each budget is compared only with expenses of the same trip, category and
  currency; the same category's spending in other currencies is shown beside it as "not counted".
- `category` and `currency` are **immutable**; changing them is delete + create in one local
  transaction (`replaceBudget`). Only `amount_minor` is updatable, so a conflict is one field.

### Option B — One trip budget (`trips.budget_minor` + `budget_currency`) (rejected)

- Rejected by the user in favour of per-category budgets. These columns were never built, so
  nothing is dropped. A derived per-currency "total budget" line (sum of category budgets in that
  currency) is presentation only, never stored.

### Duplicate budgets from two offline devices

| Option                                                    | Verdict                                                                                                                                                                                                                                |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. `UNIQUE (trip_id, category, currency)` (partial, live) | Rejected: the second device's valid offline create would fail.                                                                                                                                                                         |
| B. Deterministic id from (trip, category, currency)       | Rejected: a create on an existing id is an idempotent replay today, so the second amount would be acknowledged and then silently overwritten by pull. Changing that is a sync-semantics change (requires approval).                    |
| **C. No server uniqueness; the device resolves visibly**  | **Chosen.** The server accepts both rows. The effective budget per key is the live row with the smallest id (UUIDv7, earliest). The editor lists both with a "two budgets, delete one" hint; `createBudget` refuses a local duplicate. |

Why this matters: same rule as ADR 0021 Part 6. In an offline-first system the server must not
reject valid offline input; duplicates are made visible and deterministic instead.

## Part 3 — Expense shape, date and links (defaults accepted)

- `spent_on` is a nullable calendar `date`. Daily totals group by the date string: no timezone math.
  Groups outside the trip range are "before trip" / "after trip"; null is "undated". The form
  defaults to `todayIn(trip.primary_timezone)` when that date is inside the trip, else empty.
- Optional link: `item_id` **or** `stay_id` (exclusive arc, CHECK `num_nonnulls(...) <= 1`). No
  `day_id`, so trip-date changes and day removal need no cascade.
- Item/stay `cost_minor` stays a **planned** cost and is not counted in expense totals. "Add expense"
  on an item/transport/stay creates a linked expense prefilled from it.
- Seven fixed categories: `accommodation`, `transport`, `food`, `activities`, `shopping`, `fees`,
  `other`. The form suggests one from the link; the user can change it.
- `amount_minor` integer `> 0` and `<= 10^13`, `currency` required (`^[A-Z]{3}$`). `title` 1-200,
  `note` 1-2000 plain text, both optional. No refunds, negative or zero amounts.
- Rejected alternatives: `paid_local` + tz or an instant (timezone handling with no 9a use); a
  `day_id` FK (adds a cascade); no links (loses the "add expense from a booking" flow).

## Part 4 — Changing the link after creation (default accepted)

- **Mutable.** `item_id` + `stay_id` are sent together in the update patch (paired field). The
  server runs the same target check as on create: another user's or another trip's target →
  `rejected NOT_FOUND`; an already-deleted target → applied with the link dropped. `trip_id` is
  immutable.
- Rejected: immutable link like notes (change = delete + create); surprising for a money record
  edited in a form.

## Part 5 — Linked item/stay deleted

### Option A — Cascade: the expenses are deleted too (chosen)

- Server: item delete → `tombstoneExpensesOfItem`, stay delete → `tombstoneExpensesOfStay`, trip
  delete → `tombstoneExpensesOfTrip` + `tombstoneBudgetsOfTrip`, each in the same transaction with
  its own version bump and `server_seq`. Day removal: nothing.
- Device: a linked expense is hidden when its target is dead (live-parent join); nothing extra is
  queued. If the parent never reached the server, its queued expense writes are dropped and the rows
  tombstoned locally (copy of `dropQueuedNoteWrites`). Trip delete hides expenses and budgets; "keep
  trip" restores both.
- The delete dialog names the count and per-currency sum of linked expenses, so the loss is never
  silent; the user can unlink an expense first (Part 4) to keep it.

### Option B — Unlink and keep the expense (rejected)

- Keeps money records but needs a server-side re-target with version bumps on every linked expense
  and differs from notes/reminders. Rejected by the user.

An expense **created or updated** with a link to an already-deleted target is stored live with the
link dropped (like notes after the ADR 0017 amendment), not as a tombstone (unlike reminders),
because it is a user-typed money record.

## Part 6 — "Restore with my edits" after a remote item/stay delete

### Option A — Accept the gap, as for notes (rejected)

- The restored item would come back without its expenses (the server already cascaded them).

### Option B — Restore re-creates the hidden linked expenses (chosen)

- The device still holds the rows (hidden by the join). The restore path re-queues them as creates
  under the restored item's/stay's new id, the same way it already carries the meal detail. Notes are
  unchanged (7b leftover (d) stays Deferred).

## Part 7 — Money input rule (fix included in 9a)

The shared `parseMoneyInput(text, currency)` becomes the body of `toMinorUnits` (signature and
callers unchanged). `d` = `currencyFractionDigits(currency)` (extended with 4-digit CLF/UYW; unknown
codes default to 2). Spaces including NBSP and narrow NBSP are removed first; only digits, `.` and
`,` are allowed.

- No separator: whole units.
- Both `.` and `,`: the last one is the decimal mark, the other is grouping.
- One kind used more than once: grouping only.
- One separator with exactly 3 digits after it and `d != 3`: grouping (`12.500` JPY → 12500,
  `1.250` EUR → 1250.00).
- One separator otherwise: decimal mark (`12,5` EUR, `1.250` KWD → 1.250 KWD).
- Grouping must be well formed (first group 1-3 digits, later groups exactly 3).
- More decimals than `d` → invalid with a currency-specific message. **No rounding at input**
  (replaces the half-up rounding). `fromMinorUnits` output always parses back to the same value.

This changes cost entry on items, transport and stays too; stored data is untouched. Totals are
integer sums (`sumMinor` guards with `BigInt`), so nothing rounds after input.

## Part 8 — Sync savepoint (fix included in 9a)

- `processOne` runs `applyMutation` inside a nested transaction (Drizzle SAVEPOINT). A Postgres
  error with SQLSTATE `23514` (check_violation) maps to `rejected SYNC_MUTATION_INVALID` with a
  generic message; the constraint name is logged at warn level, never echoed. The savepoint rollback
  also rolls back the allocated `server_seq`. The rejection is recorded in `processed_mutations`
  (replay-safe) and later mutations in the batch still apply.
- Only 23514 is mapped. 23502/23503/23505 still raise: they indicate a server bug, not bad input.
- Protocol shape unchanged.

Why this matters: a nested transaction lets one bad statement fail without aborting the outer
transaction that records the per-mutation result, so one bad row no longer wedges the outbox.

## Part 9 — Tables and contracts

- PostgreSQL migration `0007_expenses` (additive, two tables only): `expenses` (`trip_id`,
  `item_id`, `stay_id`, `category`, `amount_minor bigint`, `currency char(3)`, `spent_on date`,
  `title`, `note` + sync columns; checks `expenses_category_check`, `expenses_amount_check`,
  `expenses_currency_check`, `expenses_single_link_check`, title/note length) and `expense_budgets`
  (`trip_id`, `category`, `currency`, `amount_minor` + sync columns; same category/currency/amount
  checks; **no UNIQUE**). Indexes per the plan. `trips`: no change.
- SQLite V8 (`SCHEMA_VERSION = 8`, additive): both tables without `user_id`, same CHECKs; owner
  switch clears both.
- Shared contracts `contracts/expenses.ts`: `EXPENSE_CATEGORIES`, `MONEY_AMOUNT_MAX = 10 ** 13`,
  `ExpenseCreatePatch`, `ExpenseUpdatePatch` (paired `amount_minor`+`currency`, paired
  `item_id`+`stay_id`), `ExpenseWire`, `ExpenseBudgetCreatePatch`, `ExpenseBudgetUpdatePatch`
  (`amount_minor` only), `ExpenseBudgetWire`. Every DB CHECK mirrored in Zod.
- Sync registry: `expenses: { parents: ['trips', 'itinerary_items', 'stays'] }`,
  `expense_budgets: { parents: ['trips'] }`, after `reminders`. No new endpoint, no REST reads, no
  server-side limits. Summaries are pure shared functions (`totalsByCurrency`, `dailyTotals`,
  `categoryBreakdown`, `effectiveBudgets`, `budgetProgress`) run on the device.

## Decision

Accepted by the user on 2026-12-13 (relayed by the lead):

> "multi-currency option A (per-currency totals only); per-category budgets (table
> expense_budgets); linked item/stay delete cascades to expenses; Decision 6 = B
> (restore-with-my-edits re-creates hidden linked expenses under the restored item); decisions 3
> and 5 defaults accepted; savepoint fix and parser fix included."

- Currencies: Part 1 option A. No home currency, no rates, no conversion.
- Budgets: Part 2 option A (`expense_budgets`, key trip + category + currency, category/currency
  immutable); duplicates handled by option C (no server UNIQUE, smallest id effective, visible
  warning).
- Expense shape and links: Part 3 defaults; link mutable (Part 4).
- Linked delete: Part 5 option A (cascade, dialog shows count and sums).
- Restore with my edits: Part 6 option B.
- Money input: Part 7 rule. Sync savepoint: Part 8 (23514 only).

## Consequences

- Two new sync entities (API appliers, cascades in itinerary/stays/trips appliers, device mapping,
  conflict labels and paired fields). Migration 0007 (server) and SQLite V8 (device), both additive.
  Phase 6, when resumed, takes the next migration numbers.
- Behaviour change in existing cost forms: inputs that used to be rounded are now rejected, and a
  3-digit group after one separator is grouping (`12,345` EUR was 12.35, now 12 345). Called out in
  the phase report.
- Sync service: a CHECK violation is now a per-mutation rejection instead of a batch 500. STATUS 7b
  leftover (a) is closed when step 2 lands.
- `travel-domain` skill "Expense" section updated in the same change.
- Pre-existing risk unchanged and now more costly: a server trip delete ignores newer children
  (STATUS Deferred); recommended fix before release.
- Deferred: currency conversion of any kind, overall trip budget, per-day budgets, cost splitting,
  refunds, custom categories, planned-vs-actual comparison, export, receipts.
