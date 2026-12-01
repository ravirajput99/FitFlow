import { Redirect, Tabs } from 'expo-router';
import { SignOut } from '@/components/sign-out';
import { colors } from '@/components/ui';
import { useAuth } from '@/lib/auth';

export default function MemberTabs() {
  const { state } = useAuth();
  if (state.status !== 'in' || state.user.roleKey !== 'MEMBER') return <Redirect href="/" />;
  return (
    <Tabs
      screenOptions={{
        headerRight: () => <SignOut />,
        tabBarActiveTintColor: colors.primary,
        tabBarIconStyle: { display: 'none' },
        tabBarLabelStyle: { fontSize: 13 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="check-in" options={{ title: 'Check in' }} />
      <Tabs.Screen name="plans" options={{ title: 'My plan' }} />
      <Tabs.Screen name="classes" options={{ title: 'Classes' }} />
      <Tabs.Screen name="progress" options={{ title: 'Progress' }} />
    </Tabs>
  );
}
