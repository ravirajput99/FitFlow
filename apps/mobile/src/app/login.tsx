import { Redirect } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useState } from 'react';
import { otpRequestSchema, otpVerifySchema, type LoginResponse } from '@fitflow/shared';
import { Button, Card, ErrorText, Input, Muted, Screen, Title } from '@/components/ui';
import { post } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const GYM_KEY = 'fitflow.gym';

/** Members and trainers sign in with their gym ID and a code sent to their mobile. */
export default function Login() {
  const { state, signedIn } = useAuth();
  const [gymSlug, setGymSlug] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Most people use one gym: remember it.
  useEffect(() => {
    SecureStore.getItemAsync(GYM_KEY).then((saved) => saved && setGymSlug(saved));
  }, []);

  if (state.status === 'in') return <Redirect href="/" />;

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const requestCode = () =>
    run(async () => {
      const input = otpRequestSchema.safeParse({ gymSlug, phone });
      if (!input.success) throw new Error(input.error.issues[0]?.message);
      await post('/auth/otp/request', input.data);
      await SecureStore.setItemAsync(GYM_KEY, input.data.gymSlug);
      setSent(true);
    });

  const verify = () =>
    run(async () => {
      const input = otpVerifySchema.safeParse({ gymSlug, phone, code });
      if (!input.success) throw new Error(input.error.issues[0]?.message);
      await signedIn(await post<LoginResponse>('/auth/otp/verify', input.data));
    });

  return (
    <Screen>
      <Title>FitFlow</Title>
      <Card>
        {!sent ? (
          <>
            <Input
              label="Gym ID"
              value={gymSlug}
              onChangeText={setGymSlug}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Ask your gym"
            />
            <Input
              label="Mobile number"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              autoComplete="tel"
              placeholder="98765 43210"
            />
            <Button title="Send code" busy={busy} onPress={requestCode} />
          </>
        ) : (
          <>
            <Muted>If {phone} is registered with the gym, a 6-digit code is on its way.</Muted>
            <Input
              label="Code"
              value={code}
              onChangeText={setCode}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              maxLength={6}
            />
            <Button title="Sign in" busy={busy} onPress={verify} />
            <Button
              title="Use another number"
              variant="secondary"
              onPress={() => {
                setSent(false);
                setCode('');
              }}
            />
          </>
        )}
        <ErrorText error={error} />
      </Card>
    </Screen>
  );
}
