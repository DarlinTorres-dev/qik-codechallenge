import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { resolveApiUrl } from './api-url';

/** Backend base URL (REST at /auth, GraphQL at /graphql). Resolved once at startup. */
export const API_URL = resolveApiUrl({
  // Must be written literally: Expo inlines EXPO_PUBLIC_* at build time.
  envUrl: process.env.EXPO_PUBLIC_API_URL,
  hostUri: Constants.expoConfig?.hostUri,
  platform: Platform.OS,
  allowInsecureHttp: __DEV__,
});

export const GRAPHQL_URL = `${API_URL}/graphql`;
