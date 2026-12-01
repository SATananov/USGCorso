import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

const mockLanguage = { current: 'en', setLanguage: jest.fn() };
jest.mock('../../src/i18n/LanguageContext', () => ({
  useLanguage: () => ({ language: mockLanguage.current, setLanguage: mockLanguage.setLanguage }),
}));

import AuthWelcomeScreen from '../../src/auth/AuthWelcomeScreen';
import { authCopy } from '../../src/auth/authCopy';

describe('Welcome experience', () => {
  const actions = () => ({
    onLogin: jest.fn(),
    onRegister: jest.fn(),
    onContinueGuest: jest.fn(),
    onAboutUSG: jest.fn(),
    onSoftUniDemo: jest.fn(),
  });

  beforeEach(() => {
    mockLanguage.current = 'en';
    mockLanguage.setLanguage.mockClear();
  });

  test.each([
    ['en', 'Everything for your Cane Corso.', 'Knowledge. Care. Community.', 'Dog profiles, useful places, knowledge and community — all in one place.', "What you'll discover", 'My Cane Corso', 'Useful places', 'Knowledge', 'Community'],
    ['bg', 'Всичко за твоя Cane Corso.', 'Познание. Грижа. Общност.', 'Профили, полезни места, знания и общност — всичко на едно място.', 'Какво ще откриеш тук', 'Моят Cane Corso', 'Полезни места', 'Познание', 'Общност'],
    ['it', 'Tutto per il tuo Cane Corso.', 'Conoscenza. Cura. Comunità.', 'Profili, luoghi utili, conoscenze e comunità — tutto in un unico posto.', 'Cosa troverai', 'Il mio Cane Corso', 'Luoghi utili', 'Conoscenza', 'Comunità'],
  ])('shows the approved %s Welcome identity and localized capabilities', async (language, headline, tagline, description, sectionTitle, myCorso, places, knowledge, community) => {
    mockLanguage.current = language;
    await render(<AuthWelcomeScreen {...actions()} />);
    expect(screen.getByText('USG CORSO')).toBeTruthy();
    expect(screen.getByText(headline)).toBeTruthy();
    expect(screen.getByText(tagline)).toBeTruthy();
    expect(screen.getByText(description)).toBeTruthy();
    expect(screen.getByText(sectionTitle)).toBeTruthy();
    expect(screen.getByText(myCorso)).toBeTruthy();
    expect(screen.getByText(places)).toBeTruthy();
    expect(screen.getByText(knowledge)).toBeTruthy();
    expect(screen.getByText(community)).toBeTruthy();
  });

  test.each(['en', 'bg', 'it'])('centers the full-width localized hero text for %s', async (language) => {
    mockLanguage.current = language;
    await render(<AuthWelcomeScreen {...actions()} />);
    const copy = authCopy[language];
    for (const text of [copy.welcomeTitle, copy.welcomeTagline, copy.welcomeText]) {
      expect(StyleSheet.flatten(screen.getByText(text).props.style).textAlign).toBe('center');
    }
  });
  test('preserves the compact accessible gold language control and signed-out language selection', async () => {
    await render(<AuthWelcomeScreen {...actions()} />);
    expect(screen.queryByText('🌐')).toBeNull();
    const control = screen.getByLabelText('Change language');
    expect(control.props.accessibilityRole).toBe('button');
    expect(control.props.accessibilityState.expanded).toBe(false);
    await fireEvent.press(control);
    expect(screen.getByText('English')).toBeTruthy();
    expect(screen.getByText('Български')).toBeTruthy();
    expect(screen.getByText('Italiano')).toBeTruthy();
    await fireEvent.press(screen.getByText('Български'));
    expect(mockLanguage.setLanguage).toHaveBeenCalledWith('bg');
  });

  test('orders Login, Create Account, Guest, SoftUni Demo and About USG exactly once', async () => {
    const { toJSON } = await render(<AuthWelcomeScreen {...actions()} />);
    const tree = JSON.stringify(toJSON());
    const ids = ['welcome-login', 'welcome-register', 'welcome-guest', 'welcome-softuni-demo', 'welcome-about'];
    const positions = ids.map((id) => tree.indexOf(id));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
    expect(screen.getAllByLabelText(authCopy.en.demoAccessibilityLabel)).toHaveLength(1);
  });

  test('preserves all five existing Welcome callbacks', async () => {
    const props = actions();
    await render(<AuthWelcomeScreen {...props} />);
    await fireEvent.press(screen.getByText('SIGN IN'));
    await fireEvent.press(screen.getByText('CREATE ACCOUNT'));
    await fireEvent.press(screen.getByText('CONTINUE AS GUEST'));
    await fireEvent.press(screen.getByLabelText('Open SoftUni exam demonstration'));
    await fireEvent.press(screen.getByText('WHAT IS USG?'));
    expect(props.onLogin).toHaveBeenCalledTimes(1);
    expect(props.onRegister).toHaveBeenCalledTimes(1);
    expect(props.onContinueGuest).toHaveBeenCalledTimes(1);
    expect(props.onSoftUniDemo).toHaveBeenCalledTimes(1);
    expect(props.onAboutUSG).toHaveBeenCalledTimes(1);
  });

  test('preserves accessible descriptions for the four original carousel slides', async () => {
    await render(<AuthWelcomeScreen {...actions()} />);
    const carousel = screen.getByTestId('welcome-carousel');
    await fireEvent(carousel, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 164 } } });
    for (const description of authCopy.en.carouselDescriptions) {
      expect(screen.getAllByLabelText(description).length).toBeGreaterThan(0);
    }
  });

  test('keeps the scroll-to-top control in flow after About USG', async () => {
    const { toJSON } = await render(<AuthWelcomeScreen {...actions()} />);
    await fireEvent.scroll(screen.getByTestId('welcome-scroll-view'), {
      nativeEvent: { contentOffset: { x: 0, y: 250 }, contentSize: { width: 360, height: 1400 }, layoutMeasurement: { width: 360, height: 800 } },
    });
    const control = screen.getByTestId('welcome-scroll-to-top');
    expect(control.props.accessibilityLabel).toBe('Back to top');
    const tree = JSON.stringify(toJSON());
    expect(tree.indexOf('welcome-about')).toBeLessThan(tree.indexOf('welcome-scroll-to-top'));
  });
});