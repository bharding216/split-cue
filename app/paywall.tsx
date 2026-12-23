/**
 * Paywall screen — upgrade to SplitCue Pro.
 *
 * Shows plan options (monthly / annual / lifetime), feature highlights,
 * and purchase buttons. Presented as a modal.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { PACKAGE_TYPE } from 'react-native-purchases';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSubscription } from '../src/contexts/SubscriptionContext';
import { Colors, Spacing, FontSize, BorderRadius } from '../src/constants/theme';

const PRO_FEATURES = [
  'Premium voice coach',
  'Detailed interval HR analysis',
  'Race time predictions',
  'Post-run performance insights',
  'Unlimited cloud history',
  'Priority support',
];

type PlanKey = 'monthly' | 'annual' | 'lifetime';

export default function PaywallScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    tier,
    offerings,
    offeringsLoading,
    purchasePackage,
    restorePurchases,
  } = useSubscription();

  const [loading, setLoading] = useState<'purchase' | 'restore' | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PlanKey>('annual');

  const monthlyPkg = offerings?.current?.availablePackages?.find(
    (p) => p.packageType === PACKAGE_TYPE.MONTHLY,
  );
  const annualPkg = offerings?.current?.availablePackages?.find(
    (p) => p.packageType === PACKAGE_TYPE.ANNUAL,
  );
  const lifetimePkg = offerings?.current?.availablePackages?.find(
    (p) => p.packageType === PACKAGE_TYPE.LIFETIME,
  );

  type PlanDisplay = { priceString: string; price: number } | null;

  const devMonthly: PlanDisplay = __DEV__ && !monthlyPkg ? { priceString: '$4.99', price: 4.99 } : null;
  const devAnnual: PlanDisplay = __DEV__ && !annualPkg ? { priceString: '$24.99', price: 24.99 } : null;
  const devLifetime: PlanDisplay = __DEV__ && !lifetimePkg ? { priceString: '$59.99', price: 59.99 } : null;

  const showMonthly: PlanDisplay = monthlyPkg
    ? { priceString: monthlyPkg.product.priceString, price: monthlyPkg.product.price }
    : devMonthly;
  const showAnnual: PlanDisplay = annualPkg
    ? { priceString: annualPkg.product.priceString, price: annualPkg.product.price }
    : devAnnual;
  const showLifetime: PlanDisplay = lifetimePkg
    ? { priceString: lifetimePkg.product.priceString, price: lifetimePkg.product.price }
    : devLifetime;

  const pkgForPlan = (plan: PlanKey) =>
    plan === 'annual' ? annualPkg : plan === 'lifetime' ? lifetimePkg : monthlyPkg;

  const handlePurchase = async () => {
    const pkg = pkgForPlan(selectedPlan);
    if (!pkg) {
      if (__DEV__) {
        Alert.alert('Dev mode', `Simulated ${selectedPlan} purchase. Use a production build to test real IAP.`);
        return;
      }
      Alert.alert('Error', 'No package available for this plan.');
      return;
    }
    setLoading('purchase');
    const { error } = await purchasePackage(pkg);
    setLoading(null);
    if (error) {
      Alert.alert('Purchase failed', error.message);
    } else {
      router.back();
    }
  };

  const handleRestore = async () => {
    setLoading('restore');
    const { error } = await restorePurchases();
    setLoading(null);
    if (error) {
      Alert.alert('Restore', error.message);
    } else {
      Alert.alert('Restored', 'Your SplitCue Pro access has been restored.');
      router.back();
    }
  };

  if (tier === 'pro') {
    return (
      <View style={styles.container}>
        <View style={styles.centered}>
          <Ionicons name="checkmark-circle" size={48} color={Colors.primary} />
          <Text style={styles.activeTitle}>You're on SplitCue Pro</Text>
          <Text style={styles.activeSubtitle}>
            More control over every run.
          </Text>
          <TouchableOpacity
            style={styles.doneButton}
            onPress={() => router.back()}
            activeOpacity={0.8}
          >
            <Text style={styles.doneButtonText}>Done</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const hasPlans = showMonthly || showAnnual || showLifetime;

  const ctaLabel =
    selectedPlan === 'lifetime'
      ? 'Unlock forever'
      : selectedPlan === 'annual'
        ? 'Subscribe annually'
        : 'Subscribe monthly';

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + Spacing.xl * 2 },
      ]}
    >
      {/* Close button */}
      <TouchableOpacity
        style={styles.closeBtn}
        onPress={() => router.back()}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      >
        <Ionicons name="close" size={28} color={Colors.textSecondary} />
      </TouchableOpacity>

      {/* Header */}
      <Text style={styles.header}>SplitCue Pro</Text>
      <Text style={styles.headerSub}>Your workout. Your pace. Your way.</Text>

      {/* Plan selector */}
      {!offeringsLoading && hasPlans && (
        <View style={styles.planSelector}>
          {showAnnual && (
            <PlanCard
              label="Annual"
              price={`${showAnnual.priceString}/yr`}
              detail={`${(showAnnual.price / 12).toFixed(2)}/mo`}
              badge="Best value"
              selected={selectedPlan === 'annual'}
              onPress={() => setSelectedPlan('annual')}
            />
          )}
          {showMonthly && (
            <PlanCard
              label="Monthly"
              price={`${showMonthly.priceString}/mo`}
              selected={selectedPlan === 'monthly'}
              onPress={() => setSelectedPlan('monthly')}
            />
          )}
          {showLifetime && (
            <PlanCard
              label="Lifetime"
              price={showLifetime.priceString}
              detail="One-time purchase"
              selected={selectedPlan === 'lifetime'}
              onPress={() => setSelectedPlan('lifetime')}
            />
          )}
        </View>
      )}
      {offeringsLoading && (
        <ActivityIndicator
          color={Colors.primary}
          style={{ marginVertical: Spacing.lg }}
        />
      )}

      {/* Pro features */}
      <View style={styles.featuresCard}>
        <Text style={styles.featuresTitle}>Everything in Pro</Text>
        {PRO_FEATURES.map((f) => (
          <View key={f} style={styles.featureRow}>
            <Ionicons name="checkmark" size={16} color={Colors.primary} />
            <Text style={styles.featureText}>{f}</Text>
          </View>
        ))}
      </View>

      {/* Purchase button */}
      <TouchableOpacity
        style={[
          styles.purchaseButton,
          loading === 'purchase' && styles.buttonDisabled,
        ]}
        onPress={handlePurchase}
        disabled={loading != null}
        activeOpacity={0.8}
      >
        {loading === 'purchase' ? (
          <ActivityIndicator color={Colors.black} />
        ) : (
          <Text style={styles.purchaseButtonText}>{ctaLabel}</Text>
        )}
      </TouchableOpacity>

      {/* Restore + terms */}
      <View style={styles.footer}>
        <TouchableOpacity
          onPress={handleRestore}
          disabled={loading != null}
          activeOpacity={0.6}
        >
          <Text style={styles.restoreText}>
            {loading === 'restore' ? 'Restoring…' : 'Restore purchases'}
          </Text>
        </TouchableOpacity>

        {selectedPlan !== 'lifetime' && (
          <Text style={styles.termsText}>
            Payment will be charged to your {Platform.OS === 'ios' ? 'Apple ID' : 'Google account'} at
            confirmation of purchase. Subscription automatically renews unless
            canceled at least 24 hours before the end of the current period.
          </Text>
        )}

        <Text style={styles.legalText}>
          By purchasing, you agree to our{' '}
          <Text
            style={styles.legalLink}
            onPress={() =>
              Linking.openURL('https://www.brandonharding.dev/pacecue/terms')
            }
          >
            Terms of Use
          </Text>{' '}
          and{' '}
          <Text
            style={styles.legalLink}
            onPress={() =>
              Linking.openURL('https://www.brandonharding.dev/pacecue/privacy')
            }
          >
            Privacy Policy
          </Text>
          .
        </Text>
      </View>
    </ScrollView>
  );
}

