import {loadDirection,recordStyle} from '../lib/directorApi.ts';
import { exportWithCloud } from '../engine/cloudExport.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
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
  PenLine,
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
import { makeCompactVisionThumbnail } from '../lib/imageTools.ts';
import {
  SPOKEN_HINGLISH_EXAMPLE,
  detectVoiceoverPrompt,
} from '../lib/voiceoverPromptGuard.ts';
import { VideoPreview } from './VideoPreview.tsx';
import { VideoSourcesPanel } from './VideoSourcesPanel.tsx';
import { useFirebase } from '../lib/firebaseContext.tsx';
import { auth } from '../lib/firebase.ts';
import { saveVideoBlob } from '../lib/videoStorage.ts';

type ViewMode = 'create' | 'progress' | 'result';
export type InputTab = 'audio' | 'script';
type StageKey = 'preparing_voice' | 'designing_scenes' | 'rendering' | 'checking_video';

const STAGES: Array<{ key: StageKey; label: string }> = [
  { key: 'preparing_voice', label: 'Preparing voice' },
  { key: 'designing_scenes', label: 'Designing scenes' },
  { key: 'rendering', label: 'Rendering' },
  { key: 'checking_video', label: 'Checking video' },
];

const SLIDE_ORDER: InputTab[] = ['audio', 'script'];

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
  const { user, profile, authReady, authBusy, visitorPricing, signInWithGoogle, refreshProfile, recordGeneratedVideo } = useFirebase();

  const [view, setView] = useState<ViewMode>('create');
  // Screen 1 ('audio' — Upload Final Voiceover) is the primary default option
  const [activeTab, setActiveTab] = useState<InputTab>('audio');

  // Touch-friendly 2-screen horizontal swipe gesture state
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeAxisRef = useRef<'none' | 'x' | 'y'>('none');
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);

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
    setVideoSources((prev) => ({ ...prev, ...patch }));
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

  // Generation & result state
  const [stage, setStage] = useState<StageKey>('preparing_voice');
  const [cloudRendering, setCloudRendering] = useState(false);
  const [renderFraction, setRenderFraction] = useState(0);
  const [genError, setGenError] = useState<{
    message: string;
    detail?: string;
    exampleVoiceover?: string;
    suggestedDraft?: string;
  } | null>(null);
  const metricRef=useRef<{id:string,video:string,saved:Promise<void>}|null>(null);
  const [resultPlan, setResultPlan] = useState<ScenePlan | null>(null);
  const [resultVoiceBuffer, setResultVoiceBuffer] = useState<AudioBuffer | null>(null);
  const [resultExport, setResultExport] = useState<{ url: string; extension: 'mp4' | 'webm' } | null>(null);
  const [savedToAccount, setSavedToAccount] = useState(false);
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [videoDownloaded, setVideoDownloaded] = useState(false);
  const [lastExhausted, setLastExhausted] = useState<{ exhausted: boolean; planId: string }>({
    exhausted: false,
    planId: 'free',
  });
  const postDownloadUpgradeTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioRequest = useRef<AbortController | null>(null);

  const SOFT_MAX_SCRIPT_EST_MS = 52_000;
  const codecInfo = useMemo(() => detectExportCodec(), []);
  const estScriptMs = useMemo(() => estimateSpeakingDurationMs(script), [script]);
  const scriptTooLong = estScriptMs > SOFT_MAX_SCRIPT_EST_MS;
  const scriptAutoPaced = !scriptTooLong && estScriptMs > 39_500;
  const livePromptCheck = useMemo(() => detectVoiceoverPrompt(script), [script]);
  const activeSlideIndex = activeTab === 'audio' ? 0 : 1;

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
      setActiveTab(tabOverride.tab === 'script' ? 'script' : 'audio');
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

  useEffect(() => {
    return () => {
      audioRequest.current?.abort();
      abortRef.current?.abort();
    };
  }, []);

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

  const switchTab = (next: InputTab) => {
    if (next === activeTab) return;
    if (next === 'script' && isRecording) handleCancelRecording();
    setActiveTab(next);
    setGenError(null);
  };

  // Horizontal touch swipe handlers (ignores gestures starting inside interactive form inputs)
  const onSliderTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('textarea, input, audio')) return;
    const t = e.touches[0];
    if (!t) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
    swipeAxisRef.current = 'none';
    setIsSwiping(true);
  };

  const onSliderTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - swipeStartRef.current.x;
    const dy = t.clientY - swipeStartRef.current.y;

    if (swipeAxisRef.current === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      swipeAxisRef.current = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (swipeAxisRef.current !== 'x') return;

    // Apply subtle edge resistance when swiping beyond the first/last screen
    const atStart = activeSlideIndex === 0 && dx > 0;
    const atEnd = activeSlideIndex === 1 && dx < 0;
    const damped = atStart || atEnd ? dx * 0.24 : Math.max(-140, Math.min(140, dx));
    setDragOffsetPx(damped);
  };

  const onSliderTouchEnd = () => {
    const dx = dragOffsetPx;
    swipeStartRef.current = null;
    swipeAxisRef.current = 'none';
    setIsSwiping(false);
    setDragOffsetPx(0);

    if (dx <= -52 && activeSlideIndex === 0) {
      switchTab('script');
    } else if (dx >= 52 && activeSlideIndex === 1) {
      switchTab('audio');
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
      setAudioError({ message: 'Microphone recording interrupted. Please record again or upload audio.' });
    };
    recorder.onerror = recordingFailed;
    try {
      recorder.start(250);
    } catch {
      recordingFailed();
      return;
    }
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
    window.setTimeout(() => a.remove(), 1500);
  };

  const handleGenerate = async () => {
    setGenError(null);
    setSavedToAccount(false);
    setSaveWarning(null);
    setVideoDownloaded(false);
    setLastExhausted({ exhausted: false, planId: 'pack45' });
    if (postDownloadUpgradeTimerRef.current !== null) {
      window.clearTimeout(postDownloadUpgradeTimerRef.current);
      postDownloadUpgradeTimerRef.current = null;
    }

    // Validate Screen 2 prompt detection BEFORE sign-in / credit / API calls
    if (activeTab === 'script') {
      if (!script.trim()) {
        setGenError({ message: 'Type your final spoken voiceover lines or tap "Try Hinglish Example".' });
        return;
      }
      const promptCheck = detectVoiceoverPrompt(script);
      if (promptCheck.isPrompt) {
        setGenError({
          message: 'Write final spoken voiceover lines, not an AI prompt',
          detail: promptCheck.reason,
          exampleVoiceover: promptCheck.suggestionExample,
        });
        return;
      }
      if (scriptTooLong) {
        setGenError({
          message: `This voiceover script is about ${(estScriptMs / 1000).toFixed(1)} seconds long (~52s max auto-fit). Please trim it slightly.`,
          suggestedDraft: buildShorterDraft(script),
        });
        return;
      }
    }

    // Pay-First Signup: require ₹399 Creator Pack purchase before account creation & video generation
    let liveProfile = profile;
    const existingAuthUser = auth.currentUser || user;
    if (authReady && !existingAuthUser) {
      onOpenUpgrade(
        'Purchase the ₹399 Creator Pack (45 Videos, ₹9/Video) to sign up & generate videos.'
      );
      return;
    } else if (!liveProfile && existingAuthUser) {
      liveProfile = await refreshProfile();
    }

    if (liveProfile && liveProfile.creditsRemaining <= 0) {
      onOpenUpgrade(
        'Get 45 Full HD videos for ₹399 (just ₹9/Video, credits never expire) to start creating.'
      );
      return;
    }

    if (activeTab === 'audio') {
      if (isRecording) {
        setGenError({ message: 'Stop your voiceover recording first before generating your video.' });
        return;
      }
      if (!audioFile || !audioBuffer) {
        setGenError({ message: 'Upload your final voiceover (MP3/WAV/M4A) or record live audio first.' });
        return;
      }
      if (!audioTranscript) {
        const msg = audioError
          ? `${audioError.message}${audioError.fix ? ` ${audioError.fix}` : ''}`
          : 'Speech transcription is required to sync captions and visuals. Wait for transcription to finish or re-upload your recording.';
        setGenError({ message: msg });
        return;
      }
    }

    setView('progress');
    setStage('preparing_voice');
    setRenderFraction(0);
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

        const decoded = await decodeAndMeasureAudio(base64WavToBlob(ttsData.wavBase64));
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

      setStage('designing_scenes');
      let narrationWords: WordTimestamp[] | undefined;
      if (activeTab === 'script' && voiceBuf) {
        const body = new FormData();
        const wav = await encodeAudioBufferToCompactWavBlob(voiceBuf, 16000);
        body.append('audio', wav, 'narration.wav');
        body.append('clientDurationMs', String(durationMs));
        try {
          const response = await fetch('/api/audio/process', {
            method: 'POST',
            body,
            signal: abortController.signal,
          });
          const measured = await safeParseJson<{ words?: WordTimestamp[]; message?: string }>(response);
          if (response.ok) narrationWords = measured.data?.words;
        } catch (error) {
          if (abortController.signal.aborted) throw error;
        }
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

      const direction=await loadDirection(plan.creative?.topic??'general',activeText||plan.motionWords?.map(v=>v.word).join(' ')||plan.captions.map(c=>c.text).join(' '));
      const hasAiBeats = plan.scenes.some((s) => Boolean(s.beats?.length));
      if (direction) {
        if (hasAiBeats) {
          // Preserve OpenAI scenes, characters, Iconify/Openverse graphics, and animated illustrations.
          // Only borrow accent/music preferences from legacy direction rules.
          plan = {
            ...plan,
            direction: direction.direction ?? plan.direction,
            musicMood: direction.musicMood ?? plan.musicMood,
          };
        } else {
          plan = { ...plan, ...direction };
        }
      }
      setResultPlan(plan);
      setResultVoiceBuffer(voiceBuf);

      setStage('rendering');
      const exported = await exportWithCloud(
        exportVideoInBrowser,
        {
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
        },
        auth.currentUser,
        setCloudRendering
      );

      setStage('checking_video');
      metricRef.current=null;
      if(plan.styleId){const video=crypto.randomUUID();metricRef.current={id:plan.styleId,video,saved:recordStyle(plan.styleId,video,'use')}}
      setResultExport({ url: exported.url, extension: exported.extension });

      if (jobId) {
        void fetch(`/api/jobs/${encodeURIComponent(jobId)}/complete`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ durationMs: exported.durationMs }),
        }).catch(() => {});
      }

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
          modeLabel: activeTab === 'script' ? 'Write Final Voiceover' : 'Upload Final Voiceover',
          style,
          language: plan.language || 'auto',
          durationMs: exported.durationMs,
          format: exported.extension,
          musicEnabled,
          scriptPreview: activeText,
        });
      }

      setLastExhausted({
        exhausted: saveOutcome.creditsAfter !== null && saveOutcome.creditsAfter <= 0,
        planId: saveOutcome.planId || liveProfile?.planId || 'pack45',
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
    <div id="studio" className="w-full max-w-[720px] mx-auto scroll-mt-20">
      {view === 'create' && (
        <div className="space-y-5 sm:space-y-6">
          {/* Hero Title — crisp high-contrast typography over deep navy */}
          <div className="text-center space-y-2.5 px-1">
            <p className="inline-flex items-center justify-center gap-2 text-xs sm:text-[13px] font-bold tracking-wide text-[#7DD3FC]">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
              <span>{visitorPricing.perVideoFormatted} · {visitorPricing.formatted} for 45 Videos · Never Expires</span>
            </p>
            <h1 className="font-display text-[30px] sm:text-[44px] font-extrabold tracking-[-0.03em] leading-[1.08] text-white [text-wrap:balance]">
              Turn your voiceover into a{' '}
              <span className="bg-gradient-to-r from-[#60A5FA] via-[#818CF8] to-[#C084FC] bg-clip-text text-transparent">
                Full HD video
              </span>
            </h1>
            <p className="text-[14px] sm:text-[16px] text-[#CBD5E1] max-w-xl mx-auto">
              Upload ready voiceover audio or write your final spoken lines. Auto captions, music &amp; motion graphics up to 40s.
            </p>
          </div>

          {/* Glossy Glowing Border + Deep Navy Glassmorphism Composer Card */}
          <div className="p-[1.5px] rounded-[28px] bg-gradient-to-br from-[#38BDF8]/70 via-[#6366F1]/55 to-[#A855F7]/65 shadow-[0_24px_64px_rgba(37,99,235,0.28),0_0_42px_rgba(124,58,237,0.18)]">
            <div className="relative overflow-hidden rounded-[26.5px] bg-gradient-to-b from-[#0E173A]/95 via-[#0A112C]/96 to-[#070D22]/98 backdrop-blur-2xl p-4 sm:p-6 text-white">
              {/* Top glossy glass sheen */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-white/[0.11] via-white/[0.03] to-transparent"
              />

              <div className="relative z-10">
                {/* Clickable Top 2-Tab Switcher with Sliding Electric-Blue → Violet Highlight */}
                <div
                  role="tablist"
                  aria-label="Voiceover input mode"
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      switchTab('script');
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      switchTab('audio');
                    }
                  }}
                  className="relative grid grid-cols-2 p-1 rounded-2xl bg-white/[0.06] border border-white/12 mb-4"
                >
                  {/* Animated sliding glossy active tab indicator */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-xl bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_8px_22px_rgba(37,99,235,0.45)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
                    style={{
                      transform: `translateX(${activeSlideIndex * 100}%)`,
                    }}
                  />

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'audio'}
                    aria-controls="panel-upload-voiceover"
                    onClick={() => switchTab('audio')}
                    className={`relative z-10 min-h-[46px] px-2.5 sm:px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'audio' ? 'text-white' : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Mic className="h-4 w-4 shrink-0" />
                    <span className="sm:hidden">Upload Audio</span>
                    <span className="hidden sm:inline">Upload Final Voiceover</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'script'}
                    aria-controls="panel-write-voiceover"
                    onClick={() => switchTab('script')}
                    className={`relative z-10 min-h-[46px] px-2.5 sm:px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === 'script' ? 'text-white' : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <PenLine className="h-4 w-4 shrink-0" />
                    <span className="sm:hidden">Write Lines</span>
                    <span className="hidden sm:inline">Write Final Voiceover</span>
                  </button>
                </div>

                {/* Smooth Touch-Friendly 2-Screen Horizontal Swipe Slider */}
                <div
                  className="overflow-hidden touch-pan-y select-text"
                  onTouchStart={onSliderTouchStart}
                  onTouchMove={onSliderTouchMove}
                  onTouchEnd={onSliderTouchEnd}
                  onTouchCancel={onSliderTouchEnd}
                >
                  <div
                    className={`flex w-[200%] items-start ${
                      isSwiping ? '' : 'transition-transform duration-350 ease-[cubic-bezier(0.16,1,0.3,1)]'
                    }`}
                    style={{
                      transform: `translateX(calc(${-activeSlideIndex * 50}% + ${dragOffsetPx}px))`,
                    }}
                  >
                    {/* SCREEN 1: Upload Final Voiceover (Primary) */}
                    <section
                      id="panel-upload-voiceover"
                      role="tabpanel"
                      aria-hidden={activeTab !== 'audio'}
                      className="w-1/2 shrink-0 px-0.5 space-y-3.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 className="font-display text-base sm:text-lg font-extrabold text-white leading-snug">
                            Upload Final Voiceover
                          </h2>
                          <p className="text-xs sm:text-[13px] text-[#94A3B8] mt-0.5">
                            Primary option · Upload your ready MP3, WAV or M4A audio (up to 40s).
                          </p>
                        </div>
                      </div>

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
                        <div className="min-h-[190px] rounded-2xl border border-[#F87171]/45 bg-[#450A0A]/45 backdrop-blur-md flex flex-col items-center justify-center p-5 sm:p-6 text-center space-y-4">
                          <div className="flex items-center gap-2.5">
                            <span className="relative flex h-3 w-3">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F87171] opacity-75" />
                              <span className="relative inline-flex rounded-full h-3 w-3 bg-[#EF4444]" />
                            </span>
                            <span className="text-[15px] font-bold text-[#FECACA]">
                              Recording voiceover…
                            </span>
                          </div>

                          <div className="w-full max-w-[360px] space-y-1.5">
                            <div className="flex items-center justify-between text-xs font-semibold tabular-nums text-[#FCA5A5]">
                              <span>{formatRecordClock(recordElapsedMs)}</span>
                              <span>{formatRecordClock(APP_CONFIG.maxDurationMs)} max</span>
                            </div>
                            <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#EF4444] to-[#F97316] transition-[width] duration-150"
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
                              className="min-h-[44px] px-4 rounded-xl bg-white/10 border border-white/20 hover:bg-white/15 text-white text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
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
                          className={`min-h-[190px] rounded-2xl border border-dashed backdrop-blur-md flex flex-col items-center justify-center p-5 sm:p-6 text-center transition-all ${
                            isDragging
                              ? 'border-[#38BDF8] bg-[#2563EB]/20 shadow-[0_0_28px_rgba(56,189,248,0.28)]'
                              : 'border-[#60A5FA]/35 bg-white/[0.04] hover:border-[#60A5FA]/60'
                          }`}
                        >
                          {audioValidating ? (
                            <div className="flex flex-col items-center gap-2.5">
                              <Loader2 className="h-7 w-7 text-[#60A5FA] animate-spin" />
                              <p className="text-[15px] font-semibold text-white">
                                Processing voiceover &amp; captions…
                              </p>
                            </div>
                          ) : (
                            <>
                              <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-[#38BDF8]/25 via-[#2563EB]/30 to-[#7C3AED]/30 border border-[#60A5FA]/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] flex items-center justify-center mb-3.5">
                                <Upload className="h-5 w-5 text-[#93C5FD]" />
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full max-w-[440px]">
                                <button
                                  type="button"
                                  onClick={() => fileInputRef.current?.click()}
                                  className="min-h-[48px] px-4 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#6366F1] hover:from-[#1D4ED8] hover:to-[#4F46E5] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_10px_24px_rgba(37,99,235,0.38)] transition-all cursor-pointer"
                                >
                                  <Upload className="h-4 w-4 shrink-0" />
                                  <span>Upload MP3 / WAV</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleStartRecording()}
                                  className="min-h-[48px] px-4 rounded-xl bg-white/[0.07] border border-white/20 hover:border-[#A78BFA]/70 hover:bg-white/[0.12] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
                                >
                                  <Mic className="h-4 w-4 text-[#C4B5FD] shrink-0" />
                                  <span>Record Live Mic</span>
                                </button>
                              </div>
                              <p className="text-xs text-[#94A3B8] mt-3.5">
                                Drop MP3, WAV or M4A (max 20 MB) · Or record live voice up to 40s
                              </p>
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="rounded-2xl bg-white/[0.06] border border-[#60A5FA]/35 p-4 space-y-3">
                          <div className="flex items-center justify-between gap-2 sm:gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="h-10 w-10 rounded-xl bg-[#2563EB]/25 border border-[#60A5FA]/35 flex items-center justify-center shrink-0">
                                <FileAudio className="h-5 w-5 text-[#93C5FD]" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-white truncate">{audioFile.name}</p>
                                <p className="text-xs text-[#94A3B8] tabular-nums">
                                  {(audioDurationMs / 1000).toFixed(1)}s · {(audioFile.size / (1024 * 1024)).toFixed(2)} MB
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleStartRecording()}
                                className="min-h-[40px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-[#C4B5FD] hover:bg-white/10 flex items-center gap-1 cursor-pointer"
                              >
                                <Mic className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Re-record</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="min-h-[40px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold text-[#93C5FD] hover:bg-white/10 cursor-pointer"
                              >
                                Replace
                              </button>
                              <button
                                type="button"
                                onClick={handleClearAudio}
                                aria-label="Remove audio"
                                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-[#FCA5A5] hover:bg-[#7F1D1D]/40 cursor-pointer"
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
                                className="min-h-[44px] px-4 rounded-xl bg-white/12 border border-white/20 text-xs font-semibold text-white flex items-center gap-2 cursor-pointer hover:bg-white/20"
                              >
                                {audioPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                                {audioPlaying ? 'Pause' : 'Play'}
                              </button>
                              <span className="text-xs text-[#CBD5E1]">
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
                        <div className="rounded-xl bg-[#450A0A]/65 border border-[#F87171]/45 p-3.5 flex gap-2.5 text-sm">
                          <AlertCircle className="h-4 w-4 text-[#FCA5A5] shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold text-[#FEE2E2]">{audioError.message}</p>
                            {audioError.fix && <p className="text-xs text-[#FECACA]/90 mt-0.5">{audioError.fix}</p>}
                          </div>
                        </div>
                      )}
                    </section>

                    {/* SCREEN 2: Write Final Voiceover (Strictly Spoken Vocal Lines) */}
                    <section
                      id="panel-write-voiceover"
                      role="tabpanel"
                      aria-hidden={activeTab !== 'script'}
                      className="w-1/2 shrink-0 px-0.5 space-y-3"
                    >
                      <div>
                        <h2 className="font-display text-base sm:text-lg font-extrabold text-white leading-snug">
                          Write Final Voiceover
                        </h2>
                        <p className="text-xs sm:text-[13px] text-[#94A3B8] mt-0.5">
                          Enter exact spoken vocal lines — NOT AI prompts, commands, or topic ideas.
                        </p>
                      </div>

                      <label htmlFor="script-input" className="sr-only">
                        Write final spoken voiceover lines in Hindi, Hinglish, or English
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
                        placeholder="Dosto, agar aap roz reels edit karne me 2 ghante lagate hain, to ye trick aapka kaam 2 minute me kar degi..."
                        className={`w-full rounded-2xl border p-4 text-[16px] leading-[1.55] text-white placeholder:text-[#64748B] resize-none min-h-[168px] bg-white/[0.05] backdrop-blur-md transition-colors ${
                          livePromptCheck.isPrompt && script.trim().length > 0
                            ? 'border-[#F59E0B]/70 focus:border-[#FBBF24]'
                            : 'border-white/15 focus:border-[#60A5FA]/80 focus:bg-white/[0.07]'
                        }`}
                      />

                      {/* Live non-blocking prompt detection notice */}
                      {livePromptCheck.isPrompt && script.trim().length > 0 && !genError && (
                        <div className="rounded-xl bg-[#451A03]/55 border border-[#FBBF24]/45 px-3 py-2.5 flex items-start gap-2 text-xs text-[#FEF3C7]">
                          <AlertTriangle className="h-4 w-4 text-[#FBBF24] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <p className="font-bold">Write final spoken voiceover lines, not an AI prompt</p>
                            <p className="text-[#FDE68A]/90 mt-0.5">
                              Example: &ldquo;Dosto, agar aap roz reels edit karne me 2 ghante lagate hain...&rdquo;
                            </p>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span
                          className={`tabular-nums ${
                            scriptTooLong
                              ? 'text-[#FCA5A5] font-semibold'
                              : scriptAutoPaced
                              ? 'text-[#7DD3FC] font-semibold'
                              : 'text-[#94A3B8]'
                          }`}
                        >
                          {!script.trim()
                            ? 'Est. 0.0s / 40s'
                            : scriptTooLong
                            ? `Est. ${(estScriptMs / 1000).toFixed(1)}s / ~52s max (trim slightly)`
                            : scriptAutoPaced
                            ? `Est. ${(estScriptMs / 1000).toFixed(1)}s → Auto-paced to fit 40s`
                            : `Est. ${(estScriptMs / 1000).toFixed(1)}s / 40s`}
                        </span>

                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setScript(SPOKEN_HINGLISH_EXAMPLE);
                              setGenError(null);
                            }}
                            className="min-h-[36px] text-[#93C5FD] hover:text-white font-semibold underline-offset-4 hover:underline cursor-pointer"
                          >
                            Try Hinglish example
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setScript(HINDI_EXAMPLE_SCRIPT);
                              setGenError(null);
                            }}
                            className="min-h-[36px] text-[#C4B5FD] hover:text-white font-medium cursor-pointer"
                          >
                            हिन्दी
                          </button>
                        </div>
                      </div>
                    </section>
                  </div>
                </div>

                {/* Clickable Swipe Indicator Dots */}
                <div className="mt-4 flex items-center justify-center gap-2.5" aria-label="Swipe between modes">
                  <div className="flex items-center gap-1.5">
                    {SLIDE_ORDER.map((tab, idx) => {
                      const active = activeSlideIndex === idx;
                      return (
                        <button
                          key={tab}
                          type="button"
                          onClick={() => switchTab(tab)}
                          aria-label={tab === 'audio' ? 'Go to Upload Final Voiceover' : 'Go to Write Final Voiceover'}
                          aria-current={active ? 'step' : undefined}
                          className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                            active
                              ? 'w-7 bg-gradient-to-r from-[#38BDF8] to-[#A78BFA] shadow-[0_0_12px_rgba(96,165,250,0.65)]'
                              : 'w-2 bg-white/25 hover:bg-white/45'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span className="text-[11px] text-[#94A3B8] font-medium">
                    {activeSlideIndex + 1} / 2 · Swipe to switch
                  </span>
                </div>

                {/* Video Sources Panel: Logo, Product Image, Brand Name, Voice Gender, Subtitles */}
                <VideoSourcesPanel
                  value={videoSources}
                  showVoiceGender={activeTab === 'script'}
                  variant="dark"
                  onBusy={setAssetsBusy}
                  onChange={handleVideoSourcesChange}
                />

                {/* Customize accordion */}
                <div className="mt-4 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    aria-expanded={customizeOpen}
                    onClick={() => setCustomizeOpen((o) => !o)}
                    className="w-full min-h-[44px] flex items-center justify-between text-sm font-medium text-[#CBD5E1] hover:text-white cursor-pointer"
                  >
                    <span>
                      Customize{' '}
                      <span className="text-xs text-[#94A3B8] font-normal ml-1">
                        {style === 'auto' ? 'Auto' : style[0].toUpperCase() + style.slice(1)} · Music {musicEnabled ? 'on' : 'off'}
                      </span>
                    </span>
                    <ChevronDown className={`h-4 w-4 transition-transform ${customizeOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {customizeOpen && (
                    <div className="pt-3 pb-1 space-y-4">
                      <div>
                        <p className="text-xs font-medium text-white mb-2">Style</p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {(['auto', 'clean', 'bold', 'infographic'] as StylePreset[]).map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setStyle(s)}
                              className={`min-h-[44px] rounded-xl text-xs font-semibold capitalize border transition-all cursor-pointer ${
                                style === s
                                  ? 'bg-gradient-to-r from-[#2563EB] to-[#6366F1] text-white border-[#60A5FA]/50 shadow-[0_6px_16px_rgba(37,99,235,0.35)]'
                                  : 'bg-white/[0.04] text-[#CBD5E1] border-white/12 hover:border-[#60A5FA]/50 hover:text-white'
                              }`}
                            >
                              {s}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <p className="text-xs font-medium text-white">Background music</p>
                          <p className="text-[11px] text-[#94A3B8]">Lowers automatically during speech</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={musicEnabled}
                          onClick={() => setMusicEnabled((m) => !m)}
                          className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                            musicEnabled ? 'bg-gradient-to-r from-[#2563EB] to-[#7C3AED]' : 'bg-white/20'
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
                          <p className="text-xs font-medium text-white mb-2">Voice Tone</p>
                          <div className="grid grid-cols-2 gap-2">
                            {VOICE_OPTIONS.map((v) => (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => {
                                  setVoiceId(v.id);
                                  setVideoSources((prev) => ({ ...prev, voiceGender: v.gender }));
                                }}
                                className={`min-h-[44px] px-3 py-2 rounded-xl text-left border transition-all cursor-pointer ${
                                  voiceId === v.id
                                    ? 'bg-[#2563EB]/25 border-[#60A5FA]/60 text-white'
                                    : 'bg-white/[0.04] border-white/10 text-[#94A3B8] hover:text-white'
                                }`}
                              >
                                <span className="block text-xs font-semibold text-white">
                                  {v.label} <span className="text-[10px] font-medium text-[#94A3B8] capitalize">({v.gender})</span>
                                </span>
                                <span className="block text-[11px] text-[#94A3B8]">{v.tone}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Inline Validation / Prompt Detection Warning Card */}
                {genError && (
                  <div
                    role="alert"
                    className={`mt-4 rounded-2xl p-4 text-sm space-y-2.5 border ${
                      genError.exampleVoiceover
                        ? 'bg-[#451A03]/70 border-[#FBBF24]/55 text-[#FEF3C7]'
                        : 'bg-[#450A0A]/70 border-[#F87171]/50 text-[#FEE2E2]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {genError.exampleVoiceover ? (
                        <AlertTriangle className="h-4 w-4 text-[#FBBF24] shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="h-4 w-4 text-[#FCA5A5] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="font-bold leading-snug">{genError.message}</p>
                        {genError.detail && (
                          <p className="text-xs opacity-90 mt-0.5">{genError.detail}</p>
                        )}
                      </div>
                    </div>

                    {genError.exampleVoiceover && (
                      <div className="bg-black/25 rounded-xl p-3 border border-[#FBBF24]/30 space-y-2">
                        <p className="text-xs font-semibold text-[#FDE68A]">Spoken voiceover example:</p>
                        <p className="text-xs text-white/90 leading-relaxed">
                          &ldquo;{genError.exampleVoiceover}&rdquo;
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setScript(genError.exampleVoiceover!);
                            setGenError(null);
                          }}
                          className="min-h-[38px] px-3.5 rounded-lg bg-[#F59E0B] hover:bg-[#D97706] text-[#0B1024] text-xs font-bold cursor-pointer transition-colors"
                        >
                          Use spoken example
                        </button>
                      </div>
                    )}

                    {genError.suggestedDraft && (
                      <div className="bg-black/25 rounded-xl p-3 border border-white/15 space-y-2">
                        <p className="text-xs font-semibold text-white">Suggested shorter draft:</p>
                        <p className="text-xs text-[#CBD5E1] leading-relaxed">{genError.suggestedDraft}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setScript(genError.suggestedDraft!);
                            setGenError(null);
                          }}
                          className="min-h-[40px] px-3.5 rounded-lg bg-gradient-to-r from-[#2563EB] to-[#6366F1] text-white text-xs font-semibold cursor-pointer"
                        >
                          Use shorter draft
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Primary Glossy Action CTA */}
                <div className="mt-5 space-y-2.5">
                  {user && creditsLeft !== null && creditsLeft <= 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenUpgrade(
                          `Get 45 Full HD videos for ${visitorPricing.formatted} (just ${visitorPricing.perVideoFormatted}, credits never expire).`
                        )
                      }
                      className="w-full min-h-[52px] rounded-2xl bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] hover:opacity-95 text-white text-[15px] font-bold transition-all cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_12px_30px_rgba(79,70,229,0.45)]"
                    >
                      Start Now {visitorPricing.perVideoFormatted} — 45 Videos ({visitorPricing.formatted})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleGenerate()}
                      disabled={!authReady || assetsBusy || (activeTab === 'audio' && audioValidating) || authBusy}
                      className="relative overflow-hidden w-full min-h-[52px] rounded-2xl bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] hover:brightness-110 disabled:opacity-55 text-white text-[15px] font-extrabold transition-all cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.4),0_12px_32px_rgba(59,130,246,0.42)] inline-flex items-center justify-center gap-2"
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/22 to-transparent"
                      />
                      <span className="relative z-10 inline-flex items-center gap-2">
                        {!user && authReady && <LogIn className="h-4 w-4" />}
                        {user
                          ? 'Generate Full HD Video'
                          : `Start Now ${visitorPricing.perVideoFormatted}`}
                      </span>
                    </button>
                  )}

                  <p className="text-center text-xs text-[#94A3B8] tabular-nums">
                    {user && profile
                      ? `${profile.creditsRemaining} video${profile.creditsRemaining === 1 ? '' : 's'} remaining · Credits never expire · No watermark`
                      : `${visitorPricing.formatted} for 45 Full HD videos · No expiry · Zero watermark`}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {view === 'progress' && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Processing your video"
          className="p-[1.5px] rounded-[28px] bg-gradient-to-br from-[#38BDF8]/70 via-[#6366F1]/55 to-[#A855F7]/65 shadow-[0_24px_64px_rgba(37,99,235,0.28)] animate-fade-up"
        >
          <div className="relative overflow-hidden rounded-[26.5px] bg-gradient-to-b from-[#0E173A]/95 via-[#0A112C]/96 to-[#070D22]/98 backdrop-blur-2xl p-5 sm:p-8 text-white">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 w-[380px] h-[180px] rounded-full bg-gradient-to-r from-[#2563EB]/30 via-[#6366F1]/25 to-[#A855F7]/25 blur-3xl animate-pulse"
            />

            <div className="relative mx-auto mb-5 h-22 w-22 flex items-center justify-center">
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-gradient-to-tr from-[#38BDF8]/25 via-[#6366F1]/25 to-[#A855F7]/25 animate-processing-ring"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-full border-2 border-transparent border-t-[#38BDF8] border-r-[#A78BFA] animate-spin-orbit"
              />
              <div
                aria-hidden="true"
                className="absolute inset-2 rounded-full border-2 border-transparent border-b-[#60A5FA] border-l-[#C084FC]/70 animate-spin-orbit-reverse"
              />
              <div className="relative h-12 w-12 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#7C3AED] text-white flex items-center justify-center shadow-[0_10px_24px_rgba(59,130,246,0.4)]">
                <Film className="h-5 w-5" />
              </div>
            </div>

            <div className="relative text-center space-y-2 mb-5">
              <h2 className="font-display text-2xl sm:text-[26px] font-extrabold tracking-tight text-white">
                Creating your video
              </h2>
              <p className="text-xs sm:text-[13px] font-semibold text-[#93C5FD] tabular-nums">
                {stage === 'rendering'
                  ? cloudRendering
                    ? 'Rendering Full HD on server…'
                    : `Rendering Full HD 1080×1920 · ${Math.round(renderFraction * 100)}%`
                  : `${STAGES[Math.max(0, stageIndex)]?.label}…`}
              </p>

              <div className="mx-auto max-w-[440px] rounded-2xl bg-white/[0.05] border border-white/12 px-4 py-3 mt-2">
                <p className="text-[13px] sm:text-sm font-semibold text-white">
                  Good things take time — we will notify you when ready.
                </p>
                <p className="mt-1 inline-flex items-center justify-center gap-1.5 text-[11.5px] text-[#CBD5E1]">
                  <Mail className="h-3.5 w-3.5 text-[#60A5FA] shrink-0" />
                  <span>
                    {user?.email
                      ? `We’ll email a download link to ${user.email}`
                      : 'We’ll also send you an email with a download button when ready.'}
                  </span>
                </p>
              </div>

              <div aria-hidden="true" className="pt-2 flex items-center justify-center gap-1 h-5">
                {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((bar) => (
                  <span
                    key={bar}
                    className="w-1 rounded-full bg-gradient-to-t from-[#38BDF8] to-[#A78BFA] animate-wave-bar"
                    style={{
                      height: `${bar % 3 === 0 ? 18 : bar % 2 === 0 ? 13 : 9}px`,
                      animationDelay: `${bar * 100}ms`,
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="relative mx-auto max-w-[480px] h-2.5 w-full rounded-full bg-white/12 overflow-hidden mb-5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] via-[#6366F1] to-[#A855F7] transition-all duration-300 relative overflow-hidden"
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
                    className={`flex items-center gap-3 text-sm rounded-xl px-3.5 py-2.5 transition-all border ${
                      active
                        ? 'bg-[#2563EB]/20 border-[#60A5FA]/45'
                        : done
                        ? 'bg-[#4F46E5]/18 border-[#A78BFA]/30'
                        : 'bg-white/[0.03] border-white/10'
                    }`}
                  >
                    <span
                      className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        done
                          ? 'bg-[#7C3AED] text-white'
                          : active
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-white/10 text-[#94A3B8]'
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
                    <span className={active ? 'font-semibold text-white' : done ? 'font-medium text-[#C4B5FD]' : 'text-[#94A3B8]'}>
                      {st.label}
                    </span>
                  </li>
                );
              })}
            </ol>

            <div className="relative mx-auto max-w-[480px] flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
              <span className="text-[11.5px] text-[#94A3B8]">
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
                className="min-h-[38px] px-4 rounded-xl border border-white/20 bg-white/8 hover:bg-[#7F1D1D]/50 hover:text-[#FECACA] hover:border-[#F87171]/40 text-xs font-semibold text-[#CBD5E1] cursor-pointer transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {view === 'result' && resultPlan && (
        <div className="py-4 flex flex-col items-center">
          {resultExport ? (
            <div className="p-[1.5px] rounded-[28px] bg-gradient-to-br from-[#38BDF8]/70 via-[#6366F1]/60 to-[#A855F7]/65 shadow-[0_24px_64px_rgba(37,99,235,0.32)]">
              <video
                src={resultExport.url}
                controls
                playsInline
                autoPlay
                className="w-full max-w-[300px] aspect-[9/16] rounded-[26.5px] bg-[#060B1E] object-cover"
              />
            </div>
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
                  const event=metricRef.current;
                  if(event){metricRef.current=null;void event.saved.then(()=>recordStyle(event.id,event.video,'download'))}
                  setVideoDownloaded(true);

                  const noCreditsLeft =
                    lastExhausted.exhausted || (profile !== null && profile.creditsRemaining <= 0);
                  if (noCreditsLeft) {
                    if (postDownloadUpgradeTimerRef.current !== null) {
                      window.clearTimeout(postDownloadUpgradeTimerRef.current);
                    }
                    postDownloadUpgradeTimerRef.current = window.setTimeout(() => {
                      onOpenUpgrade(
                        'Your video is downloaded! Get 45 more Full HD videos for ₹399 (just ₹9/Video, no expiry).'
                      );
                    }, 1200);
                  }
                }}
                className="w-full min-h-[50px] rounded-2xl bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] hover:brightness-110 text-white text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_10px_28px_rgba(59,130,246,0.4)]"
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
                  onOpenUpgrade('Get 45 Full HD videos for ₹399 (just ₹9/Video, no expiry) to create your next video.');
                } else {
                  setView('create');
                }
              }}
              className="w-full min-h-[46px] rounded-2xl bg-white/10 border border-white/20 text-white hover:bg-white/15 text-sm font-semibold transition-colors cursor-pointer"
            >
              Create another
            </button>

            {savedToAccount && (
              <button
                type="button"
                onClick={onOpenVideos}
                className="w-full min-h-[40px] text-xs font-semibold text-[#93C5FD] hover:underline cursor-pointer"
              >
                Saved to My Videos — View list →
              </button>
            )}

            {saveWarning && (
              <p className="rounded-xl bg-[#451A03]/60 border border-[#FBBF24]/45 px-3 py-2 text-[11px] text-[#FEF3C7] leading-relaxed">
                {saveWarning}
              </p>
            )}
          </div>

          <p className="text-xs text-[#CBD5E1] mt-3 tabular-nums text-center">
            Full HD 1080×1920 · 30 FPS · {(resultPlan.durationMs / 1000).toFixed(1)}s · 9:16 Reel
          </p>
          {resultExport?.extension === 'webm' && (
            <p className="text-[11px] text-[#94A3B8] mt-1 text-center max-w-[320px]">
              This browser exported {codecInfo.label}. Native MP4 download depends on browser codec support.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
