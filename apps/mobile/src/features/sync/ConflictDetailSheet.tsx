import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useDb } from '@/features/data/DatabaseProvider';
import { linkedExpensesPhrase } from '@/features/expenses/expense-model';
import { useRestorableExpenseSummaryFor } from '@/features/expenses/use-expenses';
import { Banner, Button, PressableScale, Sheet, Text, useTheme } from '@/ui';

import {
  fieldLabel,
  formatConflictValue,
  getRecordTitle,
  parseConflictValue,
  type ConflictGroup,
} from './conflict-labels';
import { RECORD_RESOLUTION_KEY, type Resolution } from './conflict-resolver';
import { useSync } from './SyncProvider';

const MAX_BODY_HEIGHT = 420;

export type ConflictDetailSheetProps = {
  visible: boolean;
  onDismiss: () => void;
  // Null while the sheet is closed; keeps the last group so the closing animation has content.
  group: ConflictGroup | null;
  // Called after a successful resolution so the host can go back to the list.
  onResolved: () => void;
};

type OptionProps = {
  heading: string;
  value: string;
  selected: boolean;
  fieldName: string;
  onPress: () => void;
};

function Option({ heading, value, selected, fieldName, onPress }: OptionProps) {
  const theme = useTheme();
  return (
    <PressableScale
      accessibilityRole="radio"
      accessibilityLabel={`${fieldName}: ${heading}, ${value}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.option,
        {
          minHeight: theme.minTouchTarget,
          padding: theme.space.md,
          borderRadius: theme.radius.md,
          borderColor: selected ? theme.color.accent : theme.color.border,
          borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
          backgroundColor: theme.color.surface,
        },
      ]}
    >
      <Text variant="labelMedium" tone={selected ? 'accent' : 'textMuted'}>
        {heading}
      </Text>
      <Text variant="bodyLarge">{value}</Text>
    </PressableScale>
  );
}

// The currency of the same record, from its paired `currency` conflict row (amount and currency
// are contested together), so an amount can be shown with its currency.
function textValue(value: string | null | undefined): string | null {
  const parsed = value === undefined ? null : parseConflictValue(value);
  return typeof parsed === 'string' ? parsed : null;
}

function FieldConflictBody({
  group,
  choices,
  onChoose,
}: {
  group: ConflictGroup;
  choices: Record<string, Resolution>;
  onChoose: (field: string, choice: Resolution) => void;
}) {
  const theme = useTheme();
  return (
    <ScrollView style={styles.body} nestedScrollEnabled>
      <View style={{ gap: theme.space.lg }}>
        {group.conflicts.map((conflict) => {
          const field = conflict.field_name;
          if (field === null) return null;
          const label = fieldLabel(field, group.entity);
          const sibling = group.conflicts.find((c) => c.field_name === 'currency');
          const myCurrency = textValue(sibling?.my_value);
          const theirCurrency = textValue(sibling?.their_value);
          return (
            <View
              key={conflict.id}
              accessibilityRole="radiogroup"
              accessibilityLabel={label}
              style={{ gap: theme.space.sm }}
            >
              <Text variant="titleMedium">{label}</Text>
              <Option
                heading="Benimki"
                value={formatConflictValue(conflict.my_value, conflict.field_name, myCurrency)}
                fieldName={label}
                selected={choices[field] === 'mine'}
                onPress={() => onChoose(field, 'mine')}
              />
              <Option
                heading="Karşıdaki"
                value={formatConflictValue(
                  conflict.their_value,
                  conflict.field_name,
                  theirCurrency,
                )}
                fieldName={label}
                selected={choices[field] === 'theirs'}
                onPress={() => onChoose(field, 'theirs')}
              />
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

export function ConflictDetailSheet({
  visible,
  onDismiss,
  group,
  onResolved,
}: ConflictDetailSheetProps) {
  const db = useDb();
  const theme = useTheme();
  const { resolveConflict } = useSync();
  const [title, setTitle] = useState<string>('');
  const [choices, setChoices] = useState<Record<string, Resolution>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const restoreTarget =
    group === null
      ? null
      : group.entity === 'itinerary_items'
        ? ({ kind: 'item', itemId: group.entityId } as const)
        : group.entity === 'stays'
          ? ({ kind: 'stay', stayId: group.entityId } as const)
          : null;
  const restorable = useRestorableExpenseSummaryFor(restoreTarget);
  const restorablePhrase = linkedExpensesPhrase(restorable);

  const entity = group?.entity ?? null;
  const entityId = group?.entityId ?? null;

  useEffect(() => {
    setChoices({});
    setFailed(false);
    setBusy(false);
    if (entity === null || entityId === null) return;
    let active = true;
    void getRecordTitle(db, entity, entityId)
      .then((value) => {
        if (active) setTitle(value);
      })
      .catch(() => {
        if (active) setTitle('');
      });
    return () => {
      active = false;
    };
  }, [db, entity, entityId]);

  const submit = async (resolutions: Record<string, Resolution>): Promise<void> => {
    if (group === null) return;
    setBusy(true);
    setFailed(false);
    try {
      await resolveConflict(group.entity, group.entityId, resolutions);
      onResolved();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const recordConflict = group?.conflicts.find((c) => c.conflict_type !== 'field');
  const fieldConflicts = group?.conflicts.filter((c) => c.conflict_type === 'field') ?? [];
  const allChosen = fieldConflicts.every(
    (c) => c.field_name !== null && choices[c.field_name] !== undefined,
  );

  let content: ReactNode = null;
  if (group !== null && recordConflict !== undefined) {
    const remoteDeleted = recordConflict.conflict_type === 'delete_vs_edit';
    // A transport detail cannot be restored on its own (its id is its item's); restoring the item
    // carries it. So only the delete is offered here.
    const detailOnly =
      remoteDeleted && (group.entity === 'transport' || group.entity === 'meal_details');
    content = (
      <>
        <Text variant="bodyLarge">
          {remoteDeleted
            ? 'Bu kayıt başka cihazda silindi.'
            : 'Bu kayıt başka cihazda düzenlendi, sen ise sildin.'}
        </Text>
        {remoteDeleted && !detailOnly ? (
          <Text variant="bodyMedium" tone="textMuted">
            Geri yüklersen kayıt, düzenlemelerinle birlikte yeni bir kopya olarak eklenir.
          </Text>
        ) : null}
        {remoteDeleted && !detailOnly && restorablePhrase !== null ? (
          <Text variant="bodyMedium" tone="textMuted">
            {`${restorablePhrase.charAt(0).toUpperCase()}${restorablePhrase.slice(1)} da geri yüklenir.`}
          </Text>
        ) : null}
        <View style={{ gap: theme.space.sm }}>
          {detailOnly ? null : (
            <Button
              label={remoteDeleted ? 'Düzenlemelerimle geri yükle' : 'Yine de sil'}
              variant={remoteDeleted ? 'primary' : 'secondary'}
              loading={busy}
              onPress={() => void submit({ [RECORD_RESOLUTION_KEY]: 'mine' })}
            />
          )}
          <Button
            label={remoteDeleted ? 'Silmeyi kabul et' : 'Güncel hali koru'}
            variant="secondary"
            disabled={busy}
            onPress={() => void submit({ [RECORD_RESOLUTION_KEY]: 'theirs' })}
          />
        </View>
        {remoteDeleted && !detailOnly && restorable.count > 0 ? (
          <Text variant="bodySmall" tone="textMuted">
            {`Silmeyi kabul edersen bağlı ${restorable.count} harcama da silinmiş kalır.`}
          </Text>
        ) : null}
      </>
    );
  } else if (group !== null) {
    content = (
      <>
        <FieldConflictBody
          group={group}
          choices={choices}
          onChoose={(field, choice) => setChoices((prev) => ({ ...prev, [field]: choice }))}
        />
        <Button
          label="Çöz"
          loading={busy}
          disabled={!allChosen}
          accessibilityHint={allChosen ? undefined : 'Önce her alan için bir seçim yap'}
          onPress={() => void submit(choices)}
        />
      </>
    );
  }

  return (
    <Sheet visible={visible} onDismiss={onDismiss} title={title === '' ? 'Çakışma' : title}>
      {failed ? <Banner variant="error" message="Çakışma çözülemedi. Tekrar dene." /> : null}
      {content}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: {
    maxHeight: MAX_BODY_HEIGHT,
  },
  option: {
    gap: 2,
  },
});
