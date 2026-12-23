/**
 * Universal workout editor form — flat ordered block list with segments and repeat groups.
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Animated,
  LayoutAnimation,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Gesture, GestureDetector, ScrollView } from 'react-native-gesture-handler';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Reanimated, { runOnJS, useSharedValue, useAnimatedStyle } from 'react-native-reanimated';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  WorkoutDefinition,
  WorkoutBlock,
  Segment,
  RepeatGroup,
  WorkoutCategory,
  SegmentType,
  Intensity,
  TargetType,
  formatTime,
  totalWorkoutSeconds,
  totalWorkoutDistanceMeters,
  formatDistanceShort,
  METERS_PER_MILE,
  METERS_PER_KM,
  hasDistanceFeature,
  categorizeWorkout,
  generateId,
  defaultSegmentLabel,
  segmentToIntervalType,
  createRepeatGroup,
  createDefaultSegment,
  SEGMENT_DEFAULTS,
  intensityToEffort,
  effortToIntensity,
  workoutDurationDisplay,
} from '../workout/workoutTypes';
import { loadSettings } from '../workout/workoutStorage';
import type { PaceUnit } from '../pace/paceTypes';
import { localeDefaultPaceUnit } from '../i18n/localeUnits';
import { formatPace, metersPerUnit, paceSuffix, paceToUnit } from '../units/format';
import { paceFromUnit, splitPace } from '../workout/goalPaceSuggestions';
import {
  Colors,
  Spacing,
  FontSize,
  BorderRadius,
  MaxFontScale,
  intervalColor,
} from '../constants/theme';
import Ionicons from '@expo/vector-icons/Ionicons';
import { hapticTap } from '../audio/haptics';
import { segmentAudioSummary, overrideCount } from '../audio/segmentAudioResolver';
import { useLargeText, useScaledSize } from '../hooks/useLargeText';
import { DraggableList } from './DraggableList';
import { WorkoutSummary } from './WorkoutSummary';

interface Props {
  initial: WorkoutDefinition;
  onSave: (workout: WorkoutDefinition) => void;
  onSaveAsNew?: (workout: WorkoutDefinition) => void;
  onCancel: () => void;
  autoSave?: boolean;
  isPlanWorkout?: boolean;
  /** Opens AI (voice/text) editing; shown in the plan workout banner. */
  onAiEdit?: () => void;
  sessionMode?: boolean;
  onSessionChange?: (workout: WorkoutDefinition) => void;
  /** Quick Start uses the workout type as the heading, so the name field stays hidden. */
  hideName?: boolean;
  /** Quick Start shows a duration/structure summary at the top instead of totals at the bottom. */
  showSummary?: boolean;
  /** Quick Start opens a block on its own page instead of expanding it in place. */
  pushBlockEditor?: boolean;
  onOpenBlock?: (blockId: string) => void;
  /** Keep local fields in sync when the parent workout changes, such as after a block page edit. */
  syncInitial?: boolean;
}

const EDIT_HINT_KEY = '@pacecue/edit_hint_shown';

