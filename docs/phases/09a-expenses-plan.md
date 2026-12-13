# Phase 9a — Expenses: plan

> **Status: APPROVED, revision 2 (user, 2026-12-13).** Decisions 1, 2, 4 as below; decisions 3 and
> 5 defaults accepted; decision 6 = **B** (restore re-creates linked expenses). Recorded in
> [ADR 0023](../decisions/0023-expenses.md) (Accepted). Revision 2 added two fixes to the scope
> (sync savepoint, money-input parser). Scope source of truth:
> [09-expenses-documents.md](09-expenses-documents.md) "In scope (9a — expenses)" plus the
> additions recorded here. Phase 9b (documents) is **not** planned here.

## What you'll have at the end

- Each trip has a **Harcamalar** area where you add, edit and delete expenses (amount + currency,
  category, date, optional title / note, optional link to a flight, activity, meal or stay). It
  works fully offline and syncs like everything else.
- Totals are shown **per currency**, **per day** and **per category**. Amounts in different
  currencies are never added together and never converted.
- Optional **budget per category**, each in its own currency (e.g. Yeme & içme 300 €, Konaklama
  12.000 ₺). Each budget shows spent / remaining / over using only spending in that currency;
  spending in that category in other currencies is shown next to it as "bütçeye dahil değil".
- From an item, transport or stay sheet, "Harcama ekle" opens the form already linked and prefilled
  with the planned cost. Deleting that item also deletes its linked expenses, and the delete dialog
  says so with the count and amounts.
- Amounts can be typed with thousands separators (`12.500` JPY, `1.250,50` €) on every money field
  in the app. A sync push that hits a database rule no longer blocks the whole sync queue.

## Decisions

### Decided by the user (2026-12-13, via the lead)

1. **Multi-currency: option A.** Per-currency totals only. No home currency, no conversion, no
   home-amount fields, no rate helper, no "≈" total. Currencies are never merged.
2. **Budgets per category** (not one trip budget). There are no budget columns on `trips`; they were
   never built, so nothing has to be dropped. Data model: see "Budget model" below.
3. **Linked item/stay deleted → its expenses are deleted too.** This works like notes and reminders:
   the server tombstones them in the same transaction, the device hides them through the
   live-parent join, and nothing extra is queued. The delete dialog warns with the count and the
   per-currency sum.
4. **Both risk fixes are in 9a scope:** (a) a savepoint per sync mutation, so a Postgres CHECK
   violation (23514) becomes `rejected SYNC_MUTATION_INVALID` and no longer causes a 500;
   (b) a money-input parser that accepts thousands separators.

### Budget model (follows decision 2)

**Shape:** a synced table `expense_budgets`: `trip_id`, `category`, `currency`, `amount_minor`.
The key is **(trip, category, currency)**. A category may have budgets in several currencies, e.g.
food 300 EUR on the Rome leg and 2.000 TRY at home. Without conversion that is the only honest way
to budget a mixed-currency category. Each budget is compared only with expenses of the same trip,
category and currency.

**The offline-duplicate problem (ADR 0021 Part 6):** two offline devices can each create "food,
EUR" for the same trip.

| Option                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Verdict                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. `UNIQUE (trip_id, category, currency) WHERE deleted_at IS NULL` on the server                                                                                                                                                                                                                                                                                                                                                                                               | Rejected. The second device's create fails, and a valid offline edit is lost (with the savepoint fix it is a rejection, without it a 500).                                                                                                                                                                                                          |
| B. Deterministic id derived from (trip, category, currency)                                                                                                                                                                                                                                                                                                                                                                                                                    | Rejected. Today a create on an existing id is treated as an idempotent replay (`sync/runner.ts`: `if (existing) return applied(existing)`). The second device's amount would be acknowledged and then **silently overwritten** by the pull. Making it a conflict would change sync semantics (**requires approval**), more than this feature needs. |
| **C. No server uniqueness; the device resolves duplicates visibly (recommended, applied as the default).** The server accepts both rows. The device picks the **effective budget** per (trip, category, currency) as the live row with the smallest id (UUIDv7, so the earliest created). The budget editor lists both with a "Bu kategori için iki bütçe var, birini sil" hint. The progress bar uses the effective one and shows a small warning until the user deletes one. | Same reasoning as the 5-per-target rule: the server never rejects valid offline input, and nothing is hidden from the user. This is rare in practice (two devices, same category and currency, both offline).                                                                                                                                       |

