import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, type LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme';
import { Text } from './Text';

export type PageHeaderProps = {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  /** Shown instead of the back button when `showBack` is false (e.g. the profile entry). */
  leftIcon?: LucideIcon;
  onLeftPress?: () => void;
  leftLabel?: string;
  rightIcon?: LucideIcon;
  onRightPress?: () => void;
  rightLabel?: string;
};

export function PageHeader({
  title,
  subtitle,
  showBack = true,
  onBack,
  leftIcon: LeftIcon,
  onLeftPress,
  leftLabel,
  rightIcon: RightIcon,
  onRightPress,
  rightLabel,
}: PageHeaderProps) {
  const router = useRouter();
  const theme = useTheme();
  // Edge-to-edge Android and notched iPhones draw under the status bar; pad the header by it.
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.header,
        {
          height: 64 + insets.top,
          paddingTop: insets.top,
          borderBottomColor: theme.color.border,
        },
      ]}
    >
      {showBack ? (
        <Pressable
          onPress={onBack ?? (() => router.back())}
          style={styles.headerBtn}
          hitSlop={8}
          accessibilityLabel="Geri"
          accessibilityRole="button"
        >
          <ArrowLeft size={24} color={theme.color.accent} />
        </Pressable>
      ) : LeftIcon && onLeftPress ? (
        <Pressable
          onPress={onLeftPress}
          style={styles.headerBtn}
          hitSlop={8}
          accessibilityLabel={leftLabel}
          accessibilityRole="button"
        >
          <LeftIcon size={24} color={theme.color.textMuted} />
        </Pressable>
      ) : (
        <View style={styles.headerBtn} />
      )}
      <View style={styles.titleGroup}>
        <Text variant="titleMedium" style={[styles.title, { color: theme.color.accent }]}>
          {title}
        </Text>
        {subtitle ? (
          <View style={styles.subtitleRow}>
            <View style={[styles.subtitleDot, { backgroundColor: theme.color.teal }]} />
            <Text variant="labelSmall" style={{ color: theme.color.textMuted }}>
              {subtitle}
            </Text>
          </View>
        ) : null}
      </View>
      {RightIcon && onRightPress ? (
        <Pressable
          onPress={onRightPress}
          style={styles.headerBtn}
          hitSlop={8}
          accessibilityLabel={rightLabel}
          accessibilityRole="button"
        >
          <RightIcon size={24} color={theme.color.textMuted} />
        </Pressable>
      ) : (
        <View style={styles.headerBtn} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    height: 64,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  titleGroup: {
    alignItems: 'center',
    flex: 1,
  },
  title: {
    fontWeight: '700',
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  subtitleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
