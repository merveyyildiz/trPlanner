import { Fragment, useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import {
  CalendarDays,
  Map as MapIcon,
  MapPin,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import type { ConflictEntry } from '@/features/trips/trip-types';
import { Divider, ListRow, Sheet, Text } from '@/ui';

import { getRecordTitle, groupConflicts, type ConflictGroup } from './conflict-labels';

const MAX_LIST_HEIGHT = 360;

const ENTITY_ICONS: Record<string, LucideIcon> = {
  trips: MapIcon,
  destinations: MapPin,
  trip_days: CalendarDays,
};

export type ConflictListSheetProps = {
  visible: boolean;
  onDismiss: () => void;
  conflicts: ConflictEntry[];
  onSelect: (group: ConflictGroup) => void;
};

function describe(group: ConflictGroup): string {
  const first = group.conflicts[0];
  if (first !== undefined && first.conflict_type === 'delete_vs_edit') {
    return 'Başka cihazda silindi';
  }
  if (first !== undefined && first.conflict_type === 'edit_vs_delete') {
    return 'Başka cihazda düzenlendi';
  }
  return `${group.conflicts.length} alan çakışıyor`;
}

function ConflictRow({ group, onSelect }: { group: ConflictGroup; onSelect: () => void }) {
  const db = useDb();
  const [title, setTitle] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getRecordTitle(db, group.entity, group.entityId)
      .then((value) => {
        if (active) setTitle(value);
      })
      .catch(() => {
        if (active) setTitle(null);
      });
    return () => {
      active = false;
    };
  }, [db, group.entity, group.entityId]);

  return (
    <ListRow
      icon={ENTITY_ICONS[group.entity] ?? TriangleAlert}
      title={title ?? '…'}
      subtitle={describe(group)}
      onPress={onSelect}
      accessibilityHint="Çakışmayı çözmek için aç"
    />
  );
}

export function ConflictListSheet({
  visible,
  onDismiss,
  conflicts,
  onSelect,
}: ConflictListSheetProps) {
  const groups = groupConflicts(conflicts);

  return (
    <Sheet visible={visible} onDismiss={onDismiss} title="Çakışmalar">
      <Text variant="bodyMedium" tone="textMuted">
        Bu kayıtlar iki cihazda farklı değiştirilmiş. Hangisinin kalacağına sen karar ver.
      </Text>
      {groups.length === 0 ? (
        <Text variant="bodyMedium">Çözülecek çakışma kalmadı.</Text>
      ) : (
        <ScrollView style={styles.list} nestedScrollEnabled>
          {groups.map((group, index) => (
            <Fragment key={group.key}>
              {index > 0 ? <Divider /> : null}
              <ConflictRow group={group} onSelect={() => onSelect(group)} />
            </Fragment>
          ))}
        </ScrollView>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: {
    maxHeight: MAX_LIST_HEIGHT,
  },
});
