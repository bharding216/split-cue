import { Stack, useRouter } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors } from '../../../src/constants/theme';

export const unstable_settings = {
  anchor: 'index',
};

function AddWorkoutButton() {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push('/workout/new' as any)}
      hitSlop={8}
      style={btnStyles.pressable}
      accessibilityRole="button"
      accessibilityLabel="New workout"
    >
      <Ionicons name="add-circle-outline" size={22} color={Colors.black} />
    </Pressable>
  );
}

const btnStyles = StyleSheet.create({
  pressable: {
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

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
