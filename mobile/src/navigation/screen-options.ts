import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { colors } from '../ui/theme';

/** The signed-in stack's look: a flat navy header that flows into each screen's content. */
export const signedInScreenOptions: NativeStackNavigationOptions = {
  contentStyle: { backgroundColor: colors.background },
  headerBackButtonDisplayMode: 'minimal',
  headerShadowVisible: false,
  headerStyle: { backgroundColor: colors.brand },
  headerTintColor: colors.onBrand,
  headerTitleStyle: { fontWeight: '600' },
};