Category and currency of a budget are **immutable**. Changing them is a delete plus a create; the
editor does it in one local transaction. Only `amount_minor` is updatable, so conflicts are a single
field. The device's `createBudget` refuses a second live budget for the same (trip, category,
currency), and the editor offers "edit" instead.

### Decided at approval (2026-12-13): 3 and 5 as recommended, 6 = B

**3. Expense date, links, categories.** Recommendation unchanged:

- `spent_on` is a nullable calendar date. Daily totals group by the date string, so there is no
  timezone math.
- An optional `item_id` **or** `stay_id` (exclusive arc). There is no `day_id`, so a trip-date
  change or a removed day needs no cascade.
- Item/stay `cost_minor` stays a **planned** cost and is not counted in expense totals.
  "Harcama ekle" creates a linked expense prefilled from it.
- Seven fixed categories: `accommodation`, `transport`, `food`, `activities`, `shopping`, `fees`,
  `other`. The form suggests one from the link; the user can change it.

Alternatives (the option tables in revision 1): `paid_local` + tz or an instant instead of a date; a
`day_id` FK; no links. All add cascades or timezone handling with no 9a use.

**5. Can the link be changed after creation?** Recommendation: **yes**. `item_id` + `stay_id` are
sent together in the update patch. The server runs the same target check as on create. If the target
is already deleted, the update is applied with the link dropped. `trip_id` is immutable. The
alternative (immutable like notes, change = delete + create) is surprising for a money record in an
edit form.

**6 (new). "Restore with my edits" after a remote item/stay delete.** Today, restoring a remotely
deleted item brings back its meal detail but **not its notes**. The server already cascaded them, and
they still name the old item id (STATUS Deferred, 7b leftover d). With decision 3, expenses behave
the same way, so a restored flight would come back **without its expenses**.

| Option                                                                                                                                                                                                                                           | Pros / cons                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| A. Accept, same as notes (document it; the conflict sheet text warns "bağlı harcamalar geri gelmez")                                                                                                                                             | No extra work. A money record can be lost in a rare two-device case.                                            |
| **B. Restore re-creates the linked expenses too (recommended).** The device still has the rows locally, hidden by the join. The restore path re-queues them as creates under the restored item's new id, as it already does for the meal detail. | Closes the gap for money. Small, contained change in the restore path. Notes stay as they are (still Deferred). |

### Defaults (no decision needed unless the user objects)

- **Expense amount required and positive:** `amount_minor` is an integer `> 0` and `≤ 10^13` (Zod +
  DB CHECK); currency is required. Refunds, negative and zero amounts are out of scope. _Why the
  cap:_ sums use JS numbers, and 10^13 per row keeps thousands of rows below
  `Number.MAX_SAFE_INTEGER`. `sumMinor` still guards with `BigInt`.
- **Budget amount:** same range and currency rule as expenses.
- **Everything else on an expense is optional:** `title` (1-200; when null the category label is
  shown), `note` (plain text 1-2000, no linkify), `spent_on`, link.
