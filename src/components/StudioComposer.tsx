import { exportWithCloud } from '../engine/cloudExport.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Download,
  FileAudio,
  Film,
  Loader2,
  LogIn,
  Mail,
  Mic,
  Pause,
  Play,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  APP_CONFIG,
  VOICE_GENDER_DEFAULT,
  VOICE_OPTIONS,
  type ScenePlan,
  type StylePreset,
  type VideoSourcesConfig,
  type VoiceId,
  type WordTimestamp,
} from '../shared/sceneSchema.ts';
import {
  EXAMPLE_SCRIPT,
  HINDI_EXAMPLE_SCRIPT,
  buildShorterDraft,
  estimateSpeakingDurationMs,
} from '../shared/deterministicPlanner.ts';
import {
  base64WavToBlob,
  decodeAndMeasureAudio,
  encodeAudioBufferToCompactWavBlob,
  fitAudioBufferToMaxDuration,
} from '../engine/audioMix.ts';
import { detectExportCodec, exportVideoInBrowser } from '../engine/browserExporter.ts';
import {
  exportRawVideoInBrowser,
  probeRawVideoFile,
  type RawVideoFraming,
} from '../engine/rawVideoEditor.ts';
import { makeCompactVisionThumbnail } from '../lib/imageTools.ts';
import { VideoPreview } from './VideoPreview.tsx';
import { VideoSourcesPanel } from './VideoSourcesPanel.tsx';
import { useFirebase } from '../lib/firebaseContext.tsx';
import { auth } from '../lib/firebase.ts';
import { saveVideoBlob } from '../lib/videoStorage.ts';

type ViewMode = 'create' | 'progress' | 'result';
type InputTab = 'audio' | 'script' | 'raw_video';
type StageKey = 'preparing_voice' | 'designing_scenes' | 'rendering' | 'checking_video';

const STAGES: Array<{ key: StageKey; label: string }> = [
  { key: 'preparing_voice', label: 'Preparing voice' },
  { key: 'designing_scenes', label: 'Designing scenes' },
  { key: 'rendering', label: 'Rendering' },
  { key: 'checking_video', label: 'Checking video' },
];

interface ParsedApiResponse<T = Record<string, unknown>> {
  isJson: boolean;
  data: T | null;
}

async function safeParseJson<T = Record<string, unknown>>(res: Response): Promise<ParsedApiResponse<T>> {
  const raw = await res.text();
  if (!raw.trim()) return { isJson: false, data: null };
  try {
    return { isJson: true, data: JSON.parse(raw) as T };
  } catch {
    return { isJson: false, data: null };
  }
}

function describeNonJsonError(res: Response, endpoint: string): { message: string; fix: string } {
  if (res.status === 404 || res.status === 405) {
    return {
      message: `Backend endpoint ${endpoint} is unavailable on this deployment (HTTP ${res.status}).`,
      fix: 'Deploy the full Express backend (api/index.ts + vercel.json) so /api/* routes are active.',
    };
  }
  if (res.status === 413) {
    return {
      message: 'Audio file exceeded the server upload size limit (max 20 MB).',
      fix: 'Trim the clip to 40 seconds or export as a smaller MP3 or M4A file.',
    };
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return {
      message: `The server returned HTTP ${res.status} while contacting ${endpoint}.`,
      fix: 'The backend may be restarting or unreachable. Wait a moment and try again.',
    };
  }
  return {
    message: `Unexpected non-JSON response (HTTP ${res.status}) from ${endpoint}.`,
    fix: 'Check that the backend API server is running and try again.',
  };
}

async function notifyVideoReadyEmail(payload: {
  title: string;
  durationMs: number;
  format: 'mp4' | 'webm';
  isRawVideo: boolean;
}): Promise<void> {
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    if (!idToken) return;
    await fetch('/api/email/video-ready', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Best-effort notification — never interrupt the rendered video preview
  }
}

const MAX_FIRST_VIDEO_REVIEW_UPLOAD_BYTES = 45 * 1024 * 1024;

