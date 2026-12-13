import { StyleSheet, View } from 'react-native';
import { CircleAlert, Info, TriangleAlert, WifiOff, X, type LucideIcon } from 'lucide-react-native';

import { useTheme, withOpacity, type SemanticColors } from '../theme';
import { IconButton } from './IconButton';
import { PressableScale } from './PressableScale';
import { Text } from './Text';

export type BannerVariant = 'info' | 'warning' | 'error' | 'offline';

export type BannerProps = {
  variant: BannerVariant;
  message: string;
  /** Replaces the variant icon (e.g. an alarm clock for the exact-alarm hint). */
  icon?: LucideIcon;
  /** One text button after the message, e.g. `Ayarları aç`. 44pt touch target. */
  action?: { label: string; onPress: () => void };
  onDismiss?: () => void;
  /** Accessible name of the dismiss button. */
  dismissLabel?: string;
};

type BannerStyle = { icon: LucideIcon; accent: keyof SemanticColors };

function bannerStyle(variant: BannerVariant): BannerStyle {
  switch (variant) {
    case 'info':
      return { icon: Info, accent: 'accent' };
    case 'warning':
      return { icon: TriangleAlert, accent: 'warning' };
    case 'error':
      return { icon: CircleAlert, accent: 'danger' };
    case 'offline':
      return { icon: WifiOff, accent: 'textMuted' };
    default: {
      const unreachable: never = variant;
      return unreachable;
    }
  }
}

const ICON_SIZE = 20;

export function Banner({
  variant,
  message,
  icon,
  action,
  onDismiss,
  dismissLabel = 'Dismiss message',
}: BannerProps) {
  const theme = useTheme();
  const { icon: variantIcon, accent } = bannerStyle(variant);
  const Icon = icon ?? variantIcon;
  const accentColor = theme.color[accent];

  return (
    <View
      accessibilityRole={variant === 'info' ? undefined : 'alert'}
      accessibilityLiveRegion="polite"
      style={[
        styles.container,
        {
          paddingLeft: theme.space.md,
          paddingVertical: theme.space.xs,
          paddingRight: onDismiss !== undefined ? theme.space.xs : theme.space.md,
          minHeight: theme.minTouchTarget,
          gap: theme.space.sm,
          borderRadius: theme.radius.md,
          borderColor: withOpacity(accentColor, 0.4),
          backgroundColor: withOpacity(accentColor, 0.1),
        },
      ]}
    >
      <Icon size={ICON_SIZE} color={accentColor} strokeWidth={2} />
      <View style={styles.message}>
        {/* Text stays in the neutral text colour: warning/accent hues fail contrast as body text. */}
        <Text variant="bodyMedium">{message}</Text>
      </View>
      {action !== undefined ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={action.onPress}
          style={[
            styles.action,
            { minHeight: theme.minTouchTarget, paddingHorizontal: theme.space.sm },
          ]}
        >
          <Text variant="labelLarge" tone="accent">
            {action.label}
          </Text>
        </PressableScale>
      ) : null}
      {onDismiss !== undefined ? (
        <IconButton icon={X} label={dismissLabel} tone="textMuted" onPress={onDismiss} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  message: {
    flex: 1,
  },
  action: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
