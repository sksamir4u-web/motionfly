import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { renderFrame } from '../src/shared/sceneRenderer.ts';
import type { LocalRenderJob, VerifiedMp4Probe } from './jobInterface.ts';

const execFileAsync = promisify(execFile);

/**
 * Verifies duration, video/audio tracks, and 1080x1920 dimensions via ffprobe.
 */
export async function probeMp4(filePath: string, expectedWidth: number, expectedHeight: number, expectedDurationMs: number): Promise<VerifiedMp4Probe> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath,
  ]);
  const info = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number }>;
  };
  const streams = info.streams || [];
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  const durationSec = Number(info.format?.duration || 0);
  const errors: string[] = [];

  if (!video) errors.push('Missing video stream');
  if (!audio) errors.push('Missing audio stream');
  if (video && (video.width !== expectedWidth || video.height !== expectedHeight)) {
    errors.push(`Expected ${expectedWidth}x${expectedHeight}, got ${video.width}x${video.height}`);
  }
  if (Math.abs(durationSec - expectedDurationMs / 1000) > 1.2) {
    errors.push(`Duration drift: got ${durationSec.toFixed(1)}s`);
  }

  return {
    valid: errors.length === 0,
    durationSec,
    width: video?.width || 0,
    height: video?.height || 0,
    hasVideoStream: Boolean(video),
    hasAudioStream: Boolean(audio),
    codecName: video?.codec_name,
    errors,
  };
}

/**
 * Renders a 1080x1920 30 FPS H.264/AAC MP4 locally with FFmpeg using the shared deterministic renderer.
 */
export async function renderLocalMp4(job: LocalRenderJob, audioWavPath?: string): Promise<VerifiedMp4Probe> {
  const { createCanvas } = await import('canvas' as string);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `mf-${job.jobId}-`));
  const framesDir = path.join(tmpDir, 'frames');
  fs.mkdirSync(framesDir);

  try {
    const canvas = createCanvas(job.width, job.height);
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    const totalFrames = Math.max(1, Math.ceil((job.plan.durationMs / 1000) * job.fps));

    for (let f = 0; f < totalFrames; f++) {
      const timeMs = Math.min(job.plan.durationMs, Math.round((f / job.fps) * 1000));
      renderFrame(ctx, job.plan, timeMs, {
        width: job.width,
        height: job.height,
        showCaptions: true,
        fontFamily: '"Noto Sans", "Noto Sans Devanagari", sans-serif',
      });
      fs.writeFileSync(path.join(framesDir, `frame_${String(f).padStart(5, '0')}.png`), canvas.toBuffer('image/png'));
    }

    const args = ['-y', '-framerate', String(job.fps), '-i', path.join(framesDir, 'frame_%05d.png')];
    if (audioWavPath && fs.existsSync(audioWavPath)) {
      args.push('-i', audioWavPath);
    } else {
      args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
    }

    args.push(
      '-map', '0:v:0', '-map', '1:a:0',
      '-shortest',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart',
      job.outputPath
    );

    await execFileAsync('ffmpeg', args);
    return probeMp4(job.outputPath, job.width, job.height, job.plan.durationMs);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
