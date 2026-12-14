import { RECORD_RESOLUTION_KEY, resolveConflict } from '@/features/sync/conflict-resolver';
import { fieldLabel, formatConflictValue, getRecordTitle } from '@/features/sync/conflict-labels';
import { deleteItem } from '@/features/itinerary/operations';
import { deleteStay } from '@/features/stays/operations';
import { getOutboxEntries } from '@/features/trips/outbox-repository';
import { ensureDatabaseOwner } from '@/features/trips/sync-meta-repository';
import { deleteTrip } from '@/features/trips/trip-operations';
import { applyPullChanges } from '@/features/trips/trip-repository';
import { createWorld, markAllSynced, type World } from '@/test-utils/reminder-fixtures';

import { createBudget, deleteBudget, replaceBudget, updateBudgetAmount } from '../budgets';
import { createExpense, deleteExpense, updateExpense, ValidationError } from '../operations';
import {
  getBudgetsForTrip,
  getExpenseSummaryInput,
  getExpensesForTarget,
  getExpensesForTrip,
  getLinkedExpenseSummary,
  getRestorableExpenseSummary,
  getTripExpenseCounts,
} from '../repository';

jest.mock('expo-crypto', () => ({
  randomUUID: (): string => require('node:crypto').randomUUID(),
}));

let w: World;
beforeEach(async () => {
  w = await createWorld();
});

const outbox = async () =>
  (await getOutboxEntries(w.db)).map((e) => ({
    entity: e.entity,
    op: e.op,
    patch: JSON.parse(e.patch) as Record<string, unknown>,
    snapshot: JSON.parse(e.base_snapshot) as Record<string, unknown>,
  }));

const food = (over: Record<string, unknown> = {}) => ({
  tripId: w.tripId,
  category: 'food' as const,
  amountMinor: 4500,
  currency: 'EUR',
  ...over,
});

describe('expense operations', () => {
  it('create writes the row and an outbox create in one go; update coalesces into it', async () => {
    const id = await createExpense(w.db, food({ spentOn: '2026-05-02', title: '  Pizza ' }));
    await updateExpense(w.db, id, { amount: { minor: 5000, currency: 'EUR' } });
    const entries = await outbox();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ entity: 'expenses', op: 'create' });
    expect(entries[0]?.patch).toMatchObject({ amount_minor: 5000, title: 'Pizza', note: null });
    const [row] = await getExpensesForTrip(w.db, w.tripId);
    expect(row).toMatchObject({ amount_minor: 5000, currency: 'EUR', version: 0 });
  });

  it('update sends paired fields together and the base snapshot', async () => {
    const id = await createExpense(w.db, food());
    await markAllSynced(w.db);
    await updateExpense(w.db, id, { amount: { minor: 4500, currency: 'TRY' } });
    expect(await outbox()).toEqual([
      {
        entity: 'expenses',
        op: 'update',
        patch: { amount_minor: 4500, currency: 'TRY' },
        snapshot: { amount_minor: 4500, currency: 'EUR' },
      },
    ]);
    await updateExpense(w.db, id, { link: { kind: 'item', itemId: w.itemId } });
    const last = (await outbox())[0];
    expect(last?.patch).toMatchObject({ item_id: w.itemId, stay_id: null });
  });

  it('rejects invalid input and foreign links locally', async () => {
    await expect(createExpense(w.db, food({ amountMinor: 0 }))).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(createExpense(w.db, food({ currency: 'eur' }))).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      createExpense(w.db, food({ link: { kind: 'item', itemId: 'nope' } })),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await outbox()).toEqual([]);
  });

  it('delete queues a delete for a synced expense and cancels an unsent create', async () => {
    const unsent = await createExpense(w.db, food());
    await deleteExpense(w.db, unsent);
    expect(await outbox()).toEqual([]);
    const synced = await createExpense(w.db, food());
    await markAllSynced(w.db);
    await deleteExpense(w.db, synced);
    expect((await outbox())[0]).toMatchObject({ entity: 'expenses', op: 'delete' });
    expect(await getExpensesForTrip(w.db, w.tripId)).toEqual([]);
  });

  it('orders by spent_on desc, undated last, then newest first', async () => {
    const a = await createExpense(w.db, food({ spentOn: '2026-05-01' }));
    const b = await createExpense(w.db, food({ spentOn: '2026-05-03' }));
    const c = await createExpense(w.db, food());
    expect((await getExpensesForTrip(w.db, w.tripId)).map((e) => e.id)).toEqual([b, a, c]);
  });
});

