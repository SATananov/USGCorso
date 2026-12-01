import { useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLanguage } from '../i18n/LanguageContext';
import { radius, spacing } from '../styles/usgTheme';
import { useTheme } from '../theme/ThemeContext';
import { authCopy } from './authCopy';
import AuthLanguageSelector from './AuthLanguageSelector';
import AuthWelcomeCarousel from './AuthWelcomeCarousel';

const softUniLogo = require('../../assets/icons/softuni-mark-orange.png');
const features = [
  { icon: require('../../assets/icons/my-corso.png'), title: 'myCorsoFeature', body: 'myCorsoFeatureText' },
  { icon: require('../../assets/icons/corso-friendly.png'), title: 'friendlyFeature', body: 'friendlyFeatureText' },
  { icon: require('../../assets/icons/knowledge.png'), title: 'knowledgeFeature', body: 'knowledgeFeatureText' },
  { icon: require('../../assets/icons/community.png'), title: 'communityFeature', body: 'communityFeatureText' },
];

export default function AuthWelcomeScreen({ onLogin, onRegister, onContinueGuest, onAboutUSG, onSoftUniDemo }) {
  const { language } = useLanguage();
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const copy = authCopy[language] ?? authCopy.en;
  const styles = useMemo(() => createStyles(colors), [colors]);
  const scrollRef = useRef(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const singleColumn = width < 380 || fontScale > 1.15;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScrollView
        ref={scrollRef}
        testID="welcome-scroll-view"
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, 16) + 28 }]}
        showsVerticalScrollIndicator={false}
        onScroll={(event) => {
          const visible = event.nativeEvent.contentOffset.y > 220;
          setShowBackToTop((current) => current === visible ? current : visible);
        }}
        scrollEventThrottle={16}
      >
        <View style={styles.identityHeader}>
          <View style={styles.identityTopRow}>
            <Text style={styles.brand}>{copy.brand}</Text>
            <AuthLanguageSelector compact />
          </View>
          <View style={styles.identityCopy}>
            <Text style={styles.title}>{copy.welcomeTitle}</Text>
            <Text style={styles.tagline}>{copy.welcomeTagline}</Text>
            <Text style={styles.body}>{copy.welcomeText}</Text>
          </View>
        </View>

        <AuthWelcomeCarousel colors={colors} />

        <View style={styles.featuresSection}>
          <Text style={styles.sectionTitle}>{copy.featuresTitle}</Text>
          <View style={[styles.featureGrid, singleColumn && styles.featureGridSingle]}>
            {features.map((feature) => (
              <View
                key={feature.title}
                accessible
                accessibilityRole="summary"
                accessibilityLabel={`${copy[feature.title]}: ${copy[feature.body]}`}
                style={[styles.featureCard, singleColumn && styles.featureCardSingle]}
              >
                <Image source={feature.icon} style={styles.featureIcon} resizeMode="contain" accessible={false} />
                <View style={styles.featureText}>
                  <Text style={styles.featureTitle}>{copy[feature.title]}</Text>
                  <Text style={styles.featureBody}>{copy[feature.body]}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        <View testID="welcome-actions-card" style={styles.actionsCard}>
          <Pressable testID="welcome-login" accessibilityRole="button" style={styles.primaryButton} onPress={onLogin}>
            <View style={styles.primaryIconRing}><View style={styles.loginArrowLine} /><View style={styles.loginArrowHead} /></View>
            <Text style={styles.primaryText}>{copy.signIn}</Text>
          </Pressable>
          <Pressable testID="welcome-register" accessibilityRole="button" style={styles.secondaryButton} onPress={onRegister}>
            <View style={styles.secondaryIconRing}><View style={styles.plusHorizontal} /><View style={styles.plusVertical} /></View>
            <Text style={styles.secondaryText}>{copy.createAccount}</Text>
          </Pressable>
          <Pressable testID="welcome-guest" accessibilityRole="button" style={styles.guestButton} onPress={onContinueGuest}>
            <View style={styles.guestIconRing}><View style={styles.guestIconDiamond} /></View>
            <Text style={styles.guestButtonText}>{copy.continueGuest}</Text>
          </Pressable>
          <Text style={styles.guestHint}>{copy.guestHint}</Text>
        </View>

        <Pressable
          testID="welcome-softuni-demo"
          accessibilityRole="button"
          accessibilityLabel={copy.demoAccessibilityLabel}
          onPress={onSoftUniDemo}
          style={[styles.demoButton, styles.demoAfterActions]}
        >
          <Image source={softUniLogo} style={styles.softUniLogo} resizeMode="contain" accessible={false} />
          <View style={styles.demoMessage}>
            <Text style={styles.demoTitle}>{copy.demoTitle}</Text>
            <Text style={styles.demoSubtitle}>{copy.demoSubtitle}</Text>
          </View>
          <Text style={styles.demoArrow} accessible={false}>→</Text>
        </Pressable>

        <View style={styles.aboutSection}>
          <Pressable testID="welcome-about" accessibilityRole="button" style={styles.aboutButton} onPress={onAboutUSG}>
            <Text style={styles.aboutButtonText}>{copy.whatIsUsg}</Text>
            <Text style={styles.aboutArrow} accessible={false}>→</Text>
          </Pressable>
          <Text style={styles.aboutHint}>{copy.aboutHint}</Text>
        </View>

        {showBackToTop && (
          <View style={styles.scrollTopRow}>
            <Pressable
              testID="welcome-scroll-to-top"
              accessibilityRole="button"
              accessibilityLabel={copy.scrollToTop}
              onPress={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
              style={styles.scrollTopButton}
            >
              <Text style={styles.scrollTopText} accessible={false}>↑</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function createStyles(colors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1, padding: spacing.md },
    identityHeader: { paddingHorizontal: 4, paddingTop: 4 },
    identityTopRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    identityCopy: { flex: 1, minWidth: 0, alignSelf: 'stretch' },
    brand: { color: colors.goldSoft, fontSize: 11, fontWeight: '800', letterSpacing: 2.5 },
    title: { color: colors.text, fontSize: 26, lineHeight: 32, fontWeight: '800', marginTop: 4, textAlign: 'center' },
    tagline: { color: colors.gold, fontSize: 14, lineHeight: 20, fontWeight: '700', marginTop: 4, textAlign: 'center' },
    body: { color: colors.textSoft, fontSize: 13, lineHeight: 19, marginTop: 6, textAlign: 'center' },
    featuresSection: { marginBottom: 14 },
    sectionTitle: { color: colors.goldSoft, fontSize: 15, lineHeight: 21, fontWeight: '800', marginBottom: 8 },
    featureGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
    featureGridSingle: { flexDirection: 'column' },
    featureCard: { flexBasis: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 64, padding: 9, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    featureCardSingle: { flexBasis: 'auto', width: '100%' },
    featureIcon: { width: 27, height: 27 },
    featureText: { flex: 1, minWidth: 0 },
    featureTitle: { color: colors.gold, fontSize: 13, lineHeight: 18, fontWeight: '800' },
    featureBody: { color: colors.textSoft, fontSize: 12, lineHeight: 16, marginTop: 1 },
    actionsCard: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: 14, marginBottom: 14 },
    primaryButton: { minHeight: 50, borderRadius: radius.md, backgroundColor: colors.gold, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 18 },
    primaryText: { color: colors.background, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
    primaryIconRing: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: colors.background, alignItems: 'center', justifyContent: 'center' },
    loginArrowLine: { width: 9, height: 2, borderRadius: 1, backgroundColor: colors.background, marginLeft: -2 },
    loginArrowHead: { position: 'absolute', right: 5, width: 6, height: 6, borderTopWidth: 2, borderRightWidth: 2, borderColor: colors.background, transform: [{ rotate: '45deg' }] },
    secondaryButton: { minHeight: 50, borderRadius: radius.md, borderWidth: 1, borderColor: colors.gold, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, marginTop: 8, gap: 10 },
    secondaryText: { color: colors.gold, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
    secondaryIconRing: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
    plusHorizontal: { width: 9, height: 1, backgroundColor: colors.gold },
    plusVertical: { position: 'absolute', width: 1, height: 9, backgroundColor: colors.gold },
    guestButton: { minHeight: 52, borderRadius: radius.md, borderWidth: 1, borderColor: colors.goldSoft, backgroundColor: colors.surfaceSoft, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 54, marginTop: 8 },
    guestButtonText: { color: colors.gold, fontSize: 12, fontWeight: '800', letterSpacing: 0.7, textAlign: 'center' },
    guestIconRing: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: colors.gold, position: 'absolute', left: 14, alignItems: 'center', justifyContent: 'center' },
    guestIconDiamond: { width: 7, height: 7, borderWidth: 1, borderColor: colors.gold, transform: [{ rotate: '45deg' }] },
    guestHint: { color: colors.textMuted, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 7 },
    demoButton: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.gold, backgroundColor: '#251B0D' },
    demoAfterActions: { marginBottom: 0 },
    softUniLogo: { width: 54, height: 34 },
    demoMessage: { flex: 1, alignItems: 'flex-start' },
    demoTitle: { color: colors.gold, fontSize: 16, lineHeight: 21, fontWeight: '900' },
    demoSubtitle: { color: colors.gold, fontSize: 10, lineHeight: 15, fontWeight: '800', letterSpacing: 0.4, marginTop: 1 },
    demoArrow: { color: colors.gold, fontSize: 22, fontWeight: '700', paddingHorizontal: 4 },
    aboutSection: { marginTop: 16, marginBottom: 8 },
    aboutButton: { minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, flexDirection: 'row', gap: 8 },
    aboutButtonText: { color: colors.gold, fontSize: 12, fontWeight: '900', letterSpacing: 0.7 },
    aboutArrow: { color: colors.gold, fontSize: 18, fontWeight: '700' },
    aboutHint: { color: colors.textMuted, fontSize: 11, lineHeight: 16, textAlign: 'center', marginTop: 6 },
    scrollTopRow: { alignItems: 'flex-end', marginTop: 8, paddingRight: 2 },
    scrollTopButton: { minWidth: 44, minHeight: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.gold, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    scrollTopText: { color: colors.gold, fontSize: 24, lineHeight: 28, fontWeight: '900' },
  });
}