import { useState } from 'react';
import { StyleSheet, TextInput, type TextInputProps, View } from 'react-native';
import { colors, radii, spacing, typography } from '../theme';
import { Typography } from './Typography';

interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label: string;
  error?: string;
}

export function TextField({ label, error, onBlur, onFocus, ...input }: TextFieldProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Typography style={styles.label} tone="secondary" variant="label">
        {label}
      </Typography>
      <TextInput
        accessibilityLabel={label}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        placeholderTextColor={colors.textMuted}
        selectionColor={colors.accent}
        style={[styles.input, focused ? styles.focused : null, error ? styles.invalid : null]}
        {...input}
      />
      {error ? (
        <Typography
          accessibilityRole="alert"
          style={styles.error}
          tone="negative"
          variant="caption"
        >
          {error}
        </Typography>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginBottom: spacing.md },
  label: { marginBottom: spacing.xs },
  input: {
    ...typography.body,
    backgroundColor: colors.surface,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    borderWidth: 1,
    color: colors.text,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  focused: { borderColor: colors.accent },
  invalid: { borderColor: colors.negative },
  error: { marginTop: spacing.xs },
});
