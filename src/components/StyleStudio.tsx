import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Film,
  Loader2,
  Palette,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import { type Style } from '../shared/blueprint.ts';
import { paintStyle } from '../shared/stylePaint.ts';
import { styleRequest } from '../lib/directorApi.ts';

interface StyleJob {
  id: string;
  state: string;
  hint: string;
  error?: string;
  draft?: Style;
  revision: number;
  tokens: number;
  metrics: {
    duration: number;
    aspect: string;
    frames: number;
    secondsPerCut: number;
    colors: string[];
    wordsPerSec: number;
    audio: boolean;
  };
  uses?: number;
  downloads?: number;
  url: string;
  started?: number;
}

const AGENT_STEPS = [
  { stage: 1, pct: 20, label: 'Uploading sample video securely' },
  { stage: 2, pct: 45, label: 'Extracting frames & speech audio' },
  { stage: 3, pct: 72, label: 'Deeply analyzing style, pacing, colors & triggers' },
  { stage: 4, pct: 90, label: 'Saving learned elements into AI brain' },
  { stage: 5, pct: 100, label: 'Live — ready to apply in user videos' },
];

function humanize(value: string): string {
  return value.replaceAll('_', ' ');
}

function countLearnedElements(style?: Style): {
  total: number;
  breakdown: Array<{ label: string; count: number }>;
} {
  if (!style) return { total: 0, breakdown: [] };
  const uniqueColors = new Set([
    style.visual_colors.background_hex,
    style.visual_colors.primary_accent_hex,
    style.visual_colors.secondary_accent_hex,
    style.visual_colors.text_color_hex,
    style.visual_colors.highlight_word_hex,
    ...style.visual_colors.background_gradient,
  ]).size;
  const triggerCount = style.meta.suggested_trigger_words.length;
  const typographyCount = 5; // font, weight, case, position, highlight
  const motionCount = 4; // pace, cut duration, entry, camera/transition
  const visualCount = 3 + style.character_and_objects.recommended_asset_tags.length;
  const audioCount = 2 + style.audio_direction.sfx_cue_types.length;
  const total = uniqueColors + triggerCount + typographyCount + motionCount + visualCount + audioCount;

  return {
    total,
    breakdown: [
      { label: 'Colors & Palette', count: uniqueColors },
      { label: 'Trigger Words', count: triggerCount },
      { label: 'Motion & Pacing', count: motionCount },
      { label: 'Caption Style', count: typographyCount },
      { label: 'Visual Elements', count: visualCount },
      { label: 'Audio & SFX Cues', count: audioCount },
    ],
  };
}

function LiveStylePreview({ style }: { style: Style }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const start = performance.now();
    const previewWords = (style.meta.suggested_trigger_words.slice(0, 5).join(' ') || 'Smart AI style active')
      .split(/\s+/)
      .map((word, idx) => ({ word, startMs: idx * 420, endMs: idx * 420 + 400 }));
    let rafId = 0;

    const draw = (now: number) => {
      const end = previewWords.length * 420 + 420;
      const ms = (now - start) % end;
      ctx.save();
      paintStyle(ctx, style, ms, end, previewWords, previewWords, 43, 0.2, true);
      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [style]);

  return (
    <canvas
      ref={canvasRef}
      width={540}
      height={960}
      aria-label="Learned style preview"
      className="mx-auto w-full max-w-[180px] rounded-2xl border border-[#141624]/10 shadow-md"
    />
  );
}

