import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { ChevronRight, Plus, type LucideIcon } from 'lucide-react-native';

import { BRAND_ORANGE } from '@/features/itinerary/brand';
import { Button, PressableScale, Skeleton, Text, useTheme, withOpacity } from '@/ui';

export type SectionProps = {
  title: string;
  /** A failed read of this section's data: the rest of the page stays usable. */
  error?: boolean;
  onRetry?: () => void;
  children: ReactNode;
  /** `+ Ekle` at the right of the title; the label is what screen readers announce. */
  addLabel?: string;
  onAdd?: () => void;
};

/** Section frame: a header for rotor navigation and a local error state (`Bu bölüm yüklenemedi.`). */
export function Section({
  title,
  error = false,
  onRetry,
  children,
  addLabel,
  onAdd,
}: SectionProps) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.sm }}>
      <View style={styles.titleRow}>
        <Text variant="titleLarge" accessibilityRole="header" style={{ fontWeight: '800' }}>
          {title}
        </Text>
        {addLabel !== undefined && onAdd !== undefined ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={addLabel}
            onPress={onAdd}
            style={[styles.addLink, { minHeight: theme.minTouchTarget }]}
          >
            <Plus size={14} color={theme.color.accent} />
            <Text variant="labelLarge" style={{ color: theme.color.accent }}>
              Ekle
            </Text>
          </PressableScale>
        ) : null}
      </View>
      {error ? (
        <View style={{ gap: theme.space.sm }}>
          <Text variant="bodyMedium" tone="danger" accessibilityRole="alert">
            Bu bölüm yüklenemedi.
          </Text>
          {onRetry !== undefined ? (
            <Button label="Tekrar dene" variant="secondary" onPress={onRetry} />
          ) : null}
        </View>
      ) : (
        children
      )}
    </View>
  );
}

export type OverviewRowProps = {
  icon: LucideIcon;
  iconColor: string;
  title: string;
  subtitle?: string;
  subtitleTone?: 'textMuted' | 'text';
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  /** A sibling touchable (copy button) rendered after the row, never nested inside it. */
  trailing?: ReactNode;
  badge?: string;
};

/** A 56pt tappable row: kind icon, title, one muted line, optional pill and trailing action. */
export function OverviewRow({
  icon: Icon,
  iconColor,
  title,
  subtitle,
  subtitleTone = 'textMuted',
  accessibilityLabel,
  accessibilityHint,
  onPress,
  trailing,
  badge,
}: OverviewRowProps) {
  const theme = useTheme();
  return (
    <View style={[styles.row, { gap: theme.space.xs }]}>
      <PressableScale
        accessible
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        onPress={onPress}
        style={[
          styles.press,
          {
            minHeight: 56,
            borderRadius: theme.radius.xl,
            borderColor: withOpacity(BRAND_ORANGE, 0.25),
            backgroundColor: theme.color.surfaceRaised,
            paddingHorizontal: theme.space.md,
            paddingVertical: theme.space.sm,
            gap: theme.space.md,
            ...theme.elevation.sm,
          },
        ]}
      >
        <View
          style={[
            styles.iconBox,
            { backgroundColor: withOpacity(iconColor, 0.14), borderRadius: theme.radius.lg },
          ]}
        >
          <Icon size={20} color={iconColor} />
        </View>
        <View style={styles.flex}>
          <Text variant="labelLarge" numberOfLines={2}>
            {title}
          </Text>
          {subtitle !== undefined ? (
            <Text variant="bodySmall" tone={subtitleTone} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {badge !== undefined ? (
          <View
            style={{
              backgroundColor: withOpacity(BRAND_ORANGE, 0.14),
              borderRadius: theme.radius.full,
              paddingHorizontal: theme.space.sm,
              paddingVertical: 2,
            }}
          >
            <Text variant="labelMedium" tone="accent">
              {badge}
            </Text>
          </View>
        ) : null}
        <ChevronRight size={16} color={theme.color.textMuted} />
      </PressableScale>
      {trailing}
    </View>
  );
}

export type AddRowProps = {
  label: string;
  onPress: () => void;
};

/** Text button under a section (`Konaklama ekle`, `Ulaşım ekle`). */
export function AddRow({ label, onPress }: AddRowProps) {
  const theme = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.add,
        {
          minHeight: theme.minTouchTarget,
          borderRadius: theme.radius.xl,
          borderColor: theme.color.outline,
        },
      ]}
    >
      <Text variant="labelLarge" tone="textMuted">
        {label}
      </Text>
    </PressableScale>
  );
}

export function OverviewSkeleton() {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.lg }} testID="overview-skeleton">
      <Skeleton shape="rect" width="70%" height={32} />
      <Skeleton shape="text" lines={2} />
      <Skeleton shape="rect" height={56} />
      {[0, 1, 2].map((key) => (
        <Skeleton key={`a${key}`} shape="rect" height={56} />
      ))}
      {[0, 1, 2].map((key) => (
        <Skeleton key={`b${key}`} shape="rect" height={56} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  addLink: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  iconBox: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  press: { flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
  flex: { flex: 1 },
  add: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
  },
});
