/**
 * Maps the stored four-way audio cue mode onto independent beeps and
 * voice toggles, and back again.
 */

import type { AudioCueMode } from '../workout/workoutTypes';

export function beepsEnabled(mode: AudioCueMode): boolean {
  return mode === 'beeps' || mode === 'both';
}

export function voiceGuidanceEnabled(mode: AudioCueMode): boolean {
  return mode === 'voice' || mode === 'both';
}

export function audioCueModeFromToggles(beeps: boolean, voice: boolean): AudioCueMode {
  if (beeps && voice) return 'both';
  if (beeps) return 'beeps';
  if (voice) return 'voice';
  return 'silent';
}
