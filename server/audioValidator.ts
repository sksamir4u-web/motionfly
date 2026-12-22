import { APP_CONFIG } from '../src/shared/sceneSchema.ts';

export type SupportedAudioMime = 'audio/mpeg' | 'audio/wav' | 'audio/mp4';

export interface AudioValidationResult {
  ok: boolean;
  mimeType?: SupportedAudioMime;
  extension?: 'mp3' | 'wav' | 'm4a';
  durationMs?: number;
  rms?: number;
  code?: 'INVALID_TYPE' | 'FILE_TOO_LARGE' | 'CORRUPT_AUDIO' | 'TOO_LONG' | 'TOO_SHORT' | 'SILENT_AUDIO';
  message?: string;
  fix?: string;
}

const MAX_GRACE_DURATION_MS = APP_CONFIG.maxDurationMs + 500; // 30.5s decoder rounding grace

/**
 * Inspects binary magic bytes rather than trusting browser MIME headers or file extensions.
 */
export function detectAudioFormat(buf: Buffer): { mimeType: SupportedAudioMime; extension: 'mp3' | 'wav' | 'm4a' } | null {
  if (!buf || buf.length < 12) return null;

  // WAV: "RIFF" <4 bytes> "WAVE"
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE'
  ) {
    return { mimeType: 'audio/wav', extension: 'wav' };
  }

  // M4A / MP4: offset 4..8 is "ftyp"
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    const allowedBrands = ['M4A ', 'M4B ', 'M4V ', 'F4A ', 'mp41', 'mp42', 'isom', 'iso2', 'avc1', 'dash', 'qt  ', '3gp4', '3gp5', '3gp6'];
    if (allowedBrands.includes(brand)) {
      return { mimeType: 'audio/mp4', extension: 'm4a' };
    }
  }

  // MP3: ID3v2 header or MPEG Audio frame sync (11 set bits: 0xFF and 0xE0 mask)
  if (buf.toString('ascii', 0, 3) === 'ID3') {
    return { mimeType: 'audio/mpeg', extension: 'mp3' };
  }
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) {
    return { mimeType: 'audio/mpeg', extension: 'mp3' };
  }

  return null;
}

/**
 * Parses WAV chunks to determine authoritative duration and RMS loudness.
 */
export function analyzeWavBuffer(buf: Buffer): { durationMs: number; rms: number; channels: number; sampleRate: number } | null {
  if (buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  let offset = 12;
  let audioFormat = 1;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;
    if (chunkId === 'fmt ' && chunkSize >= 16 && payloadStart + 16 <= buf.length) {
      audioFormat = buf.readUInt16LE(payloadStart);
      channels = buf.readUInt16LE(payloadStart + 2);
      sampleRate = buf.readUInt32LE(payloadStart + 4);
      bitsPerSample = buf.readUInt16LE(payloadStart + 14);
    } else if (chunkId === 'data') {
      dataOffset = payloadStart;
      dataSize = Math.min(chunkSize, buf.length - payloadStart);
      break;
    }
    offset = payloadStart + chunkSize + (chunkSize % 2);
  }

  if (channels <= 0 || sampleRate <= 0 || bitsPerSample <= 0 || dataOffset < 0 || dataSize <= 0) {
    return null;
  }

  const bytesPerSample = bitsPerSample / 8;
  const totalFrames = Math.floor(dataSize / (channels * bytesPerSample));
  if (totalFrames <= 0) return null;
  const durationMs = Math.round((totalFrames / sampleRate) * 1000);

  // Compute RMS loudness on PCM (16-bit or 8-bit or 32-bit float)
  let sumSq = 0;
  let samplesChecked = 0;
  const maxSamples = Math.min(totalFrames * channels, 240_000);
  const stride = Math.max(1, Math.floor((dataSize / bytesPerSample) / maxSamples));

  if (audioFormat === 1 && bitsPerSample === 16) {
    for (let i = 0; i + 2 <= dataSize; i += 2 * stride) {
      const sample = buf.readInt16LE(dataOffset + i) / 32768;
      sumSq += sample * sample;
      samplesChecked++;
    }
  } else if (audioFormat === 1 && bitsPerSample === 8) {
    for (let i = 0; i < dataSize; i += stride) {
      const sample = (buf[dataOffset + i] - 128) / 128;
      sumSq += sample * sample;
      samplesChecked++;
    }
  } else if (audioFormat === 3 && bitsPerSample === 32) {
    for (let i = 0; i + 4 <= dataSize; i += 4 * stride) {
      const sample = buf.readFloatLE(dataOffset + i);
      if (Number.isFinite(sample)) {
        sumSq += sample * sample;
        samplesChecked++;
      }
    }
  } else {
    // Unknown encoding: skip silence rejection rather than false positive
    return { durationMs, rms: 0.1, channels, sampleRate };
  }

  const rms = samplesChecked > 0 ? Math.sqrt(sumSq / samplesChecked) : 0;
  return { durationMs, rms, channels, sampleRate };
}

