import type { LucideIcon } from 'lucide-react-native';

import { useTheme, type SemanticColors } from '../theme';
import { PressableScale } from './PressableScale';

export type IconButtonProps = {
  icon: LucideIcon;
  // Required: an icon alone is invisible to screen readers.
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: Extract<keyof SemanticColors, 'text' | 'textMuted' | 'accent' | 'danger'>;
  accessibilityHint?: string;
};

const ICON_SIZE = 24;

export function IconButton({
  icon: Icon,
  label,
  onPress,
  disabled = false,
  tone = 'text',
  accessibilityHint,
}: IconButtonProps) {
  const theme = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      restOpacity={disabled ? 0.4 : 1}
      onPress={onPress}
      style={{
        width: theme.minTouchTarget,
        height: theme.minTouchTarget,
        borderRadius: theme.radius.full,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon size={ICON_SIZE} color={theme.color[tone]} strokeWidth={2} />
    </PressableScale>
  );
}
