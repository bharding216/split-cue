/**
 * FeedbackSheet — personal in-app feedback conversation presented as a
 * bottom sheet. Sentiment is optional and independent of written notes.
 * Submits to the submit-feedback edge function.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  Alert,
  Keyboard,
  ScrollView,
  Pressable,
  Dimensions,
  useWindowDimensions,
  type KeyboardEvent,
} from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SheetContainer } from './SheetContainer';
import { hapticSuccess, hapticTap } from '../audio/haptics';
import { track } from '../analytics/track';
import { staticDeviceInfo, devicePlatform, deviceOsVersion } from '../analytics/deviceInfo';
import { invokeEdgeFunction } from '../ai/invokeEdgeFunction';
import { useAuth } from '../contexts/AuthContext';
import { useLargeText } from '../hooks/useLargeText';
import { normalizeEmail } from '../feedback/emailValidation';
import {
  acceptFollowUpEmailSuggestion,
  beginFeedbackSubmit,
  buildFeedbackSubmitBody,
  canAttemptFeedbackSubmit,
  createInitialFeedbackEmailUiState,
  createInitialFeedbackForm,
  dismissFollowUpEmailSuggestion,
  FEEDBACK_PLACEHOLDER,
  feedbackAnalyticsMetadata,
  feedbackPrompt,
  finishFeedbackSubmitFailure,
  finishFeedbackSubmitSuccess,
  FOLLOW_UP_EMAIL_SUGGESTION_ACCEPT,
  FOLLOW_UP_EMAIL_SUGGESTION_DISMISS,
  followUpEmailError,
  noteFollowUpEmailEdited,
  prepareFeedbackSubmit,
  SENTIMENT_OPTIONS,
  setFeedbackEmail,
  setFeedbackMessage,
  setFollowUp,
  shouldShowFollowUpEmailError,
  toggleSentiment,
  visibleFollowUpEmailSuggestion,
  type FeedbackEmailUiState,
  type FeedbackFormState,
  type FeedbackSentiment,
} from '../feedback/feedbackForm';

interface FeedbackSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** Current screen name for context, e.g. "settings/about". */
  screen?: string;
}

const FEEDBACK_COOLDOWN_KEY = 'feedback_last_submitted_at';
const FEEDBACK_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
/** Matches SheetContainer drag-zone minHeight. */
const SHEET_HANDLE_HEIGHT = 56;

async function readFunctionErrorMessage(error: unknown): Promise<string | null> {
  const context = (error as { context?: { json?: () => Promise<unknown> } })?.context;
  if (context && typeof context.json === 'function') {
    const body = await context.json().catch(() => null);
    if (body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string') {
      return (body as { error: string }).error;
    }
  }
  return null;
}

function WavingHand({ play }: { play: boolean }) {
  const rotation = useSharedValue(0);

  useEffect(() => {
    rotation.value = 0;
    if (!play) return;
    rotation.value = withSequence(
      withTiming(18, { duration: 140, reduceMotion: ReduceMotion.System }),
      withTiming(-18, { duration: 140, reduceMotion: ReduceMotion.System }),
      withTiming(18, { duration: 140, reduceMotion: ReduceMotion.System }),
      withTiming(0, { duration: 160, reduceMotion: ReduceMotion.System }),
    );
  }, [play, rotation]);

  const waveStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <Animated.Text
      style={[styles.waveHand, waveStyle]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      👋
    </Animated.Text>
  );
}

