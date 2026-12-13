import { useDbQuery } from '@/features/data/use-db-query';

import { getNotesForTarget } from './repository';
import type { NoteTarget } from './types';
import { targetKey } from './use-notes';

/** How many notes a target has (0 for `null`): lets delete dialogs say `Notları da silinir.` */
export function useNoteCount(target: NoteTarget | null): number {
  const query = useDbQuery(
    async (db) => (target === null ? 0 : (await getNotesForTarget(db, target)).length),
    [target === null ? 'none' : targetKey(target)],
  );
  return query.data ?? 0;
}
