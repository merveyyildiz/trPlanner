import { StyleSheet, View } from 'react-native';
import { CircleAlert, Info, TriangleAlert, WifiOff, X, type LucideIcon } from 'lucide-react-native';

import { useTheme, withOpacity, type SemanticColors } from '../theme';
import { IconButton } from './IconButton';
import { Text } from './Text';

export type BannerVariant = 'info' | 'warning' | 'error' | 'offline';

export type BannerProps = {
  variant: BannerVariant;
  message: string;
  onDismiss?: () => void;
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

export function Banner({ variant, message, onDismiss }: BannerProps) {
  const theme = useTheme();
  const { icon: Icon, accent } = bannerStyle(variant);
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
      {onDismiss !== undefined ? (
        <IconButton icon={X} label="Dismiss message" tone="textMuted" onPress={onDismiss} />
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
});
