import { Stack } from 'expo-router';
import { settingsHeaderButtonOptions } from '../../../src/components/SettingsHeaderButton';
import { SETTINGS_STACK_SCREENS } from '../../../src/navigation/settingsRoutes';
import { tabStackScreenOptions } from '../../../src/navigation/tabStack';

export const unstable_settings = {
  anchor: 'activity',
};

export default function ActivityLayout() {
  return (
    <Stack screenOptions={tabStackScreenOptions}>
      <Stack.Screen
        name="activity"
        options={{
          title: 'Activity',
          ...settingsHeaderButtonOptions(),
        }}
      />
      <Stack.Screen name="stats" options={{ title: 'Stats' }} />
      <Stack.Screen name="overview" options={{ title: 'Plan Overview' }} />
      <Stack.Screen name="workout-detail" options={{ title: 'Workout' }} />
      <Stack.Screen name="setup" options={{ title: 'Build Plan' }} />
      <Stack.Screen name="chat" options={{ title: 'Adjust Plan' }} />
      {SETTINGS_STACK_SCREENS.map((screen) => (
        <Stack.Screen key={screen.name} name={screen.name} options={{ title: screen.title }} />
      ))}
    </Stack>
  );
}
