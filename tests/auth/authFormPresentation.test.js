import { StyleSheet } from 'react-native';
import { fireEvent, render, screen, within } from '@testing-library/react-native';

const mockLanguage = { current: 'en', setLanguage: jest.fn() };
const mockAuth = {
  signIn: jest.fn(), signUp: jest.fn(), startGoogleSignIn: jest.fn(), cancelGoogleSignIn: jest.fn(),
  clearGoogleAuthCallbackError: jest.fn(), googleAuthEnabled: false, googleAuthPending: null,
  googleAuthStorageUnavailable: false, googleAuthCallbackError: null,
};
jest.mock('../../src/i18n/LanguageContext', () => ({
  useLanguage: () => ({ language: mockLanguage.current, setLanguage: mockLanguage.setLanguage }),
}));
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => mockAuth }));

import AuthFormScreen from '../../src/auth/AuthFormScreen';
import { authCopy } from '../../src/auth/authCopy';

describe('Authentication presentation', () => {
  const actions = () => ({ onBack: jest.fn(), onSwitch: jest.fn(), onForgotPassword: jest.fn(), onRegistered: jest.fn() });

  beforeEach(() => {
    mockLanguage.current = 'en';
    mockLanguage.setLanguage.mockClear();
    mockAuth.signIn.mockReset().mockResolvedValue({ error: null });
    mockAuth.signUp.mockReset().mockResolvedValue({ data: { user: { identities: [{ id: 'new-user' }] }, session: null }, error: null });
    mockAuth.startGoogleSignIn.mockReset();
    mockAuth.cancelGoogleSignIn.mockReset();
    mockAuth.clearGoogleAuthCallbackError.mockReset();
  });

  test.each([
    ['en', 'Sign in with Google', 'Coming soon', 'or', 'Welcome back'],
    ['bg', 'Вход с Google', 'Очаквайте скоро', 'или', 'Добре дошъл обратно'],
    ['it', 'Accedi con Google', 'Prossimamente', 'oppure', 'Bentornato'],
  ])('inherits %s and shows localized disabled Google presentation', async (language, googleLabel, status, separator, heading) => {
    mockLanguage.current = language;
    await render(<AuthFormScreen mode="login" {...actions()} />);
    expect(screen.getByText(heading)).toBeTruthy();
    expect(screen.getByText(googleLabel)).toBeTruthy();
    expect(screen.getByText(status)).toBeTruthy();
    expect(screen.getByText(separator)).toBeTruthy();
    const google = screen.getByTestId('auth-google-button');
    expect(google.props.accessibilityLabel).toBe(`${googleLabel}. ${status}`);
    expect(google.props.accessibilityState.disabled).toBe(true);
    expect(screen.getByText(authCopy[language].email)).toBeTruthy();
  });

  test.each(['login', 'register'])('%s inherits language without a repeated selector and keeps Back', async (mode) => {
    mockLanguage.current = 'it';
    const props = actions();
    await render(<AuthFormScreen mode={mode} {...props} />);
    expect(screen.queryByLabelText('English')).toBeNull();
    expect(screen.queryByLabelText('Български')).toBeNull();
    expect(screen.queryByLabelText('Italiano')).toBeNull();
    expect(screen.getByTestId('auth-google-button').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByText(/INDIETRO/)).toBeTruthy();
    await fireEvent.press(screen.getByText(/INDIETRO/));
    expect(props.onBack).toHaveBeenCalledTimes(1);
  });

  test('keeps Login primary, then separator, disabled Google, then registration action', async () => {
    const { toJSON } = await render(<AuthFormScreen mode="login" {...actions()} />);
    const tree = JSON.stringify(toJSON());
    const positions = ['auth-primary-submit', 'auth-google-separator', 'auth-google-button', 'auth-switch-row'].map((id) => tree.indexOf(id));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(screen.getByText('Forgot password?')).toBeTruthy();
  });

  test('keeps the original icon within a dark gold secondary Google control', async () => {
    await render(<AuthFormScreen mode="login" {...actions()} />);
    const control = screen.getByTestId('auth-google-button');
    expect(within(control).getByTestId('auth-google-icon')).toBeTruthy();
    expect(within(control).getByText('Sign in with Google')).toBeTruthy();
    expect(within(control).getByText('Coming soon')).toBeTruthy();
    expect(control.props.accessibilityState.disabled).toBe(true);
    expect(control.props.accessibilityState.disabled).toBe(true);
    const styleProp = control.props.style;
    const googleStyle = StyleSheet.flatten(typeof styleProp === 'function' ? styleProp({ pressed: false }) : styleProp);
    expect(googleStyle.backgroundColor).not.toBe('#FFFFFF');
    expect(googleStyle.borderRadius).toBeGreaterThan(0);
    expect(googleStyle.borderColor).toBe('#333333');
    const icon = within(control).getByTestId('auth-google-icon');
    expect(StyleSheet.flatten(icon.props.style)).toMatchObject({ width: 28, height: 28, resizeMode: 'contain' });
    expect(StyleSheet.flatten(icon.props.style).position).toBeUndefined();
  });

  test('pressing disabled Google does not invoke OAuth', async () => {
    await render(<AuthFormScreen mode="login" {...actions()} />);
    await fireEvent.press(screen.getByTestId('auth-google-button'));
    expect(mockAuth.startGoogleSignIn).not.toHaveBeenCalled();
  });

  test('preserves login submission and password recovery action', async () => {
    const props = actions();
    await render(<AuthFormScreen mode="login" {...props} />);
    await fireEvent.changeText(screen.getByLabelText(authCopy.en.email), 'person@example.com');
    await fireEvent.changeText(screen.getByLabelText(authCopy.en.password), 'Secret!23');
    await fireEvent.press(screen.getByText('SIGN IN'));
    expect(mockAuth.signIn).toHaveBeenCalledWith('person@example.com', 'Secret!23');
    await fireEvent.press(screen.getByText('Forgot password?'));
    expect(props.onForgotPassword).toHaveBeenCalledTimes(1);
  });

  test('preserves registration fields, submission and callback behavior', async () => {
    const props = actions();
    await render(<AuthFormScreen mode="register" {...props} />);
    await fireEvent.changeText(screen.getByLabelText(authCopy.en.email), 'new@example.com');
    await fireEvent.changeText(screen.getByLabelText(authCopy.en.password), 'Secret!23');
    await fireEvent.changeText(screen.getByLabelText(authCopy.en.confirmPassword), 'Secret!23');
    await fireEvent.press(screen.getByText('CREATE ACCOUNT'));
    expect(mockAuth.signUp).toHaveBeenCalledWith('new@example.com', 'Secret!23');
    expect(props.onRegistered).toHaveBeenCalledTimes(1);
  });
});