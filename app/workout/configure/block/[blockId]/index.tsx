/**
 * Full-page editor for one Quick Start workout block.
 * Slides in from the right over the configure sheet.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator, StyleSheet, TouchableOpacity, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, useGlobalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native-gesture-handler';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Segment,
  categorizeWorkout,
} from '../../../../../src/workout/workoutTypes';
import { segmentDisplayName } from '../../../../../src/workout/segmentName';
import { resolveDurationQuickStartType } from '../../../../../src/workout/durationInput';
import {
  RepeatGroupEditor,
  SegmentEditor,
} from '../../../../../src/components/WorkoutEditorForm';
import {
  ConfigureBlockEditorScroll,
} from '../../../../../src/components/ConfigureBlockEditor';
import {
  findConfigureBlock,
  useConfigureSession,
} from '../../../../../src/workout/configureSession';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../../../src/constants/theme';
import { hapticTap } from '../../../../../src/audio/haptics';

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default function ConfigureBlockScreen() {
  const router = useRouter();
  const { blockId: blockIdParam } = useLocalSearchParams<{ blockId?: string | string[] }>();
  const search = useGlobalSearchParams<{ id?: string; quickStart?: string }>();
  const blockId = firstParam(blockIdParam);
  const {
    workout,
    latestRef,
    paceUnit,
    updateBlock,
    removeBlock,
    convertToRepeatGroup,
    ungroupRepeat,
    heading,
    quickStart,
  } = useConfigureSession();
  const scrollRef = useRef<ScrollView>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // Delete and ungroup both pop this screen. The effect below also pops once
  // the block is gone, and a second back dismisses the Quick Start sheet.
  const leavingRef = useRef(false);
  const liveWorkout = latestRef.current ?? workout;
  const durationCategory = liveWorkout ? categorizeWorkout(liveWorkout) : undefined;
  const durationQuickStartType = resolveDurationQuickStartType(liveWorkout, quickStart);
  const block = findConfigureBlock(liveWorkout, blockId);

  const closeEditor = useCallback(() => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    router.back();
  }, [router]);

  useEffect(() => {
    const current = latestRef.current ?? workout;
    if (current && blockId && !findConfigureBlock(current, blockId)) {
      closeEditor();
    }
  }, [workout, blockId, latestRef, closeEditor]);

  const openInner = useCallback((segmentId: string) => {
    if (!blockId) return;
    router.push({
      pathname: '/workout/configure/block/[blockId]/segment/[segmentId]',
      params: {
        blockId,
        segmentId,
        ...(search.id ? { id: search.id } : {}),
        ...(search.quickStart ? { quickStart: search.quickStart } : {}),
      },
    } as any);
  }, [router, blockId, search.id, search.quickStart]);

  const openAudio = useCallback(() => {
    if (!blockId) return;
    router.push({
      pathname: '/workout/configure/block/[blockId]/audio',
      params: {
        blockId,
        ...(search.id ? { id: search.id } : {}),
        ...(search.quickStart ? { quickStart: search.quickStart } : {}),
      },
    } as any);
  }, [router, blockId, search.id, search.quickStart]);

  const handleDelete = () => {
    if (!blockId) return;
    hapticTap();
    removeBlock(blockId);
    closeEditor();
  };

  const handleConvert = () => {
    if (!blockId) return;
    hapticTap();
    const nextId = convertToRepeatGroup(blockId);
    if (!nextId) return;
    router.replace({
      pathname: '/workout/configure/block/[blockId]',
      params: {
        blockId: nextId,
        ...(search.id ? { id: search.id } : {}),
        ...(search.quickStart ? { quickStart: search.quickStart } : {}),
      },
    } as any);
  };

  const handleUngroup = () => {
    if (!blockId) return;
    hapticTap();
    ungroupRepeat(blockId);
    closeEditor();
  };

  const title =
    block?.blockType === 'segment'
      ? segmentDisplayName(block)
      : block?.blockType === 'repeat'
        ? `Repeat ${block.repetitions}×`
        : 'Edit block';

  const headerRight = () => (
    <View>
      <TouchableOpacity
        onPress={() => { hapticTap(); setMenuOpen((o) => !o); }}
        hitSlop={8}
        style={styles.overflowBtn}
      >
        <Ionicons name="ellipsis-horizontal" size={22} color={Colors.textPrimary} />
      </TouchableOpacity>
    </View>
  );

  if (!liveWorkout || !block) {
    return (
      <>
        <Stack.Screen options={{ title, headerBackTitle: heading }} />
        <View style={styles.centered}>
          <ActivityIndicator color={Colors.primary} size="large" />
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title, headerBackTitle: heading, headerRight }} />

      {menuOpen && (
        <View style={styles.menuOverlay}>
          <TouchableOpacity style={styles.menuBackdrop} activeOpacity={1} onPress={() => setMenuOpen(false)} />
          <View style={styles.menu}>
            {block.blockType === 'segment' ? (
              <TouchableOpacity style={styles.menuItem} onPress={() => { setMenuOpen(false); handleConvert(); }}>
                <Ionicons name="repeat-outline" size={18} color={Colors.textPrimary} />
                <Text style={styles.menuItemText}>Make repeat group</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.menuItem} onPress={() => { setMenuOpen(false); handleUngroup(); }}>
                <Ionicons name="git-merge-outline" size={18} color={Colors.textPrimary} />
                <Text style={styles.menuItemText}>Ungroup</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.menuItem} onPress={() => { setMenuOpen(false); handleDelete(); }}>
              <Ionicons name="trash-outline" size={18} color={Colors.danger} />
              <Text style={[styles.menuItemText, { color: Colors.danger }]}>Delete</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <ConfigureBlockEditorScroll scrollRef={scrollRef}>
        {block.blockType === 'segment' ? (
          <SegmentEditor
            segment={block}
            onChange={(updated) => updateBlock(block.id, () => updated)}
            paceUnit={paceUnit}
            onOpenAudio={openAudio}
            workoutCategory={durationCategory}
            quickStartType={durationQuickStartType}
            workout={liveWorkout ?? undefined}
          />
        ) : (
          <RepeatGroupEditor
            group={block}
            paceUnit={paceUnit}
            scrollRef={scrollRef}
            onOpenInner={openInner}
            workoutCategory={durationCategory}
            quickStartType={durationQuickStartType}
            workout={liveWorkout ?? undefined}
            onChangeReps={(reps) =>
              updateBlock(block.id, (current) =>
                current.blockType === 'repeat'
                  ? { ...current, repetitions: Math.max(1, reps) }
                  : current,
              )
            }
            onUpdateInner={(innerIndex, updater) =>
              updateBlock(block.id, (current) => {
                if (current.blockType !== 'repeat') return current;
                const blocks = [...current.blocks];
                blocks[innerIndex] = updater(blocks[innerIndex]);
                return { ...current, blocks };
              })
            }
            onRemoveInner={(innerIndex) =>
              updateBlock(block.id, (current) => {
                if (current.blockType !== 'repeat') return current;
                const blocks = current.blocks.filter((_, i) => i !== innerIndex);
                if (blocks.length === 0) return current;
                return { ...current, blocks };
              })
            }
            onAddInner={(seg: Segment) =>
              updateBlock(block.id, (current) => {
                if (current.blockType !== 'repeat') return current;
                return { ...current, blocks: [...current.blocks, seg] };
              })
            }
            onMoveInner={(from, to) =>
              updateBlock(block.id, (current) => {
                if (current.blockType !== 'repeat') return current;
                if (to < 0 || to >= current.blocks.length) return current;
                const blocks = [...current.blocks];
                const [moved] = blocks.splice(from, 1);
                blocks.splice(to, 0, moved);
                return { ...current, blocks };
              })
            }
          />
        )}
      </ConfigureBlockEditorScroll>
    </>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  overflowBtn: {
    padding: Spacing.xs,
  },
  menuOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 100,
  },
  menuBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  menu: {
    position: 'absolute',
    top: Spacing.xs,
    right: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    minWidth: 180,
    paddingVertical: Spacing.xs,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  menuItemText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
});