function PlanCard({
  label,
  price,
  detail,
  badge,
  selected,
  onPress,
}: {
  label: string;
  price: string;
  detail?: string;
  badge?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[styles.planCard, selected && styles.planCardSelected]}
      onPress={onPress}
      activeOpacity={0.8}
    >
      {badge && (
        <View style={styles.planBadge}>
          <Text style={styles.planBadgeText}>{badge}</Text>
        </View>
      )}
      <Text style={[styles.planLabel, selected && styles.planLabelSelected]}>
        {label}
      </Text>
      <Text
        style={[styles.planPrice, selected && styles.planPriceSelected]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {price}
      </Text>
      {detail && (
        <Text
          style={[styles.planDetail, selected && styles.planDetailSelected]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {detail}
        </Text>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    padding: Spacing.lg,
    paddingTop: Spacing.xl,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  closeBtn: {
    position: 'absolute',
    top: Spacing.lg,
    right: Spacing.lg,
    zIndex: 10,
  },
  header: {
    fontSize: 32,
    fontWeight: '900',
    color: Colors.primary,
    textAlign: 'center',
    marginTop: Spacing.xl,
  },
  headerSub: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
    marginBottom: Spacing.lg,
  },
  planSelector: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  planCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: Colors.surfaceLight,
    position: 'relative',
  },
  planCardSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '10',
  },
  planBadge: {
    position: 'absolute',
    top: -10,
    backgroundColor: Colors.primary,
    borderRadius: 8,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
  },
  planBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.black,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  planLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  planLabelSelected: {
    color: Colors.textPrimary,
  },
  planPrice: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  planPriceSelected: {
    color: Colors.primary,
  },
  planDetail: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: 2,
  },
  planDetailSelected: {
    color: Colors.textSecondary,
  },
  featuresCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.xl,
  },
  featuresTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  featureText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    flex: 1,
  },
  purchaseButton: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  purchaseButtonText: {
    color: Colors.black,
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  footer: {
    alignItems: 'center',
    gap: Spacing.md,
  },
  restoreText: {
    color: Colors.primary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  termsText: {
    fontSize: 11,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 16,
  },
  legalText: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  legalLink: {
    color: Colors.primary,
    textDecorationLine: 'underline',
  },
  activeTitle: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },
  activeSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.xl,
  },
  doneButton: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xl * 2,
  },
  doneButtonText: {
    color: Colors.black,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
});
