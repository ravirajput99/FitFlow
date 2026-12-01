import { Redirect } from 'expo-router';
import { Button, Card, Loading, Muted, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';

/** Sends each person to their part of the app: members, trainers, or sign-in. */
export default function Start() {
  const { state, logout } = useAuth();
  if (state.status === 'loading') return <Loading />;
  if (state.status === 'out') return <Redirect href="/login" />;
  if (state.user.roleKey === 'MEMBER') return <Redirect href="/member" />;
  if (state.user.roleKey === 'TRAINER') return <Redirect href="/trainer" />;
  return (
    <Screen>
      <Card>
        <Title>Use the web panel</Title>
        <Muted>
          The app is for members and trainers. Owners and front-desk staff work in the FitFlow web
          panel.
        </Muted>
        <Button title="Sign out" variant="secondary" onPress={logout} />
      </Card>
    </Screen>
  );
}
