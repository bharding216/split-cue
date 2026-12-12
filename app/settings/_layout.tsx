import { Stack, useRouter } from 'expo-router';
import { TouchableOpacity } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors } from '../../src/constants/theme';

function CloseButton() {
  const router = useRouter();
  return (
    <TouchableOpacity
      onPress={() => router.back()}
      style={{ marginLeft: 8 }}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel="Close settings"
    >
      <Ionicons name="close" size={24} color={Colors.textPrimary} />
    </TouchableOpacity>
  );
}

export default function SettingsLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: Colors.background },
        headerTintColor: Colors.textPrimary,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: Colors.background },
        animation: 'slide_from_right',
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          title: 'Settings',
          headerLeft: () => <CloseButton />,
        }}
      />
      <Stack.Screen name="audio" options={{ title: 'Audio & Cues' }} />
      <Stack.Screen name="pace" options={{ title: 'Pace & Distance' }} />
      <Stack.Screen name="heart-rate" options={{ title: 'Heart Rate' }} />
      <Stack.Screen name="workout-preferences" options={{ title: 'Workout Preferences' }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Stack.Screen name="data-backup" options={{ title: 'Data & Backup' }} />
      <Stack.Screen name="profile" options={{ title: 'Running Profile' }} />
      <Stack.Screen name="account" options={{ title: 'Account' }} />
      <Stack.Screen name="about" options={{ title: 'Help & Feedback' }} />
    </Stack>
  );
}
