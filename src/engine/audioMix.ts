import { motionCues } from '../shared/motionCues.ts';
import type { ScenePlan, SfxKind } from '../shared/sceneSchema.ts';

export interface DecodedAudioInfo {
  buffer: AudioBuffer;
  durationMs: number;
  rms: number;
}

export async function decodeAndMeasureAudio(fileOrBlob: Blob): Promise<DecodedAudioInfo> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arr = await fileOrBlob.arrayBuffer();
    const buffer = await ctx.decodeAudioData(arr.slice(0));
    const durationMs = Math.round(buffer.duration * 1000);

    let sumSq = 0;
    let count = 0;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      const stride = Math.max(1, Math.floor(data.length / 80_000));
      for (let i = 0; i < data.length; i += stride) {
        sumSq += data[i] * data[i];
        count++;
      }
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    return { buffer, durationMs, rms };
  } finally {
    void ctx.close().catch(() => {});
  }
}

export function base64WavToBlob(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'audio/wav' });
}

/**
 * Computes a normalized (0..1) smoothed per-frame vocal energy envelope from an AudioBuffer
 * so motion graphics, glow bloom, micro-equalizers, and product cards breathe in sync with speech.
 */
export function computeVoiceEnvelope(buffer: AudioBuffer | null | undefined, fps = 30): Float32Array {
  if (!buffer || buffer.length === 0 || buffer.duration <= 0) return new Float32Array(0);
  const totalFrames = Math.max(1, Math.ceil(buffer.duration * fps));
  const samplesPerFrame = Math.max(1, Math.floor(buffer.sampleRate / fps));
  const ch0 = buffer.getChannelData(0);
  const raw = new Float32Array(totalFrames);
  let peak = 0.001;

  for (let f = 0; f < totalFrames; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(ch0.length, start + samplesPerFrame);
    let sumSq = 0;
    const count = end - start;
    if (count > 0) {
      const stride = count > 256 ? 2 : 1;
      let n = 0;
      for (let i = start; i < end; i += stride) {
        sumSq += ch0[i] * ch0[i];
        n++;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, n));
      raw[f] = rms;
      if (rms > peak) peak = rms;
    }
  }

  // Smooth attack/release envelope so motion looks silky rather than jittery
  const out = new Float32Array(totalFrames);
  let prev = 0;
  const invPeak = 1 / Math.max(0.08, peak * 0.88);
  for (let f = 0; f < totalFrames; f++) {
    const norm = Math.max(0, Math.min(1, raw[f] * invPeak));
    const coeff = norm > prev ? 0.58 : 0.22; // snappy attack, silky release
    prev = prev + (norm - prev) * coeff;
    out[f] = prev;
  }
  return out;
}

/**
 * Smoothly time-scales an AudioBuffer via playbackRate when a narration slightly exceeds maxDurationMs
 * (e.g. 40.1s–45s edge cases) so the final Reel strictly stays <= 40s and matches the vocal length.
 */
export async function fitAudioBufferToMaxDuration(
  source: AudioBuffer,
  maxDurationMs: number,
  targetMs = maxDurationMs - 300
): Promise<{ buffer: AudioBuffer; durationMs: number; appliedFactor: number }> {
  const origMs = Math.round(source.duration * 1000);
  if (origMs <= maxDurationMs) {
    return { buffer: source, durationMs: origMs, appliedFactor: 1.0 };
  }
  const safeTargetMs = Math.max(1000, Math.min(maxDurationMs, targetMs));
  const rate = Math.min(1.45, Math.max(1.01, origMs / safeTargetMs));
  const targetSec = source.duration / rate;
  const frameCount = Math.max(1, Math.ceil(targetSec * source.sampleRate));
  const offline = new OfflineAudioContext(source.numberOfChannels, frameCount, source.sampleRate);
  const src = offline.createBufferSource();
  src.buffer = source;
  src.playbackRate.value = rate;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return {
    buffer: rendered,
    durationMs: Math.round(rendered.duration * 1000),
    appliedFactor: Number(rate.toFixed(2)),
  };
}

/**
 * Downsamples an already-decoded AudioBuffer into a compact 16 kHz mono 16-bit PCM WAV
 * (~960 KB for 30s) strictly for speech recognition upload under Vercel's 4.5 MB payload limit.
 * The original AudioBuffer remains untouched locally for final video export.
 */
export async function encodeAudioBufferToCompactWavBlob(
  source: AudioBuffer,
  targetSampleRate = 16000
): Promise<Blob> {
  const frameCount = Math.max(1, Math.ceil(source.duration * targetSampleRate));
  const offline = new OfflineAudioContext(1, frameCount, targetSampleRate);
  const src = offline.createBufferSource();
  src.buffer = source;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  const samples = rendered.getChannelData(0);

  const dataSize = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
    offset += 2;
  }

  return new Blob([buf], { type: 'audio/wav' });
}

