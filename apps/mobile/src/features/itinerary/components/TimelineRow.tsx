import { memo } from 'react';
import { Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { ArrowUpDown, Clock, Globe, MapPin } from 'lucide-react-native';

import {
  PressableScale,
  Text,
  kindColorKey,
  kindIcon,
  kindIconColorKey,
  useTheme,
  withOpacity,
} from '@/ui';

import {
  MEAL_BADGE_LABEL,
  mealTypeIcon,
  partySizeLabel,
  websiteHost,
} from '@/features/meals/meal-format';
import type { MealDetail } from '@/features/meals/types';
import {
  ReminderBellIcon,
  withBellLabel,
  type ReminderBell,
} from '@/features/reminders/components/ReminderBellIcon';
import { TransportCardBody } from '@/features/transport/components/TransportCardBody';
import type { TransportRowModel } from '@/features/transport/transport-model';

import { BRAND_ORANGE } from '../brand';
import { formatMoney, formatDuration, speakDuration, KIND_LABEL } from '../item-format';
import { rowAccessibilityLabel, type RowView, type TimelineMode } from '../timeline-model';
import type { ItineraryItem } from '../types';
import { CopyRefButton } from './CopyRefButton';

export type RowAction =
  'moveUp' | 'moveDown' | 'moveToDay' | 'moveToIdeas' | 'edit' | 'delete' | 'copyRef';

const ACTION_LABEL: Record<RowAction, string> = {
  moveUp: 'Yukarı taşı',
  moveDown: 'Aşağı taşı',
  moveToDay: 'Başka güne taşı',
  moveToIdeas: 'Fikirlere taşı',
  edit: 'Düzenle',
  delete: 'Sil',
  copyRef: 'Kodu kopyala',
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
  onAction?: (action: RowAction, item: ItineraryItem) => void;
  /**
   * Set for a transport item that has its detail row: the row then shows the transport card and
   * both times in their own zones. A transport item without detail renders as a generic row.
   */
  transport?: TransportRowModel | null;
  /** The meal detail of a `meal` item; a meal without one renders as a generic row. */
  meal?: MealDetail | null;
  /** An active reminder on this row: a bell, or a slashed bell when notifications are off. */
  reminderBell?: ReminderBell;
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
  onAction,
  transport = null,
  meal = null,
  reminderBell = null,
}: TimelineRowProps) {
  const theme = useTheme();
  const timed = view.timeLabel !== null;
  const isNote = item.kind === 'note';
  const isTransport = transport !== null;
  const mealIcon = item.kind === 'meal' && meal !== null ? mealTypeIcon(meal.meal_type) : null;
  const KindIcon = mealIcon ?? kindIcon(item.kind);
  const kindTint = theme.color[kindColorKey(item.kind)];
  const kindIconColor = theme.color[kindIconColorKey(item.kind)];
  const badgeLabel =
    item.kind === 'meal' && meal?.meal_type != null
      ? MEAL_BADGE_LABEL[meal.meal_type]
      : KIND_LABEL[item.kind];
  const partySize = item.kind === 'meal' ? (meal?.party_size ?? null) : null;
  const website = item.kind === 'meal' ? (meal?.website ?? null) : null;
  const mealRef =
    item.kind === 'meal' && item.booking_ref !== null && item.booking_ref !== ''
      ? item.booking_ref
      : null;
  const bookingRef = transport?.bookingRef ?? mealRef;
  const startLabel = transport === null ? view.timeLabel : transport.departTime;
  const endLabel =
    transport === null
      ? view.endLabel
      : transport.arriveTime === null
        ? null
        : transport.arriveBadge === null
          ? transport.arriveTime
          : `${transport.arriveTime} ${transport.arriveBadge}`;
  // Generic rows keep their single zone note under the end time; transport shows one per time.
  const startZone = transport === null ? null : transport.departZone;
  const endZone = transport === null ? view.zoneNote : transport.arriveZone;

  const available = ROW_ACTIONS.filter((action) => {
    if (action === 'moveUp') return !isFirst;
    if (action === 'moveDown') return !isLast;
    // A transport needs its dates: it changes day by editing its departure, never by a bare move.
    if (action === 'moveToIdeas') return mode === 'day' && !isTransport;
    if (action === 'moveToDay') return !isTransport;
    if (action === 'copyRef') return bookingRef !== null;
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

  const mealSpoken =
    item.kind === 'meal'
      ? [
          meal?.meal_type != null ? MEAL_BADGE_LABEL[meal.meal_type] : null,
          partySize === null ? null : partySizeLabel(partySize),
        ].filter((part): part is string => part !== null)
      : [];
  const baseLabel =
    transport === null ? rowAccessibilityLabel(item, view) : transport.accessibilityLabel;
  const rowLabel = withBellLabel(
    mealSpoken.length === 0 ? baseLabel : `${baseLabel}, ${mealSpoken.join(', ')}`,
    reminderBell,
  );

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
              style={[styles.track, { backgroundColor: withOpacity(BRAND_ORANGE, 0.25) }]}
            />
            <View style={styles.timeTexts}>
              {startLabel !== null ? (
                <Text
                  variant="labelLarge"
                  style={[
                    styles.tabular,
                    { color: view.outOfOrder ? theme.color.accent : theme.color.text },
                  ]}
                >
                  {startLabel}
                </Text>
              ) : null}
              {startZone !== null ? (
                <Text variant="labelSmall" tone="textMuted">
                  {startZone}
                </Text>
              ) : null}
              {endLabel !== null ? (
                <Text variant="labelMedium" tone="textMuted" style={styles.tabular}>
                  {endLabel}
                </Text>
              ) : null}
              {endZone !== null ? (
                <Text variant="labelSmall" tone="textMuted">
                  {endZone}
                </Text>
              ) : null}
              {view.outOfOrder ? <ArrowUpDown size={12} color={theme.color.accent} /> : null}
            </View>
            <View
              style={[
                styles.node,
                timed
                  ? { backgroundColor: theme.color.surfaceRaised, borderColor: BRAND_ORANGE }
                  : {
                      backgroundColor: theme.color.surfaceRaised,
                      borderColor: theme.color.outline,
                    },
              ]}
            >
              {timed ? <View style={styles.nodeDot} /> : null}
            </View>
          </View>
        ) : null}

        <View style={styles.cardColumn}>
          <PressableScale
            accessible
            accessibilityRole="button"
            accessibilityLabel={rowLabel}
            accessibilityHint="Ayrıntılar için iki kez dokun. Taşıma seçenekleri eylemler menüsünde."
            accessibilityActions={actions}
            onAccessibilityAction={onAccessibilityAction}
            onPress={() => onPress(item)}
            style={[
              styles.card,
              {
                borderRadius: theme.radius.xl,
                padding: theme.space.lg,
                backgroundColor:
                  timed || mode === 'ideas' ? theme.color.surfaceRaised : theme.color.surfaceTint,
                borderColor: withOpacity(BRAND_ORANGE, 0.3),
                ...(timed || mode === 'ideas' ? theme.elevation.sm : theme.elevation.none),
              },
            ]}
          >
            {isNote ? (
              <View style={[styles.noteBar, { backgroundColor: theme.color.kindNote }]} />
            ) : null}
            {isTransport ? (
              <View style={[styles.noteBar, { backgroundColor: theme.color.kindTransport }]} />
            ) : null}
            {transport !== null ? (
              <>
                <TransportCardBody model={transport} reminderBell={reminderBell} />
                {cost !== null ? (
                  <Text
                    variant="labelMedium"
                    style={{ color: theme.color.teal, marginTop: theme.space.sm }}
                  >
                    {cost}
                  </Text>
                ) : null}
              </>
            ) : (
              <>
                <View style={[styles.cardHeader, { gap: theme.space.sm }]}>
                  <View
                    style={[
                      styles.kindBadge,
                      {
                        backgroundColor: withOpacity(kindTint, 0.12),
                        borderColor: withOpacity(BRAND_ORANGE, 0.45),
                        borderRadius: theme.radius.full,
                        gap: theme.space.xs,
                      },
                    ]}
                  >
                    <KindIcon size={14} color={kindIconColor} />
                    <Text variant="labelMedium">{badgeLabel}</Text>
                  </View>
                  {reminderBell !== null || cost !== null ? (
                    <View style={[styles.inline, { gap: theme.space.sm }]}>
                      {reminderBell !== null ? <ReminderBellIcon bell={reminderBell} /> : null}
                      {cost !== null ? (
                        <View
                          style={[
                            styles.costPill,
                            {
                              backgroundColor: withOpacity(theme.color.teal, 0.12),
                              borderRadius: theme.radius.md,
                            },
                          ]}
                        >
                          <Text variant="labelMedium" style={{ color: theme.color.teal }}>
                            {cost}
                          </Text>
                        </View>
                      ) : null}
                    </View>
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

                {partySize !== null || website !== null ? (
                  <View style={[styles.footer, { marginTop: theme.space.sm, gap: theme.space.md }]}>
                    {partySize !== null ? (
                      <Text variant="labelMedium" tone="textMuted">
                        {partySizeLabel(partySize)}
                      </Text>
                    ) : null}
                    {website !== null ? (
                      <View style={[styles.inline, { gap: theme.space.xs }]}>
                        <Globe size={13} color={theme.color.teal} />
                        <Text variant="labelMedium" tone="textMuted">
                          {websiteHost(website)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {view.durationLabel !== null ||
                view.overlapWith !== null ||
                view.keptTimeLabel !== null ? (
                  <View
                    style={[
                      styles.footer,
                      styles.footerDivider,
                      {
                        marginTop: theme.space.md,
                        paddingTop: theme.space.md,
                        gap: theme.space.sm,
                        borderTopColor: withOpacity(BRAND_ORANGE, 0.2),
                      },
                    ]}
                  >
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
              </>
            )}
          </PressableScale>

          {bookingRef !== null ? (
            <View style={styles.bookingRow}>
              <Text variant="labelMedium" tone="textMuted" style={styles.flexText}>
                Rezervasyon {bookingRef}
              </Text>
              <CopyRefButton value={bookingRef} />
            </View>
          ) : null}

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
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: BRAND_ORANGE,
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
    borderWidth: 1,
  },
  costPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  footerDivider: {
    borderTopWidth: 1,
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
  bookingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  addToDay: {
    alignSelf: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
});
