/**
 * Full-page editor for a segment inside a Quick Start repeat group.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, ActivityIndicator, StyleSheet, TouchableOpacity, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, useGlobalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native-gesture-handler';
import Ionicons from '@expo/vector-icons/Ionicons';
import { categorizeWorkout } from '../../../../../../../src/workout/workoutTypes';
import { segmentDisplayName } from '../../../../../../../src/workout/segmentName';
import { resolveDurationQuickStartType } from '../../../../../../../src/workout/durationInput';
import { SegmentEditor } from '../../../../../../../src/components/WorkoutEditorForm';
import {
  ConfigureBlockEditorScroll,
} from '../../../../../../../src/components/ConfigureBlockEditor';
import {
  findConfigureBlock,
  findInnerSegment,
  useConfigureSession,
} from '../../../../../../../src/workout/configureSession';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../../../../../src/constants/theme';
import { hapticTap } from '../../../../../../../src/audio/haptics';

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default function ConfigureInnerSegmentScreen() {
  const router = useRouter();
  const search = useGlobalSearchParams<{ id?: string; quickStart?: string }>();
  const params = useLocalSearchParams<{
    blockId?: string | string[];
    segmentId?: string | string[];
  }>();
  const blockId = firstParam(params.blockId);
  const segmentId = firstParam(params.segmentId);
  const { workout, latestRef, paceUnit, updateBlock, quickStart } = useConfigureSession();
  const scrollRef = useRef<ScrollView>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const leavingRef = useRef(false);
  const liveWorkout = latestRef.current ?? workout;
  const durationCategory = liveWorkout ? categorizeWorkout(liveWorkout) : undefined;
  const durationQuickStartType = resolveDurationQuickStartType(liveWorkout, quickStart);
  const group = findConfigureBlock(liveWorkout, blockId);
  const inner = group?.blockType === 'repeat' ? findInnerSegment(group, segmentId) : undefined;

  const closeEditor = useCallback(() => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    router.back();
  }, [router]);

  useEffect(() => {
    const current = latestRef.current ?? workout;
    if (!current) return;
    const currentGroup = findConfigureBlock(current, blockId);
    const currentInner =
      currentGroup?.blockType === 'repeat' ? findInnerSegment(currentGroup, segmentId) : undefined;
    if (!currentGroup || currentGroup.blockType !== 'repeat' || !currentInner) {
      closeEditor();
    }
  }, [workout, blockId, segmentId, latestRef, closeEditor]);

  const handleDelete = () => {
    if (!blockId || inner == null || group?.blockType !== 'repeat') return;
    if (group.blocks.length <= 1) return;
    hapticTap();
    updateBlock(blockId, (current) => {
      if (current.blockType !== 'repeat') return current;
      const blocks = current.blocks.filter((_, i) => i !== inner.index);
      if (blocks.length === 0) return current;
      return { ...current, blocks };
    });
    closeEditor();
  };

  const openAudio = useCallback(() => {
    if (!blockId || !segmentId) return;
    router.push({
      pathname: '/workout/configure/block/[blockId]/segment/[segmentId]/audio',
      params: {
        blockId,
        segmentId,
        ...(search.id ? { id: search.id } : {}),
        ...(search.quickStart ? { quickStart: search.quickStart } : {}),
      },
    } as any);
  }, [router, blockId, segmentId, search.id, search.quickStart]);

  const title = inner
    ? segmentDisplayName(inner.segment)
    : 'Edit segment';
  const backTitle =
    group?.blockType === 'repeat' ? `Repeat ${group.repetitions}×` : 'Edit block';

  const canDelete = group?.blockType === 'repeat' && group.blocks.length > 1;

  const headerRight = () => (
    <View>
      <TouchableOpacity
        onPress={() => { hapticTap(); setMenuOpen((o) => !o); }}
        hitSlop={8}
        style={styles.overflowBtn}
        disabled={!canDelete}
      >
        <Ionicons name="ellipsis-horizontal" size={22} color={canDelete ? Colors.textPrimary : Colors.surfaceLight} />
      </TouchableOpacity>
    </View>
  );

  if (!liveWorkout || !inner || group?.blockType !== 'repeat') {
    return (
      <>
        <Stack.Screen options={{ title, headerBackTitle: backTitle }} />
        <View style={styles.centered}>
          <ActivityIndicator color={Colors.primary} size="large" />
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title, headerBackTitle: backTitle, headerRight }} />

      {menuOpen && canDelete && (
        <View style={styles.menuOverlay}>
          <TouchableOpacity style={styles.menuBackdrop} activeOpacity={1} onPress={() => setMenuOpen(false)} />
          <View style={styles.menu}>
            <TouchableOpacity style={styles.menuItem} onPress={() => { setMenuOpen(false); handleDelete(); }}>
              <Ionicons name="trash-outline" size={18} color={Colors.danger} />
              <Text style={[styles.menuItemText, { color: Colors.danger }]}>Delete segment</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <ConfigureBlockEditorScroll scrollRef={scrollRef}>
        <SegmentEditor
          segment={inner.segment}
          paceUnit={paceUnit}
          onOpenAudio={openAudio}
          workoutCategory={durationCategory}
          quickStartType={durationQuickStartType}
          workout={liveWorkout ?? undefined}
          onChange={(updated) =>
            updateBlock(group.id, (current) => {
              if (current.blockType !== 'repeat') return current;
              const blocks = [...current.blocks];
              blocks[inner.index] = updated;
              return { ...current, blocks };
            })
          }
        />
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
