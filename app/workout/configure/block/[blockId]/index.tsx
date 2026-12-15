/**
 * Full-page editor for one Quick Start workout block.
 * Slides in from the right over the configure sheet.
 */

import React, { useCallback, useEffect, useRef } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Stack, useLocalSearchParams, useRouter, useGlobalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native-gesture-handler';
import {
  Segment,
  defaultSegmentLabel,
} from '../../../../../src/workout/workoutTypes';
import {
  RepeatGroupEditor,
  SegmentEditor,
} from '../../../../../src/components/WorkoutEditorForm';
import {
  BlockEditorToolbar,
  BlockEditorToolbarButton,
  ConfigureBlockEditorScroll,
} from '../../../../../src/components/ConfigureBlockEditor';
import {
  findConfigureBlock,
  useConfigureSession,
} from '../../../../../src/workout/configureSession';
import { Colors } from '../../../../../src/constants/theme';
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
  } = useConfigureSession();
  const scrollRef = useRef<ScrollView>(null);
  const liveWorkout = latestRef.current ?? workout;
  const block = findConfigureBlock(liveWorkout, blockId);

  useEffect(() => {
    const current = latestRef.current ?? workout;
    if (current && blockId && !findConfigureBlock(current, blockId)) {
      router.back();
    }
  }, [workout, blockId, latestRef, router]);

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

  const handleDelete = () => {
    if (!blockId) return;
    hapticTap();
    removeBlock(blockId);
    router.back();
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
    router.back();
  };

  const title =
    block?.blockType === 'segment'
      ? block.label || defaultSegmentLabel(block.segmentType)
      : block?.blockType === 'repeat'
        ? `Repeat ${block.repetitions}×`
        : 'Edit block';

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
      <Stack.Screen options={{ title, headerBackTitle: heading }} />
      <ConfigureBlockEditorScroll scrollRef={scrollRef}>
        {block.blockType === 'segment' ? (
          <SegmentEditor
            segment={block}
            onChange={(updated) => updateBlock(block.id, () => updated)}
            paceUnit={paceUnit}
          />
        ) : (
          <RepeatGroupEditor
            group={block}
            paceUnit={paceUnit}
            scrollRef={scrollRef}
            onOpenInner={openInner}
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

        <BlockEditorToolbar>
          {block.blockType === 'segment' ? (
            <BlockEditorToolbarButton
              icon="repeat-outline"
              label="Repeat"
              onPress={handleConvert}
            />
          ) : (
            <BlockEditorToolbarButton
              icon="git-merge-outline"
              label="Ungroup"
              onPress={handleUngroup}
            />
          )}
          <BlockEditorToolbarButton
            icon="trash-outline"
            label="Delete"
            onPress={handleDelete}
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
