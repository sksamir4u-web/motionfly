import {compatibleAudio} from '../shared/aac';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { startProceduralAudioMix } from './audioMix.ts';
import type { ScenePlan } from '../shared/sceneSchema.ts';

/**
 * Checks whether the current browser supports WebCodecs offline H.264 + AAC encoding
 * at the given dimensions and frame rate.
 */
async function findSupportedVideoCodec(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const candidates = [
    'avc1.4d002a', // Main Profile Level 4.2 (1080x1920@30 crisp & universal)
    'avc1.64002a', // High Profile Level 4.2
    'avc1.42002a', // Baseline Profile Level 4.2
    'avc1.42E01E', // Baseline Profile Level 3.0 fallback
  ];
  for (const codec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'prefer-hardware',
      });
      if (support.supported) return codec;
      const swSupport = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'no-preference',
      });
      if (swSupport.supported) return codec;
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function findSupportedAudioConfig(
  preferredSampleRate: number
): Promise<{ codec: string; sampleRate: number; numberOfChannels: number; bitrate: number } | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return null;
  const sampleRates = Array.from(new Set([48000, preferredSampleRate, 44100])).filter(
    (r) => r === 44100 || r === 48000
  );
  const channelCounts = [2, 1];
  for (const sampleRate of sampleRates) {
    for (const numberOfChannels of channelCounts) {
      try {
        const support = await AudioEncoder.isConfigSupported({
          codec: 'mp4a.40.2',
          sampleRate,
          numberOfChannels,
          bitrate: numberOfChannels === 2 ? 128_000 : 96_000,
        });
        if (support.supported) {
          return {
            codec: 'mp4a.40.2',
            sampleRate,
            numberOfChannels,
            bitrate: numberOfChannels === 2 ? 128_000 : 96_000,
          };
        }
      } catch {
        // try next
      }
    }
  }
  // Preserve frame-by-frame rendering when H.264 is available without AAC.
  const opus={codec:'opus',sampleRate:48000,numberOfChannels:2,bitrate:160000};
  try{
    if(typeof MediaSource!=='undefined' && MediaSource.isTypeSupported('audio/mp4; codecs="opus"') &&
      (await AudioEncoder.isConfigSupported(opus)).supported)return opus;
  }catch{ /* Fall back to MediaRecorder. */ }
  return null;
}

export async function canEncodeMp4Offline(width: number, height: number, fps: number): Promise<boolean> {
  if (
    typeof OfflineAudioContext === 'undefined' ||
    typeof VideoEncoder === 'undefined' ||
    typeof AudioEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined' ||
    typeof AudioData === 'undefined'
  ) {
    return false;
  }
  const [vCodec, aConfig] = await Promise.all([
    findSupportedVideoCodec(width, height, fps, 4_500_000),
    findSupportedAudioConfig(48000),
  ]);
  return Boolean(vCodec && aConfig);
}

/**
 * Renders the full audio track (voiceover + ducked music + SFX) deterministically
 * using OfflineAudioContext so video and audio lengths match exactly to the frame.
 */
async function renderOfflineAudioBuffer(params: {
  plan: ScenePlan;
  voiceBuffer?: AudioBuffer | null;
  musicEnabled: boolean;
  durationMs: number;
  sampleRate: number;
  numberOfChannels: number;
}): Promise<AudioBuffer> {
  const durationSec = Math.max(0.5, params.durationMs / 1000);
  const totalSamples = Math.ceil(durationSec * params.sampleRate);
  const offline = new OfflineAudioContext(params.numberOfChannels, totalSamples, params.sampleRate);
  startProceduralAudioMix({
    ctx: offline,
    destination: offline.destination,
    plan: params.plan,
    voiceBuffer: params.voiceBuffer,
    musicEnabled: params.musicEnabled,
    startOffsetSec: 0,
    muted: false,
  });
  return offline.startRendering();
}

/**
 * Encodes a complete, fast-start (moov-at-front), frame-accurate H.264/AAC MP4
 * using WebCodecs + mp4-muxer. Unlike real-time MediaRecorder, this NEVER drops frames
 * and NEVER produces a 1-second truncated video on mobile or slow devices.
 */
