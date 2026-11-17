import { Platform } from 'react-native';
import { Tabs } from 'expo-router';
import { CalendarDays, LayoutDashboard, MapPin, type LucideIcon } from 'lucide-react-native';

import { useTheme } from '@/ui';

const TAB_ICON_SIZE = 24;

export default function TripTabsLayout() {
  const theme = useTheme();

  // Icon + label together: colour alone never marks the active tab. Colours come from
  // `focused` and our tokens because the navigator hands us an opaque ColorValue.
  const tabIcon = (Icon: LucideIcon) =>
    function TabIcon({ focused }: { focused: boolean }) {
      return (
        <Icon
          size={TAB_ICON_SIZE}
          color={focused ? theme.color.accent : theme.color.textMuted}
          strokeWidth={2}
        />
      );
    };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.color.accent,
        tabBarInactiveTintColor: theme.color.textMuted,
        tabBarStyle: {
          backgroundColor: theme.color.bg,
          borderTopColor: theme.color.border,
          ...(Platform.OS === 'web' ? { height: 64 } : {}),
        },
        tabBarItemStyle: Platform.OS === 'web' ? { paddingTop: 8, paddingBottom: 10, gap: 2 } : {},
        tabBarIconStyle: Platform.OS === 'web' ? { minHeight: TAB_ICON_SIZE } : {},
        tabBarLabelStyle: {
          fontFamily: theme.type.labelMedium.fontFamily,
          fontSize: theme.type.labelMedium.fontSize,
          letterSpacing: theme.type.labelMedium.letterSpacing,
          ...(Platform.OS === 'web' ? { lineHeight: 16, minHeight: 16 } : {}),
        },
        sceneStyle: { backgroundColor: theme.color.bg },
      }}
    >
      <Tabs.Screen
        name="overview"
        options={{
          title: 'Overview',
          tabBarAccessibilityLabel: 'Overview tab',
          tabBarIcon: tabIcon(LayoutDashboard),
        }}
      />
      <Tabs.Screen
        name="days"
        options={{
          title: 'Days',
          tabBarAccessibilityLabel: 'Days tab',
          tabBarIcon: tabIcon(CalendarDays),
        }}
      />
      <Tabs.Screen
        name="places"
        options={{
          title: 'Places',
          tabBarAccessibilityLabel: 'Places tab',
          tabBarIcon: tabIcon(MapPin),
        }}
      />
    </Tabs>
  );
}
