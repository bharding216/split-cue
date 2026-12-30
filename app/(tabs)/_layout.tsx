import { Tabs } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Colors } from '../../src/constants/theme';
import { trackTabFocused } from '../../src/analytics/tabTracking';

export default function TabLayout() {
  return (
    <Tabs
      screenListeners={{
        tabPress: (e) => {
          const name = (e.target ?? '').split('-')[0];
          if (name) trackTabFocused(name);
        },
      }}
      screenOptions={{
        tabBarStyle: {
          backgroundColor: Colors.surface,
          borderTopColor: Colors.surfaceLight,
          height: 72,
          paddingBottom: 20,
          paddingTop: 8,
          marginBottom: 12,
        },
        tabBarActiveTintColor: Colors.textPrimary,
        tabBarInactiveTintColor: Colors.textMuted,
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '600',
        },
        headerShown: false,
      }}
    >
      <Tabs.Screen
        name="(run)"
        options={{
          title: 'Run',
          tabBarIcon: ({ color }) => (
            <MaterialCommunityIcons
              name="run"
              size={22}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="training"
        options={{
          title: 'Workouts',
          headerShown: false,
          tabBarIcon: ({ color }) => (
            <MaterialCommunityIcons
              name="clipboard-list-outline"
              size={22}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="(activity)"
        options={{
          title: 'Activity',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'bar-chart' : 'bar-chart-outline'}
              size={22}
              color={color}
            />
          ),
        }}
      />
      {/* Hidden — merged into Activity tab */}
      <Tabs.Screen name="history" options={{ href: null }} />
      <Tabs.Screen name="stats" options={{ href: null }} />
    </Tabs>
  );
}
