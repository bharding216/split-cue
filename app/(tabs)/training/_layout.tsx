import { Stack, useRouter } from 'expo-router';
import { TouchableOpacity } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors } from '../../../src/constants/theme';

export const unstable_settings = {
  anchor: 'index',
};

function AddWorkoutButton() {
  const router = useRouter();
  return (
    <TouchableOpacity
      onPress={() => router.push('/workout/new' as any)}
      style={{ marginRight: 16 }}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel="New workout"
    >
      <Ionicons name="add" size={28} color={Colors.textPrimary} />
    </TouchableOpacity>
  );
}

export default function TrainingLayout() {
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
          title: 'Workouts',
          headerRight: () => <AddWorkoutButton />,
        }}
      />
      <Stack.Screen name="calendar" options={{ title: 'Training schedule' }} />
      <Stack.Screen name="overview" options={{ title: 'Plan Overview' }} />
      <Stack.Screen name="workout-detail" options={{ title: 'Workout' }} />
      <Stack.Screen name="setup" options={{ title: 'Build Plan' }} />
      <Stack.Screen name="profile" options={{ title: 'Running Profile' }} />
      <Stack.Screen name="chat" options={{ title: 'Adjust Plan' }} />
      <Stack.Screen name="stats" options={{ title: 'Stats & Records' }} />
      <Stack.Screen name="history" options={{ title: 'History' }} />
    </Stack>
  );
}
