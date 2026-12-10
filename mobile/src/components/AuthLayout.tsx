import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Typography } from '../ui/components';
import { colors, radii, spacing } from '../ui/theme';
import { BrandMark } from './BrandMark';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: ReactNode;
}

/** The shared frame of the signed-out screens: a navy masthead over a white form sheet. */
export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.root}
    >
      <ScrollView
        bounces={false}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        overScrollMode="never"
      >
        <View style={[styles.masthead, { paddingTop: top + spacing.xl }]}>
          <View style={styles.mark}>
            <BrandMark />
          </View>
          <Typography style={styles.title} tone="onBrand" variant="display">
            {title}
          </Typography>
          <Typography style={styles.subtitle} tone="onBrandMuted">
            {subtitle}
          </Typography>
        </View>
        <View style={[styles.sheet, { paddingBottom: spacing.xl + bottom }]}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: colors.brand, flex: 1 },
  scroll: { flexGrow: 1 },
  masthead: { paddingBottom: spacing.xl, paddingHorizontal: spacing.lg },
  mark: { alignItems: 'center', marginBottom: spacing.lg },
  title: { marginBottom: spacing.xs, textAlign: 'center' },
  subtitle: { textAlign: 'center' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    flexGrow: 1,
    padding: spacing.lg,
    paddingTop: spacing.xl,
  },
});
