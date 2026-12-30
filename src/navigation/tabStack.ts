import { Colors } from '../constants/theme';

export const tabStackScreenOptions = {
  headerStyle: { backgroundColor: Colors.background },
  headerTintColor: Colors.textPrimary,
  headerTitleStyle: { fontWeight: '800' as const, fontSize: 20 },
  contentStyle: { backgroundColor: Colors.background },
  animation: 'slide_from_right' as const,
  headerShadowVisible: false,
  gestureEnabled: true,
};