describe('item / stay delete and visibility', () => {
  it('hides linked expenses without queueing an expense write', async () => {
    const id = await createExpense(w.db, food({ link: { kind: 'item', itemId: w.itemId } }));
    await markAllSynced(w.db);
    expect(await getLinkedExpenseSummary(w.db, { kind: 'item', itemId: w.itemId })).toEqual({
      count: 1,
      totals: [{ currency: 'EUR', minor: 4500 }],
    });
    await deleteItem(w.db, w.itemId);
    expect((await outbox()).map((e) => e.entity)).toEqual(['itinerary_items']);
    expect(await getExpensesForTrip(w.db, w.tripId)).toEqual([]);
    const raw = await w.db.getFirstAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM expenses WHERE id = ?',
      id,
    );
    expect(raw?.deleted_at).toBeNull();
  });

  it('keep expenses: unlink updates are queued before the delete, in one transaction', async () => {
    await createExpense(w.db, food({ link: { kind: 'stay', stayId: w.stayId } }));
    await markAllSynced(w.db);
    await deleteStay(w.db, w.stayId, { keepExpenses: true });
    const entries = await outbox();
    expect(entries.map((e) => `${e.entity}:${e.op}`)).toEqual(['expenses:update', 'stays:delete']);
    const stayName = (await w.db.getFirstAsync<{ name: string }>('SELECT name FROM stays'))?.name;
    // The untitled expense takes the stay's name so it stays readable once the link is gone.
    expect(entries[0]?.patch).toEqual({ item_id: null, stay_id: null, title: stayName });
    const [kept] = await getExpensesForTrip(w.db, w.tripId);
    expect(kept).toMatchObject({ item_id: null, stay_id: null, title: stayName });
  });

  it('keep expenses: an expense that has its own title keeps it', async () => {
    await createExpense(
      w.db,
      food({ title: 'Akşam yemeği', link: { kind: 'stay', stayId: w.stayId } }),
    );
    await markAllSynced(w.db);
    await deleteStay(w.db, w.stayId, { keepExpenses: true });
    const entries = await outbox();
    expect(entries[0]?.patch).toEqual({ item_id: null, stay_id: null });
    const [kept] = await getExpensesForTrip(w.db, w.tripId);
    expect(kept?.title).toBe('Akşam yemeği');
  });

  it('never-synced parent: its queued expense writes are dropped and rows tombstoned', async () => {
    const itemId = (await w.db.getFirstAsync<{ id: string }>('SELECT id FROM itinerary_items'))?.id;
    expect(itemId).toBe(w.itemId);
    await w.db.runAsync('UPDATE itinerary_items SET version = 0');
    const id = await createExpense(w.db, food({ link: { kind: 'item', itemId: w.itemId } }));
    await deleteItem(w.db, w.itemId);
    expect((await outbox()).some((e) => e.entity === 'expenses')).toBe(false);
    const raw = await w.db.getFirstAsync<{ deleted_at: string | null }>(
      'SELECT deleted_at FROM expenses WHERE id = ?',
      id,
    );
    expect(raw?.deleted_at).not.toBeNull();
  });

  it('never-synced parent with keep expenses: the expense survives unlinked', async () => {
    await w.db.runAsync('UPDATE itinerary_items SET version = 0');
    await createExpense(w.db, food({ link: { kind: 'item', itemId: w.itemId } }));
    await deleteItem(w.db, w.itemId, { keepExpenses: true });
    const entries = await outbox();
    const create = entries.find((e) => e.entity === 'expenses');
    expect(create).toMatchObject({ op: 'create', patch: { item_id: null, stay_id: null } });
    expect(await getExpensesForTrip(w.db, w.tripId)).toHaveLength(1);
  });
});

describe('trip delete', () => {
  it('hides expenses and budgets, and counts them for the dialog', async () => {
    await createExpense(w.db, food());
    await createBudget(w.db, { tripId: w.tripId, category: 'food', currency: 'EUR' }, 30000);
    await markAllSynced(w.db);
    expect(await getTripExpenseCounts(w.db, w.tripId)).toEqual({ expenses: 1, budgets: 1 });
    await deleteTrip(w.db, w.tripId);
    expect(await getExpensesForTrip(w.db, w.tripId)).toEqual([]);
    expect(await getBudgetsForTrip(w.db, w.tripId)).toEqual([]);
  });
});

