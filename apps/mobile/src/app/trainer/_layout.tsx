import { Redirect, Tabs } from 'expo-router';
import { SignOut } from '@/components/sign-out';
import { colors } from '@/components/ui';
import { useAuth } from '@/lib/auth';

export default function TrainerTabs() {
  const { state } = useAuth();
  if (state.status !== 'in' || state.user.roleKey !== 'TRAINER') return <Redirect href="/" />;
  return (
    <Tabs
      screenOptions={{
        headerRight: () => <SignOut />,
        tabBarActiveTintColor: colors.primary,
        tabBarIconStyle: { display: 'none' },
        tabBarLabelStyle: { fontSize: 13 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'My clients' }} />
      <Tabs.Screen name="classes" options={{ title: "Today's classes" }} />
    </Tabs>
  );
}
