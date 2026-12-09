/**
 * Internal feature flags for diagnostics and testing.
 *
 * `isInternalBuild` is true for development and preview builds (determined by
 * the APP_VARIANT set at build time), giving the developer access to distance
 * algorithm selection, shadow diagnostics, and track testing tools without
 * exposing them to production App Store / Play Store users.
 *
 * This flag is evaluated at module load from Expo's static config and never
 * changes at runtime. It is safe to use in conditional JSX rendering — React
 * treats it like a constant for the life of the bundle.
 */

import Constants from 'expo-constants';

const VARIANT: string =
  (Constants.expoConfig?.extra?.appVariant as string | undefined) ?? 'production';

/**
 * True for development, dev-a, dev-b, preview, preview-a, preview-b builds.
 * False for production builds distributed through the App Store / Play Store.
 */
export const isInternalBuild: boolean =
  __DEV__ || VARIANT.startsWith('dev') || VARIANT.startsWith('preview');
