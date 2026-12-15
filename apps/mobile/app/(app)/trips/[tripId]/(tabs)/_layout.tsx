import { Platform } from 'react-native';
import { Tabs } from 'expo-router';
import {
  CalendarDays,
  FileText,
  LayoutDashboard,
  MapPin,
  Wallet,
  type LucideIcon,
} from 'lucide-react-native';

import { useTheme } from '@/ui';

const TAB_ICON_SIZE = 24;

export default function TripTabsLayout() {
  const theme = useTheme();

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
          backgroundColor: theme.color.surfaceRaised,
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
        sceneStyle: { backgroundColor: theme.color.surfaceRaised },
      }}
    >
      <Tabs.Screen
        name="overview"
        options={{
          title: 'Genel Bakış',
          tabBarAccessibilityLabel: 'Genel bakış sekmesi',
          tabBarIcon: tabIcon(LayoutDashboard),
        }}
      />
      <Tabs.Screen
        name="days"
        options={{
          title: 'Günler',
          tabBarAccessibilityLabel: 'Günler sekmesi',
          tabBarIcon: tabIcon(CalendarDays),
        }}
      />
      <Tabs.Screen
        name="expenses"
        options={{
          title: 'Harcamalar',
          tabBarAccessibilityLabel: 'Harcamalar sekmesi',
          tabBarIcon: tabIcon(Wallet),
        }}
      />
      <Tabs.Screen
        name="documents"
        options={{
          title: 'Belgeler',
          tabBarAccessibilityLabel: 'Belgeler sekmesi',
          tabBarIcon: tabIcon(FileText),
        }}
      />
      <Tabs.Screen
        name="places"
        options={{
          title: 'Yerler',
          tabBarAccessibilityLabel: 'Yerler sekmesi',
          tabBarIcon: tabIcon(MapPin),
        }}
      />
    </Tabs>
  );
}
