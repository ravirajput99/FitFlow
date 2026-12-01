import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

/** Small set of building blocks so every screen looks the same. */
export const colors = {
  bg: '#F4F6F8',
  card: '#FFFFFF',
  text: '#111827',
  muted: '#6B7280',
  border: '#E5E7EB',
  primary: '#208AEF',
  danger: '#DC2626',
  success: '#15803D',
  warning: '#B45309',
};

export function Screen({
  children,
  refreshing,
  onRefresh,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={s.screen}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh && <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} />
      }
    >
      {children}
    </ScrollView>
  );
}

export const Card = ({ children }: { children: ReactNode }) => (
  <View style={s.card}>{children}</View>
);

export const Title = ({ children }: { children: ReactNode }) => (
  <Text style={s.title} accessibilityRole="header">
    {children}
  </Text>
);

export const Heading = ({ children }: { children: ReactNode }) => (
  <Text style={s.heading} accessibilityRole="header">
    {children}
  </Text>
);

export const Body = ({ children, bold }: { children: ReactNode; bold?: boolean }) => (
  <Text style={[s.body, bold && { fontWeight: '600' }]}>{children}</Text>
);

export const Muted = ({ children }: { children: ReactNode }) => (
  <Text style={s.muted}>{children}</Text>
);

export const ErrorText = ({ error }: { error: unknown }) =>
  error ? (
    <Text style={s.error} accessibilityRole="alert">
      {error instanceof Error ? error.message : String(error)}
    </Text>
  ) : null;

export const Loading = () => <ActivityIndicator style={{ margin: 24 }} color={colors.primary} />;

export function Button({
  title,
  onPress,
  disabled,
  busy,
  variant = 'primary',
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        variant === 'primary' && { backgroundColor: colors.primary },
        variant !== 'primary' && s.buttonOutline,
        (pressed || off) && { opacity: 0.6 },
      ]}
    >
      <Text
        style={[
          s.buttonText,
          variant !== 'primary' && {
            color: variant === 'danger' ? colors.danger : colors.text,
          },
        ]}
      >
        {busy ? '…' : title}
      </Text>
    </Pressable>
  );
}

export function Input({
  label,
  error,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[s.input, !!error && { borderColor: colors.danger }]}
        {...props}
      />
      {error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}

/** Two values side by side: "Days left  24". */
export const Row = ({ label, value }: { label: string; value: ReactNode }) => (
  <View style={s.row}>
    <Text style={s.muted}>{label}</Text>
    <Text style={[s.body, { fontWeight: '600' }]}>{value}</Text>
  </View>
);

const s = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  card: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 8,
  },
  title: { fontSize: 24, fontWeight: '700', color: colors.text },
  heading: { fontSize: 17, fontWeight: '600', color: colors.text },
  body: { fontSize: 15, color: colors.text },
  muted: { fontSize: 14, color: colors.muted },
  error: { fontSize: 14, color: colors.danger },
  label: { fontSize: 14, fontWeight: '500', color: colors.text },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    backgroundColor: colors.card,
    color: colors.text,
  },
  button: {
    minHeight: 44,
    borderRadius: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonOutline: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
});