export function FeedbackSheet({ visible, onDismiss, screen }: FeedbackSheetProps) {
  const insets = useSafeAreaInsets();
  const largeText = useLargeText();
  const { height: windowHeight } = useWindowDimensions();
  const { user } = useAuth();
  const [form, setForm] = useState<FeedbackFormState>(() => createInitialFeedbackForm(user?.email));
  const [coolingDown, setCoolingDown] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [emailUi, setEmailUi] = useState<FeedbackEmailUiState>(createInitialFeedbackEmailUiState);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const messageRef = useRef<TextInput>(null);
  const scrollRef = useRef<ScrollView>(null);
  const openedRef = useRef(false);
  const submittingLock = useRef(false);
  const suggestionTrackedFor = useRef<string | null>(null);

  const resetForm = useCallback((email?: string | null) => {
    setForm(createInitialFeedbackForm(email));
    setEmailTouched(false);
    setEmailUi(createInitialFeedbackEmailUiState());
    submittingLock.current = false;
    suggestionTrackedFor.current = null;
  }, []);

  const resolvedEmail = emailTouched ? form.email : (form.email || user?.email || '');
  const formWithEmail = useMemo(
    () => ({ ...form, email: resolvedEmail }),
    [form, resolvedEmail],
  );

  useEffect(() => {
    if (!visible) {
      openedRef.current = false;
      return;
    }

    if (!openedRef.current) {
      openedRef.current = true;
      resetForm(user?.email);
      track('feedback_sheet_opened', { screen: screen ?? null });
      AsyncStorage.getItem(FEEDBACK_COOLDOWN_KEY).then((ts) => {
        if (ts && Date.now() - Number(ts) < FEEDBACK_COOLDOWN_MS) {
          setCoolingDown(true);
        } else {
          setCoolingDown(false);
        }
      });
    }
  }, [visible, user?.email, screen, resetForm]);

  useEffect(() => {
    if (!visible) {
      setKeyboardHeight(0);
      return;
    }

    const updateKeyboardHeight = (event: KeyboardEvent) => {
      const screenHeight = Dimensions.get('screen').height;
      const { height, screenY } = event.endCoordinates;
      const overlap = Math.max(
        0,
        windowHeight - screenY,
        screenHeight - screenY,
      );

      // Keyboard is off-screen or fully dismissed. iOS still reports a
      // non-zero height on some hide frames, so trust screenY here.
      if (overlap <= 1 || screenY >= Math.min(windowHeight, screenHeight) - 1) {
        setKeyboardHeight(0);
        return;
      }

      setKeyboardHeight(Math.max(height, overlap));
      requestAnimationFrame(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      });
    };
    const onHide = () => {
      setKeyboardHeight(0);
    };

    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      updateKeyboardHeight,
    );
    const didShowSub = Platform.OS === 'ios'
      ? Keyboard.addListener('keyboardDidShow', updateKeyboardHeight)
      : null;
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      onHide,
    );
    const frameSub = Platform.OS === 'ios'
      ? Keyboard.addListener('keyboardWillChangeFrame', updateKeyboardHeight)
      : null;

    return () => {
      showSub.remove();
      didShowSub?.remove();
      hideSub.remove();
      frameSub?.remove();
    };
  }, [visible, windowHeight]);

  const handleDismiss = useCallback(() => {
    Keyboard.dismiss();
    setKeyboardHeight(0);
    onDismiss();
    setTimeout(() => resetForm(user?.email), 300);
  }, [onDismiss, resetForm, user?.email]);

  const handleSentimentPress = useCallback((sentiment: FeedbackSentiment) => {
    hapticTap();
    setForm((current) => {
      const next = toggleSentiment(current, sentiment);
      track('feedback_sentiment_selected', {
        sentiment: next.sentiment,
        screen: screen ?? null,
      });
      return next;
    });
  }, [screen]);

  const handleSubmit = useCallback(async () => {
    if (coolingDown || submittingLock.current) return;

    submittingLock.current = true;
    const prepared = prepareFeedbackSubmit(formWithEmail, emailUi, {
      submittingLock: false,
    });
    if (prepared.status === 'duplicate' || prepared.status === 'missing_content') {
      submittingLock.current = false;
      return;
    }

    if (prepared.status !== 'ready') {
      submittingLock.current = false;
      setEmailUi((current) => ({
        ...current,
        blurred: true,
        submitAttempted: true,
      }));
      Keyboard.dismiss();
      return;
    }

    const started = beginFeedbackSubmit(prepared.state);
    if (!started) {
      submittingLock.current = false;
      return;
    }

    hapticTap();
    Keyboard.dismiss();
    setForm(started);

    try {
      const info = staticDeviceInfo();
      const deviceModel = [info.manufacturer, info.model_name].filter(Boolean).join(' ') || null;

      const res = await invokeEdgeFunction('submit-feedback', {
        body: buildFeedbackSubmitBody(prepared.state, {
          appVersion: Constants.expoConfig?.version ?? null,
          platform: devicePlatform(),
          osVersion: deviceOsVersion(),
          deviceModel,
          screen: screen ?? null,
        }),
      });

      if (res.error) {
        const serverMsg = await readFunctionErrorMessage(res.error);
        track('feedback_submit_failed', feedbackAnalyticsMetadata(form, {
          screen: screen ?? null,
          reason: serverMsg ? 'server' : 'network',
        }));
        setForm((current) => finishFeedbackSubmitFailure(current));
        Alert.alert(
          serverMsg ? 'Feedback' : 'Couldn\'t send that',
          serverMsg ?? 'Please check your connection and try again.',
          [{ text: 'OK' }],
        );
        return;
      }

      await AsyncStorage.setItem(FEEDBACK_COOLDOWN_KEY, String(Date.now()));
      track('feedback_submitted', feedbackAnalyticsMetadata(form, { screen: screen ?? null }));
      hapticSuccess();
      setForm((current) => finishFeedbackSubmitSuccess(current));
    } catch (err) {
      console.error('Feedback submission failed:', err);
      track('feedback_submit_failed', feedbackAnalyticsMetadata(form, {
        screen: screen ?? null,
        reason: 'network',
      }));
      setForm((current) => finishFeedbackSubmitFailure(current));
      Alert.alert(
        'Couldn\'t send that',
        'Please check your connection and try again.',
        [{ text: 'OK' }],
      );
    } finally {
      submittingLock.current = false;
    }
  }, [coolingDown, emailUi, form, formWithEmail, screen]);

  const emailSuggestion = visibleFollowUpEmailSuggestion(formWithEmail, emailUi);
  const showEmailError = shouldShowFollowUpEmailError(formWithEmail, emailUi);
  const emailError = showEmailError ? followUpEmailError(formWithEmail) : null;
  const submitEnabled = canAttemptFeedbackSubmit(formWithEmail) && !coolingDown && !emailSuggestion;

  useEffect(() => {
    if (!emailSuggestion) return;
    const trackedKey = normalizeEmail(formWithEmail.email);
    if (suggestionTrackedFor.current === trackedKey) return;
    suggestionTrackedFor.current = trackedKey;
    track('feedback_email_suggestion_shown', { screen: screen ?? null });
  }, [emailSuggestion, formWithEmail.email, screen]);

  const handleEmailChange = useCallback((email: string) => {
    setEmailTouched(true);
    setEmailUi((ui) => noteFollowUpEmailEdited(resolvedEmail, email, ui));
    setForm((current) => setFeedbackEmail(current, email));
  }, [resolvedEmail]);

  const handleEmailBlur = useCallback(() => {
    const trimmed = normalizeEmail(resolvedEmail);
    if (trimmed !== resolvedEmail) {
      setEmailTouched(true);
      setForm((current) => setFeedbackEmail(current, trimmed));
    }
    setEmailUi((current) => ({ ...current, blurred: true }));
  }, [resolvedEmail]);

  const handleUseEmailSuggestion = useCallback(() => {
    if (!emailSuggestion) return;
    hapticTap();
    const accepted = acceptFollowUpEmailSuggestion(formWithEmail, emailUi, emailSuggestion);
    setEmailTouched(true);
    setForm((current) => ({ ...current, email: accepted.state.email }));
    setEmailUi(accepted.ui);
    suggestionTrackedFor.current = null;
    track('feedback_email_suggestion_accepted', { screen: screen ?? null });
  }, [emailSuggestion, emailUi, formWithEmail, screen]);

  const handleKeepEmail = useCallback(() => {
    hapticTap();
    setEmailUi((current) => dismissFollowUpEmailSuggestion(formWithEmail, current));
    track('feedback_email_suggestion_dismissed', { screen: screen ?? null });
  }, [formWithEmail, screen]);

  const keyboardOpen = keyboardHeight > 0;
  const keyboardGap = Spacing.sm;
  const sheetPaddingBottom = keyboardOpen ? Spacing.md : insets.bottom + Spacing.lg;
  const sheetMaxHeight = keyboardOpen
    ? Math.max(240, windowHeight - keyboardHeight - keyboardGap - insets.top)
    : windowHeight * 0.9;
  const scrollMaxHeight = Math.max(
    160,
    sheetMaxHeight - SHEET_HANDLE_HEIGHT - sheetPaddingBottom,
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleDismiss}
      statusBarTranslucent
    >
      <View style={[styles.overlay, keyboardOpen && { paddingBottom: keyboardHeight + keyboardGap }]}>
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={handleDismiss}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <SheetContainer
          onDismiss={handleDismiss}
          style={[
            styles.sheet,
            {
              maxHeight: sheetMaxHeight,
              paddingBottom: sheetPaddingBottom,
            },
          ]}
        >
          <Pressable
            onPress={handleDismiss}
            hitSlop={12}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={24} color={Colors.textSecondary} />
          </Pressable>

          {form.submitted ? (
            <View style={styles.successContainer}>
              <Text style={styles.successTitle}>🙌 Thanks for helping me build SplitCue!</Text>
              <Text style={styles.successSub}>
                I read every message, and feedback like yours helps shape what I build next.
              </Text>
              <Text style={styles.successClose}>Happy training!</Text>
              <Text style={styles.successSignoff}>— Brandon</Text>
              <TouchableOpacity
                style={styles.doneBtn}
                onPress={handleDismiss}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Done"
              >
                <Text style={styles.doneBtnLabel}>Done</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <ScrollView
              ref={scrollRef}
              style={[styles.scroll, keyboardOpen && { maxHeight: scrollMaxHeight }]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              showsVerticalScrollIndicator={false}
              bounces={false}
              contentContainerStyle={styles.scrollContent}
            >
              <View style={styles.introRow}>
                <Text style={styles.title} accessibilityRole="header">
                  Hey, I&apos;m Brandon!
                </Text>
                <WavingHand play={visible} />
              </View>
              <Text style={styles.subtitle}>
                I&apos;m a runner and the developer behind SplitCue. I&apos;m building the
                workout app I&apos;ve always wanted, and I&apos;d love your help making it better.
              </Text>

              <Text style={styles.sectionLabel}>How&apos;s SplitCue treating you?</Text>
              <View
                style={[styles.sentimentRow, largeText && styles.sentimentRowCompact]}
                accessibilityRole="radiogroup"
                accessibilityLabel="How SplitCue is treating you"
              >
                {SENTIMENT_OPTIONS.map((opt) => {
                  const selected = form.sentiment === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      style={[styles.sentimentOption, selected && styles.sentimentOptionSelected]}
                      onPress={() => handleSentimentPress(opt.value)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={opt.label}
                      accessibilityHint={selected ? 'Double tap to clear this selection' : undefined}
                    >
                      <Text style={styles.sentimentEmoji}>{opt.emoji}</Text>
                      <Text
                        style={[styles.sentimentLabel, selected && styles.sentimentLabelSelected]}
                        numberOfLines={2}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.promptLabel}>{feedbackPrompt(form.sentiment)}</Text>
              <TextInput
                ref={messageRef}
                style={styles.messageInput}
                placeholder={FEEDBACK_PLACEHOLDER}
                placeholderTextColor={Colors.textMuted}
                value={form.message}
                onChangeText={(message) => setForm((current) => setFeedbackMessage(current, message))}
                multiline
                maxLength={5000}
                textAlignVertical="top"
                returnKeyType="default"
                autoFocus={false}
                accessibilityLabel={feedbackPrompt(form.sentiment)}
              />

              <TouchableOpacity
                style={styles.followupRow}
                onPress={() => {
                  hapticTap();
                  setForm((current) => setFollowUp(current, !current.followUp));
                  setEmailUi(createInitialFeedbackEmailUiState());
                  suggestionTrackedFor.current = null;
                }}
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: form.followUp }}
                accessibilityLabel="I'd love to hear back from you"
              >
                <Ionicons
                  name={form.followUp ? 'checkmark-circle' : 'ellipse-outline'}
                  size={24}
                  color={form.followUp ? Colors.primary : Colors.textMuted}
                />
                <Text style={styles.followupLabel}>I&apos;d love to hear back from you</Text>
              </TouchableOpacity>

              {form.followUp && (
                <View>
                  <TextInput
                    style={[styles.emailInput, emailError ? styles.emailInputInvalid : null]}
                    placeholder="Email address"
                    placeholderTextColor={Colors.textMuted}
                    value={resolvedEmail}
                    onChangeText={handleEmailChange}
                    onBlur={handleEmailBlur}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    autoComplete="email"
                    textContentType="emailAddress"
                    returnKeyType="done"
                    onSubmitEditing={() => Keyboard.dismiss()}
                    maxLength={254}
                    accessibilityLabel="Email address"
                    accessibilityHint="I'll use this email to get back to you"
                  />
                  {emailSuggestion ? (
                    <View
                      style={styles.emailSuggestion}
                      accessibilityLiveRegion="polite"
                    >
                      <Text
                        style={styles.emailSuggestionText}
                        accessibilityLabel={`Did you mean ${emailSuggestion}?`}
                      >
                        Did you mean{' '}
                        <Text style={styles.emailSuggestionAddress}>{emailSuggestion}</Text>
                        ?
                      </Text>
                      <View
                        style={[
                          styles.emailSuggestionActions,
                          largeText && styles.emailSuggestionActionsStacked,
                        ]}
                      >
                        <TouchableOpacity
                          style={styles.emailSuggestionPrimary}
                          onPress={handleUseEmailSuggestion}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={`${FOLLOW_UP_EMAIL_SUGGESTION_ACCEPT}: ${emailSuggestion}`}
                        >
                          <Text style={styles.emailSuggestionPrimaryLabel}>
                            {FOLLOW_UP_EMAIL_SUGGESTION_ACCEPT}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.emailSuggestionSecondary}
                          onPress={handleKeepEmail}
                          activeOpacity={0.7}
                          accessibilityRole="button"
                          accessibilityLabel={FOLLOW_UP_EMAIL_SUGGESTION_DISMISS}
                        >
                          <Text style={styles.emailSuggestionSecondaryLabel}>
                            {FOLLOW_UP_EMAIL_SUGGESTION_DISMISS}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : null}
                  {emailError ? (
                    <Text
                      style={styles.emailError}
                      accessibilityLiveRegion="polite"
                    >
                      {emailError}
                    </Text>
                  ) : null}
                </View>
              )}

              {coolingDown ? (
                <View style={[styles.submitBtn, styles.submitBtnDisabled]}>
                  <Text style={styles.submitBtnLabel}>Please wait a few minutes</Text>
                </View>
              ) : (
                <TouchableOpacity
                  style={[styles.submitBtn, !submitEnabled && styles.submitBtnDisabled]}
                  onPress={handleSubmit}
                  disabled={!submitEnabled}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Send to Brandon"
                  accessibilityState={{ disabled: !submitEnabled, busy: form.submitting }}
                >
                  {form.submitting ? (
                    <ActivityIndicator color={Colors.background} size="small" />
                  ) : (
                    <Text style={styles.submitBtnLabel}>Send to Brandon</Text>
                  )}
                </TouchableOpacity>
              )}
            </ScrollView>
          )}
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
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    paddingHorizontal: Spacing.lg,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  closeBtn: {
    position: 'absolute',
    top: Spacing.md,
    right: Spacing.md,
    zIndex: 1,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surfaceLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingBottom: Spacing.sm,
  },
  introRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingRight: 40,
    marginBottom: 4,
  },
  title: {
    flexShrink: 1,
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  waveHand: {
    fontSize: FontSize.lg,
  },
  subtitle: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
    marginBottom: Spacing.md,
    paddingRight: Spacing.sm,
  },
  sectionLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  sentimentRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: Spacing.md,
  },
  sentimentRowCompact: {
    gap: 4,
  },
  sentimentOption: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: 2,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    backgroundColor: Colors.background,
  },
  sentimentOptionSelected: {
    borderColor: Colors.primary,
    backgroundColor: 'rgba(74, 222, 128, 0.14)',
  },
  sentimentEmoji: {
    fontSize: 26,
    marginBottom: 4,
  },
  sentimentLabel: {
    fontSize: 11,
    lineHeight: 13,
    color: Colors.textMuted,
    textAlign: 'center',
  },
  sentimentLabelSelected: {
    color: Colors.primary,
    fontWeight: '600',
  },
  promptLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  messageInput: {
    backgroundColor: Colors.background,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    fontSize: FontSize.md,
    color: Colors.textPrimary,
    minHeight: 100,
    maxHeight: 180,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  followupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  followupLabel: {
    flex: 1,
    fontSize: FontSize.md,
    color: Colors.textPrimary,
    fontWeight: '500',
  },
  emailInput: {
    backgroundColor: Colors.background,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    fontSize: FontSize.md,
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  emailInputInvalid: {
    borderColor: Colors.danger,
  },
  emailError: {
    fontSize: FontSize.xs,
    color: Colors.danger,
    marginBottom: Spacing.sm,
    marginTop: -4,
  },
  emailSuggestion: {
    backgroundColor: Colors.surfaceLight,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    marginTop: -4,
    gap: Spacing.sm,
  },
  emailSuggestionText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  emailSuggestionAddress: {
    color: Colors.primary,
    fontWeight: '600',
  },
  emailSuggestionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  emailSuggestionActionsStacked: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  emailSuggestionPrimary: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
  },
  emailSuggestionPrimaryLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.background,
  },
  emailSuggestionSecondary: {
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.textMuted,
    backgroundColor: Colors.background,
  },
  emailSuggestionSecondaryLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  submitBtn: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnDisabled: {
    opacity: 0.5,
  },
  submitBtnLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.background,
  },
  successContainer: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
    gap: Spacing.sm,
  },
  successTitle: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  successSub: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: Spacing.md,
    lineHeight: 20,
  },
  successClose: {
    fontSize: FontSize.md,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  successSignoff: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  doneBtn: {
    marginTop: Spacing.md,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: 12,
    paddingHorizontal: Spacing.xxl,
  },
  doneBtnLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.background,
  },
});