interface AudioGraphHandle {
  startedAt: number;
  stop: () => void;
  setMuted: (muted: boolean) => void;
}

const CHORD_PROGRESSIONS: Record<'warm' | 'upbeat' | 'focus', number[][]> = {
  warm: [
    [220.0, 277.18, 329.63],
    [185.0, 220.0, 277.18],
    [146.83, 185.0, 220.0],
    [164.81, 207.65, 246.94],
  ],
  upbeat: [
    [261.63, 329.63, 392.0],
    [220.0, 261.63, 329.63],
    [174.61, 220.0, 261.63],
    [196.0, 246.94, 293.66],
  ],
  focus: [
    [196.0, 246.94, 293.66],
    [164.81, 196.0, 246.94],
    [130.81, 164.81, 196.0],
    [146.83, 185.0, 220.0],
  ],
};

/**
 * Generates all sound effects locally using Web Audio API (zero external sound APIs).
 */
function scheduleSfx(ctx: BaseAudioContext, dest: AudioNode, kind: SfxKind, whenSec: number) {
  if (kind === 'none') return;

  if (kind === 'tick') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1250, whenSec);
    osc.frequency.exponentialRampToValueAtTime(420, whenSec + 0.042);
    g.gain.setValueAtTime(0.0001, whenSec);
    g.gain.linearRampToValueAtTime(0.09, whenSec + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, whenSec + 0.055);
    osc.connect(g).connect(dest);
    osc.start(whenSec);
    osc.stop(whenSec + 0.065);
    return;
  }

  if (kind === 'click') {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.025));
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.18));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.value = 0.14;
    src.connect(filter).connect(g).connect(dest);
    src.start(whenSec);
    src.stop(whenSec + 0.03);
    return;
  }

  if (kind === 'pop') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, whenSec);
    osc.frequency.exponentialRampToValueAtTime(680, whenSec + 0.065);
    g.gain.setValueAtTime(0.0001, whenSec);
    g.gain.linearRampToValueAtTime(0.12, whenSec + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, whenSec + 0.14);
    osc.connect(g).connect(dest);
    osc.start(whenSec);
    osc.stop(whenSec + 0.16);
    return;
  }

  if (kind === 'bass_impact') {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, whenSec);
    osc.frequency.exponentialRampToValueAtTime(38, whenSec + 0.28);
    g.gain.setValueAtTime(0.0001, whenSec);
    g.gain.linearRampToValueAtTime(0.28, whenSec + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, whenSec + 0.42);
    osc.connect(g).connect(dest);
    osc.start(whenSec);
    osc.stop(whenSec + 0.45);
    return;
  }

  if (kind === 'rise') {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, whenSec);
    osc.frequency.exponentialRampToValueAtTime(640, whenSec + 0.55);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(300, whenSec);
    filter.frequency.exponentialRampToValueAtTime(2200, whenSec + 0.55);
    g.gain.setValueAtTime(0.0001, whenSec);
    g.gain.linearRampToValueAtTime(0.08, whenSec + 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, whenSec + 0.62);
    osc.connect(filter).connect(g).connect(dest);
    osc.start(whenSec);
    osc.stop(whenSec + 0.65);
    return;
  }

  if (kind === 'chime') {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const t = whenSec + idx * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.065, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(g).connect(dest);
      osc.start(t);
      osc.stop(t + 0.58);
    });
    return;
  }

  if (kind === 'whoosh') {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.24));
    const noiseBuf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(380, whenSec);
    filter.frequency.exponentialRampToValueAtTime(1750, whenSec + 0.12);
    filter.frequency.exponentialRampToValueAtTime(480, whenSec + 0.24);
    filter.Q.value = 1.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, whenSec);
    g.gain.linearRampToValueAtTime(0.08, whenSec + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, whenSec + 0.24);
    src.connect(filter).connect(g).connect(dest);
    src.start(whenSec);
    src.stop(whenSec + 0.25);
  }
}

