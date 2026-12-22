import type { ScenePlan } from '../src/shared/sceneSchema.ts';

export interface LocalRenderJob {
  jobId: string;
  width: 1080;
  height: 1920;
  fps: 30;
  plan: ScenePlan;
  outputPath: string;
}

export interface VerifiedMp4Probe {
  valid: boolean;
  durationSec: number;
  width: number;
  height: number;
  hasVideoStream: boolean;
  hasAudioStream: boolean;
  codecName?: string;
  errors: string[];
}
