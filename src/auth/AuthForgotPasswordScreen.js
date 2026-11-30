import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Linking from 'expo-linking';
import { SafeAreaView } from 'react-native-safe-area-context';

import USGProgressBar from '../components/USGProgressBar';
import { useLanguage } from '../i18n/LanguageContext';
import { radius, spacing } from '../styles/usgTheme';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from './AuthContext';
import AuthLanguageSelector from './AuthLanguageSelector';
import { isEmailValid } from './authValidation';

const copy = {
  bg: {
    back: '← НАЗАД',
    brand: 'USG CORSO',
    title: 'Забравена парола',
    text: 'Въведи имейла на акаунта си. Ще получиш линк за задаване на нова парола.',
    email: 'Имейл',
    emailRequired: 'Въведи имейл адрес.',
    emailInvalid: 'Въведи валиден имейл адрес.',
    send: 'ИЗПРАТИ ЛИНК',
    sending: 'Изпращаме recovery email…',
    sentTitle: 'Провери имейла си',
    sentText: 'Ако има акаунт с този имейл, ще получиш съобщение за възстановяване с линк и код. Линкът и кодът са еднократни.',
    error: 'Линкът не можа да бъде изпратен. Опитай отново.',
    codeText: 'Можеш да използваш линка или да въведеш кода от имейла тук. Кодът може да бъде въведен и на друго устройство.',
    code: 'Код за потвърждение',
    verify: 'ПОТВЪРДИ КОДА',
    verifying: 'Проверяваме кода…',
    codeError: 'Кодът е невалиден, изтекъл или вече използван. Провери имейла и опитай отново или поискай нов код.',
    networkError: 'Няма връзка със сървъра. Провери интернет връзката и опитай отново.',
    resendCode: 'ИЗПРАТИ НОВ КОД',
    resendWait: 'Можеш да поискаш нов код след {seconds} сек.',
    cancel: 'ОТМЕНИ',
    alreadyHaveCode: 'ВЕЧЕ ИМАМ КОД',
    codeIntro: 'Въведи имейла и кода, които вече получи. Това няма да изпрати ново писмо.',
    requestNewCode: 'ИЗПРАТИ НОВ КОД',
    interrupted: 'Предишното възстановяване е прекъснато. Потвърди кода отново или поискай нов код.',
    storageUnavailable: 'Не можем безопасно да възстановим състоянието. Опитай отново или се свържи с поддръжката.',
    legacyLinkRequiresCode: 'Отвори връзката от имейла, но този формат не доказва самостоятелно, че е recovery. Потвърди кода от същия имейл, за да продължиш безопасно.',
    cancelError: 'Сесията не беше затворена безопасно. Опитай отново.',
  },
  en: {
    back: '← BACK',
    brand: 'USG CORSO',
    title: 'Forgot password',
    text: 'Enter your account email. We will send you a link to set a new password.',
    email: 'Email',
    emailRequired: 'Enter your email address.',
    emailInvalid: 'Enter a valid email address.',
    send: 'SEND RESET LINK',
    sending: 'Sending recovery email…',
    sentTitle: 'Check your email',
    sentText: 'If an account exists for this email, you will receive a recovery email with a link and a code. The link and code are one-time options.',
    error: 'The recovery link could not be sent. Try again.',
    codeText: 'You can use the link or enter the email code here. The code can also be entered on another device.',
    code: 'Verification code',
    verify: 'VERIFY CODE',
    verifying: 'Verifying code…',
    codeError: 'The code is invalid, expired or already used. Check the email and try again, or request a new code.',
    networkError: 'We could not reach the server. Check your connection and try again.',
    resendCode: 'SEND A NEW CODE',
    resendWait: 'You can request another code in {seconds}s.',
    cancel: 'CANCEL',
    alreadyHaveCode: 'I ALREADY HAVE A CODE',
    codeIntro: 'Enter the email and code you already received. This will not send another email.',
    requestNewCode: 'REQUEST A NEW CODE',
    interrupted: 'The previous recovery was interrupted. Verify the code again or request a new one.',
    storageUnavailable: 'Recovery state could not be checked safely. Retry or contact support.',
    legacyLinkRequiresCode: 'The email link opened, but this legacy format cannot independently prove recovery. Verify the code from that email to continue safely.',
    cancelError: 'The session was not safely closed. Try again.',
  },
  it: {
    back: '← INDIETRO',
    brand: 'USG CORSO',
    title: 'Password dimenticata',
    text: 'Inserisci l’email del tuo account. Riceverai un link per impostare una nuova password.',
    email: 'Email',
    emailRequired: 'Inserisci il tuo indirizzo email.',
    emailInvalid: 'Inserisci un indirizzo email valido.',
    send: 'INVIA LINK',
    sending: 'Invio email di recupero…',
    sentTitle: 'Controlla la tua email',
    sentText: 'Se esiste un account con questa email, riceverai un’email di recupero con link e codice. Il link e il codice sono opzioni monouso.',
    error: 'Impossibile inviare il link di recupero. Riprova.',
    codeText: 'Puoi usare il link oppure inserire qui il codice ricevuto via email. Il codice può essere inserito anche su un altro dispositivo.',
    code: 'Codice di verifica',
    verify: 'VERIFICA CODICE',
    verifying: 'Verifica del codice…',
    codeError: 'Il codice non è valido, è scaduto o è già stato usato. Controlla l’email e riprova oppure richiedi un nuovo codice.',
    networkError: 'Impossibile raggiungere il server. Controlla la connessione e riprova.',
    resendCode: 'INVIA UN NUOVO CODICE',
    resendWait: 'Puoi richiedere un nuovo codice tra {seconds}s.',
    cancel: 'ANNULLA',
    alreadyHaveCode: 'HO GIÀ UN CODICE',
    codeIntro: 'Inserisci l’email e il codice che hai già ricevuto. Non verrà inviata una nuova email.',
    requestNewCode: 'INVIA UN NUOVO CODICE',
    interrupted: 'Il recupero precedente è stato interrotto. Verifica di nuovo il codice o richiedine uno nuovo.',
    storageUnavailable: 'Impossibile verificare lo stato di recupero in sicurezza. Riprova o contatta il supporto.',
    legacyLinkRequiresCode: 'Il link email si è aperto, ma questo formato legacy non prova da solo che si tratti di un recupero. Verifica il codice della stessa email per continuare in sicurezza.',
    cancelError: 'La sessione non è stata chiusa in sicurezza. Riprova.',
  },
};

