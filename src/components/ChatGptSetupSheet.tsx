/**
 * ChatGptSetupSheet — in-app bottom sheet that walks the user through
 * connecting SplitCue to ChatGPT via the MCP server.
 *
 * The user copies the MCP URL, adds it in ChatGPT settings, and
 * verifies their SplitCue account with an email OTP during the
 * OAuth consent flow.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  ScrollView,
  Linking,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SheetContainer } from './SheetContainer';
import { hapticTap } from '../audio/haptics';

const MCP_URL = 'https://mcp.splitcue.app/mcp';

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
  const [copied, setCopied] = useState(false);

  const copyUrl = async () => {
    hapticTap();
    await Clipboard.setStringAsync(MCP_URL);
    setCopied(true);
    setTimeout(() => setCopied(false), 2400);
  };

  const openChatGpt = () => {
    hapticTap();
    Linking.openURL('https://chatgpt.com');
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
                <Text style={styles.stepTitle}>Open ChatGPT settings</Text>
                <Text style={styles.stepDesc}>
                  Go to chatgpt.com, open Settings, then Connected apps.
                </Text>
              </View>
            </View>

            {/* Step 2 */}
            <View style={styles.step}>
              <StepNumber n={2} />
              <View style={styles.stepContent}>
                <Text style={styles.stepTitle}>Add SplitCue</Text>
                <Text style={styles.stepDesc}>
                  Tap Add, then paste this server URL:
                </Text>
                <TouchableOpacity
                  style={styles.urlBox}
                  onPress={copyUrl}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={copied ? 'Copied' : 'Copy server URL'}
                >
                  <Text style={styles.urlText} numberOfLines={1}>{MCP_URL}</Text>
                  <View style={styles.copyBadge}>
                    <Ionicons
                      name={copied ? 'checkmark' : 'copy-outline'}
                      size={14}
                      color={copied ? Colors.primary : Colors.textSecondary}
                    />
                    <Text style={[styles.copyLabel, copied && styles.copyLabelDone]}>
                      {copied ? 'Copied' : 'Copy'}
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>
            </View>

            {/* Step 3 */}
            <View style={styles.step}>
              <StepNumber n={3} />
              <View style={styles.stepContent}>
                <Text style={styles.stepTitle}>Verify your account</Text>
                <Text style={styles.stepDesc}>
                  Enter the email you use with SplitCue. You'll receive a one-time code to confirm the connection.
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
              accessibilityLabel="Open ChatGPT"
            >
              <Text style={styles.openBtnText}>Open ChatGPT</Text>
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
  urlBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    borderRadius: BorderRadius.md,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.sm,
    paddingVertical: Spacing.sm + 2,
    marginTop: Spacing.sm,
    gap: Spacing.sm,
  },
  urlText: {
    flex: 1,
    fontSize: 13,
    fontFamily: 'monospace',
    color: Colors.textPrimary,
  },
  copyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.card,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.sm,
  },
  copyLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  copyLabelDone: {
    color: Colors.primary,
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