describe('budgets', () => {
  const key = () => ({ tripId: w.tripId, category: 'food' as const, currency: 'EUR' });

  it('refuses a local duplicate key; another currency is fine', async () => {
    await createBudget(w.db, key(), 30000);
    await expect(createBudget(w.db, key(), 1000)).rejects.toBeInstanceOf(ValidationError);
    await createBudget(w.db, { ...key(), currency: 'TRY' }, 1_200_000);
    expect(await getBudgetsForTrip(w.db, w.tripId)).toHaveLength(2);
  });

  it('amount update is the only update; category/currency change is delete + create', async () => {
    const id = await createBudget(w.db, key(), 30000);
    await markAllSynced(w.db);
    await updateBudgetAmount(w.db, id, 40000);
    expect(await outbox()).toEqual([
      {
        entity: 'expense_budgets',
        op: 'update',
        patch: { amount_minor: 40000 },
        snapshot: { amount_minor: 30000 },
      },
    ]);
    await markAllSynced(w.db);
    const newId = await replaceBudget(w.db, id, {
      category: 'transport',
      currency: 'EUR',
      amountMinor: 500,
    });
    expect(newId).not.toBe(id);
    expect((await outbox()).map((e) => `${e.entity}:${e.op}`)).toEqual([
      'expense_budgets:delete',
      'expense_budgets:create',
    ]);
    const live = await getBudgetsForTrip(w.db, w.tripId);
    expect(live.map((b) => b.id)).toEqual([newId]);
  });

  it('replace into an occupied key is refused and writes nothing', async () => {
    const id = await createBudget(w.db, key(), 30000);
    await createBudget(w.db, { ...key(), category: 'transport' }, 500);
    await markAllSynced(w.db);
    await expect(
      replaceBudget(w.db, id, { category: 'transport', currency: 'EUR', amountMinor: 1 }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(await outbox()).toEqual([]);
    expect(await getBudgetsForTrip(w.db, w.tripId)).toHaveLength(2);
  });

  it('delete queues a delete', async () => {
    const id = await createBudget(w.db, key(), 30000);
    await markAllSynced(w.db);
    await deleteBudget(w.db, id);
    expect((await outbox())[0]).toMatchObject({ entity: 'expense_budgets', op: 'delete' });
  });
});

describe('sync pull', () => {
  const wire = (table: 'expenses' | 'expense_budgets', over: Record<string, unknown>) => ({
    entity: table,
    row: {
      id: 'srv-1',
      trip_id: w.tripId,
      category: 'food',
      amount_minor: 100,
      currency: 'EUR',
      version: 1,
      server_seq: 90,
      created_at: '2026-05-01T00:00:00.000Z',
      updated_at: '2026-05-01T00:00:00.000Z',
      deleted_at: null,
      ...(table === 'expenses'
        ? { item_id: null, stay_id: null, spent_on: null, title: null, note: null }
        : {}),
      ...over,
    },
  });

  it('upserts rows, shows a synced duplicate budget twice, and skips unsent local edits', async () => {
    await applyPullChanges(w.db, [
      wire('expense_budgets', { id: 'b-1' }),
      wire('expense_budgets', { id: 'b-2' }),
      wire('expenses', { id: 'e-1' }),
    ]);
    expect(await getBudgetsForTrip(w.db, w.tripId)).toHaveLength(2);
    const id = await createExpense(w.db, food());
    await applyPullChanges(w.db, [wire('expenses', { id, amount_minor: 999 })]);
    expect((await getExpensesForTrip(w.db, w.tripId)).find((e) => e.id === id)?.amount_minor).toBe(
      4500,
    );
  });

  it('summary input carries live day dates', async () => {
    const input = await getExpenseSummaryInput(w.db, w.tripId);
    expect(input.dates).toEqual(['2026-05-01', '2026-05-02', '2026-05-03']);
  });
});

describe('conflicts', () => {
  const addConflict = (
    entity: string,
    entityId: string,
    type: string,
    field: string | null,
    mine: string | null,
    theirs: string | null,
  ) =>
    w.db.runAsync(
      `INSERT INTO conflicts (id, entity, entity_id, conflict_type, field_name, my_value, their_value, base_value, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '2026-05-01T00:00:00.000Z')`,
      `c-${entityId}-${field ?? type}`,
      entity,
      entityId,
      type,
      field,
      mine,
      theirs,
    );

  it('keeping mine for the amount keeps the whole money pair', async () => {
    const id = await createExpense(w.db, food());
    await markAllSynced(w.db);
    await w.db.runAsync("UPDATE expenses SET amount_minor = 999, currency = 'TRY'");
    await addConflict('expenses', id, 'field', 'amount_minor', '4500', '999');
    await addConflict('expenses', id, 'field', 'currency', '"EUR"', '"TRY"');
    await resolveConflict(w.db, 'expenses', id, { amount_minor: 'mine' });
    const [entry] = await outbox();
    expect(entry?.patch).toEqual({ amount_minor: 4500, currency: 'EUR' });
  });

  it('restore with my edits re-creates hidden linked expenses under the new item id', async () => {
    const id = await createExpense(
      w.db,
      food({ link: { kind: 'item', itemId: w.itemId }, title: 'Bilet' }),
    );
    await markAllSynced(w.db);
    // Remote delete + cascade pulled: item and its expense tombstoned with the same stamp.
    const stamp = '2026-05-01T01:00:00.000Z';
    await w.db.runAsync('UPDATE itinerary_items SET deleted_at = ?', stamp);
    await w.db.runAsync('UPDATE expenses SET deleted_at = ?', stamp);
    expect(await getRestorableExpenseSummary(w.db, { kind: 'item', itemId: w.itemId })).toEqual({
      count: 1,
      totals: [{ currency: 'EUR', minor: 4500 }],
    });
    await addConflict(
      'itinerary_items',
      w.itemId,
      'delete_vs_edit',
      null,
      '{"title":"Yeni"}',
      null,
    );
    await resolveConflict(w.db, 'itinerary_items', w.itemId, { [RECORD_RESOLUTION_KEY]: 'mine' });

    const entries = await getOutboxEntries(w.db);
    expect(entries.map((e) => `${e.entity}:${e.op}`)).toEqual([
      'itinerary_items:create',
      'expenses:create',
    ]);
    const newItem = entries[0]?.entity_id ?? '';
    const [copy] = await getExpensesForTarget(w.db, { kind: 'item', itemId: newItem });
    expect(copy).toMatchObject({ title: 'Bilet', amount_minor: 4500, version: 0 });
    expect(copy?.id).not.toBe(id);
  });

  it('delete vs edit on an expense: keep mine re-creates it unlinked when the link is gone', async () => {
    const id = await createExpense(w.db, food({ link: { kind: 'item', itemId: w.itemId } }));
    await markAllSynced(w.db);
    await w.db.runAsync("UPDATE expenses SET deleted_at = '2026-05-01T01:00:00.000Z'");
    await w.db.runAsync("UPDATE itinerary_items SET deleted_at = '2026-05-01T01:00:00.000Z'");
    await addConflict('expenses', id, 'delete_vs_edit', null, '{}', null);
    await resolveConflict(w.db, 'expenses', id, { [RECORD_RESOLUTION_KEY]: 'mine' });
    const [entry] = await outbox();
    expect(entry).toMatchObject({ entity: 'expenses', op: 'create' });
    expect(entry?.patch).toMatchObject({ item_id: null, stay_id: null });
  });

  it('labels and formats values', async () => {
    expect(fieldLabel('amount_minor')).toBe('Tutar');
    expect(fieldLabel('amount_minor', 'expense_budgets')).toBe('Bütçe tutarı');
    expect(fieldLabel('item_id', 'expenses')).toBe('Bağlantı');
    expect(formatConflictValue('4500', 'amount_minor', 'EUR')).toContain('45');
    expect(formatConflictValue('"food"', 'category')).toBe('Yeme & içme');
    expect(formatConflictValue(null, 'item_id')).toBe('Bağlantı yok');
    const id = await createExpense(w.db, food());
    expect(await getRecordTitle(w.db, 'expenses', id)).toBe('Yeme & içme');
  });
});

describe('owner switch', () => {
  it('clears expenses and budgets when a different user signs in', async () => {
    await ensureDatabaseOwner(w.db, 'user-a');
    await createExpense(w.db, food());
    await createBudget(w.db, { tripId: w.tripId, category: 'food', currency: 'EUR' }, 100);
    await ensureDatabaseOwner(w.db, 'user-b');
    expect(await w.db.getAllAsync('SELECT id FROM expenses')).toEqual([]);
    expect(await w.db.getAllAsync('SELECT id FROM expense_budgets')).toEqual([]);
  });
});
