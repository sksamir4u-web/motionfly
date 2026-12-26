import {encodeAudioBufferToCompactWavBlob} from './audioMix.ts';
import type {exportVideoInBrowser, BrowserExportResult} from './browserExporter.ts';
import type {exportRawVideoInBrowser} from './rawVideoEditor.ts';
import {probeDurationWithSeekMs} from './mp4Encoder.ts';

type Inputs = Parameters<typeof exportVideoInBrowser>[0] | Parameters<typeof exportRawVideoInBrowser>[0];
const configuredEndpoint = (import.meta as ImportMeta & {env: {VITE_RENDER_URL?: string}}).env.VITE_RENDER_URL;

// Production deployments previously supplied the bare run.app placeholder.
const production = typeof location !== 'undefined' && ['motionflyai.com','www.motionflyai.com','motionfly-ten.vercel.app'].includes(location.hostname);
const endpoint=production && (!configuredEndpoint || /^https:\/\/run\.app\/?$/.test(configuredEndpoint.trim()))
  ? 'https://motionfly-render-633910241988.us-central1.run.app' : configuredEndpoint;

export async function exportWithCloud<T extends Inputs>(
  local: (options:T)=>Promise<BrowserExportResult>, options:T,
  current: {getIdToken():Promise<string>} | null, status:(active:boolean)=>void
):Promise<BrowserExportResult> {
  if (!endpoint || !/^https:\/\/[a-z0-9-]+\.[a-z0-9.-]*run\.app\/?$/.test(endpoint) || !current)
    return local(options);
  const raw = 'videoFile' in options ? options as Parameters<typeof exportRawVideoInBrowser>[0] : null;
  const signal = options.signal;
  const controller = new AbortController();
  const cancel = ()=>controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort',cancel,{once:true});
  const timer = setTimeout(cancel,185000);
  try {
    const meta = JSON.stringify({
      plan:options.plan, musicEnabled:options.musicEnabled,
      logoUrl:options.logoUrl, productImageUrl:options.productImageUrl,
      brandName:options.brandName, framing:raw?.framing, showCaptions:raw?.showCaptions
    });
    const data = new FormData();
    data.append('meta',meta);
    const voice = options.voiceBuffer ? await encodeAudioBufferToCompactWavBlob(options.voiceBuffer,44100) : null;
    if (new Blob([meta]).size + (raw?.videoFile.size || 0) + (voice?.size || 0) > 30*1024*1024)
      throw new Error('Using local export for large input');
    if (voice) data.append('voice',voice,'voice.wav');
    if (raw) data.append('video',raw.videoFile,'input');
    status(true);
    const token=await current.getIdToken();
    const response=await fetch(endpoint.replace(/\/$/,'')+'/render',{
      method:'POST', headers:{Authorization:'Bearer '+token}, body:data,
      signal:controller.signal, cache:'no-store',redirect:'error'
    });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('video/mp4'))
      throw new Error('Server export unavailable');
    const blob=await response.blob();
    if (blob.size<1024 || await blob.slice(4,8).text()!=='ftyp') throw new Error('Invalid MP4');
    const verifiedMs=await probeDurationWithSeekMs(blob);
    if (verifiedMs!==null && options.plan.durationMs>=3000 && verifiedMs<options.plan.durationMs*0.75) {
      throw new Error(`Server MP4 truncated (${(verifiedMs/1000).toFixed(1)}s vs ${(options.plan.durationMs/1000).toFixed(1)}s)`);
    }
    signal?.throwIfAborted();
    options.onProgress?.(1,'checking_video');
    return {blob,url:URL.createObjectURL(blob),extension:'mp4',mimeType:'video/mp4',
      width:1080,height:1920,durationMs:verifiedMs && verifiedMs>=options.plan.durationMs*0.75 ? verifiedMs : options.plan.durationMs};
  } catch {
    signal?.throwIfAborted();
  } finally {
    status(false);
    clearTimeout(timer);
    signal?.removeEventListener('abort',cancel);
  }
  return local(options);
}