/**
 * Validates uploaded audio buffer on the server before accepting into a job.
 */
export function validateAudioUpload(
  buf: Buffer,
  clientDurationMs?: number,
  clientRms?: number
): AudioValidationResult {
  if (!buf || buf.length === 0) {
    return {
      ok: false,
      code: 'CORRUPT_AUDIO',
      message: 'This audio file appears empty or corrupted.',
      fix: 'Try exporting or recording the clip again as MP3, WAV, or M4A.',
    };
  }

  if (buf.length > APP_CONFIG.maxAudioBytes) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: 'Audio file is larger than 20 MB.',
      fix: 'Trim to 30 seconds or save as a standard MP3/M4A file under 20 MB.',
    };
  }

  const detected = detectAudioFormat(buf);
  if (!detected) {
    return {
      ok: false,
      code: 'INVALID_TYPE',
      message: 'Unsupported or invalid audio file format.',
      fix: 'Upload a valid MP3, WAV, or M4A recording.',
    };
  }

  let durationMs = typeof clientDurationMs === 'number' && Number.isFinite(clientDurationMs)
    ? Math.round(clientDurationMs)
    : undefined;
  let rms = typeof clientRms === 'number' && Number.isFinite(clientRms)
    ? clientRms
    : undefined;

  if (detected.extension === 'wav') {
    const wavInfo = analyzeWavBuffer(buf);
    if (!wavInfo) {
      return {
        ok: false,
        code: 'CORRUPT_AUDIO',
        message: 'Could not read this WAV recording.',
        fix: 'Re-export as standard PCM WAV (16-bit) or upload an MP3/M4A.',
      };
    }
    // Authoritative server measurement overrides client metadata
    durationMs = wavInfo.durationMs;
    rms = wavInfo.rms;
  } else {
    // Sanity check for compressed MP3/M4A when ffprobe isn't installed in preview
    if (durationMs === undefined || durationMs <= 0) {
      // Conservative estimate at ~128 kbps if browser couldn't send decoded duration
      durationMs = Math.round((buf.length / 16000) * 1000);
    }
  }

  if (durationMs > MAX_GRACE_DURATION_MS) {
    return {
      ok: false,
      code: 'TOO_LONG',
      durationMs,
      message: `Recording is ${(durationMs / 1000).toFixed(1)} seconds long (max 30 seconds).`,
      fix: 'Trim the clip to 30 seconds or shorter and upload it again.',
    };
  }

  if (durationMs < 800) {
    return {
      ok: false,
      code: 'TOO_SHORT',
      durationMs,
      message: 'Recording is too short (under 1 second).',
      fix: 'Upload a voice clip at least 1–2 seconds long.',
    };
  }

  if (rms !== undefined && rms < 0.003) {
    return {
      ok: false,
      code: 'SILENT_AUDIO',
      durationMs,
      rms,
      message: 'This recording sounds completely silent.',
      fix: 'Check your microphone input level and re-record your message.',
    };
  }

  return {
    ok: true,
    mimeType: detected.mimeType,
    extension: detected.extension,
    durationMs,
    rms,
  };
}
