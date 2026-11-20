import { memo } from 'react';
import { Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { ArrowUpDown, Clock, MapPin } from 'lucide-react-native';

import { PressableScale, Text, kindColorKey, kindIcon, useTheme, withOpacity } from '@/ui';

import { formatMoney, formatDuration, speakDuration, KIND_LABEL } from '../item-format';
import { rowAccessibilityLabel, type RowView, type TimelineMode } from '../timeline-model';
import type { ItineraryItem } from '../types';

export type RowAction = 'moveUp' | 'moveDown' | 'moveToDay' | 'moveToIdeas' | 'edit' | 'delete';

const ACTION_LABEL: Record<RowAction, string> = {
  moveUp: 'Yukarı taşı',
  moveDown: 'Aşağı taşı',
  moveToDay: 'Başka güne taşı',
  moveToIdeas: 'Fikirlere taşı',
  edit: 'Düzenle',
  delete: 'Sil',
};

const ROW_ACTIONS = Object.keys(ACTION_LABEL) as RowAction[];

function isRowAction(name: string): name is RowAction {
  return (ROW_ACTIONS as string[]).includes(name);
}

export type TimelineRowProps = {
  item: ItineraryItem;
  view: RowView;
  mode: TimelineMode;
  isFirst: boolean;
  isLast: boolean;
  onPress: (item: ItineraryItem) => void;
  /** Provided by the list: starts the drag. Absent in static contexts (gallery, tests). */
  onLongPress?: () => void;
  onAction?: (action: RowAction, item: ItineraryItem) => void;
};

const TIME_COLUMN = 54;
const NODE = 22;

function TimelineRowBase({
  item,
  view,
  mode,
  isFirst,
  isLast,
  onPress,
  onLongPress,
  onAction,
}: TimelineRowProps) {
  const theme = useTheme();
  const timed = view.timeLabel !== null;
  const isNote = item.kind === 'note';
  const KindIcon = kindIcon(item.kind);
  const kindTint = theme.color[kindColorKey(item.kind)];

  const available = ROW_ACTIONS.filter((action) => {
    if (action === 'moveUp') return !isFirst;
    if (action === 'moveDown') return !isLast;
    if (action === 'moveToIdeas') return mode === 'day';
    return true;
  });
  const actions = [
    { name: 'activate' },
    ...available.map((action) => ({
      name: action,
      label: action === 'moveToDay' && mode === 'ideas' ? 'Güne ekle' : ACTION_LABEL[action],
    })),
  ];

  const onAccessibilityAction = (event: AccessibilityActionEvent): void => {
    const name = event.nativeEvent.actionName;
    if (name === 'activate') {
      onPress(item);
    } else if (isRowAction(name)) {
      onAction?.(name, item);
    }
  };

  const cost =
    item.cost_minor !== null && item.cost_currency !== null
      ? formatMoney(item.cost_minor, item.cost_currency)
      : null;

  return (
    <View>
      {view.gapBeforeMinutes !== null ? (
        <View style={styles.gap}>
          <View style={[styles.timeColumn, { width: TIME_COLUMN }]}>
            <View style={[styles.dashedTrack, { borderColor: theme.color.outline }]} />
          </View>
          <Text
            variant="labelMedium"
            tone="textMuted"
            accessibilityLabel={`${speakDuration(view.gapBeforeMinutes)} boş`}
            style={{ marginLeft: theme.space.md }}
          >
            {formatDuration(view.gapBeforeMinutes)} boş
          </Text>
        </View>
      ) : null}

      <View style={[styles.row, { gap: theme.space.md }]}>
        {mode === 'day' ? (
          <View style={[styles.timeColumn, { width: TIME_COLUMN }]}>
            <View
              pointerEvents="none"
              style={[styles.track, { backgroundColor: withOpacity(theme.color.outline, 0.35) }]}
            />
            <View style={styles.timeTexts}>
              {view.timeLabel !== null ? (
                <Text
                  variant="labelLarge"
                  style={[
                    styles.tabular,
                    { color: view.outOfOrder ? theme.color.accent : theme.color.text },
                  ]}
                >
                  {view.timeLabel}
                </Text>
              ) : null}
              {view.endLabel !== null ? (
                <Text variant="labelMedium" tone="textMuted" style={styles.tabular}>
                  {view.endLabel}
                </Text>
              ) : null}
              {view.zoneNote !== null ? (
                <Text variant="labelSmall" tone="textMuted">
                  {view.zoneNote}
                </Text>
              ) : null}
              {view.outOfOrder ? <ArrowUpDown size={12} color={theme.color.accent} /> : null}
            </View>
            <View
              style={[
                styles.node,
                timed
                  ? {
                      backgroundColor: theme.color.accentDecor,
                      borderColor: theme.color.accentDecor,
                    }
                  : {
                      backgroundColor: theme.color.surfaceRaised,
                      borderColor: theme.color.outline,
                    },
              ]}
            />
          </View>
        ) : null}

        <View style={styles.cardColumn}>
          <PressableScale
            accessible
            accessibilityRole="button"
            accessibilityLabel={rowAccessibilityLabel(item, view)}
            accessibilityHint="Ayrıntılar için iki kez dokun. Taşıma seçenekleri eylemler menüsünde."
            accessibilityActions={actions}
            onAccessibilityAction={onAccessibilityAction}
            onPress={() => onPress(item)}
            onLongPress={onLongPress}
            delayLongPress={300}
            style={[
              styles.card,
              {
                borderRadius: theme.radius.xl,
                padding: theme.space.lg,
                backgroundColor:
                  timed || mode === 'ideas' ? theme.color.surfaceRaised : theme.color.surfaceTint,
                borderColor: theme.color.border,
                ...(timed || mode === 'ideas' ? theme.elevation.sm : theme.elevation.none),
              },
            ]}
          >
            {isNote ? (
              <View style={[styles.noteBar, { backgroundColor: theme.color.kindNote }]} />
            ) : null}
            <View style={[styles.cardHeader, { gap: theme.space.sm }]}>
              <View
                style={[
                  styles.kindBadge,
                  {
                    backgroundColor: withOpacity(kindTint, 0.15),
                    borderRadius: theme.radius.full,
                    gap: theme.space.xs,
                  },
                ]}
              >
                <KindIcon size={14} color={kindTint} />
                <Text variant="labelMedium">{KIND_LABEL[item.kind]}</Text>
              </View>
              {cost !== null ? (
                <Text variant="labelMedium" style={{ color: theme.color.teal }}>
                  {cost}
                </Text>
              ) : null}
            </View>

            <Text variant="titleMedium" style={{ marginTop: theme.space.sm }}>
              {item.title}
            </Text>

            {item.description !== null && item.description !== '' ? (
              <Text
                variant="bodySmall"
                tone="textMuted"
                numberOfLines={2}
                style={{ marginTop: theme.space.xs }}
              >
                {item.description}
              </Text>
            ) : null}

            {item.location_text !== null && item.location_text !== '' ? (
              <View style={[styles.inline, { marginTop: theme.space.sm, gap: theme.space.xs }]}>
                <MapPin size={13} color={theme.color.teal} />
                <Text variant="bodySmall" tone="textMuted" style={styles.flexText}>
                  {item.location_text}
                </Text>
              </View>
            ) : null}

            {view.durationLabel !== null ||
            view.overlapWith !== null ||
            view.keptTimeLabel !== null ? (
              <View style={[styles.footer, { marginTop: theme.space.md, gap: theme.space.sm }]}>
                {view.durationLabel !== null ? (
                  <View style={[styles.inline, { gap: theme.space.xs }]}>
                    <Clock size={13} color={theme.color.teal} />
                    <Text variant="labelMedium" tone="textMuted">
                      {view.durationLabel}
                    </Text>
                  </View>
                ) : null}
                {view.keptTimeLabel !== null ? (
                  <Text variant="labelMedium" tone="textMuted">
                    önceki saat {view.keptTimeLabel}
                  </Text>
                ) : null}
                {view.overlapWith !== null ? (
                  <View
                    style={[
                      styles.inline,
                      {
                        gap: theme.space.xs,
                        backgroundColor: withOpacity(theme.color.warning, 0.2),
                        borderRadius: theme.radius.full,
                        paddingHorizontal: theme.space.sm,
                        paddingVertical: theme.space.xs,
                      },
                    ]}
                  >
                    <Clock size={12} color={theme.color.text} />
                    <Text variant="labelMedium">Çakışıyor · {view.overlapWith}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </PressableScale>

          {mode === 'ideas' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.title} öğesini güne ekle`}
              onPress={() => onAction?.('moveToDay', item)}
              style={[styles.addToDay, { minHeight: theme.minTouchTarget }]}
            >
              <Text variant="labelLarge" tone="accent">
                Güne ekle
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export const TimelineRow = memo(TimelineRowBase);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    paddingBottom: 16,
  },
  gap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    paddingBottom: 16,
  },
  timeColumn: {
    alignItems: 'center',
  },
  track: {
    position: 'absolute',
    top: 0,
    bottom: -16,
    left: TIME_COLUMN / 2 - 1,
    width: 2,
  },
  dashedTrack: {
    flex: 1,
    borderLeftWidth: 2,
    borderStyle: 'dashed',
  },
  timeTexts: {
    alignItems: 'center',
    minHeight: 20,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  node: {
    marginTop: 8,
    width: NODE,
    height: NODE,
    borderRadius: NODE / 2,
    borderWidth: 2,
  },
  cardColumn: {
    flex: 1,
  },
  card: {
    borderWidth: 1,
    overflow: 'hidden',
    minHeight: 44,
  },
  noteBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  kindBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flexText: {
    flexShrink: 1,
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  addToDay: {
    alignSelf: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
});
