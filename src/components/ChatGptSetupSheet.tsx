import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  ScrollView,
  Alert,
  Linking,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CHATGPT_CONNECT_URL } from '../chatgpt/useChatGpt';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SheetContainer } from './SheetContainer';
import { hapticTap } from '../audio/haptics';

interface ChatGptSetupSheetProps {
  visible: boolean;
  onClose: () => void;
}

function StepNumber({ n }: { n: number }) {
  return (
    <View style={styles.stepBadge}>
      <Text style={styles.stepBadgeText}>{n}</Text>
    </View>
  );
}

export function ChatGptSetupSheet({ visible, onClose }: ChatGptSetupSheetProps) {
  const openChatGpt = async () => {
    hapticTap();
    try {
      await Linking.openURL(CHATGPT_CONNECT_URL);
      onClose();
    } catch {
      Alert.alert('Could not open ChatGPT', 'Open chatgpt.com/plugins and search for SplitCue.');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} onPress={onClose} activeOpacity={1} />
        <SheetContainer style={styles.sheet} onDismiss={onClose}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Connect to ChatGPT</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={24} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.intro}>
              Let ChatGPT view your workouts, analyze your training, and create new sessions in SplitCue.
            </Text>

            {/* Step 1 */}
            <View style={styles.step}>
              <StepNumber n={1} />
              <View style={styles.stepContent}>
                <Text style={styles.stepTitle}>Open SplitCue in ChatGPT</Text>
                <Text style={styles.stepDesc}>
                  Use the button below and sign in to ChatGPT if prompted.
                </Text>
              </View>
            </View>

            {/* Step 2 */}
            <View style={styles.step}>
              <StepNumber n={2} />
              <View style={styles.stepContent}>
                <Text style={styles.stepTitle}>Add SplitCue</Text>
                <Text style={styles.stepDesc}>
                  Add the SplitCue plugin and choose Connect when prompted.
                </Text>
              </View>
            </View>

            {/* Step 3 */}
            <View style={styles.step}>
              <StepNumber n={3} />
              <View style={styles.stepContent}>
                <Text style={styles.stepTitle}>Verify your account</Text>
                <Text style={styles.stepDesc}>
                  Use the same email you use for SplitCue, enter the code we send you, and review the access request.
                </Text>
              </View>
            </View>

            {/* Step 4 */}
            <View style={styles.step}>
              <StepNumber n={4} />
              <View style={styles.stepContent}>
                <Text style={styles.stepTitle}>Return to SplitCue</Text>
                <Text style={styles.stepDesc}>
                  Come back here and your connection status will update automatically.
                </Text>
              </View>
            </View>

            {/* What ChatGPT can do */}
            <View style={styles.capabilities}>
              <Text style={styles.capTitle}>What ChatGPT can do</Text>
              {[
                'View your completed workouts and splits',
                'Analyze pace, heart rate, and training trends',
                'Create new workouts in your library',
                'Compare runs and track progress',
              ].map((item) => (
                <View key={item} style={styles.capRow}>
                  <Ionicons name="checkmark-circle" size={16} color="#10A37F" />
                  <Text style={styles.capText}>{item}</Text>
                </View>
              ))}
            </View>

            <Text style={styles.footnote}>
              You can disconnect at any time from Settings \u2192 Connected apps.
            </Text>
          </ScrollView>

          {/* Bottom action */}
          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.openBtn}
              onPress={openChatGpt}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Open SplitCue in ChatGPT"
            >
              <Text style={styles.openBtnText}>Open SplitCue in ChatGPT</Text>
              <Ionicons name="open-outline" size={16} color={Colors.white} />
            </TouchableOpacity>
          </View>
        </SheetContainer>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    maxHeight: '80%',
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  headerTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  intro: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginBottom: Spacing.lg,
  },
  step: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginBottom: Spacing.lg,
  },
  stepBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#10A37F',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepBadgeText: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.white,
  },
  stepContent: {
    flex: 1,
  },
  stepTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  stepDesc: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  capabilities: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    marginBottom: Spacing.md,
  },
  capTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  capRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: 4,
  },
  capText: {
    flex: 1,
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  footnote: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  footer: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
  },
  openBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: '#10A37F',
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.md,
  },
  openBtnText: {
    color: Colors.white,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
});
