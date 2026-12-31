import { DarkTheme, type Theme } from 'expo-router';
import { Colors } from './theme';

/** Dark navigation theme so stack transitions use the app background, not the default light gray. */
export const navigationTheme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: Colors.primary,
    background: Colors.background,
    card: Colors.background,
    text: Colors.textPrimary,
    border: Colors.surfaceLight,
    notification: Colors.danger,
  },
};