async function uploadFirstVideoToCloudinary(
  blob: Blob,
  extension: 'mp4' | 'webm',
  idToken: string
): Promise<string | undefined> {
  if (!blob || blob.size <= 0 || blob.size > MAX_FIRST_VIDEO_REVIEW_UPLOAD_BYTES) {
    return undefined;
  }
  try {
    const signRes = await fetch('/api/cloudinary/sign-first-video', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const signData = (await signRes.json().catch(() => ({}))) as {
      ok?: boolean;
      configured?: boolean;
      cloudName?: string;
      apiKey?: string;
      timestamp?: number;
      folder?: string;
      signature?: string;
    };
    if (
      !signRes.ok ||
      !signData.ok ||
      !signData.cloudName ||
      !signData.apiKey ||
      !signData.timestamp ||
      !signData.folder ||
      !signData.signature
    ) {
      return undefined;
    }

    const fd = new FormData();
    fd.append('file', blob, `first-video-${Date.now()}.${extension}`);
    fd.append('api_key', signData.apiKey);
    fd.append('timestamp', String(signData.timestamp));
    fd.append('folder', signData.folder);
    fd.append('signature', signData.signature);

    const upRes = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(signData.cloudName)}/video/upload`,
      { method: 'POST', body: fd }
    );
    const upData = (await upRes.json().catch(() => ({}))) as { secure_url?: string };
    return upRes.ok && typeof upData.secure_url === 'string' ? upData.secure_url : undefined;
  } catch {
    return undefined;
  }
}

async function notifyFirstVideoClaimAdmin(payload: {
  blob: Blob;
  title: string;
  modeLabel: string;
  style: string;
  language: string;
  durationMs: number;
  format: 'mp4' | 'webm';
  musicEnabled: boolean;
  scriptPreview?: string;
}): Promise<void> {
  try {
    const activeUser = auth.currentUser;
    if (!activeUser) return;
    const dedupeKey = `mf_first_vid_alerted_${activeUser.uid}`;
    try {
      if (localStorage.getItem(dedupeKey) === '1') return;
    } catch {
      // Ignore storage errors
    }

    const idToken = await activeUser.getIdToken().catch(() => null);
    if (!idToken) return;

    const videoUrl = await uploadFirstVideoToCloudinary(payload.blob, payload.format, idToken);

    const res = await fetch('/api/email/first-video-claim', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        title: payload.title,
        modeLabel: payload.modeLabel,
        style: payload.style,
        language: payload.language,
        durationMs: payload.durationMs,
        format: payload.format,
        musicEnabled: payload.musicEnabled,
        scriptPreview: payload.scriptPreview?.slice(0, 500),
        videoUrl,
      }),
    });
    if (res.ok) {
      try {
        localStorage.setItem(dedupeKey, '1');
      } catch {
        // Ignore storage errors
      }
    }
  } catch {
    // Best-effort background alert — never interrupt the user preview or download
  }
}

interface StudioComposerProps {
  prefillScript?: { text: string; style?: StylePreset; nonce: number } | null;
  tabOverride?: { tab: InputTab; nonce: number } | null;
  onOpenUpgrade: (reason?: string) => void;
  onOpenVideos: () => void;
}

export function StudioComposer({
  prefillScript,
  tabOverride,
  onOpenUpgrade,
  onOpenVideos,
}: StudioComposerProps) {
  const { user, profile, authReady, authBusy, signInWithGoogle, refreshProfile, recordGeneratedVideo } = useFirebase();

  const [view, setView] = useState<ViewMode>('create');
  const [activeTab, setActiveTab] = useState<InputTab>('script');

  // Script & Video Sources state
  const [script, setScript] = useState('');
  const [voiceId, setVoiceId] = useState<VoiceId>('coral');
  const [style, setStyle] = useState<StylePreset>('auto');
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [videoSources, setVideoSources] = useState<VideoSourcesConfig>({
    brandLogoUrl: null,
    brandLogoRawUrl: null,
    brandLogoBgRemoved: false,
    autoRemoveLogoBg: true,
    productImageUrl: null,
    brandName: '',
    dominantBrandColor: null,
    voiceGender: 'female',
    subtitleLanguage: 'hinglish',
  });

  const [assetsBusy, setAssetsBusy] = useState(false);
  const handleVideoSourcesChange = (patch: Partial<VideoSourcesConfig>) => {
    setVideoSources(prev => ({ ...prev, ...patch }));
    if (patch.voiceGender && patch.voiceGender !== videoSources.voiceGender) {
      setVoiceId(VOICE_GENDER_DEFAULT[patch.voiceGender]);
    }
  };

  // Audio state
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [audioDurationMs, setAudioDurationMs] = useState<number>(0);
  const [audioTranscript, setAudioTranscript] = useState<string>('');
  const [audioWords, setAudioWords] = useState<WordTimestamp[] | undefined>(undefined);
  const [audioTimingSource, setAudioTimingSource] = useState<'word' | 'phrase' | 'estimated'>('estimated');
  const [audioValidating, setAudioValidating] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioError, setAudioError] = useState<{ message: string; fix?: string } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsedMs, setRecordElapsedMs] = useState(0);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartTsRef = useRef<number>(0);
  const recordCancelledRef = useRef(false);

  // Raw video editing state (local Full HD 1080x1920 editor + OpenAI transcription)
  const [rawVideoFile, setRawVideoFile] = useState<File | null>(null);
  const [rawVideoUrl, setRawVideoUrl] = useState<string | null>(null);
  const [rawVideoDurationMs, setRawVideoDurationMs] = useState<number>(0);
  const [rawVideoDims, setRawVideoDims] = useState<{ w: number; h: number } | null>(null);
  const [rawVideoAudioBuffer, setRawVideoAudioBuffer] = useState<AudioBuffer | null>(null);
  const [rawVideoTranscript, setRawVideoTranscript] = useState('');
  const [rawVideoWords, setRawVideoWords] = useState<WordTimestamp[] | undefined>(undefined);
  const [rawVideoTimingSource, setRawVideoTimingSource] = useState<'word' | 'phrase' | 'estimated'>('estimated');
  const [rawVideoValidating, setRawVideoValidating] = useState(false);
  const [rawVideoError, setRawVideoError] = useState<{ message: string; fix?: string } | null>(null);
  const [rawVideoFraming, setRawVideoFraming] = useState<RawVideoFraming>('blur_fit');
  const [rawCaptionsEnabled, setRawCaptionsEnabled] = useState(true);
  const [rawIsDragging, setRawIsDragging] = useState(false);
  const rawVideoInputRef = useRef<HTMLInputElement | null>(null);

  // Generation & result state
  const [stage, setStage] = useState<StageKey>('preparing_voice');
  const [cloudRendering,setCloudRendering] = useState(false);
  const [renderFraction, setRenderFraction] = useState(0);
  const [genError, setGenError] = useState<{ message: string; suggestedDraft?: string } | null>(null);
  const [resultPlan, setResultPlan] = useState<ScenePlan | null>(null);
  const [resultVoiceBuffer, setResultVoiceBuffer] = useState<AudioBuffer | null>(null);
  const [resultExport, setResultExport] = useState<{ url: string; extension: 'mp4' | 'webm' } | null>(null);
  const [resultIsRawVideo, setResultIsRawVideo] = useState(false);
  const [savedToAccount, setSavedToAccount] = useState(false);
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [videoDownloaded, setVideoDownloaded] = useState(false);
  const [lastExhausted, setLastExhausted] = useState<{ exhausted: boolean; planId: string }>({
    exhausted: false,
    planId: 'free',
  });
  const postDownloadUpgradeTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const SOFT_MAX_SCRIPT_EST_MS = 52_000;
  const codecInfo = useMemo(() => detectExportCodec(), []);
  const estScriptMs = useMemo(() => estimateSpeakingDurationMs(script), [script]);
  const scriptTooLong = estScriptMs > SOFT_MAX_SCRIPT_EST_MS;
  const scriptAutoPaced = !scriptTooLong && estScriptMs > 39_500;

  // Gently center the inline processing card without locking mobile/desktop scroll
  useEffect(() => {
    if (view !== 'progress') return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const t = window.setTimeout(() => {
      document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [view]);

  useEffect(() => {
    return () => {
      if (postDownloadUpgradeTimerRef.current !== null) {
        window.clearTimeout(postDownloadUpgradeTimerRef.current);
        postDownloadUpgradeTimerRef.current = null;
      }
    };
  }, []);

  // Smoothly focus the finished video when switching to the result view
  useEffect(() => {
    if (view !== 'result') return;
    const t = window.setTimeout(() => {
      document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(t);
  }, [view]);

  useEffect(() => {
    if (prefillScript && prefillScript.text) {
      setActiveTab('script');
      setScript(prefillScript.text);
      if (prefillScript.style) setStyle(prefillScript.style);
      setView('create');
      setGenError(null);
    }
  }, [prefillScript]);

  useEffect(() => {
    if (tabOverride) {
      setActiveTab(tabOverride.tab);
      setView('create');
      setGenError(null);
    }
  }, [tabOverride]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  useEffect(() => {
    return () => {
      if (rawVideoUrl) URL.revokeObjectURL(rawVideoUrl);
    };
  }, [rawVideoUrl]);

  useEffect(() => {
    return () => {
      if (resultExport?.url) URL.revokeObjectURL(resultExport.url);
    };
  }, [resultExport]);

  useEffect(() => {
    return () => {
      recordCancelledRef.current = true;
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    };
  }, []);

  const rawRequest = useRef<AbortController | null>(null);
  const audioRequest = useRef<AbortController | null>(null);
  useEffect(() => () => {
    rawRequest.current?.abort();
    audioRequest.current?.abort();
    abortRef.current?.abort();
  }, []);

  const handleClearRawVideo = () => {
    rawRequest.current?.abort();
    setRawVideoValidating(false);
    if (rawVideoUrl) URL.revokeObjectURL(rawVideoUrl);
    setRawVideoFile(null);
    setRawVideoUrl(null);
    setRawVideoDurationMs(0);
    setRawVideoDims(null);
    setRawVideoAudioBuffer(null);
    setRawVideoTranscript('');
    setRawVideoWords(undefined);
    setRawVideoTimingSource('estimated');
    setRawVideoError(null);
    if (rawVideoInputRef.current) rawVideoInputRef.current.value = '';
  };

  const processRawVideoFile = async (file: File) => {
    handleClearRawVideo();
    const request = new AbortController();
    rawRequest.current = request;
    setRawVideoError(null);
    setRawVideoTranscript('');
    setRawVideoWords(undefined);

    const MAX_RAW_VIDEO_BYTES = 50 * 1024 * 1024;
    if (file.size === 0) {
      setRawVideoError({ message: 'This video file is empty (0 bytes).' });
      return;
    }
    if (file.size > MAX_RAW_VIDEO_BYTES) {
      setRawVideoError({
        message: 'Raw video is larger than 50 MB.',
        fix: 'Compress or trim the clip under 40 seconds and 50 MB before uploading.',
      });
      return;
    }

    const extOk = /\.(mp4|webm|mov|m4v)$/i.test(file.name);
    const mimeOk = file.type.startsWith('video/');
    if (!extOk && !mimeOk) {
      setRawVideoError({
        message: `Unsupported video format (${file.type || file.name.split('.').pop() || 'unknown'}).`,
        fix: 'Upload an MP4, WebM, or MOV video file.',
      });
      return;
    }

    setRawVideoValidating(true);
    try {
      let info;
      try {
        info = await probeRawVideoFile(file);
        if (request.signal.aborted) { URL.revokeObjectURL(info.url); return; }
      } catch (err) {
        if (request.signal.aborted) return;
        setRawVideoError({
          message: err instanceof Error ? err.message : 'Could not read video file.',
          fix: 'Try exporting the clip as standard MP4 (H.264) and upload again.',
        });
        return;
      }

      if (info.durationMs > APP_CONFIG.maxDurationMs + 500) {
        URL.revokeObjectURL(info.url);
        setRawVideoError({
          message: `Video is ${(info.durationMs / 1000).toFixed(1)}s long (max 40 seconds).`,
          fix: 'Trim your raw video to 40 seconds or shorter and upload again.',
        });
        return;
      }
      if (info.durationMs < 1000) {
        URL.revokeObjectURL(info.url);
        setRawVideoError({ message: 'Video is too short (under 1 second).' });
        return;
      }

      if (rawVideoUrl) URL.revokeObjectURL(rawVideoUrl);
      setRawVideoFile(file);
      setRawVideoUrl(info.url);
      setRawVideoDurationMs(info.durationMs);
      setRawVideoDims({ w: info.width, h: info.height });
      // Auto-pick best framing: cover for vertical, blur_fit for horizontal/square
      setRawVideoFraming(info.height >= info.width ? 'cover' : 'blur_fit');

      // Extract audio track locally and send only compact 16kHz WAV to OpenAI Whisper
      try {
        const decoded = await decodeAndMeasureAudio(file);
        if (request.signal.aborted) return;
        setRawVideoAudioBuffer(decoded.buffer);

        if (decoded.rms >= 0.002) {
          const compactWav = await encodeAudioBufferToCompactWavBlob(decoded.buffer, 16000);
          const fd = new FormData();
          fd.append('audio', compactWav, 'raw-video-audio.wav');
          fd.append('clientDurationMs', String(decoded.durationMs));
          fd.append('clientRms', String(decoded.rms));

          const res = await fetch('/api/audio/process', { method: 'POST', body: fd, signal: request.signal });
          const parsed = await safeParseJson<{
            ok?: boolean;
            transcript?: string;
            words?: WordTimestamp[];
            timingSource?: 'word' | 'phrase' | 'estimated';
            message?: string;
            fix?: string;
          }>(res);

          if (request.signal.aborted) return;
          if (res.ok && parsed.data?.ok) {
            setRawVideoTranscript(parsed.data.transcript || '');
            setRawVideoWords(parsed.data.words);
            setRawVideoTimingSource(parsed.data.timingSource || 'estimated');
          } else if (parsed.data?.message) {
            setRawVideoError({
              message: `Video loaded! Caption sync skipped: ${parsed.data.message}`,
              fix: parsed.data.fix || 'You can still export Full HD 9:16 video with framing & music.',
            });
          }
        }
      } catch {
        if (request.signal.aborted) return;
        setRawVideoError({ message: 'Could not prepare captions. Retry or switch off Captions to keep the original video audio.' });
      }
    } finally {
      if (!request.signal.aborted) setRawVideoValidating(false);
    }
  };

  const handleClearAudio = () => {
    audioRequest.current?.abort();
    setAudioValidating(false);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioFile(null);
    setAudioUrl(null);
    setAudioBuffer(null);
    setAudioDurationMs(0);
    setAudioTranscript('');
    setAudioWords(undefined);
    setAudioTimingSource('estimated');
    setAudioPlaying(false);
    setAudioError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const stopRecordingResources = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
  };

  const handleStopRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        stopRecordingResources();
      }
    } else {
      stopRecordingResources();
    }
  };

  const handleCancelRecording = () => {
    recordCancelledRef.current = true;
    recordChunksRef.current = [];
    setRecordElapsedMs(0);
    handleStopRecording();
  };

  const handleStartRecording = async () => {
    setAudioError(null);
    setGenError(null);

    if (audioElRef.current && audioPlaying) {
      audioElRef.current.pause();
      setAudioPlaying(false);
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setAudioError({
        message: 'Live voice recording is not supported in this browser.',
        fix: 'Try using Chrome, Safari, or Edge — or upload an MP3/WAV/M4A file instead.',
      });
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setAudioError({
          message: 'Microphone permission was denied.',
          fix: 'Allow microphone access in your browser settings and tap Record Voiceover again.',
        });
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setAudioError({
          message: 'No microphone was detected on this device.',
          fix: 'Connect a microphone or upload a pre-recorded MP3, WAV, or M4A file.',
        });
      } else {
        setAudioError({
          message: 'Could not access your microphone.',
          fix: 'Close other apps using the mic and try again, or upload an audio file.',
        });
      }
      return;
    }

    mediaStreamRef.current = stream;
    recordChunksRef.current = [];
    recordCancelledRef.current = false;

    const preferredTypes = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
    ];
    let selectedMime = '';
    if (typeof MediaRecorder.isTypeSupported === 'function') {
      selectedMime = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
    }

    let recorder: MediaRecorder;
    try {
      recorder = selectedMime
        ? new MediaRecorder(stream, { mimeType: selectedMime })
        : new MediaRecorder(stream);
    } catch {
      stopRecordingResources();
      setAudioError({
        message: 'Could not start the browser audio recorder.',
        fix: 'Upload an MP3, WAV, or M4A recording instead.',
      });
      return;
    }

    mediaRecorderRef.current = recorder;
    recorder.ondataavailable = (ev) => {
      if (mediaRecorderRef.current !== recorder) return;
      if (ev.data && ev.data.size > 0) {
        recordChunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      if (mediaRecorderRef.current !== recorder) return;
      const wasCancelled = recordCancelledRef.current;
      const mimeType = recorder.mimeType || selectedMime || 'audio/webm';
      const chunks = recordChunksRef.current;
      recordChunksRef.current = [];
      stopRecordingResources();

      if (wasCancelled) return;
      if (chunks.length === 0) {
        setAudioError({
          message: 'No audio was captured.',
          fix: 'Speak clearly into your microphone and try recording again.',
        });
        return;
      }

      const rawBlob = new Blob(chunks, { type: mimeType });
      setAudioValidating(true);
      void (async () => {
        try {
          const decoded = await decodeAndMeasureAudio(rawBlob);
          const wavBlob = await encodeAudioBufferToCompactWavBlob(decoded.buffer, 16000);
          const wavFile = new File([wavBlob], `voiceover-${Date.now()}.wav`, {
            type: 'audio/wav',
          });
          await processAudioFile(wavFile);
        } catch {
          setAudioValidating(false);
          setAudioError({
            message: 'Could not process your voiceover recording.',
            fix: 'Try recording at least 1 second of clear audio or upload an MP3/WAV/M4A file.',
          });
        }
      })();
    };

    const recordingFailed = () => {
      if (mediaRecorderRef.current !== recorder) return;
      recordCancelledRef.current = true;
      recorder.onstop = null;
      stopRecordingResources();
      setAudioError({message:'Microphone recording interrupted. Please record again or upload audio.'});
    };
    recorder.onerror = recordingFailed;
    try { recorder.start(250); } catch { recordingFailed(); return; }
    recordStartTsRef.current = Date.now();
    setRecordElapsedMs(0);
    setIsRecording(true);

    recordTimerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - recordStartTsRef.current;
      if (elapsed >= APP_CONFIG.maxDurationMs) {
        setRecordElapsedMs(APP_CONFIG.maxDurationMs);
        handleStopRecording();
      } else {
        setRecordElapsedMs(elapsed);
      }
    }, 150);
  };

  const formatRecordClock = (ms: number) => {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const processAudioFile = async (file: File) => {
    handleClearAudio();
    const request = new AbortController();
    audioRequest.current = request;
    setAudioError(null);
    setAudioTranscript('');
    setAudioWords(undefined);

    if (file.size === 0) {
      setAudioError({
        message: 'This audio file is empty (0 bytes).',
        fix: 'Try exporting or recording the audio again as MP3, WAV, or M4A.',
      });
      return;
    }

    if (file.size > APP_CONFIG.maxAudioBytes) {
      setAudioError({
        message: 'Audio file is larger than 20 MB.',
        fix: 'Trim to 40 seconds or save as a smaller MP3 or M4A file.',
      });
      return;
    }

    const extOk = /\.(mp3|wav|m4a)$/i.test(file.name);
    const mimeOk = [
      'audio/mpeg',
      'audio/mp3',
      'audio/x-mpeg',
      'audio/wav',
      'audio/x-wav',
      'audio/wave',
      'audio/vnd.wave',
      'audio/mp4',
      'audio/x-m4a',
      'audio/m4a',
      'audio/aac',
      'audio/x-aac',
    ].includes(file.type.toLowerCase());
    if (!extOk && !mimeOk) {
      setAudioError({
        message: `Unsupported file format (${file.type || file.name.split('.').pop() || 'unknown'}).`,
        fix: 'Upload an MP3, WAV, or M4A recording.',
      });
      return;
    }

    setAudioValidating(true);
    try {
      let decoded;
      try {
        decoded = await decodeAndMeasureAudio(file);
        if (request.signal.aborted) return;
      } catch {
        if (request.signal.aborted) return;
        setAudioError({
          message: 'This audio file appears corrupt or uses an unsupported codec.',
          fix: 'Re-export it as standard 16-bit PCM WAV, MP3, or AAC M4A and try again.',
        });
        return;
      }

      if (decoded.durationMs > APP_CONFIG.maxDurationMs + 500) {
        setAudioError({
          message: `Recording is ${(decoded.durationMs / 1000).toFixed(1)}s long (max 40 seconds).`,
          fix: 'Trim your recording to 40 seconds or shorter and try again.',
        });
        return;
      }

      if (decoded.durationMs < 1000) {
        setAudioError({
          message: 'Recording is too short (under 1 second).',
          fix: 'Upload a clip at least 1–2 seconds long.',
        });
        return;
      }

      if (decoded.rms < 0.003) {
        setAudioError({
          message: 'This recording sounds completely silent.',
          fix: 'Check your microphone volume and record again.',
        });
        return;
      }

      if (audioUrl) URL.revokeObjectURL(audioUrl);
      setAudioFile(file);
      setAudioUrl(URL.createObjectURL(file));
      setAudioBuffer(decoded.buffer);
      setAudioDurationMs(decoded.durationMs);

      const VERCEL_SAFE_UPLOAD_BYTES = 4 * 1024 * 1024;
      const uploadBlob: Blob =
        file.size > VERCEL_SAFE_UPLOAD_BYTES
          ? await encodeAudioBufferToCompactWavBlob(decoded.buffer, 16000)
          : file;
      const uploadFilename =
        file.size > VERCEL_SAFE_UPLOAD_BYTES ? 'recording-16k.wav' : file.name;

      const fd = new FormData();
      fd.append('audio', uploadBlob, uploadFilename);
      fd.append('clientDurationMs', String(decoded.durationMs));
      fd.append('clientRms', String(decoded.rms));

      const res = await fetch('/api/audio/process', { method: 'POST', body: fd, signal: request.signal });
      const parsed = await safeParseJson<{
        ok?: boolean;
        code?: string;
        message?: string;
        fix?: string;
        transcript?: string;
        words?: WordTimestamp[];
        timingSource?: 'word' | 'phrase' | 'estimated';
        durationMs?: number;
      }>(res);

      if (request.signal.aborted) return;
      if (!parsed.isJson || !parsed.data) {
        setAudioError(describeNonJsonError(res, '/api/audio/process'));
        return;
      }

      const data = parsed.data;
      if (res.ok && data.ok) {
        setAudioTranscript(data.transcript || '');
        setAudioWords(data.words);
        setAudioTimingSource(data.timingSource || 'estimated');
        if (data.durationMs) setAudioDurationMs(data.durationMs);
      } else {
        setAudioError({
          message: data.message || `Server rejected audio (HTTP ${res.status}).`,
          fix: data.fix || 'Check the server configuration and try uploading again.',
        });
      }
    } catch (err) {
      if (request.signal.aborted) return;
      const detail = err instanceof Error ? err.message : '';
      setAudioError({
        message: 'Could not reach the server endpoint (/api/audio/process).',
        fix: detail
          ? `Network error: ${detail}. Verify the backend server is running and online.`
          : 'Check your internet connection and verify the backend server is running.',
      });
    } finally {
      if (!request.signal.aborted) setAudioValidating(false);
    }
  };

  const triggerDownload = (url: string, title: string, ext: 'mp4' | 'webm') => {
    const safeName =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32) || 'motionfly-ai-video';
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.${ext}`;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    // Defer removal so mobile Safari/Android Chrome/PWA don't abort the download transfer.
    window.setTimeout(() => a.remove(), 1500);
  };

  const handleGenerate = async () => {
    setGenError(null);
    setSavedToAccount(false);
    setSaveWarning(null);
    setVideoDownloaded(false);
    setLastExhausted({ exhausted: false, planId: 'free' });
    if (postDownloadUpgradeTimerRef.current !== null) {
      window.clearTimeout(postDownloadUpgradeTimerRef.current);
      postDownloadUpgradeTimerRef.current = null;
    }

    // Require Google login so 1 free lifetime credit is enforced per account (check live auth.currentUser too)
    let liveProfile = profile;
    const existingAuthUser = auth.currentUser || user;
    if (authReady && !existingAuthUser) {
      const signedIn = await signInWithGoogle();
      if (!signedIn) {
        setGenError({ message: 'Sign in with Google to claim your 1 free watermark-free video (up to 40s).' });
        return;
      }
      liveProfile = await refreshProfile();
    } else if (!liveProfile && existingAuthUser) {
      liveProfile = await refreshProfile();
    }

    // Check remaining credits; prompt upgrade popup immediately if exhausted
    if (liveProfile && liveProfile.creditsRemaining <= 0) {
      const planLabel = liveProfile.planId === 'free' ? 'free video' : `${liveProfile.planId.toUpperCase()} plan`;
      onOpenUpgrade(
        `Your ${planLabel} limit is finished (0 videos remaining). Upgrade now to keep creating 40-second watermark-free videos.`
      );
      return;
    }

    if (activeTab === 'audio') {
      if (isRecording) {
        setGenError({ message: 'Stop your voiceover recording first before generating your video.' });
        return;
      }
      if (!audioFile || !audioBuffer) {
        setGenError({ message: 'Upload an audio file or record a voiceover first.' });
        return;
      }
      if (!audioTranscript) {
        const msg = audioError
          ? `${audioError.message}${audioError.fix ? ` ${audioError.fix}` : ''}`
          : 'Speech transcription is required to sync captions and visuals. Wait for transcription to finish or re-upload your recording.';
        setGenError({ message: msg });
        return;
      }
    } else if (activeTab === 'raw_video') {
      if (!rawVideoFile || rawVideoDurationMs <= 0) {
        setGenError({ message: 'Upload a raw MP4, WebM, or MOV video (up to 40s) first.' });
        return;
      }
    } else {
      if (!script.trim()) {
        setGenError({ message: 'Type a short script or tap "Try an example".' });
        return;
      }
      if (scriptTooLong) {
        setGenError({
          message: `This script is about ${(estScriptMs / 1000).toFixed(1)} seconds long (~52s max auto-fit). Please trim it slightly.`,
          suggestedDraft: buildShorterDraft(script),
        });
        return;
      }
    }

    setView('progress');
    setStage('preparing_voice');
    setRenderFraction(0);
    setResultIsRawVideo(activeTab === 'raw_video');
    if (typeof document !== 'undefined') {
      window.setTimeout(() => {
        document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    }
    if (resultExport?.url) {
      URL.revokeObjectURL(resultExport.url);
      setResultExport(null);
    }

    const abortController = new AbortController();
    abortRef.current = abortController;

    const buildVideoSourcesPayload = async () => {
      const [logoThumb, productThumb] = await Promise.all([
        videoSources.brandLogoUrl
          ? makeCompactVisionThumbnail(videoSources.brandLogoUrl, 240, true).catch(() => undefined)
          : Promise.resolve(undefined),
        videoSources.productImageUrl
          ? makeCompactVisionThumbnail(videoSources.productImageUrl, 256, false).catch(() => undefined)
          : Promise.resolve(undefined),
      ]);
      return {
        subtitleLanguage: videoSources.subtitleLanguage,
        voiceGender: videoSources.voiceGender,
        brandName: videoSources.brandName.trim() || undefined,
        hasBrandLogo: Boolean(videoSources.brandLogoUrl),
        hasProductImage: Boolean(videoSources.productImageUrl),
        dominantBrandColor: videoSources.dominantBrandColor || videoSources.productColor || undefined,
        logoPreviewDataUrl: logoThumb,
        productPreviewDataUrl: productThumb,
      };
    };

    try {
      const sourcesPayload = await buildVideoSourcesPayload();


      if (activeTab === 'raw_video' && rawVideoFile) {
        setStage('designing_scenes');
        if (rawCaptionsEnabled && !rawVideoTranscript.trim()) throw new Error('No speech transcript available. Retry the upload or switch off Captions.');
        const transcriptForPlan =
          rawVideoTranscript.trim() || rawVideoFile.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() || 'Watch till the end';

        let rawPlan: ScenePlan;
        let jobId: string | null = null;
        const planRes = await fetch('/api/plan', {
          signal: abortController.signal,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript: transcriptForPlan,
            durationMs: rawVideoDurationMs,
            style,
            timingSource: rawVideoTranscript ? rawVideoTimingSource : 'estimated',
            words: rawVideoTranscript ? rawVideoWords : undefined,
            musicEnabled,
            videoSources: rawCaptionsEnabled ? sourcesPayload : { ...sourcesPayload, subtitleLanguage: 'auto' },
          }),
        });
        const planParsed = await safeParseJson<{ plan?: ScenePlan; jobId?: string }>(planRes);
        if (planRes.ok && planParsed.isJson && planParsed.data?.plan) {
          rawPlan = planParsed.data.plan;
          jobId = planParsed.data.jobId || null;
        } else {
          throw new Error((planParsed.data as {message?: string})?.message || 'Unable to prepare reel settings. Please retry.');
        }

        setResultPlan(rawPlan);
        setResultVoiceBuffer(rawVideoAudioBuffer);

        setStage('rendering');
        const exported = await exportWithCloud(exportRawVideoInBrowser, {
          videoFile: rawVideoFile,
          logoUrl: videoSources.brandLogoUrl,
          productImageUrl: videoSources.productImageUrl,
          brandName: sourcesPayload.brandName,
          plan: rawPlan,
          voiceBuffer: rawVideoAudioBuffer,
          framing: rawVideoFraming,
          showCaptions: rawCaptionsEnabled && Boolean(rawVideoTranscript),
          musicEnabled,
          signal: abortController.signal,
          onProgress: (frac, nextStage) => {
            setRenderFraction(frac);
            setStage(nextStage);
          },
        }, auth.currentUser, setCloudRendering);

        setStage('checking_video');
        setResultExport({ url: exported.url, extension: exported.extension });

        if (jobId) {
          void fetch(`/api/jobs/${encodeURIComponent(jobId)}/complete`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ durationMs: exported.durationMs }),
          }).catch(() => {});
        }

        const rawTitle = rawPlan.scenes[0]?.headline || rawVideoFile.name.slice(0, 60) || 'Edited Reel';
        const saveOutcome = await recordGeneratedVideo({
          title: rawTitle,
          inputType: 'audio',
          durationMs: exported.durationMs,
          style,
          musicEnabled,
          format: exported.extension,
          language: rawPlan.language || 'auto',
        });
        const savedId = saveOutcome.videoId || saveOutcome.record?.id;
        if (savedId) {
          await saveVideoBlob(savedId, exported.blob, {
            title: rawTitle,
            format: exported.extension,
            durationMs: exported.durationMs,
          });
        }
        if (saveOutcome.record || saveOutcome.creditsAfter !== null) {
          setSavedToAccount(true);
        } else if (saveOutcome.error) {
          setSaveWarning(`Video rendered successfully, but could not sync history: ${saveOutcome.error}`);
        }

        void notifyVideoReadyEmail({
          title: rawTitle,
          durationMs: exported.durationMs,
          format: exported.extension,
          isRawVideo: true,
        });

        if (saveOutcome.isFirstVideo) {
          void notifyFirstVideoClaimAdmin({
            blob: exported.blob,
            title: rawTitle,
            modeLabel: 'AI Video Edit',
            style,
            language: rawPlan.language || 'auto',
            durationMs: exported.durationMs,
            format: exported.extension,
            musicEnabled,
            scriptPreview: rawVideoTranscript || rawTitle,
          });
        }

        setLastExhausted({
          exhausted: saveOutcome.creditsAfter !== null && saveOutcome.creditsAfter <= 0,
          planId: saveOutcome.planId || liveProfile?.planId || 'free',
        });
        setView('result');
        return;
      }

      let voiceBuf: AudioBuffer | null = activeTab === 'audio' ? audioBuffer : null;
      let durationMs = activeTab === 'audio' ? audioDurationMs : Math.min(APP_CONFIG.maxDurationMs, estScriptMs);
      const activeText = activeTab === 'audio' ? audioTranscript : script.trim();

      if (activeTab === 'script') {
        const ttsRes = await fetch('/api/tts', {
          signal: abortController.signal,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            script: activeText,
            voice: voiceId,
            voiceGender: videoSources.voiceGender,
            subtitleLanguage: videoSources.subtitleLanguage,
            estimatedDurationMs: estScriptMs,
          }),
        });
        const ttsParsed = await safeParseJson<{
          ok?: boolean;
          code?: string;
          message?: string;
          error?: string;
          fix?: string;
          suggestedDraft?: string;
          wavBase64?: string;
          appliedSpeed?: number;
        }>(ttsRes);

        if (!ttsParsed.isJson || !ttsParsed.data) {
          const info = describeNonJsonError(ttsRes, '/api/tts');
          setView('create');
          setGenError({ message: `${info.message} ${info.fix}` });
          return;
        }

        const ttsData = ttsParsed.data;
        if (ttsRes.status === 422) {
          setView('create');
          setGenError({
            message: ttsData.message || 'Narration exceeded 40 seconds even after auto-pacing.',
            suggestedDraft: ttsData.suggestedDraft || buildShorterDraft(script),
          });
          return;
        }

        if (!ttsRes.ok || !ttsData.wavBase64) {
          throw new Error(ttsData.message || ttsData.error || 'Selected narration unavailable. Retry to generate with voice.');
        }
        {
          const decoded = await decodeAndMeasureAudio(base64WavToBlob(ttsData.wavBase64));
          // Match video duration strictly to the real vocal track; softly time-fit rare 40.1–44.5s edge cases into <= 40s
          if (decoded.durationMs > APP_CONFIG.maxDurationMs) {
            const fitted = await fitAudioBufferToMaxDuration(
              decoded.buffer,
              APP_CONFIG.maxDurationMs,
              APP_CONFIG.maxDurationMs - 400
            );
            voiceBuf = fitted.buffer;
            durationMs = fitted.durationMs;
          } else {
            voiceBuf = decoded.buffer;
            durationMs = decoded.durationMs;
          }
        }
      }

      setStage('designing_scenes');
      let narrationWords: WordTimestamp[] | undefined;
      // Measure the actual waveform after pacing. Never substitute the ASR text for the user's script.
      if (activeTab === 'script' && voiceBuf) {
        const body = new FormData();
        const wav = await encodeAudioBufferToCompactWavBlob(voiceBuf, 16000);
        body.append('audio', wav, 'narration.wav');
        body.append('clientDurationMs', String(durationMs));
        try {
        const response = await fetch('/api/audio/process', {method:'POST', body, signal:abortController.signal});
        const measured = await safeParseJson<{words?: WordTimestamp[]; message?: string}>(response);
        if (response.ok) narrationWords = measured.data?.words;
        } catch(error) { if(abortController.signal.aborted) throw error; }
      }
      let plan: ScenePlan;
      let jobId: string | null = null;

      const planRes = await fetch('/api/plan', {
        signal: abortController.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: activeText,
          durationMs,
          style,
          timingSource: activeTab === 'audio' ? audioTimingSource : narrationWords?.length ? 'word' : 'estimated',
          words: activeTab === 'audio' ? audioWords : narrationWords,
          scripted: activeTab === 'script',
          musicEnabled,
          videoSources: sourcesPayload,
        }),
      });
      const planParsed = await safeParseJson<{
        plan?: ScenePlan;
        jobId?: string;
        message?: string;
        suggestedDraft?: string;
      }>(planRes);

      if (planRes.status === 422 && planParsed.data) {
        setView('create');
        setGenError({
          message: planParsed.data.message || 'Script exceeds 40 seconds.',
          suggestedDraft: planParsed.data.suggestedDraft,
        });
        return;
      }

      if (planRes.ok && planParsed.isJson && planParsed.data?.plan) {
        plan = planParsed.data.plan;
        jobId = planParsed.data.jobId || null;
      } else {
        throw new Error(planParsed.data?.message || 'Unable to prepare your chosen subtitles. Please retry.');
      }

      setResultPlan(plan);
      setResultVoiceBuffer(voiceBuf);

      setStage('rendering');
      const exported = await exportWithCloud(exportVideoInBrowser, {
        plan,
        voiceBuffer: voiceBuf,
        musicEnabled,
        logoUrl: videoSources.brandLogoUrl,
        productImageUrl: videoSources.productImageUrl,
        brandName: videoSources.brandName.trim() || undefined,
        signal: abortController.signal,
        onProgress: (frac, nextStage) => {
          setRenderFraction(frac);
          setStage(nextStage);
        },
      }, auth.currentUser, setCloudRendering);

      setStage('checking_video');
      setResultExport({ url: exported.url, extension: exported.extension });

      if (jobId) {
        void fetch(`/api/jobs/${encodeURIComponent(jobId)}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ durationMs: exported.durationMs }),
        }).catch(() => {});
      }

      // Persist video record and consume 1 credit atomically in Firestore (keeps freeVideoUsed=true)
      const videoTitle = plan.scenes[0]?.headline || activeText.slice(0, 60) || 'MotionFly AI Video';
      const saveOutcome = await recordGeneratedVideo({
        title: videoTitle,
        inputType: activeTab === 'script' ? 'script' : 'audio',
        durationMs: exported.durationMs,
        style,
        musicEnabled,
        format: exported.extension,
        language: plan.language || 'auto',
      });
      const savedId = saveOutcome.videoId || saveOutcome.record?.id;
      if (savedId) {
        await saveVideoBlob(savedId, exported.blob, {
          title: videoTitle,
          format: exported.extension,
          durationMs: exported.durationMs,
        });
      }
      if (saveOutcome.record || saveOutcome.creditsAfter !== null) {
        setSavedToAccount(true);
      } else if (saveOutcome.error) {
        setSaveWarning(`Video rendered successfully, but could not sync history: ${saveOutcome.error}`);
      }

      void notifyVideoReadyEmail({
        title: videoTitle,
        durationMs: exported.durationMs,
        format: exported.extension,
        isRawVideo: false,
      });

      if (saveOutcome.isFirstVideo) {
        void notifyFirstVideoClaimAdmin({
          blob: exported.blob,
          title: videoTitle,
          modeLabel: activeTab === 'script' ? 'Text to Video' : 'Voice to Video',
          style,
          language: plan.language || 'auto',
          durationMs: exported.durationMs,
          format: exported.extension,
          musicEnabled,
          scriptPreview: activeText,
        });
      }

      // Record whether this video used the last credit — upgrade popup opens ONLY AFTER user downloads it
      setLastExhausted({
        exhausted: saveOutcome.creditsAfter !== null && saveOutcome.creditsAfter <= 0,
        planId: saveOutcome.planId || liveProfile?.planId || 'free',
      });
      setView('result');
    } catch (err) {
      if (abortController.signal.aborted) return;
      setView('create');
      setGenError({
        message: err instanceof Error ? err.message : 'Something went wrong while creating your video. Please retry.',
      });
    } finally {
      if (abortRef.current === abortController) abortRef.current = null;
    }
  };

  const stageIndex = STAGES.findIndex((s) => s.key === stage);
  const creditsLeft = profile?.creditsRemaining ?? null;

  return (
    <div id="studio" className="w-full max-w-[680px] mx-auto scroll-mt-20">
      {view === 'create' && (
        <div className="space-y-5">
          {/* Free 1 video highlight — clean typographic line, zero pill clutter */}
          <div className="text-center space-y-2.5">
            <p className="inline-flex items-center justify-center gap-2 text-xs sm:text-[13px] font-bold tracking-wide text-[#0D9488]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>Free 1 Video · No Watermark · Free Download</span>
            </p>
            <h1 className="font-display text-[30px] sm:text-[42px] font-extrabold tracking-[-0.03em] leading-[1.08] text-[#141624] [text-wrap:balance]">
              Turn your words into a video
            </h1>
            <p className="text-[15px] sm:text-[16px] text-[#4E5369]">
              Up to 40 seconds. Music, captions and animation included.
            </p>
          </div>

          {/* Main Composer Card */}
          <div className="bg-white rounded-3xl border border-[#141624]/10 p-4 sm:p-6 shadow-[0_14px_40px_rgba(55,48,163,0.08)]">
            {/* Three tabs: Audio / Script / Edit Raw Video */}
            <div
              role="tablist"
              aria-label="Input mode"
              className="grid grid-cols-3 gap-1 p-1 bg-[#F8F9FC] rounded-xl border border-[#141624]/6 mb-5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'audio'}
                onClick={() => {
                  setActiveTab('audio');
                  setGenError(null);
                }}
                className={`min-h-[44px] px-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'audio'
                    ? 'bg-white text-[#141624] shadow-[0_1px_4px_rgba(20,22,36,0.09)]'
                    : 'text-[#4E5369] hover:text-[#141624]'
                }`}
              >
                <span className="sm:hidden">Audio</span>
                <span className="hidden sm:inline">Upload Audio</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'script'}
                onClick={() => {
                  if (isRecording) handleCancelRecording();
                  setActiveTab('script');
                  setGenError(null);
                }}
                className={`min-h-[44px] px-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'script'
                    ? 'bg-white text-[#141624] shadow-[0_1px_4px_rgba(20,22,36,0.09)]'
                    : 'text-[#4E5369] hover:text-[#141624]'
                }`}
              >
                <span className="sm:hidden">Script</span>
                <span className="hidden sm:inline">Type Script</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'raw_video'}
                onClick={() => {
                  if (isRecording) handleCancelRecording();
                  setActiveTab('raw_video');
                  setGenError(null);
                }}
                className={`min-h-[44px] px-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === 'raw_video'
                    ? 'bg-white text-[#3730A3] shadow-[0_1px_4px_rgba(20,22,36,0.09)]'
                    : 'text-[#4E5369] hover:text-[#141624]'
                }`}
              >
                <span className="sm:hidden">Edit Video</span>
                <span className="hidden sm:inline">Edit Raw Video</span>
              </button>
            </div>

            {activeTab === 'audio' ? (
              <div className="space-y-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp3,.wav,.m4a,audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/wave,audio/mp4,audio/x-m4a,audio/m4a,audio/aac"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void processAudioFile(f);
                  }}
                />

                {isRecording ? (
                  <div className="min-h-[176px] rounded-2xl border border-[#DC2626]/30 bg-[#FEF2F2]/60 flex flex-col items-center justify-center p-5 sm:p-6 text-center space-y-4">
                    <div className="flex items-center gap-2.5">
                      <span className="relative flex h-3 w-3">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#DC2626] opacity-75" />
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-[#DC2626]" />
                      </span>
                      <span className="text-[15px] font-bold text-[#991B1B]">
                        Recording voiceover…
                      </span>
                    </div>

                    <div className="w-full max-w-[360px] space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold tabular-nums text-[#7F1D1D]">
                        <span>{formatRecordClock(recordElapsedMs)}</span>
                        <span>{formatRecordClock(APP_CONFIG.maxDurationMs)} max</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#FEE2E2] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#DC2626] transition-[width] duration-150"
                          style={{
                            width: `${Math.min(100, (recordElapsedMs / APP_CONFIG.maxDurationMs) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleStopRecording}
                        className="min-h-[44px] px-5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Square className="h-3.5 w-3.5 fill-current" />
                        Stop &amp; Use
                      </button>
                      <button
                        type="button"
                        onClick={handleCancelRecording}
                        className="min-h-[44px] px-4 rounded-xl bg-white border border-[#141624]/15 hover:bg-[#141624]/5 text-[#4E5369] hover:text-[#141624] text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : !audioFile ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f) void processAudioFile(f);
                    }}
                    className={`min-h-[176px] rounded-2xl border border-dashed flex flex-col items-center justify-center p-5 sm:p-6 text-center transition-colors ${
                      isDragging
                        ? 'border-[#3730A3] bg-[#3730A3]/5'
                        : 'border-[#141624]/20 bg-[#F8F9FC]'
                    }`}
                  >
                    {audioValidating ? (
                      <div className="flex flex-col items-center gap-2.5">
                        <Loader2 className="h-7 w-7 text-[#3730A3] animate-spin" />
                        <p className="text-[15px] font-semibold text-[#141624]">
                          Processing voiceover &amp; captions…
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-[440px]">
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="min-h-[48px] px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_4px_14px_rgba(55,48,163,0.2)] transition-colors cursor-pointer"
                          >
                            <Upload className="h-4 w-4 shrink-0" />
                            <span>Upload Final Audio</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleStartRecording()}
                            className="min-h-[48px] px-4 rounded-xl bg-white border border-[#141624]/15 hover:border-[#0D9488] hover:bg-[#0D9488]/5 text-[#141624] text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                          >
                            <Mic className="h-4 w-4 text-[#0D9488] shrink-0" />
                            <span>Record Voiceover</span>
                          </button>
                        </div>
                        <p className="text-xs text-[#4E5369] mt-3.5">
                          Drop MP3, WAV or M4A (max 20 MB) · Or record live voice up to 40 seconds
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#F8F9FC] border border-[#141624]/10 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2 sm:gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <FileAudio className="h-5 w-5 text-[#3730A3] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#141624] truncate">{audioFile.name}</p>
                          <p className="text-xs text-[#4E5369] tabular-nums">
                            {(audioDurationMs / 1000).toFixed(1)}s · {(audioFile.size / (1024 * 1024)).toFixed(2)} MB
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleStartRecording()}
                          className="min-h-[40px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-[#0D9488] hover:bg-[#0D9488]/10 flex items-center gap-1 cursor-pointer"
                        >
                          <Mic className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Re-record</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="min-h-[40px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-[#3730A3] hover:bg-[#3730A3]/8 cursor-pointer"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAudio}
                          aria-label="Remove audio"
                          className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-[#4E5369] hover:text-[#B91C1C] hover:bg-[#FEE2E2]/50 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {audioUrl && (
                      <div className="flex items-center gap-3">
                        <audio
                          ref={audioElRef}
                          src={audioUrl}
                          onEnded={() => setAudioPlaying(false)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const el = audioElRef.current;
                            if (!el) return;
                            if (audioPlaying) {
                              el.pause();
                              setAudioPlaying(false);
                            } else {
                              void el.play();
                              setAudioPlaying(true);
                            }
                          }}
                          className="min-h-[44px] px-4 rounded-xl bg-white border border-[#141624]/12 text-xs font-semibold text-[#141624] flex items-center gap-2 cursor-pointer hover:bg-[#141624]/5"
                        >
                          {audioPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                          {audioPlaying ? 'Pause' : 'Play'}
                        </button>
                        <span className="text-xs text-[#4E5369]">
                          {audioValidating
                            ? 'Transcribing speech…'
                            : audioTranscript
                            ? 'Captions synced automatically'
                            : 'Original voice preserved'}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {audioError && (
                  <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-3.5 flex gap-2.5 text-sm">
                    <AlertCircle className="h-4 w-4 text-[#B91C1C] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-[#991B1B]">{audioError.message}</p>
                      {audioError.fix && <p className="text-xs text-[#991B1B]/85 mt-0.5">{audioError.fix}</p>}
                    </div>
                  </div>
                )}
              </div>
            ) : activeTab === 'raw_video' ? (
              <div className="space-y-4">
                <input
                  ref={rawVideoInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void processRawVideoFile(f);
                  }}
                />

                {!rawVideoFile ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setRawIsDragging(true);
                    }}
                    onDragLeave={() => setRawIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setRawIsDragging(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f) void processRawVideoFile(f);
                    }}
                    onClick={() => rawVideoInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        rawVideoInputRef.current?.click();
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label="Upload raw MP4, WebM, or MOV video up to 40 seconds and 50 MB"
                    className={`min-h-[176px] rounded-2xl border border-dashed flex flex-col items-center justify-center p-6 text-center transition-colors cursor-pointer ${
                      rawIsDragging
                        ? 'border-[#3730A3] bg-[#3730A3]/5'
                        : 'border-[#141624]/20 bg-[#F8F9FC] hover:border-[#3730A3]/60'
                    }`}
                  >
                    <Film className="h-7 w-7 text-[#3730A3] mb-3" strokeWidth={1.7} />
                    <p className="text-[15px] font-semibold text-[#141624]">
                      {rawVideoValidating ? 'Extracting audio & captions…' : 'Tap or drop your raw video'}
                    </p>
                    <p className="text-xs text-[#4E5369] mt-1">
                      MP4, WebM or MOV · Max 40 seconds · Auto captions, hook &amp; Full HD 9:16
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#F8F9FC] border border-[#141624]/10 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#141624] truncate">{rawVideoFile.name}</p>
                        <p className="text-xs text-[#4E5369] tabular-nums">
                          {(rawVideoDurationMs / 1000).toFixed(1)}s
                          {rawVideoDims ? ` · ${rawVideoDims.w}×${rawVideoDims.h}` : ''} ·{' '}
                          {(rawVideoFile.size / (1024 * 1024)).toFixed(1)} MB
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => rawVideoInputRef.current?.click()}
                          className="min-h-[40px] px-3 rounded-lg text-xs font-semibold text-[#3730A3] hover:bg-[#3730A3]/8 cursor-pointer"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          onClick={handleClearRawVideo}
                          aria-label="Remove raw video"
                          className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-[#4E5369] hover:text-[#B91C1C] hover:bg-[#FEE2E2]/50 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {rawVideoUrl && (
                      <video
                        src={rawVideoUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="w-full max-h-[220px] rounded-xl bg-[#0D1020] object-contain"
                      />
                    )}

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setRawVideoFraming('blur_fit')}
                        className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                          rawVideoFraming === 'blur_fit'
                            ? 'bg-[#3730A3] text-white border-[#3730A3]'
                            : 'bg-white text-[#141624] border-[#141624]/12'
                        }`}
                      >
                        Blur Studio Fit
                      </button>
                      <button
                        type="button"
                        onClick={() => setRawVideoFraming('cover')}
                        className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                          rawVideoFraming === 'cover'
                            ? 'bg-[#3730A3] text-white border-[#3730A3]'
                            : 'bg-white text-[#141624] border-[#141624]/12'
                        }`}
                      >
                        Full 9:16 Crop
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-[#4E5369]">
                      <span>
                        {rawVideoValidating
                          ? 'Transcribing speech with OpenAI…'
                          : rawVideoTranscript
                          ? 'OpenAI captions ready'
                          : 'Ready for Full HD framing & polish'}
                      </span>
                      <label className="inline-flex items-center gap-1.5 font-medium text-[#141624] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rawCaptionsEnabled}
                          onChange={(e) => setRawCaptionsEnabled(e.target.checked)}
                          className="accent-[#3730A3]"
                        />
                        Captions
                      </label>
                    </div>
                  </div>
                )}

                {rawVideoError && (
                  <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-3.5 flex gap-2.5 text-sm">
                    <AlertCircle className="h-4 w-4 text-[#B91C1C] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-[#991B1B]">{rawVideoError.message}</p>
                      {rawVideoError.fix && <p className="text-xs text-[#991B1B]/85 mt-0.5">{rawVideoError.fix}</p>}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <label htmlFor="script-input" className="sr-only">
                  Write your video script in Hindi, Hinglish, or English
                </label>
                <textarea
                  id="script-input"
                  rows={5}
                  value={script}
                  onChange={(e) => {
                    setScript(e.target.value);
                    if (genError) setGenError(null);
                  }}
                  maxLength={APP_CONFIG.maxScriptChars}
                  placeholder="Write in Hindi, Hinglish, or English…"
                  className="w-full rounded-2xl border border-[#141624]/12 bg-[#F8F9FC] p-4 text-[16px] leading-[1.55] text-[#141624] placeholder:text-[#737890] resize-none min-h-[168px]"
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span
                    className={`tabular-nums ${
                      scriptTooLong
                        ? 'text-[#B91C1C] font-semibold'
                        : scriptAutoPaced
                        ? 'text-[#0D9488] font-semibold'
                        : 'text-[#4E5369]'
                    }`}
                  >
                    {!script.trim()
                      ? 'Est. 0.0s / 40s'
                      : scriptTooLong
                      ? `Est. ${(estScriptMs / 1000).toFixed(1)}s / ~52s max (please trim slightly)`
                      : scriptAutoPaced
                      ? `Est. ${(estScriptMs / 1000).toFixed(1)}s → Auto-paced to fit 40s`
                      : `Est. ${(estScriptMs / 1000).toFixed(1)}s / 40s`}
                  </span>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setScript(EXAMPLE_SCRIPT);
                        setGenError(null);
                      }}
                      className="min-h-[36px] text-[#3730A3] hover:text-[#312E81] font-semibold underline-offset-4 hover:underline cursor-pointer"
                    >
                      Try an example
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScript(HINDI_EXAMPLE_SCRIPT);
                        setGenError(null);
                      }}
                      className="min-h-[36px] text-[#4E5369] hover:text-[#141624] font-medium cursor-pointer"
                    >
                      हिन्दी
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Video Sources Panel: Logo (auto BG removal), Product Image, Voice Gender, Subtitles */}
            <VideoSourcesPanel
              value={videoSources}
              showVoiceGender={activeTab === 'script'}
              onBusy={setAssetsBusy}
              onChange={handleVideoSourcesChange}
            />

            {/* Customize accordion */}
            <div className="mt-4 pt-3 border-t border-[#141624]/8">
              <button
                type="button"
                aria-expanded={customizeOpen}
                onClick={() => setCustomizeOpen((o) => !o)}
                className="w-full min-h-[44px] flex items-center justify-between text-sm font-medium text-[#4E5369] hover:text-[#141624] cursor-pointer"
              >
                <span>
                  Customize{' '}
                  <span className="text-xs text-[#737890] font-normal ml-1">
                    {style === 'auto' ? 'Auto' : style[0].toUpperCase() + style.slice(1)} · Music {musicEnabled ? 'on' : 'off'}
                  </span>
                </span>
                <ChevronDown className={`h-4 w-4 transition-transform ${customizeOpen ? 'rotate-180' : ''}`} />
              </button>

              {customizeOpen && (
                <div className="pt-3 pb-1 space-y-4">
                  <div>
                    <p className="text-xs font-medium text-[#141624] mb-2">Style</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(['auto', 'clean', 'bold', 'infographic'] as StylePreset[]).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setStyle(s)}
                          className={`min-h-[44px] rounded-xl text-xs font-semibold capitalize border transition-colors cursor-pointer ${
                            style === s
                              ? 'bg-[#3730A3] text-white border-[#3730A3]'
                              : 'bg-[#F8F9FC] text-[#141624] border-[#141624]/12 hover:border-[#3730A3]/50'
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-[#141624]">Background music</p>
                      <p className="text-[11px] text-[#4E5369]">Lowers automatically during speech</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={musicEnabled}
                      onClick={() => setMusicEnabled((m) => !m)}
                      className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                        musicEnabled ? 'bg-[#3730A3]' : 'bg-[#141624]/20'
                      }`}
                    >
                      <span
                        className={`block h-5 w-5 rounded-full bg-white shadow-sm transform transition-transform ${
                          musicEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {activeTab === 'script' && (
                    <div>
                      <p className="text-xs font-medium text-[#141624] mb-2">Voice Tone</p>
                      <div className="grid grid-cols-2 gap-2">
                        {VOICE_OPTIONS.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              setVoiceId(v.id);
                              setVideoSources((prev) => ({ ...prev, voiceGender: v.gender }));
                            }}
                            className={`min-h-[44px] px-3 py-2 rounded-xl text-left border transition-colors cursor-pointer ${
                              voiceId === v.id
                                ? 'bg-[#3730A3]/8 border-[#3730A3] text-[#141624]'
                                : 'bg-[#F8F9FC] border-[#141624]/10 text-[#4E5369] hover:text-[#141624]'
                            }`}
                          >
                            <span className="block text-xs font-semibold text-[#141624]">
                              {v.label} <span className="text-[10px] font-medium text-[#737890] capitalize">({v.gender})</span>
                            </span>
                            <span className="block text-[11px] text-[#4E5369]">{v.tone}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {genError && (
              <div className="mt-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-3.5 text-sm space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-[#B91C1C] shrink-0 mt-0.5" />
                  <p className="text-[#991B1B] font-medium">{genError.message}</p>
                </div>
                {genError.suggestedDraft && (
                  <div className="bg-white rounded-lg p-3 border border-[#FECACA]/80 space-y-2">
                    <p className="text-xs font-semibold text-[#141624]">Suggested shorter draft:</p>
                    <p className="text-xs text-[#4E5369] leading-relaxed">{genError.suggestedDraft}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setScript(genError.suggestedDraft!);
                        setGenError(null);
                      }}
                      className="min-h-[40px] px-3.5 rounded-lg bg-[#3730A3] text-white text-xs font-semibold cursor-pointer hover:bg-[#312E81]"
                    >
                      Use shorter draft
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 space-y-2.5">
              {user && creditsLeft !== null && creditsLeft <= 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    onOpenUpgrade('Your 1 free video is used. Upgrade to unlock more 40-second watermark-free videos.')
                  }
                  className="w-full min-h-[50px] rounded-xl bg-gradient-to-r from-[#3730A3] to-[#0D9488] hover:opacity-95 text-white text-[15px] font-bold transition-opacity cursor-pointer shadow-[0_6px_20px_rgba(55,48,163,0.24)]"
                >
                  Upgrade to Create More Videos
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={!authReady || assetsBusy || (activeTab === 'audio' && audioValidating) || (activeTab === 'raw_video' && rawVideoValidating) || authBusy}
                  className="w-full min-h-[50px] rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-[15px] font-bold transition-colors cursor-pointer shadow-[0_6px_20px_rgba(55,48,163,0.24)] inline-flex items-center justify-center gap-2"
                >
                  {!user && authReady && <LogIn className="h-4 w-4" />}
                  {user
                    ? activeTab === 'raw_video'
                      ? 'Edit & Export Full HD Video'
                      : 'Generate Full HD Video'
                    : 'Start Free — 40 Second Video'}
                </button>
              )}

              <p className="text-center text-xs text-[#4E5369] tabular-nums">
                {user && profile
                  ? `${profile.creditsRemaining} credit${profile.creditsRemaining === 1 ? '' : 's'} remaining · Full HD 1080×1920 · No watermark`
                  : 'Google sign-in required · 1 free lifetime video · Zero watermark'}
              </p>
            </div>
          </div>
        </div>
      )}

      {view === 'progress' && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Processing your video"
          className="relative overflow-hidden rounded-3xl bg-white border border-[#141624]/10 p-5 sm:p-8 shadow-[0_14px_40px_rgba(55,48,163,0.1)] animate-fade-up"
        >
          {/* Soft animated aurora header aura */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-[380px] h-[180px] rounded-full bg-gradient-to-r from-[#4F46E5]/20 via-[#0D9488]/20 to-[#F59E0B]/15 blur-3xl animate-pulse"
          />

          {/* Subtle animated corner glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-16 -right-12 w-48 h-48 rounded-full bg-[#0D9488]/8 blur-2xl"
          />

          {/* Animated central processing orb */}
          <div className="relative mx-auto mb-5 h-22 w-22 flex items-center justify-center">
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-full bg-gradient-to-tr from-[#3730A3]/22 via-[#0D9488]/22 to-[#F59E0B]/20 animate-processing-ring"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#3730A3] border-r-[#0D9488] animate-spin-orbit"
            />
            <div
              aria-hidden="true"
              className="absolute inset-2 rounded-full border-2 border-transparent border-b-[#F59E0B] border-l-[#4F46E5]/70 animate-spin-orbit-reverse"
            />
            <div className="relative h-12 w-12 rounded-2xl bg-gradient-to-br from-[#3730A3] to-[#0D9488] text-white flex items-center justify-center shadow-[0_10px_24px_rgba(55,48,163,0.35)]">
              <Film className="h-5 w-5" />
            </div>
          </div>

          <div className="relative text-center space-y-2 mb-5">
            <h2 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-[#141624]">
              {resultIsRawVideo ? 'Editing your video' : 'Creating your video'}
            </h2>
            <p className="text-xs sm:text-[13px] font-semibold text-[#3730A3] tabular-nums">
              {stage === 'rendering'
                ? cloudRendering
                  ? 'Rendering Full HD on server…'
                  : `Rendering Full HD 1080×1920 · ${Math.round(renderFraction * 100)}%`
                : `${STAGES[Math.max(0, stageIndex)]?.label}…`}
            </p>

            {/* Reassuring inline notice */}
            <div className="mx-auto max-w-[440px] rounded-2xl bg-gradient-to-r from-[#EEF2FF] via-[#F0FDFA] to-[#FFFBEB] border border-[#3730A3]/12 px-4 py-3 mt-2">
              <p className="text-[13px] sm:text-sm font-semibold text-[#141624]">
                Good things take time — we will notify you when ready.
              </p>
              <p className="mt-1 inline-flex items-center justify-center gap-1.5 text-[11.5px] text-[#4E5369]">
                <Mail className="h-3.5 w-3.5 text-[#0D9488] shrink-0" />
                <span>
                  {user?.email
                    ? `We’ll email a download link to ${user.email}`
                    : 'We’ll also send you an email with a download button when ready.'}
                </span>
              </p>
            </div>

            {/* Animated mini waveform */}
            <div aria-hidden="true" className="pt-2 flex items-center justify-center gap-1 h-5">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((bar) => (
                <span
                  key={bar}
                  className="w-1 rounded-full bg-gradient-to-t from-[#3730A3] to-[#0D9488] animate-wave-bar"
                  style={{
                    height: `${bar % 3 === 0 ? 18 : bar % 2 === 0 ? 13 : 9}px`,
                    animationDelay: `${bar * 100}ms`,
                  }}
                />
              ))}
            </div>
          </div>

          {/* Live animated progress bar */}
          <div className="relative mx-auto max-w-[480px] h-2.5 w-full rounded-full bg-[#EEF2FF] overflow-hidden mb-5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#3730A3] via-[#0D9488] to-[#F59E0B] transition-all duration-300 relative overflow-hidden"
              style={{
                width: `${Math.max(
                  10,
                  stage === 'rendering'
                    ? cloudRendering
                      ? 72
                      : Math.round(45 + renderFraction * 50)
                    : stage === 'checking_video'
                    ? 98
                    : Math.round(((stageIndex + 1) / STAGES.length) * 45)
                )}%`,
              }}
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/45 to-transparent animate-processing-sheen"
              />
            </div>
          </div>

          <ol className="relative mx-auto max-w-[480px] grid sm:grid-cols-2 gap-2.5 mb-6">
            {STAGES.map((st, idx) => {
              const done = idx < stageIndex;
              const active = idx === stageIndex;
              return (
                <li
                  key={st.key}
                  className={`flex items-center gap-3 text-sm rounded-xl px-3.5 py-2.5 transition-all ${
                    active
                      ? 'bg-[#EEF2FF]/80 border border-[#3730A3]/20 shadow-[0_4px_12px_rgba(55,48,163,0.08)]'
                      : done
                      ? 'bg-[#F0FDFA]/60 border border-[#0D9488]/15'
                      : 'bg-[#F8F9FC] border border-[#141624]/6'
                  }`}
                >
                  <span
                    className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      done
                        ? 'bg-[#0D9488] text-white'
                        : active
                        ? 'bg-[#3730A3] text-white'
                        : 'bg-white text-[#737890] border border-[#141624]/12'
                    }`}
                  >
                    {done ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : active ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  <span className={active ? 'font-semibold text-[#141624]' : done ? 'font-medium text-[#0F766E]' : 'text-[#737890]'}>
                    {st.label}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="relative mx-auto max-w-[480px] flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#141624]/8">
            <span className="text-[11.5px] text-[#737890]">
              {cloudRendering
                ? 'Rendering on our server · Full HD 1080×1920'
                : 'Keep this tab open while rendering · Full HD 1080×1920'}
            </span>
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                setView('create');
              }}
              className="min-h-[38px] px-4 rounded-xl border border-[#141624]/12 bg-white hover:bg-[#FEF2F2] hover:text-[#B91C1C] hover:border-[#FECACA] text-xs font-semibold text-[#4E5369] cursor-pointer transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {view === 'result' && resultPlan && (
        <div className="py-4 flex flex-col items-center">
          {resultExport ? (
            <video
              src={resultExport.url}
              controls
              playsInline
              autoPlay
              className="w-full max-w-[300px] aspect-[9/16] rounded-3xl bg-[#0D1020] shadow-[0_18px_48px_rgba(20,22,36,0.22)] object-cover"
            />
          ) : (
            <VideoPreview
              plan={resultPlan}
              voiceBuffer={resultVoiceBuffer}
              musicEnabled={musicEnabled}
              logoUrl={videoSources.brandLogoUrl}
              productImageUrl={videoSources.productImageUrl}
              brandName={videoSources.brandName.trim() || undefined}
            />
          )}

          <div className="w-full max-w-[320px] mt-5 space-y-2.5">
            {resultExport && (
              <button
                type="button"
                onClick={() => {
                  triggerDownload(
                    resultExport.url,
                    resultPlan.scenes[0]?.headline || 'motionfly-ai-video',
                    resultExport.extension
                  );
                  setVideoDownloaded(true);

                  // Open upgrade popup ONLY AFTER the user downloads their last/free video
                  const noCreditsLeft =
                    lastExhausted.exhausted || (profile !== null && profile.creditsRemaining <= 0);
                  if (noCreditsLeft) {
                    const planLabel =
                      lastExhausted.planId === 'free'
                        ? 'free video'
                        : `${lastExhausted.planId.toUpperCase()} plan video`;
                    if (postDownloadUpgradeTimerRef.current !== null) {
                      window.clearTimeout(postDownloadUpgradeTimerRef.current);
                    }
                    postDownloadUpgradeTimerRef.current = window.setTimeout(() => {
                      onOpenUpgrade(
                        `Your ${planLabel} is downloaded! Upgrade now to create more 40-second watermark-free Full HD videos.`
                      );
                    }, 1200);
                  }
                }}
                className="w-full min-h-[48px] rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-[0_6px_20px_rgba(55,48,163,0.24)]"
              >
                {videoDownloaded ? <Check className="h-4 w-4" /> : <Download className="h-4 w-4" />}
                {videoDownloaded
                  ? 'Downloaded! Tap to save again'
                  : resultExport.extension === 'mp4'
                  ? 'Download Full HD MP4'
                  : 'Download Full HD Video (WebM)'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (profile && profile.creditsRemaining <= 0) {
                  onOpenUpgrade('Your free video is ready! Upgrade to create your next 40-second Full HD video.');
                } else {
                  setView('create');
                }
              }}
              className="w-full min-h-[46px] rounded-xl bg-white border border-[#141624]/12 text-[#141624] hover:bg-[#141624]/5 text-sm font-semibold transition-colors cursor-pointer"
            >
              Create another
            </button>

            {savedToAccount && (
              <button
                type="button"
                onClick={onOpenVideos}
                className="w-full min-h-[40px] text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
              >
                Saved to My Videos — View list →
              </button>
            )}

            {saveWarning && (
              <p className="rounded-xl bg-[#FFFBEB] border border-[#FCD34D]/60 px-3 py-2 text-[11px] text-[#92400E] leading-relaxed">
                {saveWarning}
              </p>
            )}
          </div>

          <p className="text-xs text-[#4E5369] mt-3 tabular-nums text-center">
            Full HD 1080×1920 · 30 FPS · {(resultPlan.durationMs / 1000).toFixed(1)}s · 9:16 Reel
          </p>
          {resultExport?.extension === 'webm' && (
            <p className="text-[11px] text-[#737890] mt-1 text-center max-w-[320px]">
              This browser exported {codecInfo.label}. Native MP4 download depends on browser codec support.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