export default function AuthForgotPasswordScreen({
  onBack,
  interrupted = false,
  storageUnavailable = false,
  initialCodeMode = false,
  legacyLinkRequiresCode = false,
}) {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const { requestPasswordReset, verifyPasswordRecoveryCode } = useAuth();
  const labels = copy[language] ?? copy.en;
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [requestError, setRequestError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [codeMode, setCodeMode] = useState(initialCodeMode);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [backBusy, setBackBusy] = useState(false);
  const [backError, setBackError] = useState('');
  const submittingRef = useRef(false);
  const attemptRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      attemptRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function handleSend() {
    if (submittingRef.current) return;
    const cleanEmail = email.trim();

    if (!cleanEmail) {
      setFieldError(labels.emailRequired);
      return;
    }

    if (!isEmailValid(cleanEmail)) {
      setFieldError(labels.emailInvalid);
      return;
    }

    setFieldError('');
    setRequestError('');
    setSubmitting(true);
    submittingRef.current = true;
    const attempt = ++attemptRef.current;

    try {
      const redirectTo = Linking.createURL('reset-password');
      const { error } = await requestPasswordReset(cleanEmail, redirectTo);

      if (!mountedRef.current || attempt !== attemptRef.current) return;

      if (error) {
        setRequestError(labels.error);
        return;
      }

      setSent(true);
      setCodeMode(true);
      setCode('');
      setCodeError('');
      setCooldown(60);
    } catch {
      if (mountedRef.current && attempt === attemptRef.current) setRequestError(labels.error);
    } finally {
      submittingRef.current = false;
      if (mountedRef.current && attempt === attemptRef.current) setSubmitting(false);
    }
  }

  async function handleVerify() {
    if (submittingRef.current) return;
    const cleanEmail = email.trim();
    const cleanCode = code.replace(/\s/g, '');
    if (!cleanEmail || !isEmailValid(cleanEmail) || !/^\d+$/.test(cleanCode)) {
      setCodeError(labels.codeError);
      return;
    }
    submittingRef.current = true;
    const attempt = ++attemptRef.current;
    setCodeError('');
    setVerifying(true);
    try {
      const { error } = await verifyPasswordRecoveryCode(cleanEmail, cleanCode);
      if (!mountedRef.current || attempt !== attemptRef.current) return;
      if (error) setCodeError(error.name === 'RecoveryNetworkError' ? labels.networkError : labels.codeError);
    } catch {
      if (mountedRef.current && attempt === attemptRef.current) setCodeError(labels.networkError);
    } finally {
      submittingRef.current = false;
      if (mountedRef.current && attempt === attemptRef.current) setVerifying(false);
    }
  }

  async function handleBack() {
    if (backBusy || submittingRef.current) return;
    setBackBusy(true);
    setBackError('');
    try {
      const result = await onBack?.();
      if (result?.error && mountedRef.current) setBackError(labels.cancelError);
    } catch {
      if (mountedRef.current) setBackError(labels.cancelError);
    } finally {
      if (mountedRef.current) setBackBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        >
          <AuthLanguageSelector />

          <View style={styles.card}>
            <Pressable onPress={handleBack} disabled={submitting || verifying || backBusy}>
              <Text style={styles.back}>{labels.back}</Text>
            </Pressable>

            <Text style={styles.brand}>{labels.brand}</Text>
            <Text style={styles.title}>{labels.title}</Text>

            {interrupted ? (
              <Text style={styles.error}>
                {storageUnavailable ? labels.storageUnavailable : labels.interrupted}
              </Text>
            ) : null}
            {backError ? <Text style={styles.error}>{backError}</Text> : null}

            {codeMode || interrupted ? (
              <>
                {legacyLinkRequiresCode ? <Text style={styles.error}>{labels.legacyLinkRequiresCode}</Text> : null}
                {sent ? (
                  <>
                    <Text style={styles.successTitle}>{labels.sentTitle}</Text>
                    <Text style={styles.text}>{labels.sentText}</Text>
                    {requestError ? <Text style={styles.error}>{requestError}</Text> : null}
                  </>
                ) : (
                  <Text style={styles.text}>{labels.codeIntro}</Text>
                )}
                {submitting ? <USGProgressBar label={labels.sending} /> : null}
                <Text style={styles.text}>{labels.codeText}</Text>
                <Text style={styles.label}>{labels.email}</Text>
                <TextInput
                  value={email}
                  accessibilityLabel={labels.email}
                  onChangeText={(value) => {
                    setEmail(value);
                    setFieldError('');
                    setCodeError('');
                    setRequestError('');
                  }}
                  style={[styles.input, fieldError && styles.inputError]}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  editable={!submitting && !verifying}
                />
                {fieldError ? <Text style={styles.error}>{fieldError}</Text> : null}
                <Text style={styles.label}>{labels.code}</Text>
                <TextInput
                  value={code}
                  onChangeText={(value) => {
                    setCode(value.replace(/[^0-9]/g, ''));
                    setCodeError('');
                  }}
                  style={[styles.input, codeError && styles.inputError]}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  editable={!verifying && !submitting}
                  accessibilityLabel={labels.code}
                />
                {codeError ? <Text style={styles.error}>{codeError}</Text> : null}
                {verifying ? (
                  <USGProgressBar label={labels.verifying} />
                ) : (
                  <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={handleVerify} disabled={submitting}>
                    <Text style={styles.primaryText}>{labels.verify}</Text>
                  </Pressable>
                )}
                {cooldown > 0 ? (
                  <Text style={styles.text}>{labels.resendWait.replace('{seconds}', String(cooldown))}</Text>
                ) : submitting ? null : (
                  <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={handleSend} disabled={verifying}>
                    <Text style={styles.secondaryText}>{labels.requestNewCode}</Text>
                  </Pressable>
                )}
                <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={handleBack} disabled={submitting || verifying || backBusy}>
                  <Text style={styles.secondaryText}>{labels.cancel}</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.text}>{labels.text}</Text>

                <Text style={styles.label}>{labels.email}</Text>
                <TextInput
                  value={email}
                  accessibilityLabel={labels.email}
                  onChangeText={(value) => {
                    setEmail(value);
                    setFieldError('');
                    setRequestError('');
                  }}
                  style={[styles.input, fieldError && styles.inputError]}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  editable={!submitting}
                />

                {fieldError ? (
                  <Text style={styles.error}>{fieldError}</Text>
                ) : null}

                {requestError ? (
                  <Text style={styles.error}>{requestError}</Text>
                ) : null}

                {submitting ? (
                  <USGProgressBar label={labels.sending} />
                ) : (
                  <>
                    <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={handleSend}>
                      <Text style={styles.primaryText}>{labels.send}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={() => {
                      setCodeMode(true);
                      setCodeError('');
                      setFieldError('');
                    }}>
                      <Text style={styles.secondaryText}>{labels.alreadyHaveCode}</Text>
                    </Pressable>
                  </>
                )}
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(colors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      flexGrow: 1,
      justifyContent: 'flex-start',
      padding: spacing.md,
      paddingTop: 24,
      paddingBottom: 220,
    },
    card: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: 24,
    },
    back: {
      color: colors.goldSoft,
      fontSize: 11,
      fontWeight: '700',
      marginBottom: 16,
    },
    brand: {
      color: colors.goldSoft,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 3,
      textAlign: 'center',
      marginBottom: 10,
    },
    title: {
      color: colors.text,
      fontSize: 27,
      fontWeight: '700',
      textAlign: 'center',
      marginBottom: 16,
    },
    text: {
      color: colors.textSoft,
      fontSize: 13,
      lineHeight: 20,
      textAlign: 'center',
      marginBottom: 20,
    },
    successTitle: {
      color: colors.gold,
      fontSize: 17,
      fontWeight: '700',
      textAlign: 'center',
      marginTop: 8,
      marginBottom: 10,
    },
    label: {
      color: colors.textSoft,
      fontSize: 12,
      fontWeight: '600',
      marginBottom: 8,
    },
    input: {
      minHeight: 48,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceSoft,
      color: colors.text,
      paddingHorizontal: 14,
      fontSize: 14,
    },
    inputError: {
      borderColor: '#b85c5c',
    },
    error: {
      color: '#d97b7b',
      fontSize: 11,
      lineHeight: 16,
      marginTop: 7,
      textAlign: 'center',
    },
    primaryButton: {
      minHeight: 50,
      borderRadius: radius.md,
      backgroundColor: colors.gold,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 22,
    },
    primaryText: {
      color: colors.background,
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 1,
    },
    secondaryButton: {
      minHeight: 48,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.gold,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 10,
    },
    secondaryText: {
      color: colors.gold,
      fontSize: 12,
      fontWeight: '800',
    },
  });
}
