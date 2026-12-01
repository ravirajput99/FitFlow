import { Pressable, Text } from 'react-native';
import { useAuth } from '@/lib/auth';
import { colors } from './ui';

/** Header button for both tab layouts. */
export function SignOut() {
  const { logout } = useAuth();
  return (
    <Pressable accessibilityRole="button" onPress={logout} hitSlop={12} style={{ marginRight: 16 }}>
      <Text style={{ color: colors.primary, fontSize: 15 }}>Sign out</Text>
    </Pressable>
  );
}
