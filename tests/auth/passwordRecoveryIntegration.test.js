import React, { useState } from 'react';
import { Text } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '../../src/auth/AuthContext';
import AuthForgotPasswordScreen from '../../src/auth/AuthForgotPasswordScreen';
import AuthResetPasswordScreen from '../../src/auth/AuthResetPasswordScreen';
import { setMockSignOutFailure, supabase } from '../../src/lib/supabase';

jest.mock('../../src/lib/supabase', () => {
  let listener;
  let session = null;
  let mockSignOutFailure = false;
  return {
    supabase: {
      auth: {
        getSession: jest.fn(async () => ({ data: { session } })),
        onAuthStateChange: jest.fn((callback) => {
          listener = callback;
          return { data: { subscription: { unsubscribe: jest.fn() } } };
        }),
        signInWithPassword: jest.fn(),
        signUp: jest.fn(),
        signOut: jest.fn(async () => {
          if (mockSignOutFailure) return { error: new Error('sign out failed') };
          session = null;
          listener?.('SIGNED_OUT', null);
          return { error: null };
        }),
        resetPasswordForEmail: jest.fn(async () => ({ error: null })),
        updateUser: jest.fn(async () => ({ data: {}, error: null })),
        exchangeCodeForSession: jest.fn(),
        setSession: jest.fn(),
        verifyOtp: jest.fn(async ({ email }) => {
          const user = { id: 'cross-device-user', email };
          session = { user, access_token: 'verified-session-token' };
          listener?.('PASSWORD_RECOVERY', session);
          return { data: { user, session }, error: null };
        }),
      },
    },
    emitAuthEvent: (event, nextSession) => listener?.(event, nextSession),
    setMockSignOutFailure: (value) => { mockSignOutFailure = value; },
  };
});

jest.mock('expo-linking', () => ({ createURL: jest.fn(() => 'usgcorso://reset-password') }));

function RecoveryHarness({ onComplete }) {
  const auth = useAuth();
  const [completed, setCompleted] = useState(false);
  if (completed) return <Text>LOGIN</Text>;
  const complete = () => {
    onComplete();
    setCompleted(true);
  };
  return auth.recoveryIdentity ? (
    <AuthResetPasswordScreen
      verifiedRecoveryIdentity={auth.recoveryIdentity}
      onBack={complete}
      onComplete={complete}
    />
  ) : (
    <AuthForgotPasswordScreen onBack={complete} />
  );
}

function LegacyLinkHarness({ onComplete }) {
  const auth = useAuth();
  return auth.recoveryIdentity ? (
    <AuthResetPasswordScreen
      verifiedRecoveryIdentity={auth.recoveryIdentity}
      onBack={onComplete}
      onComplete={onComplete}
    />
  ) : (
    <AuthResetPasswordScreen
      recoveryUrl="usgcorso://reset-password#access_token=legacy&refresh_token=legacy-refresh&type=recovery"
      onBack={onComplete}
      onComplete={onComplete}
    />
  );
}

describe('password recovery integration through AuthProvider', () => {
  beforeEach(() => {
    supabase.auth.getSession.mockClear();
    supabase.auth.verifyOtp.mockClear();
    supabase.auth.updateUser.mockClear();
    supabase.auth.signOut.mockClear();
    setMockSignOutFailure(false);
    supabase.auth.updateUser.mockResolvedValue({ data: {}, error: null });
  });

  test('existing cross-device code verifies, updates password, closes session, then returns to login', async () => {
    const onComplete = jest.fn();
    await render(
      <AuthProvider>
        <RecoveryHarness onComplete={onComplete} />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByText('I ALREADY HAVE A CODE')).toBeTruthy());
    await fireEvent.press(screen.getByText('I ALREADY HAVE A CODE'));
    await fireEvent.changeText(screen.getByLabelText('Email'), 'person@example.com');
    await fireEvent.changeText(screen.getByLabelText('Verification code'), '482915');
    await fireEvent.press(screen.getByText('VERIFY CODE'));

    await waitFor(() => expect(screen.getByLabelText('New password')).toBeTruthy());
    expect(supabase.auth.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({
      email: 'person@example.com',
      token: '482915',
      type: 'recovery',
    });

    await fireEvent.changeText(screen.getByLabelText('New password'), 'Newpass1!');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'Newpass1!');
    await fireEvent.press(screen.getByText('SAVE NEW PASSWORD'));
    await waitFor(() => expect(screen.getByText('Your password was changed successfully.')).toBeTruthy());
    expect(screen.queryByText(/recovery link is invalid/i)).toBeNull();

    setMockSignOutFailure(true);
    await fireEvent.press(screen.getByText('GO TO SIGN IN'));
    await waitFor(() => expect(screen.getByText('The session was not safely closed. Try again.')).toBeTruthy());
    expect(screen.getByText('Your password was changed successfully.')).toBeTruthy();
    expect(onComplete).not.toHaveBeenCalled();

    setMockSignOutFailure(false);
    await fireEvent.press(screen.getByText('GO TO SIGN IN'));

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'Newpass1!' });
    expect(supabase.auth.signOut).toHaveBeenCalledWith(undefined);
    expect(await screen.findByText('LOGIN')).toBeTruthy();
  }, 15000);

  test('legacy implicit callback asks for the recovery code and never treats URL type as proof', async () => {
    await render(
      <AuthProvider>
        <LegacyLinkHarness onComplete={jest.fn()} />
      </AuthProvider>
    );

    expect(await screen.findByText(/legacy format cannot independently prove recovery/i)).toBeTruthy();
    expect(supabase.auth.setSession).not.toHaveBeenCalled();
    expect(supabase.auth.exchangeCodeForSession).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByLabelText('Email'), 'person@example.com');
    await fireEvent.changeText(screen.getByLabelText('Verification code'), '482915');
    await fireEvent.press(screen.getByText('VERIFY CODE'));
    await waitFor(() => expect(screen.getByLabelText('New password')).toBeTruthy());
    expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({
      email: 'person@example.com',
      token: '482915',
      type: 'recovery',
    });
  });
});