export function startProceduralAudioMix(params: {
  ctx: BaseAudioContext;
  destination: AudioNode;
  plan: ScenePlan;
  voiceBuffer?: AudioBuffer | null;
  musicEnabled: boolean;
  startOffsetSec?: number;
  muted?: boolean;
}): AudioGraphHandle {
  const { ctx, destination, plan, voiceBuffer, musicEnabled, startOffsetSec = 0, muted = false } = params;
  const now = ctx.currentTime + 0.02;
  const totalSec = Math.max(0.5, plan.durationMs / 1000);
  const remainingSec = Math.max(0.1, totalSec - startOffsetSec);

  const master = ctx.createGain();
  master.gain.setValueAtTime(muted ? 0 : 0.92, now);

  // Peak limiter to prevent clipping
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10;
  compressor.knee.value = 18;
  compressor.ratio.value = 8;
  compressor.attack.value = 0.006;
  compressor.release.value = 0.14;

  master.connect(compressor);
  compressor.connect(destination);

  const activeSources: AudioScheduledSourceNode[] = [];
  const hasVoice = Boolean(voiceBuffer);

  if (voiceBuffer && startOffsetSec < voiceBuffer.duration) {
    const voiceSrc = ctx.createBufferSource();
    voiceSrc.buffer = voiceBuffer;
    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(1.0, now);
    voiceSrc.connect(voiceGain).connect(master);
    voiceSrc.start(now, startOffsetSec);
    activeSources.push(voiceSrc);
  }

  if (musicEnabled) {
    const musicBus = ctx.createGain();
    const baseGain=plan.blueprint?.audio_direction.bgm_volume_level??(hasVoice?.10:.24); // Duck music cleanly during speech
    musicBus.gain.setValueAtTime(0.0001, now);
    musicBus.gain.linearRampToValueAtTime(baseGain, now + 0.35);
    musicBus.gain.setValueAtTime(baseGain, now + Math.max(0.4, remainingSec - 0.55));
    musicBus.gain.linearRampToValueAtTime(0.0001, now + remainingSec);
    musicBus.connect(master);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = plan.musicMood === 'upbeat' ? 1900 : 1280;
    lowpass.connect(musicBus);

    const chords = CHORD_PROGRESSIONS[plan.musicMood || 'warm'];
    const beatSec = plan.musicMood === 'upbeat' ? 0.48 : 0.62;
    const barSec = beatSec * 4;

    for (let t = Math.floor(startOffsetSec / barSec) * barSec; t < totalSec; t += barSec) {
      const chord = chords[Math.floor(t / barSec) % chords.length];
      const barStart = now + Math.max(0, t - startOffsetSec);
      const barEnd = Math.min(now + remainingSec, now + (t + barSec - startOffsetSec));
      if (barEnd <= barStart + 0.08) continue;

      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, barStart);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.0001, barStart);
        og.gain.linearRampToValueAtTime(0.14, barStart + 0.28);
        og.gain.exponentialRampToValueAtTime(0.05, barEnd - 0.05);
        og.gain.linearRampToValueAtTime(0.0001, barEnd);
        osc.connect(og).connect(lowpass);
        osc.start(barStart);
        osc.stop(barEnd + 0.02);
        activeSources.push(osc);
      });

      for (let step = 0; step < 4; step++) {
        const noteAbs = t + step * beatSec;
        if (noteAbs < startOffsetSec || noteAbs >= totalSec - 0.1) continue;
        const noteWhen = now + (noteAbs - startOffsetSec);
        const osc = ctx.createOscillator();
        osc.type = plan.musicMood === 'upbeat' ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(chord[step % chord.length] * 2, noteWhen);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, noteWhen);
        ng.gain.linearRampToValueAtTime(0.11, noteWhen + 0.015);
        ng.gain.exponentialRampToValueAtTime(0.0001, noteWhen + beatSec * 0.85);
        osc.connect(ng).connect(lowpass);
        osc.start(noteWhen);
        osc.stop(noteWhen + beatSec * 0.9);
        activeSources.push(osc);
      }

      const bass = ctx.createOscillator();
      bass.type = 'triangle';
      bass.frequency.setValueAtTime(chord[0] / 2, barStart);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, barStart);
      bg.gain.linearRampToValueAtTime(0.18, barStart + 0.08);
      bg.gain.exponentialRampToValueAtTime(0.0001, barEnd);
      bass.connect(bg).connect(lowpass);
      bass.start(barStart);
      bass.stop(barEnd + 0.02);
      activeSources.push(bass);
    }
  }

  // Synchronized transition sound effects
  const sfxBus = ctx.createGain();
  const sound=plan.blueprint?.audio_direction;
  sfxBus.gain.value = (hasVoice ? 0.55 : 0.78)*(sound?{low:.38,medium:.72,high:1}[sound.sfx_intensity]:1);
  let soundIndex=0;
  sfxBus.connect(master);
  for (const cue of motionCues(plan)) {
    const tSec = cue.ms / 1000;
    if (tSec >= startOffsetSec && tSec < totalSec - 0.12) {
      scheduleSfx(ctx, sfxBus, cue.sound!=='none'&&sound?.sfx_cue_types.length?sound.sfx_cue_types[soundIndex++%sound.sfx_cue_types.length]:cue.sound, now + (tSec - startOffsetSec));
    }
  }

  return {
    startedAt: now,
    stop() {
      for (const s of activeSources) {
        try {
          s.stop();
        } catch {
          // ignore
        }
      }
      try {
        master.disconnect();
        compressor.disconnect();
      } catch {
        // ignore
      }
    },
    setMuted(isMuted: boolean) {
      master.gain.setTargetAtTime(isMuted ? 0 : 0.92, ctx.currentTime, 0.04);
    },
  };
}