export function WorkoutEditorForm({ initial, onSave, onSaveAsNew, onCancel, autoSave, isPlanWorkout, onAiEdit, sessionMode, onSessionChange, hideName, showSummary, pushBlockEditor, onOpenBlock, syncInitial }: Props) {
  const [name, setName] = useState(initial.name);
  const [blocks, setBlocks] = useState<WorkoutBlock[]>(initial.blocks);
  const [targetDistance, setTargetDistance] = useState(initial.targetDistanceMeters ?? 0);
  const [category, setCategory] = useState<WorkoutCategory | undefined>(initial.category);
  const [paceUnit, setPaceUnit] = useState<PaceUnit>(localeDefaultPaceUnit);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved'>('idle');
  const [showEditHint, setShowEditHint] = useState(false);
  const [hasEdits, setHasEdits] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addPickerOpen, setAddPickerOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const hintOpacity = useRef(new Animated.Value(0)).current;
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstRender = useRef(true);
  const initialSnapshot = useRef(initial);
  const scrollRef = useRef<ScrollView>(null);
  const lastSwipeTimeRef = useRef(0);

  const effectiveAutoSave = autoSave && !isPlanWorkout;

  useEffect(() => {
    loadSettings().then(s => setPaceUnit(s.paceUnit));
    if (effectiveAutoSave) {
      AsyncStorage.getItem(EDIT_HINT_KEY).then((val) => {
        if (val !== 'true') {
          setShowEditHint(true);
          Animated.timing(hintOpacity, {
            toValue: 1,
            duration: 300,
            useNativeDriver: true,
          }).start();
        }
      });
    }
  }, []);

  const buildCurrent = useCallback((): WorkoutDefinition => ({
    ...initial,
    name,
    blocks,
    targetDistanceMeters: targetDistance > 0 ? targetDistance : undefined,
    category,
  }), [initial, name, blocks, targetDistance, category]);

  const current = buildCurrent();

  useEffect(() => {
    if (!syncInitial) return;
    setName(initial.name);
    setBlocks(initial.blocks);
    setTargetDistance(initial.targetDistanceMeters ?? 0);
    setCategory(initial.category);
  }, [syncInitial, initial.name, initial.blocks, initial.targetDistanceMeters, initial.category]);

  // Auto-save with debounce
  useEffect(() => {
    if (!effectiveAutoSave) return;
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setHasEdits(true);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      if (!name.trim()) return;
      onSave(buildCurrent());
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 1500);
    }, 600);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [name, blocks, targetDistance, category, effectiveAutoSave]);

  // Track edits for plan / session mode
  useEffect(() => {
    if (!isPlanWorkout && !sessionMode) return;
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setHasEdits(true);
  }, [name, blocks, targetDistance, category]);

  // Report changes in session mode
  useEffect(() => {
    if (!sessionMode || !onSessionChange) return;
    onSessionChange(buildCurrent());
  }, [name, blocks, targetDistance, category, sessionMode]);

  const dismissEditHint = useCallback(() => {
    Animated.timing(hintOpacity, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => {
      setShowEditHint(false);
      AsyncStorage.setItem(EDIT_HINT_KEY, 'true');
    });
  }, [hintOpacity]);

  const handleRevert = useCallback(() => {
    const snap = initialSnapshot.current;
    Alert.alert(
      'Revert Changes',
      'Undo all edits and restore this workout to its original state?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Revert',
          style: 'destructive',
          onPress: () => {
            setName(snap.name);
            setBlocks(snap.blocks);
            setTargetDistance(snap.targetDistanceMeters ?? 0);
            setCategory(snap.category);
            setHasEdits(false);
            if (effectiveAutoSave) {
              onSave({ ...snap, updatedAt: Date.now() } as any);
              setSaveStatus('saved');
              setTimeout(() => setSaveStatus('idle'), 1500);
            }
          },
        },
      ],
    );
  }, [effectiveAutoSave, onSave]);

  const handleSave = () => {
    if (!name.trim()) {
      Alert.alert('Name Required', 'Give your workout a name.');
      return;
    }
    onSave(current);
  };

  const handleSaveAsNew = () => {
    if (!name.trim()) {
      Alert.alert('Name Required', 'Give your workout a name.');
      return;
    }
    onSaveAsNew?.(current);
  };

  // ── Block CRUD ─────────────────────────────────────────────

  const updateBlock = (index: number, updater: (b: WorkoutBlock) => WorkoutBlock) => {
    setBlocks((prev) => {
      const next = [...prev];
      next[index] = updater(next[index]);
      return next;
    });
  };

  const removeBlock = (index: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setBlocks((prev) => prev.filter((_, i) => i !== index));
  };

  const moveBlock = useCallback((from: number, to: number) => {
    setBlocks((prev) => {
      if (to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }, []);

  const toggleExpanded = (id: string) => {
    if (Date.now() - lastSwipeTimeRef.current < 400) return;
    hapticTap();
    if (pushBlockEditor && onOpenBlock) {
      onOpenBlock(id);
      return;
    }
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const addSegment = (type: SegmentType) => {
    hapticTap();
    const seg = createDefaultSegment(type);
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    const nextBlocks = [...blocks, seg];
    setBlocks(nextBlocks);
    setAddPickerOpen(false);
    if (pushBlockEditor && onOpenBlock) {
      onSessionChange?.({ ...buildCurrent(), blocks: nextBlocks });
      onOpenBlock(seg.id);
      return;
    }
    setExpandedId(seg.id);
  };

  const addRepeatGroup = () => {
    hapticTap();
    const rg = createRepeatGroup();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    const nextBlocks = [...blocks, rg];
    setBlocks(nextBlocks);
    setAddPickerOpen(false);
    if (pushBlockEditor && onOpenBlock) {
      onSessionChange?.({ ...buildCurrent(), blocks: nextBlocks });
      onOpenBlock(rg.id);
      return;
    }
    setExpandedId(rg.id);
  };

  const convertToRepeatGroup = (index: number) => {
    hapticTap();
    const block = blocks[index];
    if (block.blockType !== 'segment') return;
    const rg: RepeatGroup = {
      id: generateId(),
      blockType: 'repeat',
      repetitions: 4,
      blocks: [block, createDefaultSegment('recovery')],
    };
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setBlocks((prev) => prev.map((b, i) => (i === index ? rg : b)));
    setExpandedId(rg.id);
  };

  const ungroupRepeat = (index: number) => {
    hapticTap();
    const block = blocks[index];
    if (block.blockType !== 'repeat') return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setBlocks((prev) => [...prev.slice(0, index), ...block.blocks, ...prev.slice(index + 1)]);
    setExpandedId(block.blocks.length === 1 ? block.blocks[0].id : null);
  };

  // ── Nested block updates inside repeat groups ──────────────

  const updateNestedBlock = (rgIndex: number, innerIndex: number, updater: (b: WorkoutBlock) => WorkoutBlock) => {
    updateBlock(rgIndex, (b) => {
      if (b.blockType !== 'repeat') return b;
      const newBlocks = [...b.blocks];
      newBlocks[innerIndex] = updater(newBlocks[innerIndex]);
      return { ...b, blocks: newBlocks };
    });
  };

  const removeNestedBlock = (rgIndex: number, innerIndex: number) => {
    updateBlock(rgIndex, (b) => {
      if (b.blockType !== 'repeat') return b;
      const newBlocks = b.blocks.filter((_, i) => i !== innerIndex);
      if (newBlocks.length === 0) return b; // don't remove last
      return { ...b, blocks: newBlocks };
    });
  };

  const addNestedSegment = (rgIndex: number, seg: Segment) => {
    hapticTap();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    updateBlock(rgIndex, (b) => {
      if (b.blockType !== 'repeat') return b;
      return { ...b, blocks: [...b.blocks, seg] };
    });
  };

  const moveNestedBlock = (rgIndex: number, from: number, to: number) => {
    updateBlock(rgIndex, (b) => {
      if (b.blockType !== 'repeat') return b;
      if (to < 0 || to >= b.blocks.length) return b;
      const newBlocks = [...b.blocks];
      const [moved] = newBlocks.splice(from, 1);
      newBlocks.splice(to, 0, moved);
      return { ...b, blocks: newBlocks };
    });
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
      {/* Auto-save header */}
      {effectiveAutoSave && !sessionMode && (
        <View style={styles.autoSaveHeader}>
          <View style={styles.autoSaveStatus}>
            {saveStatus === 'saved' ? (
              <>
                <Ionicons name="checkmark-circle" size={16} color={Colors.primary} />
                <Text style={styles.autoSaveText}>Saved</Text>
              </>
            ) : (
              <Text style={styles.autoSaveTextIdle}>Auto-saves as you edit</Text>
            )}
          </View>
          <View style={styles.headerActions}>
            {hasEdits && (
              <TouchableOpacity style={styles.revertHeaderBtn} onPress={handleRevert} activeOpacity={0.7}>
                <Ionicons name="arrow-undo-outline" size={14} color={Colors.textSecondary} />
                <Text style={styles.revertHeaderText}>Revert</Text>
              </TouchableOpacity>
            )}
            {onSaveAsNew && (
              <TouchableOpacity style={styles.saveAsNewHeaderBtn} onPress={handleSaveAsNew} activeOpacity={0.7}>
                <Ionicons name="copy-outline" size={14} color={Colors.accent} />
                <Text style={styles.saveAsNewHeaderText}>Save as New</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {isPlanWorkout && !sessionMode && (
        <View style={styles.planWorkoutHeader}>
          <View style={styles.planWorkoutHeaderText}>
            <View style={styles.planWorkoutBadge}>
              <Ionicons name="calendar-outline" size={14} color={Colors.accent} />
              <Text style={styles.planWorkoutBadgeText}>Plan Workout</Text>
            </View>
            <Text style={styles.planWorkoutHint}>
              Edit freely — changes won't affect your plan until you save.
            </Text>
          </View>
          {onAiEdit && (
            <TouchableOpacity
              style={styles.aiEditBtn}
              onPress={onAiEdit}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Edit with AI"
            >
              <Ionicons name="sparkles" size={14} color={Colors.accent} />
              <Text style={styles.aiEditBtnText}>AI</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {showEditHint && effectiveAutoSave && !sessionMode && (
        <Animated.View style={[styles.editHintBar, { opacity: hintOpacity }]}>
          <View style={styles.editHintContent}>
            <Ionicons name="information-circle-outline" size={16} color={Colors.accent} />
            <Text style={styles.editHintText}>
              Edits update this saved workout. Tap <Text style={{ fontWeight: '700' }}>Save as New</Text> to keep both.
            </Text>
          </View>
          <TouchableOpacity onPress={dismissEditHint} hitSlop={8}>
            <Ionicons name="close" size={16} color={Colors.textMuted} />
          </TouchableOpacity>
        </Animated.View>
      )}

      <ScrollView ref={scrollRef} style={styles.scrollView} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
        {showSummary && <WorkoutSummary workout={current} paceUnit={paceUnit} />}
        {!hideName && (
          <>
            <Text style={styles.label}>Workout name</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="e.g. 5K Speed"
              placeholderTextColor={Colors.textMuted}
              accessibilityLabel="Workout name"
            />
          </>
        )}

        {/* Blocks */}
        <View style={[styles.sectionHeader, hideName && !showSummary && styles.sectionHeaderFirst]}>
          <Text style={styles.sectionTitle}>{hideName ? 'Workout' : 'Workout Blocks'}</Text>
          {blocks.length > 1 && (
            <View style={styles.reorderHint}>
              <Ionicons name="reorder-three" size={16} color={Colors.textMuted} />
              <Text style={styles.reorderHintText}>Hold & drag to reorder</Text>
            </View>
          )}
        </View>

        <DraggableList
          items={blocks}
          keyExtractor={(b) => b.id}
          onReorder={moveBlock}
          gap={Spacing.sm}
          scrollRef={scrollRef}
          itemLabel={(b) => (b.blockType === 'segment' ? b.label || defaultSegmentLabel(b.segmentType) : `Repeat ${b.repetitions}×`)}
          renderItem={(block, bi, handle) => {
            const isOpen = !pushBlockEditor && expandedId === block.id;
            const blockCard = (
              <View style={[styles.blockCard, isOpen && styles.blockCardOpen]}>
                {block.blockType === 'segment' ? (
                  <SegmentSummaryRow
                    segment={block}
                    paceUnit={paceUnit}
                    expanded={isOpen}
                    onPress={() => toggleExpanded(block.id)}
                    handle={blocks.length > 1 ? handle : undefined}
                  />
                ) : (
                  <RepeatSummaryRow
                    group={block}
                    paceUnit={paceUnit}
                    expanded={isOpen}
                    onPress={() => toggleExpanded(block.id)}
                    handle={blocks.length > 1 ? handle : undefined}
                  />
                )}

                {isOpen && (
                  <View style={styles.blockBody}>
                    {block.blockType === 'segment' ? (
                      <SegmentEditor
                        segment={block}
                        onChange={(updated) => updateBlock(bi, () => updated)}
                        paceUnit={paceUnit}
                      />
                    ) : (
                      <RepeatGroupEditor
                        group={block}
                        onChangeReps={(reps) => updateBlock(bi, (b) => b.blockType === 'repeat' ? { ...b, repetitions: Math.max(1, reps) } : b)}
                        onUpdateInner={(ii, updater) => updateNestedBlock(bi, ii, updater)}
                        onRemoveInner={(ii) => removeNestedBlock(bi, ii)}
                        onAddInner={(seg) => addNestedSegment(bi, seg)}
                        onMoveInner={(from, to) => moveNestedBlock(bi, from, to)}
                        paceUnit={paceUnit}
                        scrollRef={scrollRef}
                      />
                    )}

                    {/* Block toolbar — convert, remove */}
                    <View style={styles.blockToolbar}>
                      <View style={styles.blockToolbarRight}>
                        {block.blockType === 'segment' ? (
                          <TouchableOpacity onPress={() => convertToRepeatGroup(bi)} hitSlop={8} style={styles.toolbarBtn}>
                            <Ionicons name="repeat-outline" size={16} color={Colors.textMuted} />
                            <Text style={styles.toolbarBtnText}>Repeat</Text>
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity onPress={() => ungroupRepeat(bi)} hitSlop={8} style={styles.toolbarBtn}>
                            <Ionicons name="git-merge-outline" size={16} color={Colors.textMuted} />
                            <Text style={styles.toolbarBtnText}>Ungroup</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity onPress={() => removeBlock(bi)} hitSlop={8} style={styles.toolbarBtn}>
                          <Ionicons name="trash-outline" size={16} color={Colors.textMuted} />
                          <Text style={styles.toolbarBtnText}>Delete</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                )}
              </View>
            );

            if (isOpen) return blockCard;

            return (
              <ReanimatedSwipeable
                friction={2}
                rightThreshold={40}
                renderRightActions={() => (
                  <SwipeDeleteAction onPress={() => removeBlock(bi)} />
                )}
                overshootRight={false}
                containerStyle={styles.swipeableContainer}
                onSwipeableWillOpen={() => { lastSwipeTimeRef.current = Date.now(); }}
              >
                {blockCard}
              </ReanimatedSwipeable>
            );
          }}
        />

        {/* Add buttons */}
        {addPickerOpen ? (
          <SegmentTypePicker
            onPick={addSegment}
            onCancel={() => setAddPickerOpen(false)}
          />
        ) : (
          <View style={styles.addRow}>
            <TouchableOpacity style={styles.addBtn} onPress={() => { hapticTap(); setAddPickerOpen(true); }}>
              <Ionicons name="add-outline" size={16} color={Colors.accent} />
              <Text style={styles.addBtnText}>Add Block</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Workout options — target distance + category (hidden in session/Quick Start mode) */}
        {!sessionMode && (
          <WorkoutOptions
            open={optionsOpen}
            onToggle={() => {
              hapticTap();
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              setOptionsOpen((o) => !o);
            }}
            targetDistance={targetDistance}
            onChangeTargetDistance={setTargetDistance}
            inferredCategory={categorizeWorkout({ ...current, category: undefined })}
            category={category}
            onChangeCategory={setCategory}
            paceUnit={paceUnit}
          />
        )}

        {/* Total — Quick Start keeps this in the top summary instead. */}
        {!showSummary && (() => {
          const isRace = (category ?? categorizeWorkout(current)) === 'race';
          if (isRace && totalWorkoutDistanceMeters(current) != null) {
            return (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Target Distance</Text>
                <Text style={[styles.totalValue, { color: Colors.accent }]} maxFontSizeMultiplier={MaxFontScale.display}>
                  {formatDistanceShort(totalWorkoutDistanceMeters(current)!, paceUnit)}
                </Text>
              </View>
            );
          }
          if (isRace) return null;
          const duration = workoutDurationDisplay(current, paceUnit);
          return (
            <>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>{duration.label}</Text>
                <Text style={styles.totalValue} maxFontSizeMultiplier={MaxFontScale.display}>
                  {duration.value}
                </Text>
              </View>
              {duration.subtitle != null && (
                <Text style={styles.totalSubtitle}>{duration.subtitle}</Text>
              )}
            </>
          );
        })()}

        {/* Actions — new workout */}
        {!autoSave && !isPlanWorkout && !sessionMode && (
          <View style={styles.actions}>
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave} activeOpacity={0.8}>
              <Ionicons name="bookmark-outline" size={18} color={Colors.black} />
              <Text style={styles.saveBtnText}>Save Workout</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelBtn} onPress={onCancel} activeOpacity={0.8}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Actions — plan workout → update the calendar entry, optionally copy to My Workouts */}
        {isPlanWorkout && !sessionMode && (
          <View style={styles.actions}>
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave} activeOpacity={0.8}>
              <Ionicons name="checkmark" size={18} color={Colors.black} />
              <Text style={styles.saveBtnText}>Save Changes</Text>
            </TouchableOpacity>
            {onSaveAsNew && (
              <TouchableOpacity style={styles.saveAsNewBtn} onPress={handleSaveAsNew} activeOpacity={0.8}>
                <Ionicons name="bookmark-outline" size={18} color={Colors.accent} />
                <Text style={styles.saveAsNewBtnText}>Save to My Workouts</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.cancelBtn} onPress={onCancel} activeOpacity={0.8}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ── Segment Editor ───────────────────────────────────────────────────

const SEGMENT_TYPES: { value: SegmentType; label: string }[] = [
  { value: 'warmup', label: 'Warm Up' },
  { value: 'run', label: 'Run' },
  { value: 'walk', label: 'Walk' },
  { value: 'recovery', label: 'Recovery' },
  { value: 'rest', label: 'Rest' },
  { value: 'cooldown', label: 'Cool Down' },
];

const INTENSITY_LEVELS: { value: Intensity; label: string; color: string }[] = [
  { value: 'recovery', label: 'Recovery', color: Colors.accent },
  { value: 'easy', label: 'Easy', color: Colors.accent },
  { value: 'moderate', label: 'Moderate', color: '#F59E0B' },
  { value: 'tempo', label: 'Tempo', color: '#F97316' },
  { value: 'hard', label: 'Hard', color: Colors.danger },
  { value: 'sprint', label: 'Sprint', color: Colors.danger },
];

function segmentColor(seg: Segment): string {
  return intervalColor(segmentToIntervalType(seg.segmentType, seg.intensity));
}

const TARGET_LABELS: Record<TargetType, string> = {
  time: 'Time',
  distance: 'Distance',
  manual: 'Open-ended',
};

const TARGET_ICONS = {
  time: 'time-outline',
  distance: 'navigate-outline',
  manual: 'hand-left-outline',
} as const;

const TARGET_DESCRIPTIONS: Record<TargetType, string> = {
  time: 'Run for a set time',
  distance: 'Run a set distance (GPS)',
  manual: 'Ends when you tap Skip',
};

function intensityLabel(intensity: Intensity): string {
  return INTENSITY_LEVELS.find((il) => il.value === intensity)?.label ?? intensity;
}

function targetSummary(seg: Segment, paceUnit: PaceUnit): string {
  switch (seg.target.type) {
    case 'time': return formatTime(seg.target.durationSeconds ?? 0);
    case 'distance': return formatDistanceShort(seg.target.distanceMeters ?? 0, paceUnit);
    case 'manual': return 'Open-ended';
  }
}

/** One-line description of a segment, e.g. "10:00 · Easy" or "1.00 mi · Tempo · Effort 8/10". */
function summarizeSegment(seg: Segment, paceUnit: PaceUnit): string {
  const parts = [targetSummary(seg, paceUnit)];
  if (seg.targetPace != null) {
    const v = seg.paceVariationSeconds;
    parts.push(v ? `${formatPace(seg.targetPace, paceUnit)} ±${v}s` : formatPace(seg.targetPace, paceUnit));
  }
  if (seg.hrTargetMode === 'zone' && seg.hrTargetZone != null) {
    parts.push(`Zone ${seg.hrTargetZone}`);
  } else if (seg.hrTargetMode === 'range' && seg.targetHeartRate != null && seg.hrTargetMax != null) {
    parts.push(`${seg.targetHeartRate}\u2013${seg.hrTargetMax} bpm`);
  } else if (seg.targetHeartRate != null) {
    parts.push(seg.hrTargetMode === 'below' ? `< ${seg.targetHeartRate} bpm` : `${seg.targetHeartRate} bpm`);
  }
  if (seg.targetPace != null || seg.targetHeartRate != null || seg.hrTargetZone != null) return parts.join(' · ');
  if (seg.intensity) parts.push(intensityLabel(seg.intensity));
  if (seg.effort != null && seg.effort !== intensityToEffort(seg.intensity)) parts.push(`Effort ${seg.effort}/10`);
  return parts.join(' · ');
}

function SwipeDeleteAction({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      style={sumStyles.swipeDelete}
      accessibilityRole="button"
      accessibilityLabel="Delete block"
    >
      <Ionicons name="trash-outline" size={22} color={Colors.white} />
    </TouchableOpacity>
  );
}

function SegmentSummaryRow({
  segment,
  paceUnit,
  expanded,
  onPress,
  handle,
}: {
  segment: Segment;
  paceUnit: PaceUnit;
  expanded: boolean;
  onPress: () => void;
  handle?: React.ReactNode;
}) {
  const lines = useLargeText() ? undefined : 1;
  return (
    <View style={sumStyles.row}>
      {handle}
      <TouchableOpacity
        style={sumStyles.pressArea}
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <View style={[sumStyles.dot, { backgroundColor: segmentColor(segment) }]} />
        <View style={sumStyles.textCol}>
          <Text style={sumStyles.title} numberOfLines={lines}>
            {segment.label || defaultSegmentLabel(segment.segmentType)}
          </Text>
          <Text style={sumStyles.detail} numberOfLines={lines}>{summarizeSegment(segment, paceUnit)}</Text>
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-forward'} size={18} color={Colors.textMuted} />
      </TouchableOpacity>
    </View>
  );
}

function RepeatSummaryRow({
  group,
  paceUnit,
  expanded,
  onPress,
  handle,
}: {
  group: RepeatGroup;
  paceUnit: PaceUnit;
  expanded: boolean;
  onPress: () => void;
  handle?: React.ReactNode;
}) {
  const lines = useLargeText() ? undefined : 1;
  return (
    <View style={sumStyles.row}>
      {handle}
      <TouchableOpacity
        style={sumStyles.pressColumn}
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <View style={sumStyles.pressArea}>
          <Ionicons name="repeat-outline" size={16} color={Colors.primary} />
          <View style={sumStyles.textCol}>
            <Text style={[sumStyles.title, { color: Colors.primary }]} numberOfLines={lines}>
              Repeat {group.repetitions}×{group.name ? ` · ${group.name}` : ''}
            </Text>
          </View>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-forward'} size={18} color={Colors.textMuted} />
        </View>
        {!expanded && group.blocks.map((inner) =>
          inner.blockType === 'segment' ? (
            <View key={inner.id} style={sumStyles.innerLine}>
              <View style={[sumStyles.smallDot, { backgroundColor: segmentColor(inner) }]} />
              <Text style={sumStyles.innerText} numberOfLines={lines}>
                {inner.label || defaultSegmentLabel(inner.segmentType)}
                <Text style={sumStyles.detail}>  {summarizeSegment(inner, paceUnit)}</Text>
              </Text>
            </View>
          ) : null,
        )}
      </TouchableOpacity>
    </View>
  );
}

function SegmentTypePicker({ onPick, onCancel }: { onPick: (t: SegmentType) => void; onCancel: () => void }) {
  return (
    <View style={sumStyles.pickerBox}>
      <View style={sumStyles.pickerHeader}>
        <Text style={segStyles.sectionLabel}>Add block</Text>
        <TouchableOpacity onPress={onCancel} hitSlop={8}>
          <Ionicons name="close" size={16} color={Colors.textMuted} />
        </TouchableOpacity>
      </View>
      <View style={pickerTypeStyles.row}>
        {SEGMENT_TYPES.map((st) => {
          const c = intervalColor(segmentToIntervalType(st.value));
          return (
            <TouchableOpacity
              key={st.value}
              style={[pickerTypeStyles.chip, { borderColor: c + '66' }]}
              onPress={() => onPick(st.value)}
              activeOpacity={0.7}
            >
              <Text style={[pickerTypeStyles.chipText, { color: c }]}>{st.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const pickerTypeStyles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: Spacing.sm },
  chip: { paddingVertical: Spacing.xs, paddingHorizontal: Spacing.sm, borderRadius: BorderRadius.sm, borderWidth: 1.5, borderColor: Colors.surfaceLight, backgroundColor: Colors.surfaceLight },
  chipText: { fontSize: FontSize.xs, fontWeight: '800', letterSpacing: 0.5, color: Colors.textMuted },
});

type HrMode = 'below' | 'range' | 'zone';

function HeartRateTargetPicker({
  segment,
  onChange,
}: {
  segment: Segment;
  onChange: (partial: Partial<Segment>) => void;
}) {
  const mode: HrMode = segment.hrTargetMode ?? 'below';
  const [zones, setZones] = useState<import('../heartRate/hrZones').HeartRateZone[]>([]);
  const [zonesSheetOpen, setZonesSheetOpen] = useState(false);

  const refreshZones = useCallback(() => {
    import('../heartRate/hrZones').then(({ loadZoneConfig }) =>
      loadZoneConfig().then((c) => setZones(c.zones)),
    );
  }, []);

  useEffect(() => { refreshZones(); }, [refreshZones]);

  const setMode = (next: HrMode) => {
    hapticTap();
    if (next === 'below') {
      onChange({ hrTargetMode: 'below', targetHeartRate: segment.targetHeartRate ?? 150, hrTargetMax: undefined, hrTargetZone: undefined });
    } else if (next === 'range') {
      const lo = segment.targetHeartRate ?? 130;
      onChange({ hrTargetMode: 'range', targetHeartRate: lo, hrTargetMax: segment.hrTargetMax ?? lo + 20, hrTargetZone: undefined });
    } else {
      onChange({ hrTargetMode: 'zone', hrTargetZone: segment.hrTargetZone ?? 2, targetHeartRate: undefined, hrTargetMax: undefined });
    }
  };

  return (
    <View style={hrStyles.container}>
      <Text style={hrStyles.header}>Heart rate target</Text>

      {/* Mode tabs */}
      <View style={hrStyles.tabRow}>
        {(['below', 'range', 'zone'] as HrMode[]).map((m) => {
          const active = mode === m;
          return (
            <TouchableOpacity
              key={m}
              style={[hrStyles.tab, active && hrStyles.tabActive]}
              onPress={() => setMode(m)}
              activeOpacity={0.7}
            >
              <Text style={[hrStyles.tabText, active && hrStyles.tabTextActive]}>
                {m.charAt(0).toUpperCase() + m.slice(1)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Below mode */}
      {mode === 'below' && (
        <View style={hrStyles.modeCard}>
          <Text style={hrStyles.modeLabel}>Stay below</Text>
          <HrStepper
            value={segment.targetHeartRate ?? 150}
            onChange={(v) => onChange({ targetHeartRate: v })}
          />
        </View>
      )}

      {/* Range mode */}
      {mode === 'range' && (
        <View style={hrStyles.modeCard}>
          <View style={hrStyles.rangeRow}>
            <View style={hrStyles.rangeCol}>
              <Text style={hrStyles.modeLabel}>Min</Text>
              <HrStepperCompact
                value={segment.targetHeartRate ?? 130}
                onChange={(v) => {
                  const max = segment.hrTargetMax ?? v + 20;
                  onChange({ targetHeartRate: v, hrTargetMax: Math.max(max, v + 1) });
                }}
              />
            </View>
            <Text style={hrStyles.rangeDash}>&ndash;</Text>
            <View style={hrStyles.rangeCol}>
              <Text style={hrStyles.modeLabel}>Max</Text>
              <HrStepperCompact
                value={segment.hrTargetMax ?? 150}
                onChange={(v) => {
                  const min = segment.targetHeartRate ?? 130;
                  onChange({ hrTargetMax: v, targetHeartRate: Math.min(min, v - 1) });
                }}
              />
            </View>
          </View>
        </View>
      )}

      {/* Zone mode */}
      {mode === 'zone' && (
        <View style={hrStyles.zoneList}>
          {zones.length > 0 ? zones.map((zone) => {
            const active = segment.hrTargetZone === zone.id;
            const color = ZONE_META_COLORS[zone.id] ?? Colors.textMuted;
            return (
              <TouchableOpacity
                key={zone.id}
                style={[hrStyles.zoneRow, active && { borderColor: color + '66', backgroundColor: color + '0C' }]}
                onPress={() => { hapticTap(); onChange({ hrTargetZone: zone.id }); }}
                activeOpacity={0.7}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
              >
                <View style={[hrStyles.zoneDot, { backgroundColor: color }]} />
                <View style={hrStyles.zoneBody}>
                  <Text style={hrStyles.zoneName}>Zone {zone.id}</Text>
                  <Text style={hrStyles.zoneLabel}>{zone.name}</Text>
                </View>
                <Text style={[hrStyles.zoneRange, { color }]}>
                  {zone.min}&ndash;{zone.max} bpm
                </Text>
                {active && <Ionicons name="checkmark" size={18} color={color} />}
              </TouchableOpacity>
            );
          }) : (
            <Text style={hrStyles.zoneEmptyText}>Loading zones...</Text>
          )}

          <TouchableOpacity
            style={hrStyles.manageLink}
            onPress={() => { hapticTap(); setZonesSheetOpen(true); }}
            activeOpacity={0.7}
          >
            <Ionicons name="settings-outline" size={14} color={Colors.accent} />
            <Text style={hrStyles.manageLinkText}>Manage heart rate zones</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Inline zone editor sheet */}
      <Modal
        visible={zonesSheetOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setZonesSheetOpen(false)}
      >
        <HrZoneEditorSheet
          onClose={() => { setZonesSheetOpen(false); refreshZones(); }}
        />
      </Modal>
    </View>
  );
}

const ZONE_META_COLORS: Record<number, string> = {
  1: '#94A3B8',
  2: '#4ADE80',
  3: '#60A5FA',
  4: '#FBBF24',
  5: '#F87171',
};

/** Full-size stepper for single-value modes (Below). Tap the number to type a precise value. */
function HrStepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState('');

  const startEdit = () => { setEditText(value.toString()); setEditing(true); };
  const commitEdit = () => {
    const n = parseInt(editText, 10);
    if (!isNaN(n) && n >= 40 && n <= 220) onChange(n);
    setEditing(false);
  };

  return (
    <View style={hrStyles.stepperRow}>
      <TouchableOpacity
        style={hrStyles.stepperBtn}
        onPress={() => { hapticTap(); onChange(Math.max(40, value - 5)); }}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Decrease"
      >
        <Ionicons name="remove" size={20} color={Colors.textPrimary} />
      </TouchableOpacity>
      {editing ? (
        <View style={hrStyles.stepperValue}>
          <TextInput
            style={hrStyles.stepperInput}
            value={editText}
            onChangeText={setEditText}
            onBlur={commitEdit}
            onSubmitEditing={commitEdit}
            keyboardType="number-pad"
            maxLength={3}
            autoFocus
            selectTextOnFocus
            returnKeyType="done"
            maxFontSizeMultiplier={MaxFontScale.display}
            accessibilityLabel="Heart rate"
          />
          <Text style={hrStyles.stepperUnit}>bpm</Text>
        </View>
      ) : (
        <TouchableOpacity style={hrStyles.stepperValue} onPress={startEdit} activeOpacity={0.7} accessibilityHint="Tap to enter a value">
          <Text style={hrStyles.stepperText} maxFontSizeMultiplier={MaxFontScale.display}>
            {value}
          </Text>
          <Text style={hrStyles.stepperUnit}>bpm</Text>
        </TouchableOpacity>
      )}
      <TouchableOpacity
        style={hrStyles.stepperBtn}
        onPress={() => { hapticTap(); onChange(Math.min(220, value + 5)); }}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Increase"
      >
        <Ionicons name="add" size={20} color={Colors.textPrimary} />
      </TouchableOpacity>
    </View>
  );
}

/** Compact stepper for side-by-side range layout. Tap the number to type a precise value. */
function HrStepperCompact({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState('');

  const startEdit = () => { setEditText(value.toString()); setEditing(true); };
  const commitEdit = () => {
    const n = parseInt(editText, 10);
    if (!isNaN(n) && n >= 40 && n <= 220) onChange(n);
    setEditing(false);
  };

  return (
    <View style={hrStyles.compactCol}>
      <View style={hrStyles.compactRow}>
        <TouchableOpacity
          style={hrStyles.compactBtn}
          onPress={() => { hapticTap(); onChange(Math.max(40, value - 5)); }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Decrease"
        >
          <Ionicons name="chevron-back" size={18} color={Colors.textPrimary} />
        </TouchableOpacity>
        {editing ? (
          <TextInput
            style={hrStyles.compactInput}
            value={editText}
            onChangeText={setEditText}
            onBlur={commitEdit}
            onSubmitEditing={commitEdit}
            keyboardType="number-pad"
            maxLength={3}
            autoFocus
            selectTextOnFocus
            returnKeyType="done"
            maxFontSizeMultiplier={MaxFontScale.display}
            accessibilityLabel="Heart rate"
          />
        ) : (
          <TouchableOpacity onPress={startEdit} activeOpacity={0.7} accessibilityHint="Tap to enter a value">
            <Text style={hrStyles.compactValue} maxFontSizeMultiplier={MaxFontScale.display}>
              {value}
            </Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={hrStyles.compactBtn}
          onPress={() => { hapticTap(); onChange(Math.min(220, value + 5)); }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Increase"
        >
          <Ionicons name="chevron-forward" size={18} color={Colors.textPrimary} />
        </TouchableOpacity>
      </View>
      <Text style={hrStyles.compactUnit}>bpm</Text>
    </View>
  );
}

/** Inline zone editor sheet — same controls as the settings page, without navigation chrome. */
function HrZoneEditorSheet({ onClose }: { onClose: () => void }) {
  const [config, setConfig] = useState<import('../heartRate/hrZones').HeartRateZoneConfig | null>(null);
  const [editingZone, setEditingZone] = useState<number | null>(null);
  const [editMax, setEditMax] = useState('');
  const [maxHrInput, setMaxHrInput] = useState('');
  const [showCalc, setShowCalc] = useState(false);

  useEffect(() => {
    import('../heartRate/hrZones').then(({ loadZoneConfig }) =>
      loadZoneConfig().then((c) => {
        setConfig(c);
        setMaxHrInput(c.maxHr.toString());
      }),
    );
  }, []);

  if (!config) return null;

  const zones = config.zones;
  const globalMin = zones[0]?.min ?? 100;
  const globalMax = zones[zones.length - 1]?.max ?? 200;
  const barTotal = globalMax - globalMin;

  const updateZones = (nextZones: import('../heartRate/hrZones').HeartRateZone[]) => {
    setConfig((prev) => prev ? { ...prev, zones: nextZones, source: 'manual' } : prev);
  };

  const handleEditZone = (zone: import('../heartRate/hrZones').HeartRateZone) => {
    hapticTap();
    if (editingZone === zone.id) { setEditingZone(null); return; }
    setEditingZone(zone.id);
    setEditMax(zone.max.toString());
  };

  const commitBoundary = (zoneId: number) => {
    const val = parseInt(editMax, 10);
    const zone = zones.find((z) => z.id === zoneId);
    if (!zone || isNaN(val)) return;
    const minAllowed = zone.min + 1;
    const nextZone = zones.find((z) => z.id === zoneId + 1);
    const maxAllowed = nextZone ? nextZone.max - 1 : globalMax;
    const clamped = Math.min(maxAllowed, Math.max(minAllowed, val));
    import('../heartRate/hrZones').then(({ setZoneUpperBound }) => {
      updateZones(setZoneUpperBound(zones, zoneId, clamped));
    });
    setEditMax(clamped.toString());
  };

  const handleAutoCalc = () => {
    const hr = parseInt(maxHrInput, 10);
    if (isNaN(hr) || hr < 140 || hr > 230) return;
    hapticTap();
    import('../heartRate/hrZones').then(({ zonesFromMaxHr }) => {
      setConfig({ zones: zonesFromMaxHr(hr), maxHr: hr, source: 'max_hr' });
    });
    setShowCalc(false);
    setEditingZone(null);
  };

  const handleSave = async () => {
    const { saveZoneConfig, validateZones } = await import('../heartRate/hrZones');
    if (!validateZones(config.zones)) return;
    await saveZoneConfig(config);
    hapticTap();
    onClose();
  };

  return (
    <View style={zoneSheetStyles.container}>
      {/* Handle bar + header */}
      <View style={zoneSheetStyles.handleBar} />
      <View style={zoneSheetStyles.header}>
        <Text style={zoneSheetStyles.title}>Heart rate zones</Text>
        <TouchableOpacity onPress={onClose} hitSlop={8}>
          <Ionicons name="close" size={22} color={Colors.textMuted} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={zoneSheetStyles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Zone bar */}
        <View style={zoneSheetStyles.barRow}>
          {zones.map((zone) => {
            const width = barTotal > 0 ? ((zone.max - zone.min + 1) / (barTotal + 1)) * 100 : 20;
            return (
              <View
                key={zone.id}
                style={[zoneSheetStyles.barSegment, { width: `${width}%`, backgroundColor: ZONE_META_COLORS[zone.id] ?? Colors.textMuted }]}
              />
            );
          })}
        </View>
        <View style={zoneSheetStyles.barLabels}>
          <Text style={zoneSheetStyles.barLabel}>{globalMin} bpm</Text>
          <Text style={zoneSheetStyles.barLabel}>{globalMax} bpm</Text>
        </View>

        {/* Zone rows */}
        {zones.map((zone) => {
          const color = ZONE_META_COLORS[zone.id] ?? Colors.textMuted;
          const isEditing = editingZone === zone.id;
          const isLast = zone.id === 5;
          return (
            <View key={zone.id}>
              <TouchableOpacity
                style={[zoneSheetStyles.zoneRow, isEditing && zoneSheetStyles.zoneRowActive]}
                onPress={() => handleEditZone(zone)}
                activeOpacity={0.7}
              >
                <View style={[zoneSheetStyles.badge, { backgroundColor: color + '22', borderColor: color }]}>
                  <Text style={[zoneSheetStyles.badgeText, { color }]}>Z{zone.id}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={zoneSheetStyles.zoneName}>{zone.name}</Text>
                  <Text style={zoneSheetStyles.zoneSubtext}>Zone {zone.id}</Text>
                </View>
                <Text style={[zoneSheetStyles.zoneRange, { color }]}>{zone.min}&ndash;{zone.max}</Text>
                <Ionicons name={isEditing ? 'chevron-down' : 'chevron-forward'} size={16} color={Colors.textMuted} />
              </TouchableOpacity>

              {isEditing && !isLast && (
                <View style={zoneSheetStyles.editSection}>
                  <Text style={zoneSheetStyles.editLabel}>Upper boundary</Text>
                  <View style={zoneSheetStyles.editRow}>
                    <TouchableOpacity
                      style={zoneSheetStyles.editStepBtn}
                      onPress={() => {
                        hapticTap();
                        const v = Math.max(zone.min + 1, parseInt(editMax, 10) - 1);
                        setEditMax(v.toString());
                        import('../heartRate/hrZones').then(({ setZoneUpperBound }) => {
                          updateZones(setZoneUpperBound(zones, zone.id, v));
                        });
                      }}
                      hitSlop={8}
                    >
                      <Ionicons name="remove" size={18} color={Colors.textPrimary} />
                    </TouchableOpacity>
                    <TextInput
                      style={zoneSheetStyles.editInput}
                      value={editMax}
                      onChangeText={setEditMax}
                      onBlur={() => commitBoundary(zone.id)}
                      onSubmitEditing={() => commitBoundary(zone.id)}
                      keyboardType="number-pad"
                      maxLength={3}
                      returnKeyType="done"
                      maxFontSizeMultiplier={MaxFontScale.display}
                    />
                    <TouchableOpacity
                      style={zoneSheetStyles.editStepBtn}
                      onPress={() => {
                        hapticTap();
                        const nextZone = zones.find((z) => z.id === zone.id + 1);
                        const maxAllowed = nextZone ? nextZone.max - 1 : globalMax;
                        const v = Math.min(maxAllowed, parseInt(editMax, 10) + 1);
                        setEditMax(v.toString());
                        import('../heartRate/hrZones').then(({ setZoneUpperBound }) => {
                          updateZones(setZoneUpperBound(zones, zone.id, v));
                        });
                      }}
                      hitSlop={8}
                    >
                      <Ionicons name="add" size={18} color={Colors.textPrimary} />
                    </TouchableOpacity>
                    <Text style={zoneSheetStyles.editUnit}>bpm</Text>
                  </View>
                  <Text style={zoneSheetStyles.editHint}>
                    Zone {zone.id + 1} starts at {parseInt(editMax, 10) + 1 || '...'} bpm
                  </Text>
                </View>
              )}
            </View>
          );
        })}

        {/* Auto-calc toggle */}
        <TouchableOpacity
          style={zoneSheetStyles.calcToggle}
          onPress={() => { hapticTap(); setShowCalc((o) => !o); }}
          activeOpacity={0.7}
        >
          <Ionicons name="calculator-outline" size={16} color={Colors.accent} />
          <Text style={zoneSheetStyles.calcToggleText}>
            {showCalc ? 'Hide calculator' : 'Calculate from max heart rate'}
          </Text>
        </TouchableOpacity>

        {showCalc && (
          <View style={zoneSheetStyles.calcCard}>
            <Text style={zoneSheetStyles.calcHint}>
              A common estimate is 220 minus your age.
            </Text>
            <View style={zoneSheetStyles.calcInputRow}>
              <TextInput
                style={zoneSheetStyles.calcInput}
                value={maxHrInput}
                onChangeText={setMaxHrInput}
                keyboardType="number-pad"
                maxLength={3}
                placeholder="195"
                placeholderTextColor={Colors.textMuted}
                returnKeyType="done"
                maxFontSizeMultiplier={MaxFontScale.display}
              />
              <Text style={zoneSheetStyles.calcUnit}>bpm</Text>
              <TouchableOpacity style={zoneSheetStyles.calcBtn} onPress={handleAutoCalc} activeOpacity={0.8}>
                <Text style={zoneSheetStyles.calcBtnText}>Calculate</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Save */}
        <TouchableOpacity style={zoneSheetStyles.saveBtn} onPress={handleSave} activeOpacity={0.8}>
          <Text style={zoneSheetStyles.saveBtnText}>Save zones</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const zoneSheetStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  handleBar: { width: 36, height: 4, borderRadius: 2, backgroundColor: Colors.surfaceLight, alignSelf: 'center', marginTop: Spacing.sm },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.md },
  title: { fontSize: FontSize.lg, fontWeight: '800', color: Colors.textPrimary },
  scrollContent: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  barRow: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, marginBottom: Spacing.xs },
  barSegment: { height: 10, borderRadius: 3 },
  barLabels: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: Spacing.md },
  barLabel: { fontSize: FontSize.xs - 1, color: Colors.textMuted, fontWeight: '600' },
  zoneRow: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing.sm,
    backgroundColor: Colors.surface, padding: Spacing.sm + 2, borderRadius: BorderRadius.md,
    marginBottom: Spacing.xs, borderWidth: 1.5, borderColor: 'transparent',
  },
  zoneRowActive: { borderColor: Colors.surfaceLight },
  badge: { width: 36, height: 36, borderRadius: BorderRadius.sm, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center' },
  badgeText: { fontSize: FontSize.xs, fontWeight: '800' },
  zoneName: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.textPrimary },
  zoneSubtext: { fontSize: FontSize.xs - 1, color: Colors.textMuted, marginTop: 1 },
  zoneRange: { fontSize: FontSize.sm, fontWeight: '700', fontVariant: ['tabular-nums'] },
  editSection: { backgroundColor: Colors.surface, marginTop: -Spacing.xs, marginBottom: Spacing.xs, paddingHorizontal: Spacing.sm + 2, paddingBottom: Spacing.sm, borderBottomLeftRadius: BorderRadius.md, borderBottomRightRadius: BorderRadius.md },
  editLabel: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.textSecondary, marginBottom: Spacing.xs },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  editStepBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.surfaceLight, justifyContent: 'center', alignItems: 'center' },
  editInput: { backgroundColor: Colors.background, color: Colors.textPrimary, fontSize: FontSize.lg, fontWeight: '800', fontVariant: ['tabular-nums'], width: 64, height: 40, borderRadius: BorderRadius.sm, textAlign: 'center', padding: 0, borderWidth: 1, borderColor: Colors.surfaceLight },
  editUnit: { fontSize: FontSize.sm, color: Colors.textMuted, fontWeight: '600' },
  editHint: { fontSize: FontSize.xs - 1, color: Colors.textMuted, marginTop: Spacing.xs },
  calcToggle: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingVertical: Spacing.sm, marginTop: Spacing.xs },
  calcToggleText: { fontSize: FontSize.sm, color: Colors.accent, fontWeight: '600' },
  calcCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.md, padding: Spacing.md, marginBottom: Spacing.sm },
  calcHint: { fontSize: FontSize.xs, color: Colors.textMuted, lineHeight: 18, marginBottom: Spacing.sm },
  calcInputRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  calcInput: { backgroundColor: Colors.background, color: Colors.textPrimary, fontSize: FontSize.lg, fontWeight: '800', fontVariant: ['tabular-nums'], width: 64, height: 40, borderRadius: BorderRadius.sm, textAlign: 'center', padding: 0, borderWidth: 1, borderColor: Colors.surfaceLight },
  calcUnit: { fontSize: FontSize.sm, color: Colors.textMuted, fontWeight: '600' },
  calcBtn: { flex: 1, backgroundColor: Colors.accent + '22', paddingVertical: Spacing.sm, borderRadius: BorderRadius.md, alignItems: 'center' },
  calcBtnText: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.accent },
  saveBtn: { backgroundColor: Colors.primary, paddingVertical: Spacing.md, borderRadius: BorderRadius.md, alignItems: 'center', marginTop: Spacing.md },
  saveBtnText: { fontSize: FontSize.md, fontWeight: '800', color: Colors.black },
});

const hrStyles = StyleSheet.create({
  container: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md },
  header: { fontSize: FontSize.sm, fontWeight: '600', color: Colors.textSecondary, textAlign: 'center', marginBottom: Spacing.md },
  tabRow: { flexDirection: 'row', backgroundColor: Colors.background, borderRadius: BorderRadius.md, padding: 3, marginBottom: Spacing.md },
  tab: { flex: 1, paddingVertical: Spacing.sm + 2, alignItems: 'center', borderRadius: BorderRadius.sm },
  tabActive: { backgroundColor: Colors.surfaceLight },
  tabText: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.textMuted },
  tabTextActive: { color: Colors.textPrimary, fontWeight: '800' },
  modeCard: { paddingVertical: Spacing.xs },
  modeLabel: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.textSecondary, textAlign: 'center', marginBottom: Spacing.sm },
  stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.md },
  stepperBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.surfaceLight, justifyContent: 'center', alignItems: 'center' },
  stepperValue: { alignItems: 'center', minWidth: 80 },
  stepperText: { fontSize: FontSize.xxl, fontWeight: '800', color: Colors.danger, fontVariant: ['tabular-nums'] },
  stepperInput: { fontSize: FontSize.xxl, fontWeight: '800', color: Colors.danger, fontVariant: ['tabular-nums'], textAlign: 'center', minWidth: 80, padding: 0, borderBottomWidth: 2, borderBottomColor: Colors.danger + '44' },
  stepperUnit: { fontSize: FontSize.xs, color: Colors.textMuted, fontWeight: '600', marginTop: 2 },
  rangeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.md },
  rangeCol: { alignItems: 'center', flex: 1 },
  rangeDash: { fontSize: FontSize.xl, fontWeight: '700', color: Colors.textMuted },
  compactCol: { alignItems: 'center', gap: 2 },
  compactRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  compactBtn: { width: 28, height: 28, borderRadius: BorderRadius.sm, backgroundColor: Colors.surfaceLight, justifyContent: 'center', alignItems: 'center' },
  compactValue: { fontSize: FontSize.xl, fontWeight: '800', color: Colors.danger, fontVariant: ['tabular-nums'] },
  compactInput: { fontSize: FontSize.xl, fontWeight: '800', color: Colors.danger, fontVariant: ['tabular-nums'], textAlign: 'center', width: 56, padding: 0, borderBottomWidth: 2, borderBottomColor: Colors.danger + '44' },
  compactUnit: { fontSize: FontSize.xs - 1, color: Colors.textMuted, fontWeight: '600' },
  zoneList: {},
  zoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.xs,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  zoneDot: { width: 8, height: 8, borderRadius: 4 },
  zoneBody: { flex: 1 },
  zoneName: { fontSize: FontSize.md, fontWeight: '700', color: Colors.textPrimary },
  zoneLabel: { fontSize: FontSize.xs, color: Colors.textMuted, marginTop: 1 },
  zoneRange: { fontSize: FontSize.sm, fontWeight: '700', fontVariant: ['tabular-nums'] },
  zoneEmptyText: { fontSize: FontSize.sm, color: Colors.textMuted, textAlign: 'center', paddingVertical: Spacing.md },
  manageLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    marginTop: Spacing.xs,
  },
  manageLinkText: { fontSize: FontSize.sm, fontWeight: '600', color: Colors.accent },
});

// ── Effort slider ────────────────────────────────────────────────────

const EFFORT_MIN = 1;
const EFFORT_MAX = 10;
const THUMB_SIZE = 28;

function effortColor(n: number): string {
  if (n <= 3) return Colors.accent;
  if (n <= 6) return '#F59E0B';
  return Colors.danger;
}

function EffortSlider({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const trackWidthSV = useSharedValue(0);
  const positionX = useSharedValue(0);
  const isDragging = useSharedValue(false);
  const discreteValue = useSharedValue(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    discreteValue.value = value;
    if (isDragging.value) return;
    if (trackWidthSV.value > 0) {
      positionX.value = ((value - EFFORT_MIN) / (EFFORT_MAX - EFFORT_MIN)) * trackWidthSV.value;
    }
  }, [value]);

  const notifyChange = useCallback((next: number) => {
    hapticTap();
    onChangeRef.current(next);
  }, []);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(0)
        .onBegin((e) => {
          'worklet';
          isDragging.value = true;
          if (trackWidthSV.value <= 0) return;
          const frac = Math.max(0, Math.min(1, e.x / trackWidthSV.value));
          positionX.value = frac * trackWidthSV.value;
          const next = Math.min(EFFORT_MAX, Math.max(EFFORT_MIN, Math.round(EFFORT_MIN + frac * (EFFORT_MAX - EFFORT_MIN))));
          if (next !== discreteValue.value) {
            discreteValue.value = next;
            runOnJS(notifyChange)(next);
          }
        })
        .onUpdate((e) => {
          'worklet';
          if (trackWidthSV.value <= 0) return;
          const frac = Math.max(0, Math.min(1, e.x / trackWidthSV.value));
          positionX.value = frac * trackWidthSV.value;
          const next = Math.min(EFFORT_MAX, Math.max(EFFORT_MIN, Math.round(EFFORT_MIN + frac * (EFFORT_MAX - EFFORT_MIN))));
          if (next !== discreteValue.value) {
            discreteValue.value = next;
            runOnJS(notifyChange)(next);
          }
        })
        .onFinalize(() => {
          'worklet';
          isDragging.value = false;
          if (trackWidthSV.value > 0) {
            positionX.value = ((discreteValue.value - EFFORT_MIN) / (EFFORT_MAX - EFFORT_MIN)) * trackWidthSV.value;
          }
        }),
    [notifyChange],
  );

  const fillAnimStyle = useAnimatedStyle(() => ({
    width: positionX.value,
  }));

  const thumbAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: positionX.value - THUMB_SIZE / 2 }],
  }));

  const color = effortColor(value);
  const label = effortToIntensity(value);
  const displayLabel = label.charAt(0).toUpperCase() + label.slice(1);

  return (
    <View>
      <View style={sliderStyles.header}>
        <Text style={[sliderStyles.valueLabel, { color }]}>{value}/10</Text>
        <Text style={sliderStyles.nameLabel}>{displayLabel}</Text>
      </View>

      <GestureDetector gesture={pan}>
        <View
          style={sliderStyles.trackContainer}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            trackWidthSV.value = w;
            if (!isDragging.value) {
              positionX.value = ((value - EFFORT_MIN) / (EFFORT_MAX - EFFORT_MIN)) * w;
            }
          }}
        >
          <View style={sliderStyles.track} />
          <Reanimated.View style={[sliderStyles.trackFill, { backgroundColor: color }, fillAnimStyle]} />
          <Reanimated.View style={[sliderStyles.thumb, { backgroundColor: color }, thumbAnimStyle]} />
        </View>
      </GestureDetector>

      <View style={sliderStyles.scaleRow}>
        <Text style={sliderStyles.scaleText}>Easy</Text>
        <Text style={sliderStyles.scaleText}>All-out</Text>
      </View>
    </View>
  );
}

const sliderStyles = StyleSheet.create({
  header: { alignItems: 'center', marginBottom: Spacing.md },
  valueLabel: { fontSize: FontSize.xl, fontWeight: '800' },
  nameLabel: { fontSize: FontSize.sm, color: Colors.textSecondary, marginTop: 2 },
  trackContainer: { height: THUMB_SIZE + 16, justifyContent: 'center', paddingHorizontal: THUMB_SIZE / 2 },
  track: { height: 6, borderRadius: 3, backgroundColor: Colors.surfaceLight },
  trackFill: { position: 'absolute', left: THUMB_SIZE / 2, height: 6, borderRadius: 3 },
  thumb: { position: 'absolute', top: (THUMB_SIZE + 16 - THUMB_SIZE) / 2, left: 0, width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: THUMB_SIZE / 2, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4, elevation: 4 },
  scaleRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.xs },
  scaleText: { fontSize: FontSize.xs - 1, color: Colors.textMuted, fontWeight: '600' },
});

/** Which intensity mode is active in the tabbed UI. */
type IntensityMode = 'none' | 'effort' | 'pace' | 'hr';

function getIntensityMode(seg: Segment): IntensityMode {
  if (seg.targetPace != null) return 'pace';
  if (seg.targetHeartRate != null) return 'hr';
  if (seg.intensity || seg.effort) return 'effort';
  return 'none';
}

/** Quick presets for time-based duration. */
const TIME_PRESETS = [
  { label: '5m', seconds: 300 },
  { label: '10m', seconds: 600 },
  { label: '15m', seconds: 900 },
  { label: '20m', seconds: 1200 },
  { label: '30m', seconds: 1800 },
];

export function SegmentEditor({
  segment,
  onChange,
  paceUnit,
  onOpenAudio,
}: {
  segment: Segment;
  onChange: (s: Segment) => void;
  paceUnit: PaceUnit;
  onOpenAudio?: () => void;
}) {
  const [typePickerOpen, setTypePickerOpen] = useState(false);
  const [intensityMode, setIntensityMode] = useState<IntensityMode>(getIntensityMode(segment));
  const large = useLargeText();
  const autoEffort = intensityToEffort(segment.intensity);
  const currentEffort = segment.effort ?? autoEffort ?? 5;

  const update = (partial: Partial<Segment>) => onChange({ ...segment, ...partial });

  const changeType = (next: SegmentType) => {
    setTypePickerOpen(false);
    if (next === segment.segmentType) return;
    const prevDefault = SEGMENT_DEFAULTS[segment.segmentType].intensity;
    const untouched =
      segment.targetPace == null &&
      segment.intensity === prevDefault &&
      !(segment.effort != null && segment.effort !== autoEffort);
    if (untouched) {
      const nextIntensity = SEGMENT_DEFAULTS[next].intensity;
      update({ segmentType: next, intensity: nextIntensity, effort: intensityToEffort(nextIntensity) });
    } else {
      update({ segmentType: next });
    }
  };

  const switchIntensityMode = (mode: IntensityMode) => {
    hapticTap();
    setIntensityMode(mode);
    if (mode === 'none') {
      update({ intensity: undefined, effort: undefined, targetPace: undefined, paceVariationSeconds: undefined, targetHeartRate: undefined, hrTargetMode: undefined, hrTargetMax: undefined, hrTargetZone: undefined });
    } else if (mode === 'effort') {
      const eff = segment.effort ?? autoEffort ?? 5;
      update({ targetPace: undefined, paceVariationSeconds: undefined, targetHeartRate: undefined, hrTargetMode: undefined, hrTargetMax: undefined, hrTargetZone: undefined, effort: eff, intensity: effortToIntensity(eff) });
    } else if (mode === 'pace') {
      update({ intensity: undefined, effort: undefined, targetHeartRate: undefined, hrTargetMode: undefined, hrTargetMax: undefined, hrTargetZone: undefined, targetPace: segment.targetPace ?? (paceUnit === 'minPerKm' ? 5 : 8), paceVariationSeconds: segment.paceVariationSeconds ?? 15 });
    } else if (mode === 'hr') {
      update({ intensity: undefined, effort: undefined, targetPace: undefined, paceVariationSeconds: undefined, targetHeartRate: segment.targetHeartRate ?? 150, hrTargetMode: segment.hrTargetMode ?? 'below' });
    }
  };

  const setEffort = (n: number) => {
    update({ effort: n, intensity: effortToIntensity(n), targetPace: undefined, targetHeartRate: undefined });
  };

  const color = segmentColor(segment);
  const typeDot = intervalColor(segmentToIntervalType(segment.segmentType));
  const typeLabel = SEGMENT_TYPES.find((t) => t.value === segment.segmentType)?.label ?? defaultSegmentLabel(segment.segmentType);
  const current = segment.target.type;
  const divisor = paceUnit === 'minPerMile' ? METERS_PER_MILE : METERS_PER_KM;
  const unitLabel = paceUnit === 'minPerMile' ? 'mi' : 'km';

  return (
    <View style={segStyles.container}>
      {/* ── Segment type ── */}
      <Text style={segStyles.sectionLabel}>Segment type</Text>
      <TouchableOpacity
        style={segStyles.typeDropdown}
        onPress={() => { hapticTap(); setTypePickerOpen((o) => !o); }}
        activeOpacity={0.7}
      >
        <View style={[segStyles.typeDot, { backgroundColor: typeDot }]} />
        <Text style={segStyles.typeDropdownText}>{typeLabel}</Text>
        <Ionicons name={typePickerOpen ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.textMuted} />
      </TouchableOpacity>

      {typePickerOpen && (
        <View style={segStyles.typeMenu}>
          {SEGMENT_TYPES.map((st) => {
            const isActive = segment.segmentType === st.value;
            const c = intervalColor(segmentToIntervalType(st.value));
            return (
              <TouchableOpacity
                key={st.value}
                style={[segStyles.typeMenuItem, isActive && segStyles.typeMenuItemActive]}
                onPress={() => { hapticTap(); changeType(st.value); }}
                activeOpacity={0.7}
              >
                {isActive && <Ionicons name="checkmark" size={16} color={c} style={{ marginRight: 4 }} />}
                <Text style={[segStyles.typeMenuText, isActive && { color: c, fontWeight: '800' }]}>{st.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {/* ── Duration ── */}
      <Text style={[segStyles.sectionLabel, { marginTop: Spacing.lg }]}>Duration</Text>
      <View style={segStyles.tabRow}>
        {(['time', 'distance', 'manual'] as TargetType[]).map((tt) => {
          const active = current === tt;
          return (
            <TouchableOpacity
              key={tt}
              style={[segStyles.tab, active && segStyles.tabActive]}
              onPress={() => {
                hapticTap();
                if (tt === current) return;
                if (tt === 'time') {
                  onChange({ ...segment, target: { type: 'time', durationSeconds: segment.target.durationSeconds ?? SEGMENT_DEFAULTS[segment.segmentType].durationSeconds } });
                } else if (tt === 'distance') {
                  onChange({ ...segment, target: { type: 'distance', distanceMeters: segment.target.distanceMeters ?? metersPerUnit(paceUnit) } });
                } else {
                  onChange({ ...segment, target: { type: 'manual' } });
                }
              }}
              activeOpacity={0.7}
            >
              <Text style={[segStyles.tabText, active && segStyles.tabTextActive]}>{TARGET_LABELS[tt]}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {current === 'time' && (
        <View style={segStyles.durationCard}>
          <View style={segStyles.stepperRow}>
            <TouchableOpacity
              style={segStyles.stepperBtn}
              onPress={() => { hapticTap(); onChange({ ...segment, target: { type: 'time', durationSeconds: Math.max(5, (segment.target.durationSeconds ?? 180) - 60) } }); }}
              hitSlop={8}
            >
              <Ionicons name="remove" size={22} color={Colors.textPrimary} />
            </TouchableOpacity>
            <View style={segStyles.stepperValue}>
              <Text style={[segStyles.stepperBigText, { color }]} maxFontSizeMultiplier={MaxFontScale.display}>
                {formatTime(segment.target.durationSeconds ?? 180)}
              </Text>
              <Text style={segStyles.stepperSubtext}>Minutes</Text>
            </View>
            <TouchableOpacity
              style={segStyles.stepperBtn}
              onPress={() => { hapticTap(); onChange({ ...segment, target: { type: 'time', durationSeconds: (segment.target.durationSeconds ?? 180) + 60 } }); }}
              hitSlop={8}
            >
              <Ionicons name="add" size={22} color={Colors.textPrimary} />
            </TouchableOpacity>
          </View>
          <View style={segStyles.presetRow}>
            {TIME_PRESETS.map((p) => {
              const active = segment.target.durationSeconds === p.seconds;
              return (
                <TouchableOpacity
                  key={p.label}
                  style={[segStyles.presetChip, active && segStyles.presetChipActive]}
                  onPress={() => { hapticTap(); onChange({ ...segment, target: { type: 'time', durationSeconds: p.seconds } }); }}
                  activeOpacity={0.7}
                >
                  <Text style={[segStyles.presetText, active && segStyles.presetTextActive]}>{p.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      {current === 'distance' && (
        <DistanceEditor
          meters={segment.target.distanceMeters ?? metersPerUnit(paceUnit)}
          onChange={(m) => onChange({ ...segment, target: { type: 'distance', distanceMeters: m } })}
          paceUnit={paceUnit}
        />
      )}

      {current === 'manual' && (
        <View style={segStyles.manualCard}>
          <Text style={segStyles.manualText}>Continue until you manually advance to the next segment.</Text>
        </View>
      )}

      {/* ── Intensity target ── */}
      <Text style={[segStyles.sectionLabel, { marginTop: Spacing.lg }]}>Intensity target</Text>
      <View style={segStyles.tabRow}>
        {([
          { key: 'none' as IntensityMode, label: 'None' },
          { key: 'effort' as IntensityMode, label: 'Effort' },
          { key: 'pace' as IntensityMode, label: 'Pace' },
          { key: 'hr' as IntensityMode, label: 'HR' },
        ]).map((tab) => {
          const active = intensityMode === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[segStyles.tab, active && segStyles.tabActive]}
              onPress={() => switchIntensityMode(tab.key)}
              activeOpacity={0.7}
            >
              <Text style={[segStyles.tabText, active && segStyles.tabTextActive]}>{tab.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {intensityMode === 'none' && (
        <View style={segStyles.intensityNoneCard}>
          <Ionicons name="fitness-outline" size={28} color={Colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={segStyles.intensityNoneTitle}>Run freely</Text>
            <Text style={segStyles.intensityNoneDesc}>No specific intensity target.</Text>
          </View>
        </View>
      )}

      {intensityMode === 'effort' && (
        <View style={segStyles.effortCard}>
          <EffortSlider value={currentEffort} onChange={setEffort} />
        </View>
      )}

      {intensityMode === 'pace' && (
        <PacePicker
          targetPace={segment.targetPace ?? (paceUnit === 'minPerKm' ? 5 : 8)}
          onChange={(p) => update({ targetPace: p })}
          paceVariationSeconds={segment.paceVariationSeconds ?? 15}
          onChangeVariation={(s) => update({ paceVariationSeconds: s })}
          paceUnit={paceUnit}
        />
      )}

      {intensityMode === 'hr' && (
        <HeartRateTargetPicker
          segment={segment}
          onChange={(partial) => update(partial)}
        />
      )}

      {/* ── Audio Guidance ── */}
      {onOpenAudio && (
        <>
          <Text style={[segStyles.sectionLabel, { marginTop: Spacing.lg }]}>Guidance</Text>
          <TouchableOpacity
            style={segStyles.audioGuidanceRow}
            onPress={() => { hapticTap(); onOpenAudio(); }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Audio guidance settings"
          >
            <Ionicons name="volume-medium-outline" size={20} color={Colors.textSecondary} />
            <View style={{ flex: 1 }}>
              <Text style={segStyles.audioGuidanceTitle}>Audio Guidance</Text>
              <Text style={segStyles.audioGuidanceSub}>{segmentAudioSummary(segment.audioOverrides)}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

/** Inline distance editor with numeric input and unit label. */
function DistanceEditor({ meters, onChange, paceUnit }: { meters: number; onChange: (m: number) => void; paceUnit: PaceUnit }) {
  const divisor = paceUnit === 'minPerMile' ? METERS_PER_MILE : METERS_PER_KM;
  const unitLabel = paceUnit === 'minPerMile' ? 'mi' : 'km';
  const [editValue, setEditValue] = useState((meters / divisor).toFixed(2));
  const inputWidth = useScaledSize(100, MaxFontScale.display);
  const inputHeight = useScaledSize(44, MaxFontScale.display);

  useEffect(() => {
    setEditValue((meters / divisor).toFixed(2));
  }, [meters, divisor]);

  const commitEdit = () => {
    const val = parseFloat(editValue);
    if (!isNaN(val) && val > 0) {
      onChange(Math.round(val * divisor));
    }
  };

  return (
    <View style={segStyles.distanceCard}>
      <Text style={segStyles.distanceLabel}>Distance ({unitLabel})</Text>
      <TextInput
        style={[segStyles.distanceInput, { width: inputWidth, height: inputHeight }]}
        value={editValue}
        onChangeText={setEditValue}
        onBlur={commitEdit}
        onSubmitEditing={commitEdit}
        keyboardType="decimal-pad"
        maxLength={6}
        returnKeyType="done"
        maxFontSizeMultiplier={MaxFontScale.display}
        accessibilityLabel={`Distance in ${unitLabel}`}
      />
    </View>
  );
}

// ── (Target editor integrated into SegmentEditor tabs) ──────────────

// ── Repeat Group Editor ──────────────────────────────────────────────

export function RepeatGroupEditor({
  group,
  onChangeReps,
  onUpdateInner,
  onRemoveInner,
  onAddInner,
  onMoveInner,
  paceUnit,
  scrollRef,
  onOpenInner,
}: {
  group: RepeatGroup;
  onChangeReps: (n: number) => void;
  onUpdateInner: (idx: number, updater: (b: WorkoutBlock) => WorkoutBlock) => void;
  onRemoveInner: (idx: number) => void;
  onAddInner: (seg: Segment) => void;
  onMoveInner: (from: number, to: number) => void;
  paceUnit: PaceUnit;
  scrollRef: React.RefObject<any>;
  /** When set, tapping an inner segment opens it instead of expanding in place. */
  onOpenInner?: (segmentId: string) => void;
}) {
  const [expandedInnerId, setExpandedInnerId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const innerSwipeTimeRef = useRef(0);

  const toggleInner = (id: string) => {
    if (Date.now() - innerSwipeTimeRef.current < 400) return;
    hapticTap();
    if (onOpenInner) {
      onOpenInner(id);
      return;
    }
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedInnerId((prev) => (prev === id ? null : id));
  };

  const addInner = (type: SegmentType) => {
    const seg = createDefaultSegment(type);
    onAddInner(seg);
    setPickerOpen(false);
    if (onOpenInner) {
      onOpenInner(seg.id);
      return;
    }
    setExpandedInnerId(seg.id);
  };

  return (
    <View style={rgStyles.container}>
      {/* Header: reps */}
      <View style={rgStyles.header}>
        <Text style={segStyles.sectionLabel}>REPETITIONS</Text>
        <View style={styles.repeatRow}>
          <TouchableOpacity
            onPress={() => { hapticTap(); onChangeReps(group.repetitions - 1); }}
            style={styles.stepBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Fewer repetitions"
          >
            <Ionicons name="remove" size={18} color={Colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.repeatCount} maxFontSizeMultiplier={MaxFontScale.display}>{group.repetitions}×</Text>
          <TouchableOpacity
            onPress={() => { hapticTap(); onChangeReps(group.repetitions + 1); }}
            style={styles.stepBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="More repetitions"
          >
            <Ionicons name="add" size={18} color={Colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Nested blocks */}
      <DraggableList
        items={group.blocks}
        keyExtractor={(b) => b.id}
        onReorder={onMoveInner}
        gap={Spacing.sm}
        scrollRef={scrollRef}
        itemLabel={(b) => (b.blockType === 'segment' ? b.label || defaultSegmentLabel(b.segmentType) : 'Nested repeat')}
        renderItem={(inner, ii, handle) => {
          if (inner.blockType !== 'segment') {
            return (
              <View style={rgStyles.innerBlock}>
                <Text style={rgStyles.nestedRepeat}>Nested repeat groups not supported in editor</Text>
              </View>
            );
          }
          const isOpen = !onOpenInner && expandedInnerId === inner.id;
          const innerCard = (
            <View style={rgStyles.innerBlock}>
              <SegmentSummaryRow
                segment={inner}
                paceUnit={paceUnit}
                expanded={isOpen}
                onPress={() => toggleInner(inner.id)}
                handle={group.blocks.length > 1 ? handle : undefined}
              />
              {isOpen && (
                <View style={rgStyles.innerBody}>
                  <SegmentEditor
                    segment={inner}
                    onChange={(updated) => onUpdateInner(ii, () => updated)}
                    paceUnit={paceUnit}
                  />
                  <View style={styles.blockToolbar}>
                    <TouchableOpacity
                      onPress={() => onRemoveInner(ii)}
                      disabled={group.blocks.length <= 1}
                      hitSlop={8}
                      style={styles.toolbarBtn}
                    >
                      <Ionicons name="trash-outline" size={16} color={group.blocks.length <= 1 ? Colors.surfaceLight : Colors.textMuted} />
                      <Text style={[styles.toolbarBtnText, group.blocks.length <= 1 && { color: Colors.surfaceLight }]}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          );

          if (isOpen || group.blocks.length <= 1) return innerCard;

          return (
            <ReanimatedSwipeable
              friction={2}
              rightThreshold={40}
              renderRightActions={() => (
                <SwipeDeleteAction onPress={() => onRemoveInner(ii)} />
              )}
              overshootRight={false}
              containerStyle={styles.swipeableContainer}
              onSwipeableWillOpen={() => { innerSwipeTimeRef.current = Date.now(); }}
            >
              {innerCard}
            </ReanimatedSwipeable>
          );
        }}
      />

      {pickerOpen ? (
        <SegmentTypePicker onPick={addInner} onCancel={() => setPickerOpen(false)} />
      ) : (
        <TouchableOpacity style={styles.addBtn} onPress={() => { hapticTap(); setPickerOpen(true); }}>
          <Ionicons name="add-outline" size={14} color={Colors.accent} />
          <Text style={styles.addBtnText}>Add Segment</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ── Pace picker ──────────────────────────────────────────────────────

const PACE_STEP_SECONDS = 5;

const VARIATION_PRESETS = [
  { label: '±5s', seconds: 5 },
  { label: '±10s', seconds: 10 },
  { label: '±15s', seconds: 15 },
  { label: '±30s', seconds: 30 },
];

function PacePicker({
  targetPace,
  onChange,
  paceVariationSeconds,
  onChangeVariation,
  paceUnit,
}: {
  /** Stored as min/mile decimal; displayed in the runner's chosen unit. */
  targetPace: number;
  onChange: (p: number) => void;
  paceVariationSeconds: number;
  onChangeVariation: (s: number) => void;
  paceUnit: PaceUnit;
}) {
  const [pickerVisible, setPickerVisible] = useState(false);
  const [editMins, setEditMins] = useState('');
  const [editSecs, setEditSecs] = useState('');
  const secsRef = useRef<TextInput>(null);

  const displayPace = paceToUnit(targetPace, paceUnit);
  const { min, sec } = splitPace(displayPace);

  const adjustPace = (deltaSeconds: number) => {
    hapticTap();
    const next = displayPace + deltaSeconds / 60;
    if (next < 1 / 60) return;
    onChange(paceFromUnit(next, paceUnit));
  };

  const openPicker = () => {
    setEditMins(min.toString());
    setEditSecs(sec.toString().padStart(2, '0'));
    setPickerVisible(true);
  };

  const confirmPicker = () => {
    const m = parseInt(editMins, 10) || 0;
    const s = parseInt(editSecs, 10) || 0;
    const total = m + Math.min(59, s) / 60;
    if (total > 0) onChange(paceFromUnit(total, paceUnit));
    setPickerVisible(false);
  };

  const rangeLow = splitPace(Math.max(0, displayPace - paceVariationSeconds / 60));
  const rangeHigh = splitPace(displayPace + paceVariationSeconds / 60);
  const unitSuffix = paceUnit === 'minPerMile' ? '/mi' : '/km';

  return (
    <View style={ppStyles.container}>
      <Text style={ppStyles.header}>Target pace</Text>

      {/* Stepper row */}
      <View style={ppStyles.stepperRow}>
        <View style={ppStyles.stepperCol}>
          <TouchableOpacity
            style={ppStyles.stepperBtn}
            onPress={() => adjustPace(-PACE_STEP_SECONDS)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Faster pace"
          >
            <Ionicons name="remove" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
          <Text style={ppStyles.stepperHint}>Faster</Text>
        </View>

        <TouchableOpacity
          onPress={openPicker}
          activeOpacity={0.7}
          style={ppStyles.valueCol}
          accessibilityRole="button"
          accessibilityHint="Tap to set pace precisely"
        >
          <Text style={ppStyles.valueText} maxFontSizeMultiplier={MaxFontScale.display}>
            {min}:{sec.toString().padStart(2, '0')}
          </Text>
          <Text style={ppStyles.unitText}>
            {paceUnit === 'minPerMile' ? 'min / mile' : 'min / km'}
          </Text>
        </TouchableOpacity>

        <View style={ppStyles.stepperCol}>
          <TouchableOpacity
            style={ppStyles.stepperBtn}
            onPress={() => adjustPace(PACE_STEP_SECONDS)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Slower pace"
          >
            <Ionicons name="add" size={22} color={Colors.textPrimary} />
          </TouchableOpacity>
          <Text style={ppStyles.stepperHint}>Slower</Text>
        </View>
      </View>

      {/* Variation */}
      <View style={ppStyles.divider} />
      <Text style={ppStyles.variationLabel}>Allowed variation</Text>
      <View style={ppStyles.variationRow}>
        {VARIATION_PRESETS.map((p) => {
          const active = paceVariationSeconds === p.seconds;
          return (
            <TouchableOpacity
              key={p.seconds}
              style={ppStyles.variationChip}
              onPress={() => { hapticTap(); onChangeVariation(p.seconds); }}
              activeOpacity={0.7}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
            >
              <View style={[ppStyles.radio, active && ppStyles.radioActive]}>
                {active && <View style={ppStyles.radioDot} />}
              </View>
              <Text style={[ppStyles.variationChipText, active && ppStyles.variationChipTextActive]}>
                {p.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Target range */}
      <View style={ppStyles.rangeCard}>
        <Text style={ppStyles.rangeTitle}>Target range</Text>
        <Text style={ppStyles.rangeValue} maxFontSizeMultiplier={MaxFontScale.display}>
          {rangeLow.min}:{rangeLow.sec.toString().padStart(2, '0')} – {rangeHigh.min}:{rangeHigh.sec.toString().padStart(2, '0')} {unitSuffix}
        </Text>
      </View>

      {/* Precision picker modal */}
      <Modal
        visible={pickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerVisible(false)}
      >
        <View style={ppStyles.backdrop}>
          <View style={ppStyles.modalCard}>
            <Text style={ppStyles.modalTitle}>Set pace</Text>
            <View style={ppStyles.modalInputRow}>
              <TextInput
                style={ppStyles.modalInput}
                value={editMins}
                onChangeText={(t) => {
                  setEditMins(t);
                  if (t.length >= 2) secsRef.current?.focus();
                }}
                keyboardType="number-pad"
                maxLength={2}
                selectTextOnFocus
                autoFocus
                placeholder="M"
                placeholderTextColor={Colors.textMuted}
                accessibilityLabel="Minutes"
                maxFontSizeMultiplier={MaxFontScale.display}
              />
              <Text style={ppStyles.modalColon} maxFontSizeMultiplier={MaxFontScale.display}>:</Text>
              <TextInput
                ref={secsRef}
                style={ppStyles.modalInput}
                value={editSecs}
                onChangeText={setEditSecs}
                onSubmitEditing={confirmPicker}
                keyboardType="number-pad"
                maxLength={2}
                selectTextOnFocus
                placeholder="SS"
                placeholderTextColor={Colors.textMuted}
                accessibilityLabel="Seconds"
                returnKeyType="done"
                maxFontSizeMultiplier={MaxFontScale.display}
              />
              <Text style={ppStyles.modalUnit}>{unitSuffix}</Text>
            </View>
            <View style={ppStyles.modalActions}>
              <TouchableOpacity
                onPress={() => setPickerVisible(false)}
                style={ppStyles.modalCancelBtn}
                activeOpacity={0.7}
              >
                <Text style={ppStyles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={confirmPicker}
                style={ppStyles.modalSetBtn}
                activeOpacity={0.8}
              >
                <Text style={ppStyles.modalSetText}>Set</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const ppStyles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
  },
  header: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: Spacing.lg,
  },
  stepperCol: {
    alignItems: 'center',
    gap: Spacing.xs,
    paddingTop: Spacing.sm,
  },
  stepperBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperHint: {
    fontSize: FontSize.xs - 1,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  valueCol: {
    alignItems: 'center',
    minWidth: 120,
  },
  valueText: {
    fontSize: 44,
    fontWeight: '800',
    color: Colors.primary,
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  unitText: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    fontWeight: '600',
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.surfaceLight,
    marginVertical: Spacing.md,
  },
  variationLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginBottom: Spacing.sm,
  },
  variationRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  variationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 2,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: Colors.textMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioActive: {
    borderColor: Colors.primary,
  },
  radioDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  variationChipText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  variationChipTextActive: {
    color: Colors.textPrimary,
  },
  rangeCard: {
    backgroundColor: Colors.primary + '14',
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md,
    alignItems: 'center',
  },
  rangeTitle: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  rangeValue: {
    fontSize: FontSize.md,
    fontWeight: '800',
    color: Colors.primary,
    fontVariant: ['tabular-nums'],
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.lg,
    width: '100%',
    maxWidth: 320,
  },
  modalTitle: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: Spacing.lg,
  },
  modalInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  modalInput: {
    backgroundColor: Colors.surfaceLight,
    color: Colors.textPrimary,
    fontSize: FontSize.xxl,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    width: 64,
    height: 64,
    borderRadius: BorderRadius.md,
    textAlign: 'center',
    padding: 0,
    borderWidth: 2,
    borderColor: Colors.surfaceLight,
  },
  modalColon: {
    color: Colors.textSecondary,
    fontSize: FontSize.xxl,
    fontWeight: '800',
  },
  modalUnit: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    fontWeight: '600',
    marginLeft: Spacing.xs,
  },
  modalActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: Spacing.sm + 4,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceLight,
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  modalSetBtn: {
    flex: 1,
    paddingVertical: Spacing.sm + 4,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.primary,
    alignItems: 'center',
  },
  modalSetText: {
    fontSize: FontSize.md,
    fontWeight: '800',
    color: Colors.black,
  },
});

// ── Workout options (target distance + category) ────────────────────

function WorkoutOptions({
  open,
  onToggle,
  targetDistance,
  onChangeTargetDistance,
  inferredCategory,
  category,
  onChangeCategory,
  paceUnit,
}: {
  open: boolean;
  onToggle: () => void;
  targetDistance: number;
  onChangeTargetDistance: (m: number) => void;
  inferredCategory: WorkoutCategory;
  category: WorkoutCategory | undefined;
  onChangeCategory: (c: WorkoutCategory | undefined) => void;
  paceUnit: PaceUnit;
}) {
  const large = useLargeText();
  const effective = category ?? inferredCategory;
  const catLabel = CATEGORY_OPTIONS.find((o) => o.value === effective)?.label ?? effective;
  const isAuto = category == null || category === inferredCategory;
  const distLabel = targetDistance > 0
    ? `Target ${formatDistanceShort(targetDistance, paceUnit)}`
    : 'No target distance';

  return (
    <View style={optStyles.container}>
      <TouchableOpacity style={optStyles.header} onPress={onToggle} activeOpacity={0.7}>
        <View style={{ flex: 1 }}>
          <Text style={optStyles.title}>Workout options</Text>
          <Text style={optStyles.summary} numberOfLines={large ? undefined : 1}>
            Category: {catLabel}{isAuto ? ' (auto)' : ''} · {distLabel}
          </Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-forward'} size={18} color={Colors.textMuted} />
      </TouchableOpacity>

      {open && (
        <View style={optStyles.body}>
          <Text style={segStyles.sectionLabel}>TARGET DISTANCE</Text>
          <Text style={styles.targetDistHint}>
            Optional — workout auto-finishes when this GPS distance is reached
          </Text>
          <TargetDistancePicker meters={targetDistance} onChange={onChangeTargetDistance} paceUnit={paceUnit} />
          <CategorySuggestion
            inferred={inferredCategory}
            value={category}
            onChange={onChangeCategory}
          />
        </View>
      )}
    </View>
  );
}

// ── Category suggestion (inferred, overridable) ─────────────────────

const CATEGORY_OPTIONS: { value: WorkoutCategory; label: string; icon: string; color: string }[] = [
  { value: 'easy', label: 'Easy', icon: 'leaf-outline', color: Colors.easy },
  { value: 'tempo', label: 'Tempo', icon: 'speedometer-outline', color: Colors.warning },
  { value: 'intervals', label: 'Intervals', icon: 'repeat-outline', color: Colors.danger },
  { value: 'long_run', label: 'Long Run', icon: 'trail-sign-outline', color: Colors.accent },
  { value: 'race', label: 'Race', icon: 'trophy-outline', color: Colors.primary },
  { value: 'other', label: 'Other', icon: 'ellipsis-horizontal-circle-outline', color: Colors.textSecondary },
];

function CategorySuggestion({
  inferred,
  value,
  onChange,
}: {
  inferred: WorkoutCategory;
  value: WorkoutCategory | undefined;
  onChange: (c: WorkoutCategory | undefined) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const effective = value ?? inferred;
  const opt = CATEGORY_OPTIONS.find((o) => o.value === effective) ?? CATEGORY_OPTIONS[0];
  const isOverridden = value != null && value !== inferred;

  return (
    <View style={catStyles.container}>
      <View style={catStyles.headerRow}>
        <Text style={catStyles.headerLabel}>CATEGORY</Text>
        <TouchableOpacity
          style={[catStyles.suggestedChip, { borderColor: opt.color + '44', backgroundColor: opt.color + '14' }]}
          onPress={() => { hapticTap(); setExpanded(!expanded); }}
          activeOpacity={0.7}
        >
          <Ionicons name={opt.icon as any} size={13} color={opt.color} />
          <Text style={[catStyles.suggestedText, { color: opt.color }]}>{opt.label}</Text>
          {!isOverridden && <Text style={catStyles.suggestedHint}>Auto</Text>}
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={12} color={Colors.textMuted} />
        </TouchableOpacity>
      </View>
      {expanded && (
        <View style={catStyles.optionRow}>
          {CATEGORY_OPTIONS.map((o) => {
            const isActive = effective === o.value;
            return (
              <TouchableOpacity
                key={o.value}
                style={[catStyles.chip, isActive && { borderColor: o.color, backgroundColor: o.color + '22' }]}
                onPress={() => {
                  hapticTap();
                  onChange(o.value === inferred ? undefined : o.value);
                  setExpanded(false);
                }}
                activeOpacity={0.7}
              >
                <Ionicons name={o.icon as any} size={14} color={isActive ? o.color : Colors.textMuted} />
                <Text style={[catStyles.chipText, isActive && { color: o.color }]}>{o.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}

// ── Target distance picker ───────────────────────────────────────────

const DISTANCE_PRESETS: { label: string; meters: number }[] = [
  { label: '5K', meters: 5000 },
  { label: '10K', meters: 10000 },
  { label: 'Half', meters: 21097 },
  { label: 'Marathon', meters: 42195 },
];

function TargetDistancePicker({ meters, onChange, paceUnit }: { meters: number; onChange: (m: number) => void; paceUnit: PaceUnit }) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  const divisor = paceUnit === 'minPerMile' ? METERS_PER_MILE : METERS_PER_KM;
  const unitLabel = paceUnit === 'minPerMile' ? 'mi' : 'km';
  const inputWidth = useScaledSize(72, MaxFontScale.display);
  const inputHeight = useScaledSize(36, MaxFontScale.display);

  const startEdit = () => { setEditValue(meters > 0 ? (meters / divisor).toFixed(1) : ''); setEditing(true); };
  const confirmEdit = () => {
    const val = parseFloat(editValue);
    onChange(isNaN(val) || val <= 0 ? 0 : Math.round(val * divisor));
    setEditing(false);
  };

  return (
    <View style={tdStyles.container}>
      <View style={tdStyles.presetRow}>
        {DISTANCE_PRESETS.map(p => {
          const isActive = Math.abs(meters - p.meters) < 100;
          return (
            <TouchableOpacity key={p.label} style={[tdStyles.chip, isActive && tdStyles.chipActive]} onPress={() => { hapticTap(); onChange(isActive ? 0 : p.meters); }} activeOpacity={0.7}>
              <Text style={[tdStyles.chipText, isActive && tdStyles.chipTextActive]}>{p.label}</Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity
          style={[tdStyles.chip, meters > 0 && !DISTANCE_PRESETS.some(p => Math.abs(meters - p.meters) < 100) && tdStyles.chipActive]}
          onPress={startEdit} activeOpacity={0.7}
        >
          <Text style={[tdStyles.chipText, meters > 0 && !DISTANCE_PRESETS.some(p => Math.abs(meters - p.meters) < 100) && tdStyles.chipTextActive]}>Custom</Text>
        </TouchableOpacity>
      </View>
      {editing && (
        <View style={tdStyles.editRow}>
          <TextInput style={[tdStyles.editInput, { width: inputWidth, height: inputHeight }]} maxFontSizeMultiplier={MaxFontScale.display} value={editValue} onChangeText={setEditValue} keyboardType="decimal-pad" maxLength={6} autoFocus placeholder="0.0" placeholderTextColor={Colors.textMuted} accessibilityLabel={`Target distance in ${unitLabel}`} />
          <Text style={tdStyles.editUnit}>{unitLabel}</Text>
          <TouchableOpacity onPress={confirmEdit} style={tdStyles.doneBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Set distance"><Ionicons name="checkmark" size={18} color={Colors.primary} /></TouchableOpacity>
        </View>
      )}
      {meters > 0 && !editing && (
        <View style={tdStyles.valueRow}>
          <Text style={tdStyles.valueText}>{formatDistanceShort(meters, paceUnit)}</Text>
          <TouchableOpacity onPress={() => { hapticTap(); onChange(0); }} hitSlop={8}><Ionicons name="close-circle" size={18} color={Colors.textMuted} /></TouchableOpacity>
        </View>
      )}
    </View>
  );
}

// ── Duration picker ──────────────────────────────────────────────────

function DurationPicker({ seconds, onChange, color }: { seconds: number; onChange: (s: number) => void; color: string }) {
  const [editing, setEditing] = useState(false);
  const [editMins, setEditMins] = useState('');
  const [editSecs, setEditSecs] = useState('');
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const inputSize = useScaledSize(36, MaxFontScale.display);

  const startEdit = () => { setEditMins(mins.toString()); setEditSecs(secs.toString().padStart(2, '0')); setEditing(true); };
  const confirmEdit = () => {
    const m = parseInt(editMins, 10) || 0;
    const s = parseInt(editSecs, 10) || 0;
    onChange(Math.max(5, m * 60 + Math.min(59, s)));
    setEditing(false);
  };

  if (editing) {
    return (
      <View style={dpStyles.editContainer}>
        <TextInput style={[dpStyles.editInput, { width: inputSize, height: inputSize }]} maxFontSizeMultiplier={MaxFontScale.display} value={editMins} onChangeText={setEditMins} keyboardType="number-pad" maxLength={2} selectTextOnFocus autoFocus placeholder="M" placeholderTextColor={Colors.textMuted} accessibilityLabel="Minutes" />
        <Text style={dpStyles.editColon} maxFontSizeMultiplier={MaxFontScale.display}>:</Text>
        <TextInput style={[dpStyles.editInput, { width: inputSize, height: inputSize }]} maxFontSizeMultiplier={MaxFontScale.display} value={editSecs} onChangeText={setEditSecs} keyboardType="number-pad" maxLength={2} selectTextOnFocus placeholder="SS" placeholderTextColor={Colors.textMuted} accessibilityLabel="Seconds" />
        <TouchableOpacity onPress={confirmEdit} style={dpStyles.doneBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Set duration"><Ionicons name="checkmark" size={18} color={Colors.primary} /></TouchableOpacity>
      </View>
    );
  }

  return (
    <TouchableOpacity onPress={startEdit} activeOpacity={0.7} style={dpStyles.tapToEdit} accessibilityRole="button" accessibilityHint="Edit duration">
      <Text style={[dpStyles.value, { color }]} maxFontSizeMultiplier={MaxFontScale.display}>{mins}:{secs.toString().padStart(2, '0')}</Text>
      <View style={dpStyles.editIconCircle}><Ionicons name="pencil" size={14} color={Colors.textSecondary} /></View>
    </TouchableOpacity>
  );
}

// ── Distance picker ──────────────────────────────────────────────────

function DistancePicker({ meters, onChange, color, paceUnit }: { meters: number; onChange: (m: number) => void; color: string; paceUnit: PaceUnit }) {
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  const divisor = paceUnit === 'minPerMile' ? METERS_PER_MILE : METERS_PER_KM;
  const unitLabel = paceUnit === 'minPerMile' ? 'mi' : 'km';
  const inputWidth = useScaledSize(72, MaxFontScale.display);
  const inputHeight = useScaledSize(36, MaxFontScale.display);

  const startEdit = () => { setEditValue(meters > 0 ? (meters / divisor).toFixed(2) : ''); setEditing(true); };
  const confirmEdit = () => {
    const val = parseFloat(editValue);
    onChange(isNaN(val) || val <= 0 ? 400 : Math.round(val * divisor));
    setEditing(false);
  };

  if (editing) {
    return (
      <View style={dpStyles.editContainer}>
        <TextInput style={[dpStyles.editInput, { width: inputWidth, height: inputHeight }]} maxFontSizeMultiplier={MaxFontScale.display} value={editValue} onChangeText={setEditValue} keyboardType="decimal-pad" maxLength={5} selectTextOnFocus autoFocus placeholder="0.0" placeholderTextColor={Colors.textMuted} accessibilityLabel={`Distance in ${unitLabel}`} />
        <Text style={{ fontSize: FontSize.xs, color: Colors.textMuted, fontWeight: '600' }}>{unitLabel}</Text>
        <TouchableOpacity onPress={confirmEdit} style={dpStyles.doneBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Set distance"><Ionicons name="checkmark" size={18} color={Colors.primary} /></TouchableOpacity>
      </View>
    );
  }

  return (
    <TouchableOpacity onPress={startEdit} activeOpacity={0.7} style={dpStyles.tapToEdit} accessibilityRole="button" accessibilityHint="Edit distance">
      <Text style={[dpStyles.value, { color }]} maxFontSizeMultiplier={MaxFontScale.display}>{formatDistanceShort(meters, paceUnit)}</Text>
      <View style={dpStyles.editIconCircle}><Ionicons name="pencil" size={14} color={Colors.textSecondary} /></View>
    </TouchableOpacity>
  );
}

// ── Styles ───────────────────────────────────────────────────────────

const segStyles = StyleSheet.create({
  container: {},
  sectionLabel: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.textSecondary, letterSpacing: 0.5, marginBottom: Spacing.xs },

  // Type dropdown
  typeDropdown: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, backgroundColor: Colors.surface, borderRadius: BorderRadius.md, paddingVertical: Spacing.sm + 2, paddingHorizontal: Spacing.md, borderWidth: 1, borderColor: Colors.surfaceLight },
  typeDot: { width: 10, height: 10, borderRadius: 5 },
  typeDropdownText: { flex: 1, fontSize: FontSize.md, fontWeight: '700', color: Colors.textPrimary },
  typeMenu: { marginTop: Spacing.xs, borderRadius: BorderRadius.md, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.surfaceLight, overflow: 'hidden' },
  typeMenuItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md },
  typeMenuItemActive: { backgroundColor: Colors.primary + '10' },
  typeMenuText: { fontSize: FontSize.sm, fontWeight: '600', color: Colors.textPrimary },

  // Tabs
  tabRow: { flexDirection: 'row', backgroundColor: Colors.surface, borderRadius: BorderRadius.md, padding: 3, marginBottom: Spacing.sm },
  tab: { flex: 1, paddingVertical: Spacing.sm + 2, alignItems: 'center', borderRadius: BorderRadius.sm },
  tabActive: { backgroundColor: Colors.primary },
  tabText: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.textMuted },
  tabTextActive: { color: Colors.background, fontWeight: '800' },

  // Duration card
  durationCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.md, padding: Spacing.md },
  stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.lg },
  stepperBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.surfaceLight, justifyContent: 'center', alignItems: 'center' },
  stepperValue: { alignItems: 'center', minWidth: 100 },
  stepperBigText: { fontSize: FontSize.xxl, fontWeight: '800', fontVariant: ['tabular-nums'] },
  stepperSubtext: { fontSize: FontSize.xs, color: Colors.textMuted, marginTop: 2 },
  presetRow: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.xs, marginTop: Spacing.md },
  presetChip: { paddingVertical: Spacing.xs, paddingHorizontal: Spacing.sm + 2, borderRadius: BorderRadius.md, backgroundColor: Colors.surfaceLight },
  presetChipActive: { backgroundColor: Colors.primary + '22' },
  presetText: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.textMuted },
  presetTextActive: { color: Colors.primary },

  // Manual card
  manualCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.md, padding: Spacing.md },
  manualText: { fontSize: FontSize.sm, color: Colors.textSecondary, fontStyle: 'italic' },

  // Distance editor
  distanceCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.md, padding: Spacing.md },
  distanceLabel: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.textMuted, marginBottom: Spacing.xs },
  distanceInput: { backgroundColor: Colors.surfaceLight, color: Colors.textPrimary, fontSize: FontSize.xl, fontWeight: '800', fontVariant: ['tabular-nums'], borderRadius: BorderRadius.sm, textAlign: 'center', padding: 0, borderWidth: 1, borderColor: Colors.surfaceLight },

  // Intensity - none
  intensityNoneCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, backgroundColor: Colors.surface, borderRadius: BorderRadius.md, padding: Spacing.md },
  intensityNoneTitle: { fontSize: FontSize.md, fontWeight: '700', color: Colors.textPrimary },
  intensityNoneDesc: { fontSize: FontSize.xs, color: Colors.textMuted, marginTop: 2 },

  // Effort card
  effortCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.md, padding: Spacing.md },

  // Audio guidance row
  audioGuidanceRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, backgroundColor: Colors.surface, borderRadius: BorderRadius.md, padding: Spacing.md, borderWidth: 1, borderColor: Colors.surfaceLight },
  audioGuidanceTitle: { fontSize: FontSize.md, fontWeight: '700', color: Colors.textPrimary },
  audioGuidanceSub: { fontSize: FontSize.xs, color: Colors.textMuted, marginTop: 2 },
});

const sumStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.xs },
  pressArea: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: 2, minHeight: 40 },
  pressColumn: { flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  smallDot: { width: 6, height: 6, borderRadius: 3 },
  textCol: { flex: 1 },
  title: { fontSize: FontSize.md, fontWeight: '700', color: Colors.textPrimary },
  detail: { fontSize: FontSize.xs, color: Colors.textSecondary, fontVariant: ['tabular-nums'], marginTop: 1 },
  innerLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginLeft: Spacing.lg, marginTop: Spacing.xs },
  innerText: { flex: 1, fontSize: FontSize.sm, fontWeight: '600', color: Colors.textPrimary },
  pickerBox: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.lg },
  pickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.sm },
  swipeDelete: { width: 72, justifyContent: 'center', alignItems: 'center', backgroundColor: Colors.danger, borderTopRightRadius: BorderRadius.lg, borderBottomRightRadius: BorderRadius.lg },
});

const targetStyles = StyleSheet.create({
  container: { marginTop: Spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  manualPill: { flex: 1, backgroundColor: Colors.surfaceLight, paddingVertical: Spacing.sm + 2, paddingHorizontal: Spacing.md, borderRadius: BorderRadius.md },
  manualHint: { fontSize: FontSize.xs, color: Colors.textSecondary, fontStyle: 'italic' },
  typePill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: Spacing.sm, paddingHorizontal: Spacing.sm + 2, borderRadius: BorderRadius.md, borderWidth: 1.5, borderColor: Colors.primary + '55', backgroundColor: Colors.primary + '14' },
  typePillText: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.primary },
  menu: { marginTop: Spacing.sm, borderRadius: BorderRadius.md, backgroundColor: Colors.background, overflow: 'hidden' },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md },
  menuItemActive: { backgroundColor: Colors.primary + '12' },
  menuLabel: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.textPrimary },
  menuDesc: { fontSize: FontSize.xs - 1, color: Colors.textMuted },
});

const optStyles = StyleSheet.create({
  container: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, marginBottom: Spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  title: { fontSize: FontSize.md, fontWeight: '700', color: Colors.textPrimary },
  summary: { fontSize: FontSize.xs, color: Colors.textSecondary, marginTop: 1 },
  body: { marginTop: Spacing.md },
});

const rgStyles = StyleSheet.create({
  container: {},
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.sm },
  innerBlock: { marginLeft: Spacing.sm, borderLeftWidth: 2, borderLeftColor: Colors.primary + '30', paddingLeft: Spacing.sm, paddingVertical: Spacing.xs, backgroundColor: Colors.surface },
  innerBody: { marginTop: Spacing.sm },
  nestedRepeat: { fontSize: FontSize.xs, color: Colors.textMuted, fontStyle: 'italic' },
});



const catStyles = StyleSheet.create({
  container: { marginTop: Spacing.sm, marginBottom: Spacing.md },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.xs },
  headerLabel: { fontSize: FontSize.xs - 1, fontWeight: '800', color: Colors.textMuted, letterSpacing: 1.2 },
  suggestedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: Spacing.xs, paddingHorizontal: Spacing.sm, borderRadius: BorderRadius.md, borderWidth: 1 },
  suggestedText: { fontSize: FontSize.xs, fontWeight: '700' },
  suggestedHint: { fontSize: FontSize.xs - 2, fontWeight: '600', color: Colors.textMuted, marginLeft: 2 },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: Spacing.xs + 1, paddingHorizontal: Spacing.sm + 2, borderRadius: BorderRadius.md, borderWidth: 1.5, borderColor: Colors.surfaceLight, backgroundColor: Colors.surfaceLight },
  chipText: { fontSize: FontSize.xs, fontWeight: '600', color: Colors.textMuted },
});

const tdStyles = StyleSheet.create({
  container: { marginBottom: Spacing.md },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginBottom: Spacing.sm },
  chip: { paddingVertical: Spacing.sm, paddingHorizontal: Spacing.md, borderRadius: BorderRadius.md, borderWidth: 1.5, borderColor: Colors.surfaceLight, backgroundColor: Colors.surfaceLight },
  chipActive: { borderColor: Colors.accent, backgroundColor: Colors.accent + '22' },
  chipText: { fontSize: FontSize.sm, fontWeight: '600', color: Colors.textSecondary },
  chipTextActive: { color: Colors.accent },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.xs },
  editInput: { backgroundColor: Colors.surfaceLight, color: Colors.textPrimary, fontSize: FontSize.lg, fontWeight: '700', fontVariant: ['tabular-nums'], width: 72, height: 36, borderRadius: BorderRadius.sm, textAlign: 'center', padding: 0, borderWidth: 1, borderColor: Colors.accent },
  editUnit: { fontSize: FontSize.sm, color: Colors.textMuted, fontWeight: '600' },
  doneBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.primary + '22', justifyContent: 'center', alignItems: 'center' },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  valueText: { fontSize: FontSize.md, fontWeight: '700', color: Colors.accent, fontVariant: ['tabular-nums'] },
});

const dpStyles = StyleSheet.create({
  tapToEdit: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, backgroundColor: Colors.surfaceLight, paddingVertical: Spacing.xs + 2, paddingLeft: Spacing.md, paddingRight: Spacing.sm, borderRadius: BorderRadius.md },
  value: { fontSize: FontSize.lg, fontWeight: '700', fontVariant: ['tabular-nums'], minWidth: 56, textAlign: 'center' },
  editIconCircle: { width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.surface, justifyContent: 'center', alignItems: 'center' },
  editContainer: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  editInput: { backgroundColor: Colors.surfaceLight, color: Colors.textPrimary, fontSize: FontSize.lg, fontWeight: '700', fontVariant: ['tabular-nums'], width: 36, height: 36, borderRadius: BorderRadius.sm, textAlign: 'center', padding: 0, borderWidth: 1, borderColor: Colors.accent },
  editColon: { color: Colors.textSecondary, fontSize: FontSize.lg, fontWeight: '700' },
  doneBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.primary + '22', justifyContent: 'center', alignItems: 'center', marginLeft: 2 },
});

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  scrollView: { flex: 1 },
  content: { padding: Spacing.lg, paddingBottom: Spacing.xxl * 2 },
  autoSaveHeader: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm + 2, borderBottomWidth: 1, borderBottomColor: Colors.surfaceLight, backgroundColor: Colors.background },
  autoSaveStatus: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  autoSaveText: { fontSize: FontSize.xs, fontWeight: '600', color: Colors.primary },
  autoSaveTextIdle: { fontSize: FontSize.xs, color: Colors.textMuted },
  saveAsNewHeaderBtn: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, backgroundColor: Colors.surface, paddingVertical: Spacing.xs + 2, paddingHorizontal: Spacing.sm + 2, borderRadius: BorderRadius.sm, borderWidth: 1, borderColor: Colors.accent + '40' },
  saveAsNewHeaderText: { fontSize: FontSize.xs, fontWeight: '600', color: Colors.accent },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm },
  revertHeaderBtn: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, backgroundColor: Colors.surface, paddingVertical: Spacing.xs + 2, paddingHorizontal: Spacing.sm + 2, borderRadius: BorderRadius.sm, borderWidth: 1, borderColor: Colors.surfaceLight },
  revertHeaderText: { fontSize: FontSize.xs, fontWeight: '600', color: Colors.textSecondary },
  planWorkoutHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm + 2, borderBottomWidth: 1, borderBottomColor: Colors.accent + '20', backgroundColor: Colors.accent + '08' },
  planWorkoutHeaderText: { flex: 1 },
  aiEditBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: Colors.accent + '15', paddingHorizontal: Spacing.sm + 2, paddingVertical: Spacing.xs + 2, borderRadius: BorderRadius.full },
  aiEditBtnText: { fontSize: FontSize.sm, fontWeight: '700', color: Colors.accent },
  planWorkoutBadge: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginBottom: 4 },
  planWorkoutBadgeText: { fontSize: FontSize.xs, fontWeight: '700', color: Colors.accent, textTransform: 'uppercase', letterSpacing: 0.5 },
  planWorkoutHint: { fontSize: FontSize.xs, color: Colors.textMuted },
  editHintBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm + 2, backgroundColor: Colors.accent + '12', borderBottomWidth: 1, borderBottomColor: Colors.accent + '20' },
  editHintContent: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginRight: Spacing.sm },
  editHintText: { fontSize: FontSize.xs, color: Colors.textSecondary, flex: 1 },
  label: { fontSize: FontSize.sm, color: Colors.textSecondary, fontWeight: '600', marginBottom: Spacing.xs, textTransform: 'uppercase', letterSpacing: 1 },
  input: { backgroundColor: Colors.surface, color: Colors.textPrimary, fontSize: FontSize.lg, padding: Spacing.md, borderRadius: BorderRadius.md, marginBottom: Spacing.lg, borderWidth: 1, borderColor: Colors.surfaceLight },
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.xs, marginTop: Spacing.md, marginBottom: Spacing.sm },
  sectionHeaderFirst: { marginTop: 0 },
  sectionTitle: { fontSize: FontSize.lg, fontWeight: '700', color: Colors.textPrimary },
  reorderHint: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  reorderHintText: { fontSize: FontSize.xs, color: Colors.textMuted, fontWeight: '600' },
  swipeableContainer: { borderRadius: BorderRadius.lg, overflow: 'hidden' },
  blockCard: { backgroundColor: Colors.surface, borderRadius: BorderRadius.lg, padding: Spacing.md, borderWidth: 1, borderColor: 'transparent' },
  blockCardOpen: { borderColor: Colors.surfaceLight },
  blockBody: { marginTop: Spacing.md, paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: Colors.surfaceLight },
  blockToolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.surfaceLight },
  blockToolbarRight: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', columnGap: Spacing.lg, rowGap: Spacing.sm },
  toolbarBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  toolbarBtnText: { fontSize: FontSize.xs, fontWeight: '600', color: Colors.textMuted },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.md, marginBottom: Spacing.lg },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, padding: Spacing.sm },
  addBtnText: { color: Colors.accent, fontSize: FontSize.sm, fontWeight: '600' },
  repeatRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  repeatCount: { fontSize: FontSize.lg, fontWeight: '800', color: Colors.primary, minWidth: 36, textAlign: 'center' },
  stepBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.surfaceLight, justifyContent: 'center', alignItems: 'center' },
  totalRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, justifyContent: 'space-between', alignItems: 'center', marginTop: Spacing.lg, padding: Spacing.md, backgroundColor: Colors.surface, borderRadius: BorderRadius.md },
  totalLabel: { fontSize: FontSize.md, color: Colors.textSecondary, fontWeight: '600' },
  totalValue: { fontSize: FontSize.xl, color: Colors.primary, fontWeight: '800', fontVariant: ['tabular-nums'] },
  totalSubtitle: { fontSize: FontSize.sm, color: Colors.textMuted, marginTop: Spacing.xs, paddingHorizontal: Spacing.md },
  actions: { marginTop: Spacing.xl, gap: Spacing.md },
  saveBtn: { flexDirection: 'row', backgroundColor: Colors.primary, paddingVertical: Spacing.md, borderRadius: BorderRadius.lg, alignItems: 'center', justifyContent: 'center', gap: Spacing.sm },
  saveBtnText: { color: Colors.black, fontSize: FontSize.lg, fontWeight: '800' },
  saveAsNewBtn: { flexDirection: 'row', backgroundColor: Colors.surfaceLight, paddingVertical: Spacing.md, borderRadius: BorderRadius.lg, alignItems: 'center', justifyContent: 'center', gap: Spacing.sm, borderWidth: 1.5, borderColor: Colors.accent },
  saveAsNewBtnText: { color: Colors.accent, fontSize: FontSize.lg, fontWeight: '700' },
  cancelBtn: { paddingVertical: Spacing.md, alignItems: 'center' },
  cancelBtnText: { color: Colors.textMuted, fontSize: FontSize.md, fontWeight: '600' },
  targetDistHint: { fontSize: FontSize.xs, color: Colors.textMuted, marginBottom: Spacing.sm },
});
