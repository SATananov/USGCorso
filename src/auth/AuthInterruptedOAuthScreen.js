import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useLanguage } from '../i18n/LanguageContext';
import { useTheme } from '../theme/ThemeContext';

const copy = {
  bg: {
    title: 'Прекъснат вход с Google',
    body: 'Не можем да потвърдим дали предишният вход е завършил безопасно. Сесията остава заключена, докато не приключи проверката или не затворим локално прекъснатия вход.',
    storage: 'Локалното състояние за проверка не може да бъде прочетено. Опитай безопасно затваряне отново.',
    action: 'ЗАТВОРИ ПРЕКЪСНАТИЯ ВХОД',
    working: 'Проверяваме и затваряме локалната сесия…',
    error: 'Не успяхме безопасно да затворим състоянието. Провери връзката със съхранението и опитай отново.',
  },
  en: {
    title: 'Interrupted Google sign-in',
    body: 'We cannot confirm that the previous sign-in completed safely. The session stays locked until verification completes or the interrupted local sign-in is safely closed.',
    storage: 'The local verification state could not be read. Retry safe cancellation.',
    action: 'CLOSE INTERRUPTED SIGN-IN',
    working: 'Checking and closing the local session…',
    error: 'We could not safely close this state. Check storage availability and try again.',
  },
  it: {
    title: 'Accesso Google interrotto',
    body: 'Non possiamo confermare che il precedente accesso sia terminato in sicurezza. La sessione resta bloccata finché la verifica non termina o l’accesso locale interrotto non viene chiuso in sicurezza.',
    storage: 'Impossibile leggere lo stato di verifica locale. Riprova la cancellazione sicura.',
    action: 'CHIUDI ACCESSO INTERROTTO',
    working: 'Verifica e chiusura della sessione locale…',
    error: 'Impossibile chiudere lo stato in sicurezza. Controlla la disponibilità dello storage e riprova.',
  },
};

export default function AuthInterruptedOAuthScreen({ storageUnavailable = false, onCancel }) {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const labels = copy[language] ?? copy.en;
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function cancel() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await onCancel?.();
      if (result?.error) setError(labels.error);
    } catch {
      setError(labels.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.brand}>USG CORSO</Text>
        <Text style={styles.title}>{labels.title}</Text>
        <Text style={styles.body}>{storageUnavailable ? labels.storage : labels.body}</Text>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Pressable accessibilityRole="button" onPress={cancel} disabled={busy} style={styles.button}>
          {busy ? <ActivityIndicator color={colors.background} /> : <Text style={styles.buttonText}>{labels.action}</Text>}
        </Pressable>
        {busy ? <Text style={styles.working}>{labels.working}</Text> : null}
      </View>
    </SafeAreaView>
  );
}

function createStyles(colors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    content: { flex: 1, justifyContent: 'center', paddingHorizontal: 28, paddingVertical: 24 },
    brand: { color: colors.gold, fontSize: 13, fontWeight: '800', letterSpacing: 4, textAlign: 'center', marginBottom: 22 },
    title: { color: colors.text, fontSize: 24, fontWeight: '800', textAlign: 'center', marginBottom: 14 },
    body: { color: colors.textSoft, fontSize: 15, lineHeight: 23, textAlign: 'center', marginBottom: 20 },
    error: { color: colors.danger || '#D94B4B', fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 14 },
    button: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.gold, paddingHorizontal: 18 },
    buttonText: { color: colors.background, fontSize: 13, fontWeight: '800', letterSpacing: 0.5, textAlign: 'center' },
    working: { color: colors.textSoft, fontSize: 13, textAlign: 'center', marginTop: 12 },
  });
}