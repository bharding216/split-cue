/**
 * Shared draft for the configure modal and its Quick Start block pages.
 * Block editors read and write this so the sheet list stays in sync.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocalSearchParams } from 'expo-router';
import {
  WorkoutDefinition,
  QuickStartType,
  WorkoutBlock,
  Segment,
  RepeatGroup,
  generateId,
  createDefaultSegment,
} from './workoutTypes';
import { loadWorkouts } from './workoutStorage';
import {
  getTempWorkout,
  getTempWorkoutMeta,
  clearTempWorkout,
} from './tempWorkoutCache';
import type { TempWorkoutMeta } from './tempWorkoutCache';
import {
  quickStartFactory,
  loadQuickStartDefault,
  quickStartLabel,
} from './quickStartDefaults';
import { getRunHistoryContext } from '../analytics/workoutContext';
import { loadSettings } from './workoutStorage';
import type { PaceUnit } from '../pace/paceTypes';
import { localeDefaultPaceUnit } from '../i18n/localeUnits';
import { prepareWorkoutAudio } from '../audio/prepareVoice';

interface ConfigureSessionValue {
  workout: WorkoutDefinition | null;
  original: WorkoutDefinition | null;
  meta: TempWorkoutMeta;
  setMeta: React.Dispatch<React.SetStateAction<TempWorkoutMeta>>;
  setOriginal: React.Dispatch<React.SetStateAction<WorkoutDefinition | null>>;
  latestRef: React.MutableRefObject<WorkoutDefinition | null>;
  newRunnerRef: React.MutableRefObject<boolean>;
  quickStart?: QuickStartType;
  heading: string;
  compactActions: boolean;
  paceUnit: PaceUnit;
  setWorkout: (workout: WorkoutDefinition) => void;
  updateBlock: (blockId: string, updater: (block: WorkoutBlock) => WorkoutBlock) => void;
  removeBlock: (blockId: string) => void;
  convertToRepeatGroup: (blockId: string) => string | null;
  ungroupRepeat: (blockId: string) => void;
}

const ConfigureSessionContext = createContext<ConfigureSessionValue | null>(null);

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export function ConfigureSessionProvider({ children }: { children: React.ReactNode }) {
  const params = useLocalSearchParams<{
    id?: string | string[];
    quickStart?: QuickStartType | QuickStartType[];
  }>();
  const paramId = firstParam(params.id);
  const paramQuickStart = firstParam(params.quickStart) as QuickStartType | undefined;

  const routeKeyRef = useRef<{ id?: string; quickStart?: QuickStartType }>({});
  if (paramQuickStart) routeKeyRef.current.quickStart = paramQuickStart;
  if (paramId) routeKeyRef.current.id = paramId;

  const id = routeKeyRef.current.id;
  const quickStart = routeKeyRef.current.quickStart;

  const [workout, setWorkoutState] = useState<WorkoutDefinition | null>(null);
  const [meta, setMeta] = useState<TempWorkoutMeta>({});
  const [original, setOriginal] = useState<WorkoutDefinition | null>(null);
  const [paceUnit, setPaceUnit] = useState<PaceUnit>(localeDefaultPaceUnit);
  const latestRef = useRef<WorkoutDefinition | null>(null);
  const newRunnerRef = useRef(false);
  const preparedRef = useRef(false);
  const loadedKeyRef = useRef<string | null>(null);

  const setWorkout = useCallback((next: WorkoutDefinition) => {
    latestRef.current = next;
    setWorkoutState(next);
  }, []);

  useEffect(() => {
    loadSettings().then((s) => setPaceUnit(s.paceUnit));
    getRunHistoryContext().then((h) => {
      newRunnerRef.current = h.is_first_run;
    });
  }, []);

  useEffect(() => {
    const loadKey = quickStart ?? id ?? null;
    if (!loadKey || loadedKeyRef.current === loadKey) return;
    loadedKeyRef.current = loadKey;

    if (quickStart) {
      Promise.all([loadQuickStartDefault(quickStart), getRunHistoryContext()]).then(([saved, history]) => {
        setWorkout(saved ?? quickStartFactory(quickStart, { newRunner: history.is_first_run }));
      });
      setOriginal(null);
      setMeta({ source: 'quick_start', quickStartType: quickStart });
      return;
    }

    if (!id) return;

    const cached = getTempWorkout(id);
    if (cached) {
      const cachedMeta = getTempWorkoutMeta(id) ?? {};
      clearTempWorkout(id);
      setWorkout(cached);
      setOriginal(cached);
      setMeta(cachedMeta);
    } else {
      loadWorkouts().then((all) => {
        const found = all.find((w) => w.id === id);
        if (found) {
          setWorkout(found);
          setOriginal(found);
          setMeta({ source: 'saved_template', templateId: found.id, templateCreatedAt: found.createdAt });
        }
      });
    }
  }, [id, quickStart, setWorkout]);

  useEffect(() => {
    if (!workout || preparedRef.current) return;
    preparedRef.current = true;
    prepareWorkoutAudio(workout);
  }, [workout]);

  const updateBlock = useCallback((blockId: string, updater: (block: WorkoutBlock) => WorkoutBlock) => {
    const prev = latestRef.current;
    if (!prev) return;
    const next = {
      ...prev,
      blocks: prev.blocks.map((block) => (block.id === blockId ? updater(block) : block)),
    };
    latestRef.current = next;
    setWorkoutState(next);
  }, []);

  const removeBlock = useCallback((blockId: string) => {
    const prev = latestRef.current;
    if (!prev) return;
    const next = { ...prev, blocks: prev.blocks.filter((block) => block.id !== blockId) };
    latestRef.current = next;
    setWorkoutState(next);
  }, []);

  const convertToRepeatGroup = useCallback((blockId: string): string | null => {
    const prev = latestRef.current;
    if (!prev) return null;
    const index = prev.blocks.findIndex((block) => block.id === blockId);
    const block = prev.blocks[index];
    if (!block || block.blockType !== 'segment') return null;
    const rg: RepeatGroup = {
      id: generateId(),
      blockType: 'repeat',
      repetitions: 4,
      blocks: [block, createDefaultSegment('recovery')],
    };
    const blocks = [...prev.blocks];
    blocks[index] = rg;
    const next = { ...prev, blocks };
    latestRef.current = next;
    setWorkoutState(next);
    return rg.id;
  }, []);

  const ungroupRepeat = useCallback((blockId: string) => {
    const prev = latestRef.current;
    if (!prev) return;
    const index = prev.blocks.findIndex((block) => block.id === blockId);
    const block = prev.blocks[index];
    if (!block || block.blockType !== 'repeat') return;
    const next = {
      ...prev,
      blocks: [...prev.blocks.slice(0, index), ...block.blocks, ...prev.blocks.slice(index + 1)],
    };
    latestRef.current = next;
    setWorkoutState(next);
  }, []);

  const heading = quickStart ? quickStartLabel(quickStart) : 'Configure Run';
  const compactActions = !!quickStart;

  const value = useMemo<ConfigureSessionValue>(
    () => ({
      workout,
      original,
      meta,
      setMeta,
      setOriginal,
      latestRef,
      newRunnerRef,
      quickStart,
      heading,
      compactActions,
      paceUnit,
      setWorkout,
      updateBlock,
      removeBlock,
      convertToRepeatGroup,
      ungroupRepeat,
    }),
    [
      workout,
      original,
      meta,
      quickStart,
      heading,
      compactActions,
      paceUnit,
      setWorkout,
      updateBlock,
      removeBlock,
      convertToRepeatGroup,
      ungroupRepeat,
    ],
  );

  return (
    <ConfigureSessionContext.Provider value={value}>
      {children}
    </ConfigureSessionContext.Provider>
  );
}

export function useConfigureSession(): ConfigureSessionValue {
  const value = useContext(ConfigureSessionContext);
  if (!value) {
    throw new Error('useConfigureSession must be used inside ConfigureSessionProvider');
  }
  return value;
}

export function findConfigureBlock(
  workout: WorkoutDefinition | null,
  blockId: string | undefined,
): WorkoutBlock | undefined {
  if (!workout || !blockId) return undefined;
  return workout.blocks.find((block) => block.id === blockId);
}

export function findInnerSegment(
  group: RepeatGroup | undefined,
  segmentId: string | undefined,
): { segment: Segment; index: number } | undefined {
  if (!group || !segmentId) return undefined;
  const index = group.blocks.findIndex((block) => block.id === segmentId);
  const block = group.blocks[index];
  if (!block || block.blockType !== 'segment') return undefined;
  return { segment: block, index };
}
