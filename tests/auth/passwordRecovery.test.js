import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useAuth } from '../../src/auth/AuthContext';
import AuthForgotPasswordScreen from '../../src/auth/AuthForgotPasswordScreen';
import AuthResetPasswordScreen from '../../src/auth/AuthResetPasswordScreen';

const mockRequestPasswordReset = jest.fn();
const mockVerifyPasswordRecoveryCode = jest.fn();

jest.mock('expo-linking', () => ({
  createURL: jest.fn(() => 'usgcorso://reset-password'),
}));

jest.mock('../../src/auth/AuthContext', () => ({ useAuth: jest.fn() }));

async function renderRecoveryScreen(onBack = jest.fn()) {
  return render(<AuthForgotPasswordScreen onBack={onBack} />);
}

describe('password recovery code UI', () => {
  beforeEach(() => {
    mockRequestPasswordReset.mockReset();
    mockVerifyPasswordRecoveryCode.mockReset();
    mockRequestPasswordReset.mockResolvedValue({ error: null });
    mockVerifyPasswordRecoveryCode.mockResolvedValue({ error: new Error('invalid') });
    useAuth.mockReturnValue({
      requestPasswordReset: mockRequestPasswordReset,
      verifyPasswordRecoveryCode: mockVerifyPasswordRecoveryCode,
    });
  });

  test('requests a non-enumerating recovery email and exposes code entry with paste-friendly numeric input', async () => {
    await renderRecoveryScreen();
    await fireEvent.changeText(screen.getByLabelText('Email'), ' Person@example.com ');
    await fireEvent.press(screen.getByText('SEND RESET LINK'));

    await waitFor(() => expect(mockRequestPasswordReset).toHaveBeenCalledWith(
      'Person@example.com',
      'usgcorso://reset-password'
    ));
    expect(await screen.findByText('Check your email')).toBeTruthy();
    expect(screen.getByLabelText('Verification code').props.keyboardType).toBe('number-pad');
    expect(screen.getByLabelText('Verification code').props.maxLength).toBeUndefined();
  });

  test('submits the entered code as a recovery OTP and shows a generic verification error', async () => {
    await renderRecoveryScreen();
    await fireEvent.changeText(screen.getByLabelText('Email'), 'person@example.com');
    await fireEvent.press(screen.getByText('SEND RESET LINK'));
    await screen.findByText('Check your email');
    await fireEvent.changeText(screen.getByLabelText('Verification code'), '12 34');
    await fireEvent.press(screen.getByText('VERIFY CODE'));

    await waitFor(() => expect(mockVerifyPasswordRecoveryCode).toHaveBeenCalledWith('person@example.com', '1234'));
    expect(await screen.findByText(/invalid, expired or already used/i)).toBeTruthy();
  });

  test('does not reveal whether the requested email belongs to an account', async () => {
    await renderRecoveryScreen();
    await fireEvent.changeText(screen.getByLabelText('Email'), 'unknown@example.com');
    await fireEvent.press(screen.getByText('SEND RESET LINK'));

    expect(await screen.findByText('Check your email')).toBeTruthy();
    expect(screen.getByText(/If an account exists for this email/i)).toBeTruthy();
  });

  test('allows an existing code to be entered without requesting a new recovery email', async () => {
    await renderRecoveryScreen();
    await fireEvent.press(screen.getByText('I ALREADY HAVE A CODE'));
    await fireEvent.changeText(screen.getByLabelText('Email'), 'person@example.com');
    await fireEvent.changeText(screen.getByLabelText('Verification code'), '123456');
    await fireEvent.press(screen.getByText('VERIFY CODE'));

    await waitFor(() => expect(mockVerifyPasswordRecoveryCode).toHaveBeenCalledWith('person@example.com', '123456'));
    expect(mockRequestPasswordReset).not.toHaveBeenCalled();
  });

  test('does not complete recovery navigation when sign-out fails', async () => {
    const onComplete = jest.fn();
    useAuth.mockReturnValue({
      recoverSessionFromUrl: jest.fn(),
      requestPasswordReset: jest.fn(),
      updatePassword: jest.fn().mockResolvedValue({ error: null }),
      hasVerifiedRecoveryIdentity: jest.fn().mockResolvedValue(true),
      signOut: jest.fn().mockResolvedValue({ error: new Error('sign out failed') }),
    });
    const view = await render(
      <AuthResetPasswordScreen
        verifiedRecoveryIdentity={{ userId: 'u', email: 'person@example.com', verifiedAt: Date.now(), passwordUpdated: false }}
        onComplete={onComplete}
        onBack={jest.fn()}
      />
    );
    await fireEvent.changeText(view.getByLabelText('New password'), 'Newpass1!');
    await fireEvent.changeText(view.getByLabelText('Confirm new password'), 'Newpass1!');
    await fireEvent.press(view.getByText('SAVE NEW PASSWORD'));
    await view.findByText('Your password was changed successfully.');
    await fireEvent.press(view.getByText('GO TO SIGN IN'));
    expect(await view.findByText('The session was not safely closed. Try again.')).toBeTruthy();
    expect(onComplete).not.toHaveBeenCalled();
  });
});