export async function encodeMp4Offline(params: {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  plan: ScenePlan;
  voiceBuffer?: AudioBuffer | null;
  musicEnabled: boolean;
  paintAt: (timeMs: number) => void;
  signal?: AbortSignal;
  onProgress?: (fraction: number, stage: 'rendering' | 'checking_video') => void;
}): Promise<{ blob: Blob; durationMs: number; mimeType: string; extension: 'mp4' }> {
  const { canvas, width, height, fps, durationMs, paintAt, signal, onProgress } = params;
  const bitrate = 4_500_000;

  const videoCodec = await findSupportedVideoCodec(width, height, fps, bitrate);
  const audioConfig = await findSupportedAudioConfig(params.voiceBuffer?.sampleRate || 48000);
  if (!videoCodec || !audioConfig) {
    throw new Error('Offline MP4 encoding is not supported on this browser.');
  }

  signal?.throwIfAborted();
  onProgress?.(0.02, 'rendering');

  // 1. Render complete audio mix deterministically first
  const mixedAudio = await renderOfflineAudioBuffer({
    plan: params.plan,
    voiceBuffer: params.voiceBuffer,
    musicEnabled: params.musicEnabled,
    durationMs,
    sampleRate: audioConfig.sampleRate,
    numberOfChannels: audioConfig.numberOfChannels,
  });

  signal?.throwIfAborted();
  onProgress?.(0.08, 'rendering');

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: fps,
    },
    audio: {
      codec: audioConfig.codec==='opus'?'opus':'aac',
      numberOfChannels: audioConfig.numberOfChannels,
      sampleRate: audioConfig.sampleRate,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encodeError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta);
      } catch (e) {
        encodeError = e instanceof Error ? e : new Error(String(e));
      }
    },
    error: (e) => {
      encodeError = e instanceof Error ? e : new Error(String(e));
    },
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addAudioChunk(chunk, meta);
      } catch (e) {
        encodeError = e instanceof Error ? e : new Error(String(e));
      }
    },
    error: (e) => {
      encodeError = e instanceof Error ? e : new Error(String(e));
    },
  });

  try {
    try {
      videoEncoder.configure({
        codec: videoCodec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
    } catch {
      videoEncoder.configure({
        codec: videoCodec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'no-preference',
      });
    }

    audioEncoder.configure({
      codec: audioConfig.codec,
      sampleRate: audioConfig.sampleRate,
      numberOfChannels: audioConfig.numberOfChannels,
      bitrate: audioConfig.bitrate,
    });

    // 2. Encode every video frame deterministically from 0 to durationMs
    const totalFrames = Math.max(1, Math.round((durationMs / 1000) * fps));
    const frameDurationUs = Math.round(1_000_000 / fps);
    const keyFrameInterval = fps * 2; // keyframe every 2s for instant seeking on WhatsApp/Instagram/Gallery

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new Error('Export cancelled.');
      if (encodeError) throw encodeError;

      const timeMs = Math.min(durationMs, (i / fps) * 1000);
      paintAt(timeMs);

      const frame = new VideoFrame(canvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      videoEncoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      frame.close();

      // Backpressure + UI breathing room so mobile browsers stay responsive and never OOM
      if (videoEncoder.encodeQueueSize > 8 || i % 10 === 0) {
        while (videoEncoder.encodeQueueSize > 4) {
          if (signal?.aborted) throw new Error('Export cancelled.');
          if (encodeError) throw encodeError;
          await new Promise((r) => setTimeout(r, 4));
        }
        onProgress?.(0.08 + (i / totalFrames) * 0.78, 'rendering');
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    onProgress?.(0.88, 'checking_video');
    await videoEncoder.flush();
    if (encodeError) throw encodeError;

    // 3. Encode complete mixed audio track in clean planar-float32 chunks
    const chCount = audioConfig.numberOfChannels;
    const sampleRate = audioConfig.sampleRate;
    const totalAudioFrames = mixedAudio.length;
    const chunkSize = 4096;
    const channels: Float32Array[] = [];
    for (let c = 0; c < chCount; c++) {
      channels.push(mixedAudio.getChannelData(Math.min(c, mixedAudio.numberOfChannels - 1)));
    }

    for (let offset = 0; offset < totalAudioFrames; offset += chunkSize) {
      if (signal?.aborted) throw new Error('Export cancelled.');
      if (encodeError) throw encodeError;

      const frames = Math.min(chunkSize, totalAudioFrames - offset);
      const planar = new Float32Array(frames * chCount);
      for (let c = 0; c < chCount; c++) {
        planar.set(channels[c].subarray(offset, offset + frames), c * frames);
      }

      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate,
        numberOfFrames: frames,
        numberOfChannels: chCount,
        timestamp: Math.round((offset / sampleRate) * 1_000_000),
        data: planar,
      });
      audioEncoder.encode(audioData);
      audioData.close();

      if (audioEncoder.encodeQueueSize > 16) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await audioEncoder.flush();
    if (encodeError) throw encodeError;

    onProgress?.(0.96, 'checking_video');
    muxer.finalize();

    const buffer = target.buffer;
    if (!buffer || buffer.byteLength < 1024) {
      throw new Error('Encoded MP4 buffer was empty.');
    }

    const blob = await compatibleAudio(new Blob([buffer], { type: 'video/mp4' }), audioConfig.codec, signal);
    const exactDurationMs = Math.round((totalFrames / fps) * 1000);
    onProgress?.(1, 'checking_video');
    return {
      blob,
      durationMs: exactDurationMs,
      mimeType: 'video/mp4',
      extension: 'mp4',
    };
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // ignore
    }
    try {
      if (audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Probes real playable duration of MP4 or WebM blobs — including MediaRecorder WebM files
 * whose metadata initially reports Infinity (uses the standard seek-to-end technique).
 */
export async function probeDurationWithSeekMs(blob: Blob): Promise<number | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return null;
  const probeUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<number | null>((resolve) => {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.muted = true;
      vid.playsInline = true;
      let settled = false;
      const done = (val: number | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        vid.onloadedmetadata = null;
        vid.ontimeupdate = null;
        vid.onseeked = null;
        vid.onerror = null;
        vid.removeAttribute('src');
        vid.load();
        resolve(val);
      };
      const timer = window.setTimeout(() => done(null), 3500);
      const readFinite = () => {
        const d = vid.duration;
        if (Number.isFinite(d) && d > 0) {
          done(Math.round(d * 1000));
          return true;
        }
        return false;
      };
      vid.onloadedmetadata = () => {
        if (readFinite()) return;
        // WebM recorded by MediaRecorder reports Infinity until seeked to end
        try {
          vid.ontimeupdate = () => {
            if (readFinite()) return;
            vid.currentTime = 0;
          };
          vid.onseeked = () => {
            readFinite();
          };
          vid.currentTime = 1e101;
        } catch {
          done(null);
        }
      };
      vid.onerror = () => done(null);
      vid.src = probeUrl;
    });
  } finally {
    URL.revokeObjectURL(probeUrl);
  }
}

/**
 * Patches the EBML Segment -> Info -> Duration element of a MediaRecorder WebM file
 * so Android Gallery, VLC, WhatsApp, and desktop players display the real full duration
 * and allow full scrubbing instead of stopping early or showing 0:00.
 */
export async function patchWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!blob.type.includes('webm') || !Number.isFinite(durationMs) || durationMs <= 0) {
    return blob;
  }
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const readVint = (offset: number): { value: number; length: number } | null => {
      if (offset >= bytes.length) return null;
      const first = bytes[offset];
      if (first === 0) return null;
      let length = 1;
      let mask = 0x80;
      while (length <= 8 && (first & mask) === 0) {
        mask >>= 1;
        length++;
      }
      if (length > 8 || offset + length > bytes.length) return null;
      let value = first & (mask - 1);
      for (let i = 1; i < length; i++) {
        value = value * 256 + bytes[offset + i];
      }
      return { value, length };
    };

    const readId = (offset: number): { id: number; length: number } | null => {
      if (offset >= bytes.length) return null;
      const first = bytes[offset];
      if (first === 0) return null;
      let length = 1;
      let mask = 0x80;
      while (length <= 4 && (first & mask) === 0) {
        mask >>= 1;
        length++;
      }
      if (length > 4 || offset + length > bytes.length) return null;
      let id = 0;
      for (let i = 0; i < length; i++) {
        id = id * 256 + bytes[offset + i];
      }
      return { id, length };
    };

    // Locate EBML header (0x1A45DFA3) and Segment (0x18538067) -> Info (0x1549A966)
    const ebml = readId(0);
    if (!ebml || ebml.id !== 0x1a45dfa3) return blob;
    const ebmlSize = readVint(ebml.length);
    if (!ebmlSize) return blob;
    const segOffset = ebml.length + ebmlSize.length + ebmlSize.value;

    const seg = readId(segOffset);
    if (!seg || seg.id !== 0x18538067) return blob;
    const segSize = readVint(segOffset + seg.length);
    if (!segSize) return blob;
    let pos = segOffset + seg.length + segSize.length;
    const searchEnd = Math.min(bytes.length, pos + 65536);

    while (pos < searchEnd) {
      const el = readId(pos);
      if (!el) break;
      const sz = readVint(pos + el.length);
      if (!sz) break;
      const dataStart = pos + el.length + sz.length;
      if (el.id === 0x1549a966) {
        // Inside Info section: find TimecodeScale (0x2AD7B1) and Duration (0x4489)
        const infoEnd = Math.min(bytes.length, dataStart + sz.value);
        let p = dataStart;
        let timecodeScale = 1_000_000; // default 1ms
        let durationDataOffset = -1;
        let durationSize = 0;
        while (p < infoEnd) {
          const child = readId(p);
          if (!child) break;
          const csz = readVint(p + child.length);
          if (!csz) break;
          const cData = p + child.length + csz.length;
          if (child.id === 0x2ad7b1 && csz.value >= 1 && csz.value <= 8) {
            let scale = 0;
            for (let i = 0; i < csz.value; i++) scale = scale * 256 + bytes[cData + i];
            if (scale > 0) timecodeScale = scale;
          } else if (child.id === 0x4489 && (csz.value === 4 || csz.value === 8)) {
            durationDataOffset = cData;
            durationSize = csz.value;
          }
          p = cData + csz.value;
        }

        const scaledDuration = (durationMs * 1_000_000) / timecodeScale;
        if (durationDataOffset >= 0) {
          const view = new DataView(bytes.buffer, durationDataOffset, durationSize);
          if (durationSize === 4) view.setFloat32(0, scaledDuration, false);
          else view.setFloat64(0, scaledDuration, false);
          return new Blob([bytes], { type: blob.type || 'video/webm' });
        }

        // No Duration element existed yet — inject one right inside Info if Info has a known size
        if (sz.length >= 1 && sz.value < 0x100000) {
          const durElement = new Uint8Array(11); // ID (0x44 0x89) + size (0x88 = 8) + float64 (8 bytes)
          durElement[0] = 0x44;
          durElement[1] = 0x89;
          durElement[2] = 0x88;
          new DataView(durElement.buffer, 3, 8).setFloat64(0, scaledDuration, false);

          const newInfoSize = sz.value + durElement.length;
          // Encode new Info size using 8-byte EBML vint for safety
          const newSizeBytes = new Uint8Array(8);
          let v = newInfoSize;
          for (let i = 7; i >= 1; i--) {
            newSizeBytes[i] = v & 0xff;
            v = Math.floor(v / 256);
          }
          newSizeBytes[0] = 0x01 | (v & 0x7f);

          const beforeInfoSize = bytes.subarray(0, pos + el.length);
          const infoPayload = bytes.subarray(dataStart, infoEnd);
          const afterInfo = bytes.subarray(infoEnd);
          return new Blob([beforeInfoSize, newSizeBytes, infoPayload, durElement, afterInfo], {
            type: blob.type || 'video/webm',
          });
        }
        return blob;
      }
      pos = dataStart + sz.value;
    }
  } catch {
    // Return original blob if EBML structure is non-standard
  }
  return blob;
}
