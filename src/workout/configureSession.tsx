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
import { track } from '../analytics/track';
import { loadSettings } from './workoutStorage';
import type { PaceUnit } from '../pace/paceTypes';
import { localeDefaultPaceUnit } from '../i18n/localeUnits';
import { prepareWorkoutAudio } from '../audio/prepareVoice';
import { loadConfigureDraft } from './configureDraft';
import { configureSessionKey, restoreConfigureDraft } from './configureLifecycle';
import { templateAnalyticsProps } from './moreActivitiesCatalog';

interface ConfigureSessionValue {
  workout: WorkoutDefinition | null;
  original: WorkoutDefinition | null;
  comparisonBaseline: WorkoutDefinition | null;
  sessionKey: string | null;
  meta: TempWorkoutMeta;
  setMeta: React.Dispatch<React.SetStateAction<TempWorkoutMeta>>;
  setOriginal: React.Dispatch<React.SetStateAction<WorkoutDefinition | null>>;
  latestRef: React.MutableRefObject<WorkoutDefinition | null>;
  baselineRef: React.MutableRefObject<WorkoutDefinition | null>;
  newRunnerRef: React.MutableRefObject<boolean>;
  quickStart?: QuickStartType;
  heading: string;
  compactActions: boolean;
  paceUnit: PaceUnit;
  setWorkout: (workout: WorkoutDefinition) => void;
  setComparisonBaseline: (workout: WorkoutDefinition | null) => void;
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
  const [comparisonBaseline, setComparisonBaselineState] = useState<WorkoutDefinition | null>(null);
  const [paceUnit, setPaceUnit] = useState<PaceUnit>(localeDefaultPaceUnit);
  const latestRef = useRef<WorkoutDefinition | null>(null);
  const baselineRef = useRef<WorkoutDefinition | null>(null);
  const newRunnerRef = useRef(false);
  const preparedRef = useRef(false);
  const loadedKeyRef = useRef<string | null>(null);
  const sessionKey = configureSessionKey({
    quickStart,
    templateId: meta.templateId,
    workoutId: id,
  });

  const setWorkout = useCallback((next: WorkoutDefinition) => {
    latestRef.current = next;
    setWorkoutState(next);
  }, []);

  const setComparisonBaseline = useCallback((next: WorkoutDefinition | null) => {
    baselineRef.current = next;
    setComparisonBaselineState(next);
  }, []);

  const applyLoadedWorkout = useCallback(async (
    loaded: WorkoutDefinition,
    loadedMeta: TempWorkoutMeta,
    loadedOriginal: WorkoutDefinition | null,
  ) => {
    const key = configureSessionKey({
      quickStart: loadedMeta.quickStartType,
      templateId: loadedMeta.templateId,
      workoutId: loaded.id,
    });
    const draft = key ? await loadConfigureDraft(key) : undefined;
    const restored = restoreConfigureDraft(loaded, draft);
    setOriginal(loadedOriginal);
    setMeta(loadedMeta);
    setComparisonBaseline(restored.baseline);
    setWorkout(restored.workout);
  }, [setComparisonBaseline, setWorkout]);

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
      Promise.all([loadQuickStartDefault(quickStart), getRunHistoryContext(), loadSettings()]).then(([saved, history, settings]) => {
        setPaceUnit(settings.paceUnit);
        const loaded = saved ?? quickStartFactory(quickStart, {
          newRunner: history.is_first_run,
          paceUnit: settings.paceUnit,
        });
        applyLoadedWorkout(loaded, { source: 'quick_start', quickStartType: quickStart }, null).catch(() => {
          setOriginal(null);
          setMeta({ source: 'quick_start', quickStartType: quickStart });
          setComparisonBaseline(loaded);
          setWorkout(loaded);
        });
      });
      track('workout_config_opened', {
        source: 'quick_start',
        quick_start_type: quickStart,
        ...templateAnalyticsProps(quickStart),
      });
      return;
    }

    if (!id) return;

    const cached = getTempWorkout(id);
    if (cached) {
      const cachedMeta = getTempWorkoutMeta(id) ?? {};
      clearTempWorkout(id);
      applyLoadedWorkout(cached, cachedMeta, cached).catch(() => {
        setWorkout(cached);
        setOriginal(cached);
        setComparisonBaseline(cached);
        setMeta(cachedMeta);
      });
      track('workout_config_opened', {
        source: cachedMeta.source ?? 'saved_template',
        workout_id: cached.id,
        template_id: cachedMeta.templateId,
      });
    } else {
      loadWorkouts().then((all) => {
        const found = all.find((w) => w.id === id);
        if (found) {
          const loadedMeta = { source: 'saved_template' as const, templateId: found.id, templateCreatedAt: found.createdAt };
          applyLoadedWorkout(found, loadedMeta, found).catch(() => {
            setWorkout(found);
            setOriginal(found);
            setComparisonBaseline(found);
            setMeta(loadedMeta);
          });
          track('workout_config_opened', {
            source: 'saved_template',
            workout_id: found.id,
            template_id: found.id,
          });
        }
      });
    }
  }, [id, quickStart, applyLoadedWorkout, setComparisonBaseline, setWorkout]);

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
      comparisonBaseline,
      sessionKey,
      meta,
      setMeta,
      setOriginal,
      latestRef,
      baselineRef,
      newRunnerRef,
      quickStart,
      heading,
      compactActions,
      paceUnit,
      setWorkout,
      setComparisonBaseline,
      updateBlock,
      removeBlock,
      convertToRepeatGroup,
      ungroupRepeat,
    }),
    [
      workout,
      original,
      comparisonBaseline,
      sessionKey,
      meta,
      quickStart,
      heading,
      compactActions,
      paceUnit,
      setWorkout,
      setComparisonBaseline,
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
