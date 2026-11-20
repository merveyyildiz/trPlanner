import type { SQLiteDatabase } from 'expo-sqlite';

import { formatDate } from '@/features/trips/format';

import type { MoveTarget } from './components/DayPickerSheet';
import {
  moveItemToDay,
  moveItemToIdeas,
  restoreItemPlacement,
  type DropNeighbours,
} from './operations';
import type { ItineraryItem } from './types';

export interface MoveToasts {
  show: (options: { message: string; action?: { label: string; onPress: () => void } }) => void;
}

const DST_NOTICE = ' Saat, yaz saati geçişi yüzünden ileri alındı.';

/**
 * Moves an item to a day or to Fikirler, then offers a 5 s undo.
 *
 * Undo moves the item back and re-asks for its old slot between its old neighbours. That restores
 * the position when those neighbours still sit in the same list; if they changed meanwhile, the
 * item stays where the placement rule put it (a deliberate best effort, no other row is touched).
 */
export async function moveItemWithUndo(
  db: SQLiteDatabase,
  toast: MoveToasts,
  item: ItineraryItem,
  oldNeighbours: DropNeighbours,
  target: MoveTarget,
): Promise<void> {
  let dstAdjusted = false;
  try {
    if (target.kind === 'ideas') {
      await moveItemToIdeas(db, item.id);
    } else {
      dstAdjusted = (await moveItemToDay(db, item.id, target.day.id)).dstAdjusted;
    }
  } catch {
    toast.show({ message: 'Taşınamadı. Tekrar dene.' });
    return;
  }

  const where = target.kind === 'ideas' ? 'Fikirlere' : formatDate(target.day.date, false);
  toast.show({
    message: `${item.title} taşındı · ${where}${dstAdjusted ? DST_NOTICE : ''}`,
    action: {
      label: 'Geri al',
      onPress: () => {
        void undoMove(db, toast, item, oldNeighbours);
      },
    },
  });
}

async function undoMove(
  db: SQLiteDatabase,
  toast: MoveToasts,
  original: ItineraryItem,
  oldNeighbours: DropNeighbours,
): Promise<void> {
  try {
    // One write: day, both times and both zones go back together (a Rome 19:00 must not stay a
    // Tokyo 19:00), and the slot between the old neighbours when they are still there.
    await restoreItemPlacement(
      db,
      original.id,
      {
        day_id: original.day_id,
        start_local: original.start_local,
        start_tz: original.start_tz,
        end_local: original.end_local,
        end_tz: original.end_tz,
      },
      oldNeighbours,
    );
  } catch {
    toast.show({ message: 'Geri alınamadı.' });
  }
}
