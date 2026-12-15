/**
 * Full-page editor for a segment inside a Quick Start repeat group.
 */

import React, { useEffect, useRef } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView } from 'react-native-gesture-handler';
import { defaultSegmentLabel } from '../../../../../../src/workout/workoutTypes';
import { SegmentEditor } from '../../../../../../src/components/WorkoutEditorForm';
import {
  BlockEditorToolbar,
  BlockEditorToolbarButton,
  ConfigureBlockEditorScroll,
} from '../../../../../../src/components/ConfigureBlockEditor';
import {
  findConfigureBlock,
  findInnerSegment,
  useConfigureSession,
} from '../../../../../../src/workout/configureSession';
import { Colors } from '../../../../../../src/constants/theme';
import { hapticTap } from '../../../../../../src/audio/haptics';

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default function ConfigureInnerSegmentScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    blockId?: string | string[];
    segmentId?: string | string[];
  }>();
  const blockId = firstParam(params.blockId);
  const segmentId = firstParam(params.segmentId);
  const { workout, latestRef, paceUnit, updateBlock } = useConfigureSession();
  const scrollRef = useRef<ScrollView>(null);
  const liveWorkout = latestRef.current ?? workout;
  const group = findConfigureBlock(liveWorkout, blockId);
  const inner = group?.blockType === 'repeat' ? findInnerSegment(group, segmentId) : undefined;

  useEffect(() => {
    const current = latestRef.current ?? workout;
    if (!current) return;
    const currentGroup = findConfigureBlock(current, blockId);
    const currentInner =
      currentGroup?.blockType === 'repeat' ? findInnerSegment(currentGroup, segmentId) : undefined;
    if (!currentGroup || currentGroup.blockType !== 'repeat' || !currentInner) {
      router.back();
    }
  }, [workout, blockId, segmentId, latestRef, router]);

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
    router.back();
  };

  const title = inner
    ? inner.segment.label || defaultSegmentLabel(inner.segment.segmentType)
    : 'Edit segment';
  const backTitle =
    group?.blockType === 'repeat' ? `Repeat ${group.repetitions}×` : 'Edit block';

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

  const canDelete = group.blocks.length > 1;

  return (
    <>
      <Stack.Screen options={{ title, headerBackTitle: backTitle }} />
      <ConfigureBlockEditorScroll scrollRef={scrollRef}>
        <SegmentEditor
          segment={inner.segment}
          paceUnit={paceUnit}
          onChange={(updated) =>
            updateBlock(group.id, (current) => {
              if (current.blockType !== 'repeat') return current;
              const blocks = [...current.blocks];
              blocks[inner.index] = updated;
              return { ...current, blocks };
            })
          }
        />
        <BlockEditorToolbar>
          <BlockEditorToolbarButton
            icon="trash-outline"
            label="Delete"
            onPress={handleDelete}
            disabled={!canDelete}
          />
        </BlockEditorToolbar>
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
});
