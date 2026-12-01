import { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { authCopy } from './authCopy';
import { useLanguage } from '../i18n/LanguageContext';
import { useTheme } from '../theme/ThemeContext';

const languages = [
  { code: 'en', name: 'English' },
  { code: 'bg', name: 'Български' },
  { code: 'it', name: 'Italiano' },
];

export default function AuthLanguageSelector({ compact = false }) {
  const { language, setLanguage } = useLanguage();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const copy = authCopy[language] ?? authCopy.en;

  if (!compact) {
    return (
      <View style={styles.row} accessibilityLabel={copy.languageSelectorLabel}>
        {languages.map(({ code }) => {
          const active = language === code;
          return (
            <Pressable
              key={code}
              accessibilityRole="button"
              accessibilityLabel={authCopy[code].languageName}
              accessibilityState={{ selected: active }}
              onPress={() => setLanguage(code)}
              style={[styles.button, active && styles.buttonActive]}
            >
              <Text style={[styles.text, active && styles.textActive]}>{code.toUpperCase()}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy.languageControlLabel}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
        style={styles.compactButton}
      >
        <View style={styles.globe} accessible={false}><View style={styles.globeMeridian} /><View style={styles.globeEquator} /></View>
        <Text style={styles.compactCode}>{language.toUpperCase()}</Text>
        <Text style={styles.chevron} accessible={false}>⌄</Text>
      </Pressable>
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.dismissLanguageMenu}
            onPress={() => setOpen(false)}
            style={styles.scrim}
          />
          <View style={styles.menu} accessibilityRole="menu">
            <Text style={styles.menuTitle}>{copy.languageSelectorLabel}</Text>
            {languages.map(({ code, name }) => {
              const active = language === code;
              return (
                <Pressable
                  key={code}
                  accessibilityRole="button"
                  accessibilityLabel={authCopy[code].languageName}
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setLanguage(code);
                    setOpen(false);
                  }}
                  style={[styles.option, active && styles.optionActive]}
                >
                  <Text style={[styles.optionText, active && styles.optionTextActive]}>{name}</Text>
                  {active && <Text style={styles.checkmark} accessible={false}>✓</Text>}
                </Pressable>
              );
            })}
          </View>
        </View>
      </Modal>
    </>
  );
}

function createStyles(colors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 8 },
    button: { minWidth: 46, minHeight: 44, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSoft, alignItems: 'center', justifyContent: 'center' },
    buttonActive: { borderColor: colors.gold, backgroundColor: colors.activeSurface },
    text: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
    textActive: { color: colors.gold },
    compactButton: { minHeight: 44, minWidth: 76, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSoft },
    globe: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
    globeMeridian: { position: 'absolute', width: 8, height: 14, borderRadius: 6, borderWidth: 1, borderColor: colors.gold },
    globeEquator: { width: 12, height: 1, backgroundColor: colors.gold },
    compactCode: { color: colors.text, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 },
    chevron: { color: colors.gold, fontSize: 15, marginTop: -4 },
    modalRoot: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
    scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.68)' },
    menu: { width: '100%', maxWidth: 340, padding: 18, borderRadius: 18, borderWidth: 1, borderColor: colors.gold, backgroundColor: colors.surface },
    menuTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 10 },
    option: { minHeight: 48, borderRadius: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    optionActive: { backgroundColor: colors.activeSurface },
    optionText: { color: colors.textSoft, fontSize: 16 },
    optionTextActive: { color: colors.gold, fontWeight: '700' },
    checkmark: { color: colors.gold, fontSize: 18, fontWeight: '800' },
  });
}