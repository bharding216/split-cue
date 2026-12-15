import { Stack } from 'expo-router';
import { Colors } from '../../../src/constants/theme';
import { ConfigureSessionProvider } from '../../../src/workout/configureSession';

export const unstable_settings = {
  anchor: 'index',
};

export default function ConfigureLayout() {
  return (
    <ConfigureSessionProvider>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: Colors.background },
          headerTintColor: Colors.textPrimary,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: Colors.background },
          animation: 'slide_from_right',
          headerShadowVisible: false,
          presentation: 'card',
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Configure Run', headerBackButtonMenuEnabled: false }} />
        <Stack.Screen name="block/[blockId]/index" options={{ title: 'Edit block' }} />
        <Stack.Screen
          name="block/[blockId]/segment/[segmentId]"
          options={{ title: 'Edit segment' }}
        />
      </Stack>
    </ConfigureSessionProvider>
  );
}