export function StyleStudio() {
  const [jobs, setJobs] = useState<StyleJob[]>([]);
  const [liveMap, setLiveMap] = useState<Record<string, Style>>({});
  const [file, setFile] = useState<File | null>(null);
  const [aboutText, setAboutText] = useState('');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [agentStage, setAgentStage] = useState(0);
  const [agentStatus, setAgentStatus] = useState('');
  const [agentError, setAgentError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadLibrary = async (focusId?: string) => {
    const res = await styleRequest('jobs');
    const data = (await res.json()) as { items?: StyleJob[]; published?: Record<string, Style> };
    const nextJobs = Array.isArray(data.items) ? data.items : [];
    const nextLive = data.published || {};
    setJobs(nextJobs);
    setLiveMap(nextLive);
    if (focusId) {
      setSelectedJobId(focusId);
    } else if (!selectedJobId && nextJobs.length > 0) {
      const firstReady = nextJobs.find((j) => j.draft);
      if (firstReady) setSelectedJobId(firstReady.id);
    }
  };

  useEffect(() => {
    void loadLibrary().catch((err) => {
      setAgentError(err instanceof Error ? err.message : 'Could not load AI training library.');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(() => {
    const liveIds = Object.keys(liveMap);
    const totalElements = jobs.reduce((acc, j) => acc + countLearnedElements(j.draft).total, 0);
    const totalUses = jobs.reduce((acc, j) => acc + (j.uses || 0), 0);
    const totalDownloads = jobs.reduce((acc, j) => acc + (j.downloads || 0), 0);
    return {
      totalSamples: jobs.length,
      liveCount: liveIds.length,
      totalElements,
      totalUses,
      downloadRate: totalUses > 0 ? Math.round((totalDownloads * 100) / totalUses) : 0,
    };
  }, [jobs, liveMap]);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) || jobs.find((j) => j.draft) || null,
    [jobs, selectedJobId]
  );

  const selectedSummary = useMemo(
    () => countLearnedElements(selectedJob?.draft),
    [selectedJob?.draft]
  );

  const runAgentTraining = async (resumeJobId?: string) => {
    setAgentError(null);
    setBusy(true);
    setElapsedSec(0);
    const startedAt = performance.now();
    const tick = window.setInterval(() => {
      setElapsedSec(Math.round((performance.now() - startedAt) / 1000));
    }, 1000);

    try {
      let jobId = resumeJobId;

      if (!jobId) {
        if (!file) {
          throw new Error('Please choose a sample video (MP4, MOV, or WebM) first.');
        }
        if (!file.size || file.size > 50 * 1024 * 1024) {
          throw new Error('Sample video must be under 50 MB.');
        }
        if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) {
          throw new Error('Only MP4, MOV, or WebM videos are supported.');
        }
        const trimmedAbout = aboutText.trim();
        if (!trimmedAbout) {
          throw new Error('Please write briefly what this sample video is about.');
        }

        // Validate video duration (10–60s)
        const videoEl = document.createElement('video');
        videoEl.preload = 'metadata';
        const objectUrl = URL.createObjectURL(file);
        try {
          await new Promise<void>((resolve, reject) => {
            const timeout = window.setTimeout(() => reject(new Error('Could not read video details. Please retry.')), 10000);
            videoEl.onloadedmetadata = () => {
              window.clearTimeout(timeout);
              resolve();
            };
            videoEl.onerror = () => {
              window.clearTimeout(timeout);
              reject(new Error('Video file could not be opened. Try another MP4/MOV/WebM file.'));
            };
            videoEl.src = objectUrl;
          });
          if (!videoEl.videoWidth || (Number.isFinite(videoEl.duration) && (videoEl.duration < 10 || videoEl.duration > 60.05))) {
            throw new Error('Sample video duration must be between 10 and 60 seconds.');
          }
        } finally {
          URL.revokeObjectURL(objectUrl);
        }

        setAgentStage(1);
        setAgentStatus('Uploading sample video securely…');
        const startRes = await styleRequest('start', {
          hint: trimmedAbout.slice(0, 80),
          size: file.size,
          type: file.type,
        });
        jobId = ((await startRes.json()) as { id: string }).id;

        const chunkSize = 10 * 1024 * 1024;
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          await styleRequest(`chunk/${jobId}/${offset}`, file.slice(offset, offset + chunkSize));
        }
      }

      setAgentStage(2);
      setAgentStatus('AI Agent is extracting frames & speech audio…');
      const runRes = await styleRequest('run/' + jobId, {});
      const reader = runRes.body?.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      let draftReady = false;

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += value;
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line) as { stage?: number; error?: string };
            if (event.error) throw new Error(event.error);
            if (typeof event.stage === 'number') {
              setAgentStage(event.stage);
              const meta = AGENT_STEPS.find((s) => s.stage === event.stage);
              if (meta) setAgentStatus(`${meta.label}…`);
              if (event.stage === 4) draftReady = true;
            }
          }
        }
      }

      // Reload library to get extracted blueprint & revision, then auto-publish so user videos use it right away
      const jobsRes = await styleRequest('jobs');
      const jobsData = (await jobsRes.json()) as { items?: StyleJob[]; published?: Record<string, Style> };
      const freshItems = Array.isArray(jobsData.items) ? jobsData.items : [];
      const created = freshItems.find((j) => j.id === jobId);

      if (draftReady && created?.draft) {
        setAgentStage(4);
        setAgentStatus('Saving extracted style & activating for future user videos…');
        await styleRequest('edit/' + created.id, {
          action: 'publish',
          revision: created.revision,
          blueprint: created.draft,
        });
        await loadLibrary(created.id);
        setAgentStage(5);
        const extracted = countLearnedElements(created.draft).total;
        setAgentStatus(`Done! Extracted ${extracted} useful elements and made it live for user videos.`);
      } else {
        await loadLibrary(jobId);
        if (!draftReady) {
          setAgentStatus('Still processing — click Refresh in a moment to see progress.');
        }
      }

      if (!resumeJobId) {
        setFile(null);
        setAboutText('');
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Training failed. Please try again.');
      await loadLibrary().catch(() => {});
    } finally {
      window.clearInterval(tick);
      setBusy(false);
    }
  };

  const handleToggleLive = async (job: StyleJob) => {
    if (!job.draft) return;
    setBusy(true);
    setAgentError(null);
    try {
      const isLive = Boolean(liveMap[job.id]);
      await styleRequest('edit/' + job.id, {
        action: isLive ? 'disable' : 'publish',
        revision: job.revision,
        blueprint: job.draft,
      });
      await loadLibrary(job.id);
      setAgentStatus(isLive ? 'Style paused from user videos.' : 'Style is now live for user videos.');
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Could not update style status.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteJob = async (job: StyleJob) => {
    if (!window.confirm('Delete this trained sample from the AI Agent permanently?')) return;
    setBusy(true);
    setAgentError(null);
    try {
      await styleRequest('edit/' + job.id, {
        action: 'delete',
        revision: job.revision,
        blueprint: job.draft,
      });
      if (selectedJobId === job.id) setSelectedJobId(null);
      await loadLibrary();
      setAgentStatus('Sample removed from AI Agent.');
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Could not delete sample.');
    } finally {
      setBusy(false);
    }
  };

  const activePct = AGENT_STEPS.find((s) => s.stage === agentStage)?.pct ?? 0;

  return (
    <section className="space-y-6 text-slate-900">
      {/* Header + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold text-[#141624] flex items-center gap-2">
            <Wand2 className="h-6 w-6 text-[#4F46E5]" />
            Train AI Agent
          </h2>
          <p className="text-xs sm:text-sm text-[#4E5369] mt-0.5">
            Upload a sample video and tell what it is about. The AI agent analyzes it automatically, saves useful editing patterns, and applies them to user videos.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void loadLibrary().catch((err) => setAgentError(err instanceof Error ? err.message : 'Refresh failed.'))}
          className="min-h-[40px] px-3.5 rounded-xl border border-[#141624]/12 bg-white hover:bg-[#F8F9FC] text-xs font-semibold text-[#141624] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Live Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Samples Trained', value: stats.totalSamples, color: 'text-[#141624]' },
          { label: 'Live in AI Agent', value: stats.liveCount, color: 'text-[#0D9488]' },
          { label: 'Elements Learned', value: stats.totalElements, color: 'text-[#4F46E5]' },
          {
            label: 'Applied in User Videos',
            value: stats.totalUses,
            sub: stats.totalUses > 0 ? `${stats.downloadRate}% downloaded` : 'Waiting for videos',
            color: 'text-[#2563EB]',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-2xl bg-white border border-[#141624]/10 p-4">
            <p className="text-xs text-[#4E5369]">{kpi.label}</p>
            <p className={`font-display text-2xl sm:text-3xl font-extrabold tabular-nums mt-1 ${kpi.color}`}>
              {kpi.value}
            </p>
            {'sub' in kpi && kpi.sub && (
              <p className="text-[11px] text-[#737890] mt-0.5 tabular-nums">{kpi.sub}</p>
            )}
          </div>
        ))}
      </div>

      {/* Simple 2-Field Upload Card */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0E173A] via-[#172151] to-[#271856] text-white p-5 sm:p-6 shadow-[0_18px_44px_rgba(14,23,58,0.28)] space-y-4">
        <div className="grid md:grid-cols-12 gap-4 items-end">
          {/* 1. Sample Video Upload */}
          <div className="md:col-span-5 space-y-1.5">
            <label htmlFor="ai-sample-video" className="text-xs font-bold uppercase tracking-wider text-[#93C5FD]">
              1 · Upload Sample Video (10–60s)
            </label>
            <div className="relative">
              <input
                ref={fileInputRef}
                id="ai-sample-video"
                type="file"
                accept=".mp4,.mov,.webm,video/mp4,video/webm,video/quicktime"
                disabled={busy}
                onChange={(e) => {
                  const picked = e.target.files?.[0] || null;
                  setFile(picked);
                  setAgentError(null);
                  setAgentStage(0);
                  setAgentStatus('');
                }}
                className="sr-only"
              />
              <label
                htmlFor="ai-sample-video"
                className={`flex items-center gap-3 min-h-[52px] px-4 rounded-2xl border border-dashed cursor-pointer transition-colors ${
                  file
                    ? 'border-[#38BDF8] bg-[#38BDF8]/15 text-white'
                    : 'border-white/25 bg-white/10 hover:bg-white/15 text-white/85'
                } ${busy ? 'opacity-50 pointer-events-none' : ''}`}
              >
                <Upload className="h-5 w-5 text-[#7DD3FC] shrink-0" />
                <span className="text-xs sm:text-sm font-semibold truncate">
                  {file ? `${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB)` : 'Choose MP4 / MOV / WebM (max 50 MB)'}
                </span>
              </label>
            </div>
          </div>

          {/* 2. Topic / What this sample is about */}
          <div className="md:col-span-5 space-y-1.5">
            <label htmlFor="ai-sample-topic" className="text-xs font-bold uppercase tracking-wider text-[#DDD6FE]">
              2 · Sample kis regarding hai?
            </label>
            <input
              id="ai-sample-topic"
              type="text"
              maxLength={80}
              disabled={busy}
              value={aboutText}
              onChange={(e) => setAboutText(e.target.value)}
              placeholder="e.g. Business growth tips, Fitness hook, Finance reel…"
              className="w-full min-h-[52px] px-4 rounded-2xl bg-white/10 border border-white/20 text-white placeholder:text-white/50 text-sm focus:outline-none focus:border-[#60A5FA]"
            />
          </div>

          {/* 3. Train CTA */}
          <div className="md:col-span-2">
            <button
              type="button"
              disabled={busy || !file || !aboutText.trim()}
              onClick={() => void runAgentTraining()}
              className="w-full min-h-[52px] px-4 rounded-2xl bg-gradient-to-r from-[#38BDF8] via-[#4F46E5] to-[#A855F7] hover:brightness-110 disabled:opacity-45 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shadow-[0_10px_24px_rgba(79,70,229,0.4)]"
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Training…
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Train AI
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Agent Step-by-Step Progress */}
        {agentStage > 0 && (
          <div className="rounded-2xl bg-white/10 border border-white/15 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-white inline-flex items-center gap-1.5">
                {agentStage === 5 ? (
                  <CheckCircle2 className="h-4 w-4 text-[#34D399]" />
                ) : (
                  <Loader2 className="h-4 w-4 text-[#7DD3FC] animate-spin" />
                )}
                {agentStatus || AGENT_STEPS.find((s) => s.stage === agentStage)?.label}
              </span>
              <span className="font-mono text-[#BFDBFE] tabular-nums">
                {activePct}%{elapsedSec > 0 ? ` · ${elapsedSec}s` : ''}
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#38BDF8] via-[#818CF8] to-[#34D399] transition-all duration-500"
                style={{ width: `${activePct}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-[11px]">
              {AGENT_STEPS.map((st) => {
                const done = agentStage >= st.stage;
                const current = agentStage === st.stage && agentStage < 5;
                return (
                  <div
                    key={st.stage}
                    className={`rounded-lg px-2.5 py-1.5 border ${
                      done
                        ? 'bg-[#34D399]/15 border-[#34D399]/40 text-white font-semibold'
                        : 'bg-white/5 border-white/10 text-white/55'
                    }`}
                  >
                    <span className="tabular-nums mr-1">{current ? '●' : done ? '✓' : st.stage}.</span>
                    <span>{st.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {agentStage === 0 && agentStatus && (
          <p className="text-xs font-semibold text-[#6EE7B7] flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {agentStatus}
          </p>
        )}

        {agentError && (
          <div className="rounded-xl bg-[#7F1D1D]/70 border border-[#FCA5A5]/40 px-3.5 py-2.5 text-xs text-white flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#FCA5A5]" />
            <span>{agentError}</span>
          </div>
        )}
      </div>

      {/* Library + Extracted Report */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Saved Samples Progress List */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#141624]/10 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#141624]">
              Saved AI Samples ({jobs.length})
            </h3>
            <span className="text-[11px] font-semibold text-[#0D9488] tabular-nums">
              {stats.liveCount} Active
            </span>
          </div>

          {jobs.length === 0 ? (
            <div className="rounded-xl bg-[#F8F9FC] border border-dashed border-[#141624]/15 p-6 text-center space-y-1.5">
              <Film className="h-7 w-7 text-[#737890] mx-auto" />
              <p className="text-xs font-semibold text-[#141624]">No trained samples yet</p>
              <p className="text-[11px] text-[#737890]">
                Upload a 10–60s video above so the AI agent can learn from it.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[520px] overflow-y-auto thin-scroll pr-1">
              {jobs.map((job) => {
                const isLive = Boolean(liveMap[job.id]);
                const learned = countLearnedElements(job.draft).total;
                const uses = job.uses || 0;
                const dlRate = uses > 0 ? Math.round(((job.downloads || 0) * 100) / uses) : 0;
                const selected = selectedJob?.id === job.id;
                const canResume =
                  ['queued', 'failed'].includes(job.state) ||
                  (['ai', 'extract'].includes(job.state) && Date.now() - (job.started || 0) > 190000);

                return (
                  <div
                    key={job.id}
                    className={`rounded-xl border p-3.5 transition-all space-y-2.5 ${
                      selected
                        ? 'border-[#4F46E5] bg-[#EEF2FF]/50'
                        : 'border-[#141624]/10 bg-[#F8F9FC]/60 hover:border-[#4F46E5]/40'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={!job.draft}
                      onClick={() => setSelectedJobId(job.id)}
                      className="w-full text-left cursor-pointer disabled:cursor-default space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-bold text-sm text-[#141624] leading-snug line-clamp-1">
                          {job.draft?.meta.style_name || job.hint || 'Sample Video'}
                        </p>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                            isLive
                              ? 'bg-[#DCFCE7] text-[#166534]'
                              : job.state === 'failed'
                              ? 'bg-[#FEE2E2] text-[#991B1B]'
                              : job.draft
                              ? 'bg-[#FEF3C7] text-[#92400E]'
                              : 'bg-[#E0E7FF] text-[#3730A3]'
                          }`}
                        >
                          {isLive ? 'Live' : job.state === 'failed' ? 'Failed' : job.draft ? 'Paused' : 'Analyzing'}
                        </span>
                      </div>

                      {job.hint && (
                        <p className="text-[11px] text-[#4E5369] line-clamp-1">
                          Regarding: <span className="font-medium text-[#141624]">{job.hint}</span>
                        </p>
                      )}

                      {job.draft && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#4E5369] tabular-nums">
                          <span><strong className="text-[#4F46E5]">{learned}</strong> elements learned</span>
                          <span><strong className="text-[#0D9488]">{uses}</strong> videos used</span>
                          {uses > 0 && <span>{dlRate}% downloaded</span>}
                        </div>
                      )}

                      {job.metrics?.colors?.length > 0 && (
                        <div className="flex items-center gap-1 pt-0.5">
                          {job.metrics.colors.slice(0, 6).map((hex) => (
                            <span
                              key={hex}
                              title={hex}
                              className="h-3.5 w-3.5 rounded-full border border-black/10"
                              style={{ background: hex }}
                            />
                          ))}
                        </div>
                      )}
                    </button>

                    {job.error && (
                      <p className="text-[11px] text-[#991B1B] bg-[#FEF2F2] rounded-lg px-2.5 py-1.5">
                        {job.error}
                      </p>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-[#141624]/8">
                      {canResume && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void runAgentTraining(job.id)}
                          className="text-[11px] font-bold text-[#3730A3] hover:underline cursor-pointer disabled:opacity-40"
                        >
                          Resume Analysis
                        </button>
                      )}
                      {job.draft && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleLive(job)}
                          className={`text-[11px] font-bold inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer disabled:opacity-40 ${
                            isLive
                              ? 'text-[#92400E] bg-[#FEF3C7] hover:bg-[#FDE68A]'
                              : 'text-[#0F766E] bg-[#CCFBF1] hover:bg-[#99F6E4]'
                          }`}
                        >
                          {isLive ? <PauseCircle className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}
                          {isLive ? 'Pause' : 'Activate'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteJob(job)}
                        aria-label="Delete trained sample"
                        className="h-7 w-7 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Clean AI Agent Report for Selected Sample */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-5">
          {!selectedJob?.draft ? (
            <div className="py-12 text-center space-y-2">
              <Sparkles className="h-8 w-8 text-[#4F46E5]/50 mx-auto" />
              <p className="text-sm font-bold text-[#141624]">AI Learning Report</p>
              <p className="text-xs text-[#737890] max-w-sm mx-auto">
                Select any trained sample on the left — or upload a new one above — to see everything the AI agent extracted and how often it is being applied.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#141624]/8 pb-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#0D9488]">
                    {liveMap[selectedJob.id] ? 'Live & Applying Automatically' : 'Saved (Paused)'}
                  </p>
                  <h3 className="font-display text-xl font-extrabold text-[#141624] mt-0.5">
                    {selectedJob.draft.meta.style_name}
                  </h3>
                  <p className="text-xs text-[#4E5369] mt-0.5">
                    Topic: <strong className="text-[#141624]">{selectedJob.hint || selectedJob.draft.meta.detected_topic}</strong> · Mood: {selectedJob.draft.meta.overall_mood}
                  </p>
                </div>
                <div className="rounded-xl bg-[#EEF2FF] px-3.5 py-2 text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#4338CA]">Extracted</p>
                  <p className="font-display text-xl font-extrabold text-[#3730A3] tabular-nums leading-tight">
                    {selectedSummary.total} items
                  </p>
                </div>
              </div>

              <div className="grid sm:grid-cols-12 gap-5 items-start">
                <div className="sm:col-span-7 space-y-4">
                  {/* What AI extracted count grid */}
                  <div className="grid grid-cols-2 gap-2.5">
                    {selectedSummary.breakdown.map((b) => (
                      <div key={b.label} className="rounded-xl bg-[#F8F9FC] border border-[#141624]/8 p-3">
                        <p className="text-[11px] text-[#4E5369]">{b.label}</p>
                        <p className="font-display text-lg font-extrabold text-[#141624] tabular-nums mt-0.5">
                          {b.count} saved
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Extracted Colors */}
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-[#141624] flex items-center gap-1.5">
                      <Palette className="h-3.5 w-3.5 text-[#4F46E5]" />
                      Color Palette Learned
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {[
                        selectedJob.draft.visual_colors.background_hex,
                        selectedJob.draft.visual_colors.primary_accent_hex,
                        selectedJob.draft.visual_colors.secondary_accent_hex,
                        selectedJob.draft.visual_colors.highlight_word_hex,
                        selectedJob.draft.visual_colors.text_color_hex,
                      ].map((hex, i) => (
                        <span
                          key={`${hex}-${i}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#141624]/10 bg-[#F8F9FC] px-2 py-1 text-[11px] font-mono text-[#141624]"
                        >
                          <span className="h-3.5 w-3.5 rounded-sm border border-black/10" style={{ background: hex }} />
                          {hex}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Key Patterns */}
                  <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/8 p-3.5 space-y-2 text-xs text-[#4E5369]">
                    <p>
                      <strong className="text-[#141624]">Editing Pace:</strong>{' '}
                      <span className="capitalize">{selectedJob.draft.motion_and_pacing.pace}</span> (~{selectedJob.draft.motion_and_pacing.avg_scene_duration_sec}s per scene · {humanize(selectedJob.draft.motion_and_pacing.entry_animation)} entry · {humanize(selectedJob.draft.motion_and_pacing.transition_type)} transition)
                    </p>
                    <p>
                      <strong className="text-[#141624]">Captions:</strong>{' '}
                      <span className="capitalize">{selectedJob.draft.typography.font_style_category}</span> · {selectedJob.draft.typography.caption_position} · {selectedJob.draft.typography.words_per_caption_chunk} words/chunk
                    </p>
                    <p>
                      <strong className="text-[#141624]">Visual Style:</strong>{' '}
                      <span className="capitalize">{humanize(selectedJob.draft.background_design.style_type)}</span> · {humanize(selectedJob.draft.character_and_objects.visual_element_style)}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <Volume2 className="h-3.5 w-3.5 text-[#0D9488] shrink-0" />
                      <span>
                        <strong className="text-[#141624]">Audio Direction:</strong>{' '}
                        <span className="capitalize">{selectedJob.draft.audio_direction.recommended_bgm_mood}</span> music · {selectedJob.draft.audio_direction.sfx_cue_types.length} SFX cues
                      </span>
                    </p>
                  </div>

                  {/* Trigger Words */}
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-[#141624]">Auto-Match Keywords (when user videos use these)</p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedJob.draft.meta.suggested_trigger_words.map((word) => (
                        <span
                          key={word}
                          className="rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] px-2 py-0.5 text-[11px] font-semibold text-[#3730A3]"
                        >
                          {word}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Live Mini Preview + Implementation Stats */}
                <div className="sm:col-span-5 space-y-3">
                  <LiveStylePreview style={selectedJob.draft} />
                  <div className="rounded-xl bg-[#F0FDFA] border border-[#0D9488]/20 p-3 text-center space-y-1">
                    <p className="text-[11px] font-bold text-[#0F766E]">Implementation Progress</p>
                    <p className="font-display text-2xl font-extrabold text-[#0D9488] tabular-nums">
                      {selectedJob.uses || 0} videos
                    </p>
                    <p className="text-[11px] text-[#0F766E]/80 tabular-nums">
                      {selectedJob.uses
                        ? `${selectedJob.downloads || 0} downloaded (${Math.round(((selectedJob.downloads || 0) * 100) / selectedJob.uses)}%)`
                        : 'Ready for next matching user video'}
                    </p>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