- **Currency codes:** `^[A-Z]{3}$` as today. Minor-unit digits come from `currencyFractionDigits`,
  extended with the 4-digit units CLF and UYW (ISO 4217: 0 digits JPY/KRW/ISK/CLP…, 3 digits
  BHD/IQD/JOD/KWD/LYD/OMR/TND, 4 digits CLF/UYW; source: https://en.wikipedia.org/wiki/ISO_4217).
  Unknown codes default to 2 digits (existing behaviour).
- **Totals are integer sums, so there is no rounding anywhere after input.** The input rule is below.
- **Paired fields** (validated as a unit, also in conflict merges, `paired-fields.ts`):
  expenses `[amount_minor, currency]` and `[item_id, stay_id]`. Budgets have no pair, because only
  the amount is mutable.
- **An expense created or updated with a link to an already-deleted item/stay** is stored **live
  with the link dropped**, like notes (ADR 0017 amendment): it is a typed money record, so it is not
  stored as a tombstone the way reminders are. A link to another user's or another trip's target →
  `rejected NOT_FOUND`.
- **Device, parent never reached the server:** its queued expense writes are dropped and the rows
  tombstoned locally (copy of `dropQueuedNoteWrites`). This matches decision 3.
- **Trip delete** tombstones expenses and budgets (server cascade + `softDeleteTrip`); "keep trip"
  restores both. **Day removal** does nothing.
- **Order:** expenses are listed by `spent_on` desc (nulls last), then `created_at` desc. Budgets are
  listed in category enum order, then currency. There is no `sort_key`.
- **`spent_on` default in the form:** today in the trip's `primary_timezone` (`todayIn`) when that
  date is inside the trip; otherwise empty. Daily grouping has "Yolculuk öncesi", "Yolculuk sonrası"
  and "Tarihsiz" groups.
- **No overall trip budget.** The budgets screen may show a derived "toplam bütçe" **per currency**
  (the sum of category budgets in that currency). It is presentation only, never stored and never
  merged across currencies.
- **Categories without a budget** show spent amounts only. Expenses whose currency has no budget in
  their category are listed as "bütçeye dahil değil · 1.500 ₺".
- **No REST endpoints and no server limits.** Writes go through `POST /v1/sync/push` and reads
  through pull. Summaries are pure shared functions run on the device.
- **Conflict labels** (final copy by product-ux): Tutar, Para birimi, Kategori, Tarih, Başlık, Not,
  Bağlantı; budgets: Bütçe tutarı.
- **Savepoint fix scope:** only SQLSTATE `23514` (check_violation) is mapped, as decided. Other
  integrity errors (23502 not-null, 23503 FK, 23505 unique) still raise, because they mean a server
  bug, not bad input. The reviewer revisits that if one turns out to be reachable.

### Money-input rule (fix 4b, default rule; tell the lead if the user wants it different)

The shared `parseMoneyInput(text, currency)` replaces the body of `toMinorUnits`; the signature and
callers stay the same. `d` = `currencyFractionDigits(currency)`. Spaces (incl. NBSP / narrow NBSP)
are removed first. Only digits, `.` and `,` are allowed; everything else (sign, letters, leading or
trailing separator, empty group) → invalid.

| Input shape                                               | Rule                                                              | Examples                                                                                        |
| --------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| No separator                                              | whole units                                                       | `12500` JPY → 12500                                                                             |
| Both `.` and `,`                                          | the **last** separator is the decimal mark, the other is grouping | `1.250,50` EUR → 125050; `1,250.50` USD → 125050                                                |
| One kind, used **more than once**                         | grouping only, no decimals                                        | `1.250.000` IDR → 125000000 (2-digit currency: 1 250 000,00)                                    |
| One separator, **exactly 3 digits after it**, and `d ≠ 3` | grouping                                                          | `12.500` JPY → 12500; `1.250` EUR → 125000; `12,500` USD → 1250000                              |
| One separator, otherwise                                  | decimal mark                                                      | `12,5` EUR → 1250; `12.50` EUR → 1250; `1.250` KWD → 1250 fils (`d = 3`: 3 digits are decimals) |

- **Grouping must be well formed:** the first group has 1-3 digits and every later group exactly 3
  (`12.50.0`, `1.2345` as grouping → invalid).
- **No silent rounding at input.** More decimals than `d` → invalid, with a message naming the
  currency ("JPY kuruşsuz girilir", copy by product-ux). This replaces today's half-up rounding,
  which turned `12.500` JPY into 13.
- **Round trip:** `fromMinorUnits` output (plain `.` decimal, no grouping) always parses back to the
  same value for every currency (tested for d = 0, 2, 3, 4).
- **Known edge:** `1.250` in a 3-digit currency means 1,250 KWD (decimal). To mean 1250 KWD, type
  `1250` or `1.250,000`. The form hint shows an example in the selected currency's format.
- This changes item, transport and stay cost entry too (same shared function). Existing stored data
  is untouched.

## Steps

0. **architect** — DONE 2026-12-13: write ADR 0023 (budget model, cascades, money
   input rule) and update the travel-domain skill "Expense" section and `docs/STATUS.md`.
1. **product-ux** — `docs/design/screens/expenses.md` (see "UX needs"). Runs in parallel with
   steps 2-4.
2. **backend-engineer — sync savepoint fix** (first, independent of expenses):
   `apps/api/src/modules/sync/service.ts` `processOne` runs `applyMutation` inside a nested
   transaction (`tx.transaction(...)`, which Drizzle runs as a SAVEPOINT). In
   `apps/api/src/modules/sync/apply.ts`, `applyMutation` maps a Postgres error with
   `code === '23514'` to `{ status: 'rejected', code: SYNC_MUTATION_INVALID, message: 'violates a
data rule' }`. Do not echo the constraint text; log the constraint name at warn level. Because the
   savepoint rolled back, no partial row is written and the allocated `server_seq` is rolled back
   too. The rejection is then stored in `processed_mutations` in the outer transaction (replay-safe),
   and later mutations in the batch still apply. Test in `sync/routes.test.ts`: add a test-only CHECK
   in the test (e.g. `ALTER TABLE trips ADD CONSTRAINT trips_test_only_check CHECK (name <>
'violates-check')`, dropped in `afterAll`), push a batch [valid trip, violating trip, valid trip]
   → 200 with `applied, rejected SYNC_MUTATION_INVALID, applied`, no violating row, replay returns
   the same results, `user_sync_state.last_seq` has no gap from the rejected one. Remove the 7b
   leftover (a) item from STATUS Deferred when done.
3. **backend-engineer — shared** (`packages/shared`):
   - `src/domain/money.ts`: move `currencyFractionDigits` (+ CLF/UYW), `toMinorUnits` (new rule
     above; the number overload unchanged) and `fromMinorUnits`, re-exported from
     `domain/itinerary.ts` and the index so no import breaks. Add `sumMinor`.
   - `src/contracts/expenses.ts`: `EXPENSE_CATEGORIES`, `MONEY_AMOUNT_MAX = 10 ** 13`,
     `EXPENSE_TITLE_MAX`, `EXPENSE_NOTE_MAX`, `expenseLinkIssue`, `ExpenseCreatePatch`,
     `ExpenseUpdatePatch`, `ExpenseWire`, `ExpenseBudgetCreatePatch`, `ExpenseBudgetUpdatePatch`,
     `ExpenseBudgetWire`; export from `contracts/index.ts`.
   - `src/contracts/sync.ts`: registry entries `expenses` (parents `trips`, `itinerary_items`,
     `stays`) and `expense_budgets` (parent `trips`), after `reminders`.
   - `src/expenses/` (pure, exported from the root): `totalsByCurrency`, `dailyTotals(expenses,
tripDays)` (in-range days plus before / after / undated groups, per currency),
     `categoryBreakdown` (category × currency), `effectiveBudgets(budgets)` (duplicate collapse:
     smallest id wins, duplicates reported), `budgetProgress(effectiveBudgets, expenses)` → per
     budget `{ spentMinor, remainingMinor, over }` plus per category the other-currency spend.
4. **backend-engineer — API** (`apps/api`):
   - `src/db/schema.ts`: `expenses`, `expense_budgets`; `drizzle-kit generate` →
     `drizzle/0007_expenses.sql`. **Read it: it must only create the two tables.**
   - `src/modules/expenses/{repository,apply}.ts`: two appliers via `makeApplier`. A shared
     `resolveLink` helper is used by create and update (other user or other trip → `NOT_FOUND`;
     deleted target → link dropped). Cascades `tombstoneExpensesOfItem`, `tombstoneExpensesOfStay`,
     `tombstoneExpensesOfTrip`, `tombstoneBudgetsOfTrip`. Plus `routes.test.ts`.
   - Wire the cascades: `itinerary/apply.ts` remove, `stays/apply.ts` remove, `trips/apply.ts`
     remove. Day removal: nothing. `sync/apply.ts`: `ENTITY_APPLIERS.expenses`,
     `ENTITY_APPLIERS.expense_budgets`.
5. **mobile-engineer — data layer, SQLite V8** (`features/data/schema.ts` `SCHEMA_V8`,
   `SCHEMA_VERSION = 8`; additive: two `CREATE TABLE`s):
   - `features/expenses/{types,repository,operations,cascade,use-expenses,pending}.ts`:
     `createExpense` / `updateExpense` / `deleteExpense`; `VISIBLE` = expense, trip and linked
     target live (an expense with a link is hidden when the target is dead);
     `useExpenses(tripId)`, `useExpensesForTarget(target)`, `useExpenseSummary(tripId)` (one
     query → shared functions); `dropQueuedExpenseWrites` (never-synced parent).
   - `features/expenses/budgets.ts`: `createBudget` (refuses a live duplicate key),
     `updateBudgetAmount`, `deleteBudget`, `replaceBudget` (category/currency change = delete +
     create in one transaction), `useBudgets(tripId)`.
   - Wire both entities into `trip-repository.ts` (`ENTITY_TABLE`, `upsertWireRow`,
     `getMaxServerSeq`, `softDeleteTrip` + keep-trip restore), `conflict-resolver.ts`,
     `conflict-labels.ts` (+ `formatConflictValue` for money and categories), `paired-fields.ts`,
     `ensureDatabaseOwner` (owner switch clears both), and the item/stay delete operations
     (`dropQueuedExpenseWrites` for never-synced parents; queue nothing otherwise).
   - If decision 6 = B: the restore path re-creates the hidden linked expenses under the restored
     id.
6. **mobile-engineer — UI** (per the step 1 spec): expenses screen (per-currency totals, list
   grouped by day, category breakdown), budgets section (per-category progress, other-currency spend,
   duplicate warning), `ExpenseFormModal` (on `FormModalShell`; reuses `CostFields` / `parseCost`;
   category, date, link picker, title, note), budget editor (category + currency + amount, edit /
   delete), "Harcama ekle" + linked-expenses line in `ItemDetailSheet`, `TransportDetailSheet` and
   `StayDetailSheet`, and the new delete-dialog wording for items, stays and trips. Money hint and
   error copy for the new parser in `CostFields`. Every screen handles loading / empty / error /
   offline states.
7. **qa-engineer** — fill the test gaps, `pnpm check`, web journey 6 (Playwright MCP, ADR 0019).
8. **reviewer** — full phase diff. Focus: integer money (no `parseFloat`), currencies never merged,
   every CHECK mirrored in Zod, the savepoint path, cross-user, cascade vs conflict
   (live-parent join, no queued child deletes), the duplicate-budget rule.

## Data model / contract changes

### PostgreSQL migration `0007_expenses` (additive: two new tables)

`expenses`

| Column         | Type / rule                                                                        |
| -------------- | ---------------------------------------------------------------------------------- |
| `id`           | `uuid` PK (client UUIDv7)                                                          |
| `user_id`      | `uuid NOT NULL` → `users` ON DELETE CASCADE                                        |
| `trip_id`      | `uuid NOT NULL` → `trips`                                                          |
| `item_id`      | `uuid NULL` → `itinerary_items`                                                    |
| `stay_id`      | `uuid NULL` → `stays`                                                              |
| `category`     | `text NOT NULL`, `expenses_category_check`                                         |
| `amount_minor` | `bigint NOT NULL`, `expenses_amount_check` (`> 0 AND <= 10000000000000`)           |
| `currency`     | `char(3) NOT NULL`, `expenses_currency_check` (`~ '^[A-Z]{3}$'`)                   |
| `spent_on`     | `date NULL`                                                                        |
| `title`        | `text NULL` (`char_length` 1-200)                                                  |
| `note`         | `text NULL` (`char_length` 1-2000)                                                 |
| sync columns   | `version`, `server_seq`, `created_at`, `updated_at`, `deleted_at` (as `reminders`) |

Check `expenses_single_link_check` `num_nonnulls(item_id, stay_id) <= 1`. Indexes: `user_id`,
`trip_id`, `item_id`, `stay_id`, `(user_id, server_seq)`, partial `trip_id WHERE deleted_at IS
NULL`.

`expense_budgets`

| Column         | Type / rule                                                            |
| -------------- | ---------------------------------------------------------------------- |
| `id`           | `uuid` PK (client UUIDv7)                                              |
| `user_id`      | `uuid NOT NULL` → `users` ON DELETE CASCADE                            |
| `trip_id`      | `uuid NOT NULL` → `trips`                                              |
| `category`     | `text NOT NULL`, `expense_budgets_category_check` (same enum)          |
| `currency`     | `char(3) NOT NULL`, `expense_budgets_currency_check`                   |
| `amount_minor` | `bigint NOT NULL`, `expense_budgets_amount_check` (`> 0 AND <= 10^13`) |
| sync columns   | as above                                                               |

Indexes: `user_id`, `trip_id`, `(user_id, server_seq)`, partial `trip_id WHERE deleted_at IS
NULL`. **No UNIQUE** (Budget model, option C).

`trips`: **no change** (revision 1's `home_currency` / `budget_minor` are removed from the plan).

### SQLite V8 (additive)

Both tables without `user_id` (`INTEGER` money, `TEXT` codes/dates), the same CHECKs in SQLite
syntax (`(item_id IS NOT NULL) + (stay_id IS NOT NULL) <= 1`), and indexes `server_seq`, `trip_id`
(+ `item_id`, `stay_id` on expenses). Upgrade test from V7 with pending outbox rows.

### Contracts (`packages/shared`)

```ts
EXPENSE_CATEGORIES = ['accommodation','transport','food','activities','shopping','fees','other']
ExpenseCreatePatch (strict): trip_id; item_id|null=null; stay_id|null=null; category;
  amount_minor int 1..1e13; currency ISO; spent_on IsoDate|null=null;
  title 1..200|null=null; note 1..2000|null=null           superRefine: expenseLinkIssue
ExpenseUpdatePatch (strict, all optional): category; amount_minor+currency (together);
  item_id+stay_id (together, ≤ 1 set); spent_on; title; note
ExpenseBudgetCreatePatch (strict): trip_id; category; currency ISO; amount_minor int 1..1e13
ExpenseBudgetUpdatePatch (strict): amount_minor          // category + currency immutable
ExpenseWire / ExpenseBudgetWire: all columns minus user_id
```

Sync registry: `expenses: { parents: ['trips', 'itinerary_items', 'stays'] }`,
`expense_budgets: { parents: ['trips'] }`. No protocol change and no new endpoint. Every
`Record<SyncEntity, …>` fails to compile until it is wired (intended).

Sync service behaviour change (fix 4a): a CHECK violation inside a push is now a per-mutation
`rejected SYNC_MUTATION_INVALID` instead of a 500 for the batch. The protocol shape is unchanged.

## Tests

- **Shared (unit):**
  - Parser: every row of the money-input table, for d = 0 (JPY), 2 (EUR), 3 (KWD), 4 (CLF); the
    ambiguity rows (`1.250` EUR vs KWD); invalid grouping, too many decimals → invalid (no
    rounding), sign/letters/empty/leading or trailing separator → invalid, NBSP removal, round trip
    of `fromMinorUnits`, above `MAX_SAFE_INTEGER` → invalid.
  - Totals: `sumMinor` guard; `totalsByCurrency` never merges codes; `dailyTotals` (in-range,
    before, after, undated; a date-line day list changes nothing); `categoryBreakdown`.
  - Budgets: `effectiveBudgets` (duplicates: smallest id wins and is reported); `budgetProgress`
    (under, exact, over, other-currency spend kept apart, category with no budget).
  - Contract tests mirroring every DB CHECK. Run once with a non-UTC `TZ`.
- **API (integration, real Postgres):**
  - Savepoint batch test (step 2).
  - Expenses: create / update / delete; validation (two links, amount 0 / negative / over the cap,
    bad currency, title/note length); link to another user's / another trip's item →
    `rejected NOT_FOUND`; link to a tombstoned item → live with the link dropped (create and
    update); **item delete → linked expenses tombstoned** with their own version + `server_seq`;
    stay delete the same; trip delete → expenses + budgets tombstoned; day removal → untouched.
  - Budgets: two creates with the same (trip, category, currency) **both applied**; amount update;
    category/currency in an update patch → rejected.
  - Idempotent replay; version conflict; pull returns tombstones; cross-user pull returns nothing of
    the other user.
- **Mobile logic (jest):** V7 → V8 migration with pending outbox rows; operations write the row +
  outbox in one transaction (coalescing); item/stay delete queues no expense write and hides the
  linked expenses; a never-synced parent drops its queued expense writes; trip delete + keep-trip
  restores expenses and budgets; restore-with-my-edits (per decision 6); owner switch clears both
  tables; `createBudget` refuses a local duplicate; `replaceBudget` is one transaction; a synced
  duplicate shows both + warning; money-pair conflict merge; conflict labels / values.
- **Mobile components (RNTL):** expense form (grouped input per currency, too-many-decimals message,
  required currency, category default from the link, date default), item/transport/stay cost forms
  still accept old inputs, expenses screen states (loading / empty / error / list, per-currency
  totals), budget progress (over, other-currency line, duplicate warning), budget editor, sheet
  "Harcama ekle" prefill + linked line, delete dialogs showing the linked-expense count and sum.
- **E2E journey 6 (web, Playwright MCP):** login → trip → add a food budget of 300 EUR → add a
  `1.250,50` EUR expense linked to a meal and a `12.500` JPY expense → per-currency totals and the
  budget bar correct, JPY shown as outside the budget → go offline → add an expense → sync shows
  "waiting" → back online → synced, server row confirmed → delete the meal → the dialog names 1
  linked expense → the expense is gone and the totals have changed.

## UX needs (product-ux must spec; not specified here)

1. Where expenses live in navigation (4th trip tab "Harcamalar" vs a section of Genel Bakış). The
   expenses screen: per-currency totals header (several currencies side by side, never one number),
   list grouped by day with "Yolculuk öncesi / sonrası / Tarihsiz", category breakdown, empty state.
2. **Budget editor per category:** add a budget (category + currency + amount), edit the amount,
   change category/currency (replace), delete, the duplicate-key hint ("iki bütçe var, birini sil"),
   and the optional per-currency "toplam bütçe" line.
3. **Per-category progress:** spent / remaining / over in the budget's currency, the same category's
   spending in other currencies shown as "bütçeye dahil değil", categories without a budget (spent
   only), and over-budget state not by colour alone.
4. Expense form: amount + currency (reuse `CostFields`), category picker (7 categories, icons,
   Turkish labels), date, optional title / note, link picker (items, transport, stays of the trip),
   validation copy, edit and delete (+ confirm).
5. **Money input hint and errors** for the new parser on every money field: an example in the
   selected currency's format, the "too many decimals for JPY" message, and the KWD `1.250` edge.
6. Item / transport / stay detail sheets: "Harcama ekle" action and a linked-expenses line (count +
   per-currency sum); tap → expense.
7. **Delete dialogs** (decision 3): item/stay — "Bağlı N harcama (90 €, 1.500 ₺) da silinir"; trip —
   expenses and budgets are deleted too; the conflict sheet line for restore (per decision 6).
8. Conflict field labels and value formatting for expenses and budgets.
9. Accessibility: money read out with the currency name, progress bars with text values, 44pt
   targets, dynamic type in the totals header.

Technical constraints to flag: everything is local and works offline; there are no exchange rates
anywhere; totals in different currencies are never combined.

## Out of scope (explicitly)

- Phase 9b documents (all of it).
- Receipts or OCR, or any AI parsing (prohibited).
- Currency conversion of any kind (home currency, rates, FX API); an overall trip budget; per-day
  budgets.
- Cost splitting / "who paid"; payment method; refunds or negative amounts; custom categories.
- Planned-vs-actual comparison with item/stay `cost_minor`.
- Export; charts beyond a simple category breakdown.
- Expenses on places (Phase 6 not built); REST read endpoints.
- Mapping integrity errors other than 23514 in the sync savepoint fix.
- Fixing the deferred `formatCost` "TL when currency null" item.
- Restoring a restored item's notes (7b leftover d stays Deferred even if decision 6 = B).

## Risks

| Risk                                                                                                                                                                                                                            | Mitigation                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Deleting a planned item silently removes a money record** (decision 3)                                                                                                                                                        | The delete dialog names the count and per-currency sum of linked expenses ("Bağlı 2 harcama (90 €) da silinir"), so it is never silent. The user can unlink an expense first (decision 5) to keep it. Tested in RNTL and journey 6. |
| Remote item delete + local "restore with my edits" brings the item back without its expenses                                                                                                                                    | Decision 6 (recommended B: the restore re-creates them); if A, warn in the conflict sheet and document it.                                                                                                                          |
| Server trip delete ignores newer children (pre-existing, Deferred): an offline device deleting a trip also tombstones expenses/budgets another device added                                                                     | Unchanged by 9a and documented; money records make it more costly. Recommend fixing before release.                                                                                                                                 |
| Duplicate budgets from two offline devices                                                                                                                                                                                      | Server accepts both; device shows both + warning, the effective one is deterministic (smallest id); tested.                                                                                                                         |
| The parser change alters cost entry in existing forms (items, transport, stays): inputs that were rounded before are now rejected, and a 3-digit group after one separator is now grouping (`12,345` EUR was 12,35, now 12 345) | It is the decided behaviour; form hint per currency; existing stored data untouched; component tests on the existing cost forms; called out in the phase report.                                                                    |
| The savepoint wrapper hides a real server bug as a rejection                                                                                                                                                                    | Only 23514 is mapped; it is logged at warn level with the constraint name; every CHECK stays mirrored in Zod with tests, so a rejection there means a missed mirror and goes to Known issues.                                       |
| A DB CHECK still reachable without Zod (new tables)                                                                                                                                                                             | Contract tests per CHECK. After fix 4a the worst case is a single rejected mutation, not a wedged outbox.                                                                                                                           |
| Migration numbering with the postponed Phase 6                                                                                                                                                                                  | 9a takes PG `0007` / SQLite V8; Phase 6 takes the next numbers when it resumes.                                                                                                                                                     |
| Summary performance on long trips                                                                                                                                                                                               | One query with only the needed columns, O(n) pure aggregation; timings noted in the report.                                                                                                                                         |

## New dependencies

None. Money math uses the shared helpers plus `BigInt` (Hermes supports it). No currency, number
parsing or charting library.

## Learning focus

1. **Money as integers.** Minor units per ISO 4217, an explicit input grammar, no rounding after
   input, no cross-currency arithmetic.
2. **Uniqueness in an offline-first system.** Why `expense_budgets` has no UNIQUE and why a
   deterministic id would silently drop a value under the current replay rule.
3. **Savepoints.** A nested transaction lets one bad statement fail without aborting the outer
   transaction that records the result.

Approve this plan? (approve / change …)
