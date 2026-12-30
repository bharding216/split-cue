import { Stack } from 'expo-router';
import { settingsHeaderButtonOptions } from '../../../src/components/SettingsHeaderButton';
import { SETTINGS_STACK_SCREENS } from '../../../src/navigation/settingsRoutes';
import { tabStackScreenOptions } from '../../../src/navigation/tabStack';

export const unstable_settings = {
  anchor: 'index',
};

export default function RunLayout() {
  return (
    <Stack screenOptions={tabStackScreenOptions}>
      <Stack.Screen
        name="index"
        options={{
          title: 'Run',
          ...settingsHeaderButtonOptions(),
        }}
      />
      <Stack.Screen name="templates" options={{ title: 'New run' }} />
      {SETTINGS_STACK_SCREENS.map((screen) => (
        <Stack.Screen key={screen.name} name={screen.name} options={{ title: screen.title }} />
      ))}
    </Stack>
  );
}
