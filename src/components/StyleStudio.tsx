import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Film,
  Layers,
  Loader2,
  Palette,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  XCircle,
} from 'lucide-react';
import { type Style } from '../shared/blueprint.ts';
import { paintStyle } from '../shared/stylePaint.ts';
import { auditStyleJob, type ImplementationStatus, type StyleAuditReport } from '../shared/styleAudit.ts';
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
  { stage: 1, pct: 18, label: 'Uploading sample video securely' },
  { stage: 2, pct: 38, label: 'Extracting frames & speech audio' },
  { stage: 3, pct: 64, label: 'Analyzing style, colors, captions & triggers' },
  { stage: 4, pct: 84, label: 'Saving & publishing into AI Brain' },
  { stage: 5, pct: 100, label: 'Verifying live copy, matcher & renderer' },
];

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
      className="mx-auto w-full max-w-[210px] rounded-2xl border border-[#141624]/12 shadow-md"
    />
  );
}

function StatusPill({ status }: { status: ImplementationStatus }) {
  if (status === 'applied') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] text-[#166534] px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
        <CheckCircle2 className="h-3 w-3" />
        Applied
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] text-[#92400E] px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
        <AlertTriangle className="h-3 w-3" />
        Fallback
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F9] text-[#475569] px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
      Saved Only
    </span>
  );
}

function VerdictBadge({ report }: { report: StyleAuditReport }) {
  if (report.verdict === 'verified_live') {
    return (
      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#166534] shrink-0">
        Verified Live
      </span>
    );
  }
  if (report.verdict === 'live_with_notes') {
    return (
      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#DBEAFE] text-[#1E40AF] shrink-0">
        Live (Notes)
      </span>
    );
  }
  if (report.verdict === 'failed') {
    return (
      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FEE2E2] text-[#991B1B] shrink-0">
        Failed
      </span>
    );
  }
  if (report.verdict === 'paused') {
    return (
      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] shrink-0">
        Paused
      </span>
    );
  }
  return (
    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E0E7FF] text-[#3730A3] shrink-0">
      Analyzing
    </span>
  );
}

export function StyleStudio() {
  const [jobs, setJobs] = useState<StyleJob[]>([]);
  const [liveMap, setLiveMap] = useState<Record<string, Style>>({});
  const [file, setFile] = useState<File | null>(null);
  const [aboutText, setAboutText] = useState('');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [reportTab, setReportTab] = useState<'details' | 'preview'>('details');
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [agentStage, setAgentStage] = useState(0);
  const [agentStatus, setAgentStatus] = useState('');
  const [agentVerdict, setAgentVerdict] = useState<'ok' | 'warn' | 'err' | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lastVerifiedAt, setLastVerifiedAt] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadLibrary = async (focusId?: string): Promise<{ items: StyleJob[]; published: Record<string, Style> }> => {
    const res = await styleRequest('jobs');
    const data = (await res.json()) as { items?: StyleJob[]; published?: Record<string, Style> };
    const nextJobs = Array.isArray(data.items) ? data.items : [];
    const nextLive = data.published || {};
    setJobs(nextJobs);
    setLiveMap(nextLive);
    setLastVerifiedAt(
      new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    );
    if (focusId) {
      setSelectedJobId(focusId);
    } else if (!selectedJobId && nextJobs.length > 0) {
      const firstReady = nextJobs.find((j) => j.draft) || nextJobs[0];
      if (firstReady) setSelectedJobId(firstReady.id);
    }
    return { items: nextJobs, published: nextLive };
  };

  useEffect(() => {
    void loadLibrary().catch((err) => {
      setAgentError(err instanceof Error ? err.message : 'Could not load AI training library.');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Compute REAL internal audit reports for every job
  const auditsById = useMemo(() => {
    const map = new Map<string, StyleAuditReport>();
    for (const job of jobs) {
      map.set(
        job.id,
        auditStyleJob({
          id: job.id,
          state: job.state,
          draft: job.draft,
          liveEntry: liveMap[job.id],
          error: job.error,
        })
      );
    }
    return map;
  }, [jobs, liveMap]);

  const stats = useMemo(() => {
    let verifiedLive = 0;
    let failedCount = 0;
    let totalAppliedFields = 0;
    let totalUses = 0;
    let totalDownloads = 0;
    for (const j of jobs) {
      const a = auditsById.get(j.id);
      if (a?.verdict === 'verified_live' || a?.verdict === 'live_with_notes') verifiedLive++;
      if (a?.verdict === 'failed') failedCount++;
      totalAppliedFields += a?.appliedCount || 0;
      totalUses += j.uses || 0;
      totalDownloads += j.downloads || 0;
    }
    return {
      totalSamples: jobs.length,
      verifiedLive,
      failedCount,
      totalAppliedFields,
      totalUses,
      downloadRate: totalUses > 0 ? Math.round((totalDownloads * 100) / totalUses) : 0,
    };
  }, [jobs, auditsById]);

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedJobId) || jobs.find((j) => j.draft) || jobs[0] || null,
    [jobs, selectedJobId]
  );

  const selectedAudit = selectedJob ? auditsById.get(selectedJob.id) || null : null;

  const runAgentTraining = async (resumeJobId?: string) => {
    setAgentError(null);
    setAgentVerdict(null);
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
          if (!videoEl.videoWidth || (Number.isFinite(videoEl.duration) && (videoEl.duration < 10 || videoEl.duration > 90.05))) {
            throw new Error('Sample video duration must be between 10 and 90 seconds.');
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
      setAgentStatus('Extracting frames & speech audio…');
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

      // Reload draft from Cloud Run before publishing
      const initialFresh = await loadLibrary(jobId);
      const created = initialFresh.items.find((j) => j.id === jobId);

      if (!draftReady || !created?.draft) {
        setAgentVerdict('err');
        setAgentStatus('Analysis did not finish — check error details below.');
        if (created?.error) setAgentError(created.error);
        return;
      }

      // Publish to Cloud Run live index
      setAgentStage(4);
      setAgentStatus('Saving extracted patterns into AI Brain (live index)…');
      await styleRequest('edit/' + created.id, {
        action: 'publish',
        revision: created.revision,
        blueprint: created.draft,
      });

      // Step 5: REAL internal verification against FRESH server data + schema + matcher + canvas renderer
      setAgentStage(5);
      setAgentStatus('Verifying server live copy, keyword matcher & video renderer…');
      const verifiedFresh = await loadLibrary(created.id);
      const verifiedJob = verifiedFresh.items.find((j) => j.id === created.id);
      const liveCopy = verifiedFresh.published[created.id];

      const audit = auditStyleJob({
        id: created.id,
        state: verifiedJob?.state || created.state,
        draft: verifiedJob?.draft || created.draft,
        liveEntry: liveCopy,
        error: verifiedJob?.error,
      });

      if (audit.verdict === 'verified_live') {
        setAgentVerdict('ok');
        setAgentStatus(
          `SUCCESS — Verified! ${audit.appliedCount} items applied live & ${audit.passedCount}/${audit.totalChecks} internal checks passed.`
        );
      } else if (audit.verdict === 'live_with_notes') {
        setAgentVerdict('warn');
        setAgentStatus(
          `LIVE WITH NOTES — ${audit.passedCount}/${audit.totalChecks} checks passed. Review notes in report below.`
        );
      } else {
        setAgentVerdict('err');
        setAgentStatus(`NOT VERIFIED — ${audit.verdictTitle}. ${audit.verdictSubtitle}`);
        setAgentError(audit.verdictSubtitle);
      }

      if (!resumeJobId) {
        setFile(null);
        setAboutText('');
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    } catch (err) {
      setAgentVerdict('err');
      setAgentError(err instanceof Error ? err.message : 'Training failed. Please try again.');
      await loadLibrary().catch(() => {});
    } finally {
      window.clearInterval(tick);
      setBusy(false);
    }
  };

  const handleReverify = async (focusId?: string) => {
    setVerifying(true);
    setAgentError(null);
    try {
      const fresh = await loadLibrary(focusId);
      const targetId = focusId || selectedJob?.id;
      if (targetId) {
        const j = fresh.items.find((item) => item.id === targetId);
        if (j) {
          const audit = auditStyleJob({
            id: j.id,
            state: j.state,
            draft: j.draft,
            liveEntry: fresh.published[j.id],
            error: j.error,
          });
          setAgentVerdict(
            audit.verdict === 'verified_live' ? 'ok' : audit.verdict === 'live_with_notes' || audit.verdict === 'paused' ? 'warn' : 'err'
          );
          setAgentStatus(`${audit.verdictTitle} (${audit.passedCount}/${audit.totalChecks} checks passed).`);
        }
      }
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Could not verify with server.');
    } finally {
      setVerifying(false);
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
      const fresh = await loadLibrary(job.id);
      const afterAudit = auditStyleJob({
        id: job.id,
        state: job.state,
        draft: fresh.items.find((x) => x.id === job.id)?.draft || job.draft,
        liveEntry: fresh.published[job.id],
      });
      setAgentVerdict(
        afterAudit.verdict === 'verified_live' ? 'ok' : afterAudit.verdict === 'paused' ? 'warn' : 'err'
      );
      setAgentStatus(
        isLive
          ? 'Paused — confirmed removed from live AI Brain on server.'
          : `${afterAudit.verdictTitle} (${afterAudit.passedCount}/${afterAudit.totalChecks} checks passed).`
      );
    } catch (err) {
      setAgentVerdict('err');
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
      setAgentVerdict('warn');
      setAgentStatus('Sample permanently deleted from AI Agent.');
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Could not delete sample.');
    } finally {
      setBusy(false);
    }
  };

  const activePct = AGENT_STEPS.find((s) => s.stage === agentStage)?.pct ?? 0;

  return (
    <section className="space-y-6 text-slate-900">
      {/* Header + Verify/Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-extrabold text-[#141624] flex items-center gap-2">
            <Wand2 className="h-6 w-6 text-[#4F46E5]" />
            Train AI Agent
          </h2>
          <p className="text-xs sm:text-sm text-[#4E5369] mt-0.5">
            Sample upload karein — agent exact kya nikal raha hai, kya internally apply hua, aur final verification pass hui ya nahi sab yahin dikhega.
          </p>
        </div>
        <button
          type="button"
          disabled={busy || verifying}
          onClick={() => void handleReverify()}
          className="min-h-[40px] px-3.5 rounded-xl border border-[#141624]/12 bg-white hover:bg-[#F8F9FC] text-xs font-semibold text-[#141624] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy || verifying ? 'animate-spin' : ''}`} />
          Verify &amp; Refresh
        </button>
      </div>

      {/* Real KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Samples Uploaded', value: stats.totalSamples, sub: stats.failedCount > 0 ? `${stats.failedCount} failed` : 'No failures', color: 'text-[#141624]' },
          { label: 'Verified Live', value: stats.verifiedLive, sub: 'Confirmed on server', color: 'text-[#059669]' },
          { label: 'Rules Applied Internally', value: stats.totalAppliedFields, sub: 'Active in renderer & audio', color: 'text-[#4F46E5]' },
          {
            label: 'Used in User Videos',
            value: stats.totalUses,
            sub: stats.totalUses > 0 ? `${stats.downloadRate}% downloaded` : 'Auto-matches keywords',
            color: 'text-[#2563EB]',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-2xl bg-white border border-[#141624]/10 p-4">
            <p className="text-xs text-[#4E5369]">{kpi.label}</p>
            <p className={`font-display text-2xl sm:text-3xl font-extrabold tabular-nums mt-1 ${kpi.color}`}>
              {kpi.value}
            </p>
            <p className="text-[11px] text-[#737890] mt-0.5 tabular-nums">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Simple 2-Field Upload Card */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0E173A] via-[#172151] to-[#271856] text-white p-5 sm:p-6 shadow-[0_18px_44px_rgba(14,23,58,0.28)] space-y-4">
        <div className="grid md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5 space-y-1.5">
            <label htmlFor="ai-sample-video" className="text-xs font-bold uppercase tracking-wider text-[#93C5FD]">
              1 · Upload Sample Video (10–90s)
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
                  setAgentVerdict(null);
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

        {/* Live Step-by-Step Progress (Step 5 ONLY turns green after real verification) */}
        {agentStage > 0 && (
          <div className="rounded-2xl bg-white/10 border border-white/15 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-white inline-flex items-center gap-1.5">
                {busy ? (
                  <Loader2 className="h-4 w-4 text-[#7DD3FC] animate-spin" />
                ) : agentVerdict === 'ok' ? (
                  <CheckCircle2 className="h-4 w-4 text-[#34D399]" />
                ) : agentVerdict === 'warn' ? (
                  <AlertTriangle className="h-4 w-4 text-[#FBBF24]" />
                ) : (
                  <XCircle className="h-4 w-4 text-[#FCA5A5]" />
                )}
                {agentStatus || AGENT_STEPS.find((s) => s.stage === agentStage)?.label}
              </span>
              <span className="font-mono text-[#BFDBFE] tabular-nums">
                {activePct}%{elapsedSec > 0 ? ` · ${elapsedSec}s` : ''}
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  agentVerdict === 'err'
                    ? 'bg-[#EF4444]'
                    : agentVerdict === 'warn'
                    ? 'bg-[#F59E0B]'
                    : 'bg-gradient-to-r from-[#38BDF8] via-[#818CF8] to-[#34D399]'
                }`}
                style={{ width: `${activePct}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-[11px]">
              {AGENT_STEPS.map((st) => {
                const isFinalStep = st.stage === 5;
                const passed =
                  agentStage > st.stage || (agentStage === st.stage && (!isFinalStep ? !busy : agentVerdict === 'ok'));
                const failedHere = agentVerdict === 'err' && agentStage === st.stage;
                const warnHere = agentVerdict === 'warn' && isFinalStep;
                return (
                  <div
                    key={st.stage}
                    className={`rounded-lg px-2.5 py-1.5 border ${
                      failedHere
                        ? 'bg-[#EF4444]/20 border-[#FCA5A5]/50 text-[#FEE2E2] font-semibold'
                        : warnHere
                        ? 'bg-[#F59E0B]/20 border-[#FBBF24]/50 text-[#FEF3C7] font-semibold'
                        : passed
                        ? 'bg-[#34D399]/15 border-[#34D399]/40 text-white font-semibold'
                        : 'bg-white/5 border-white/10 text-white/55'
                    }`}
                  >
                    <span className="tabular-nums mr-1">
                      {failedHere ? '✗' : warnHere ? '!' : passed ? '✓' : st.stage}.
                    </span>
                    <span>{st.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {agentStage === 0 && agentStatus && (
          <p
            className={`text-xs font-semibold flex items-center gap-1.5 ${
              agentVerdict === 'ok'
                ? 'text-[#6EE7B7]'
                : agentVerdict === 'warn'
                ? 'text-[#FDE68A]'
                : 'text-[#FCA5A5]'
            }`}
          >
            {agentVerdict === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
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

      {/* Left Library + Right Detailed Verification & Extraction Report */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Saved Samples */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#141624]/10 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#141624]">
              Trained Samples ({jobs.length})
            </h3>
            <span className="text-[11px] font-semibold text-[#059669] tabular-nums">
              {stats.verifiedLive} Verified Live
            </span>
          </div>

          {jobs.length === 0 ? (
            <div className="rounded-xl bg-[#F8F9FC] border border-dashed border-[#141624]/15 p-6 text-center space-y-1.5">
              <Film className="h-7 w-7 text-[#737890] mx-auto" />
              <p className="text-xs font-semibold text-[#141624]">No trained samples yet</p>
              <p className="text-[11px] text-[#737890]">
                Upload a 10–90s video above so the AI agent can analyze &amp; verify it.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[640px] overflow-y-auto thin-scroll pr-1">
              {jobs.map((job) => {
                const audit = auditsById.get(job.id)!;
                const isLive = Boolean(liveMap[job.id]);
                const uses = job.uses || 0;
                const selected = selectedJob?.id === job.id;
                const canResume =
                  ['queued', 'failed'].includes(job.state) ||
                  (['ai', 'extract'].includes(job.state) && Date.now() - (job.started || 0) > 190000);

                return (
                  <div
                    key={job.id}
                    className={`rounded-xl border p-3.5 transition-all space-y-2.5 ${
                      selected
                        ? 'border-[#4F46E5] bg-[#EEF2FF]/50 shadow-sm'
                        : 'border-[#141624]/10 bg-[#F8F9FC]/60 hover:border-[#4F46E5]/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedJobId(job.id)}
                      className="w-full text-left cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-bold text-sm text-[#141624] leading-snug line-clamp-1">
                          {job.draft?.meta.style_name || job.hint || 'Sample Video'}
                        </p>
                        <VerdictBadge report={audit} />
                      </div>

                      {job.hint && (
                        <p className="text-[11px] text-[#4E5369] line-clamp-1">
                          Regarding: <span className="font-medium text-[#141624]">{job.hint}</span>
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#4E5369] tabular-nums">
                        <span className={audit.criticalPassed ? 'text-[#059669] font-semibold' : 'text-[#DC2626] font-semibold'}>
                          {audit.passedCount}/{audit.totalChecks} checks
                        </span>
                        {job.draft && <span>· {audit.appliedCount} applied</span>}
                        <span>· {uses} videos used</span>
                      </div>

                      {audit.colorSwatches.length > 0 && (
                        <div className="flex items-center gap-1 pt-0.5">
                          {audit.colorSwatches.map((swatch) => (
                            <span
                              key={swatch.hex}
                              title={`${swatch.hex} (${swatch.roles.join(', ')})`}
                              className="h-3.5 w-3.5 rounded-full border border-black/15"
                              style={{ background: swatch.hex }}
                            />
                          ))}
                        </div>
                      )}
                    </button>

                    <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-[#141624]/8">
                      {canResume && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void runAgentTraining(job.id)}
                          className="text-[11px] font-bold text-[#3730A3] hover:underline cursor-pointer disabled:opacity-40"
                        >
                          Resume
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

        {/* Right: Complete Honest Extraction, Implementation & Verification Report */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-5">
          {!selectedJob || !selectedAudit ? (
            <div className="py-16 text-center space-y-2">
              <ShieldCheck className="h-9 w-9 text-[#4F46E5]/50 mx-auto" />
              <p className="text-sm font-bold text-[#141624]">AI Verification &amp; Learning Report</p>
              <p className="text-xs text-[#737890] max-w-sm mx-auto">
                Left side se koi bhi trained sample select karein to dekhein ki agent ne exact kya nikala, kya internally implement kiya, aur final verification status kya hai.
              </p>
            </div>
          ) : (
            <>
              {/* Final Real Verification Banner */}
              <div
                className={`rounded-2xl border p-4 flex flex-wrap items-start justify-between gap-3 ${
                  selectedAudit.verdict === 'verified_live'
                    ? 'bg-[#ECFDF5] border-[#10B981]/35 text-[#065F46]'
                    : selectedAudit.verdict === 'live_with_notes'
                    ? 'bg-[#EFF6FF] border-[#3B82F6]/35 text-[#1E40AF]'
                    : selectedAudit.verdict === 'paused'
                    ? 'bg-[#FFFBEB] border-[#F59E0B]/40 text-[#92400E]'
                    : selectedAudit.verdict === 'failed'
                    ? 'bg-[#FEF2F2] border-[#EF4444]/35 text-[#991B1B]'
                    : 'bg-[#EEF2FF] border-[#6366F1]/30 text-[#3730A3]'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {selectedAudit.verdict === 'verified_live' ? (
                    <CheckCircle2 className="h-6 w-6 text-[#059669] shrink-0 mt-0.5" />
                  ) : selectedAudit.verdict === 'failed' ? (
                    <XCircle className="h-6 w-6 text-[#DC2626] shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-6 w-6 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="font-display text-base sm:text-lg font-extrabold leading-tight">
                      {selectedAudit.verdictTitle}
                    </p>
                    <p className="text-xs opacity-90 mt-0.5">{selectedAudit.verdictSubtitle}</p>
                    {lastVerifiedAt && (
                      <p className="text-[11px] opacity-75 mt-1 tabular-nums">
                        Last verified from server: {lastVerifiedAt}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="rounded-xl bg-white/80 border border-black/10 px-3 py-1.5 text-xs font-extrabold tabular-nums">
                    {selectedAudit.passedCount}/{selectedAudit.totalChecks} Passed
                  </span>
                  <button
                    type="button"
                    disabled={verifying || busy}
                    onClick={() => void handleReverify(selectedJob.id)}
                    className="min-h-[34px] px-3 rounded-xl bg-white hover:bg-white/90 border border-black/10 text-xs font-bold text-[#141624] cursor-pointer disabled:opacity-50"
                  >
                    {verifying ? 'Checking…' : 'Re-Verify'}
                  </button>
                </div>
              </div>

              {/* 6 Real Internal Checks Grid */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#4E5369]">
                  Internal Verification Checks (Live Server + Renderer)
                </p>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {selectedAudit.checks.map((chk) => (
                    <div
                      key={chk.id}
                      className={`rounded-xl border p-3 space-y-1 ${
                        chk.passed
                          ? 'bg-[#F0FDF4] border-[#86EFAC]/70'
                          : chk.critical
                          ? 'bg-[#FEF2F2] border-[#FECACA]'
                          : 'bg-[#FFFBEB] border-[#FDE68A]'
                      }`}
                    >
                      <p className="text-xs font-bold text-[#141624] flex items-center gap-1.5">
                        {chk.passed ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A] shrink-0" />
                        ) : chk.critical ? (
                          <XCircle className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 text-[#D97706] shrink-0" />
                        )}
                        <span className="truncate">{chk.label}</span>
                      </p>
                      <p className="text-[11px] text-[#4E5369] leading-snug">{chk.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              {selectedJob.draft && (
                <>
                  {/* Sub-tabs to keep the report super readable */}
                  <div className="flex items-center justify-between flex-wrap gap-2 border-b border-[#141624]/8 pb-2.5">
                    <div>
                      <h3 className="font-display text-lg font-extrabold text-[#141624]">
                        {selectedJob.draft.meta.style_name}
                      </h3>
                      <p className="text-xs text-[#4E5369]">
                        Regarding: <strong className="text-[#141624]">{selectedJob.hint || selectedJob.draft.meta.detected_topic}</strong> · Applied:{' '}
                        <strong className="text-[#059669]">{selectedAudit.appliedCount}</strong> · Fallback:{' '}
                        <strong className="text-[#B45309]">{selectedAudit.partialCount}</strong> · Saved Only:{' '}
                        <strong className="text-[#475569]">{selectedAudit.metadataCount}</strong>
                      </p>
                    </div>

                    <div className="inline-flex p-1 rounded-xl bg-[#F1F5F9] gap-1">
                      <button
                        type="button"
                        onClick={() => setReportTab('details')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                          reportTab === 'details' ? 'bg-white text-[#141624] shadow-sm' : 'text-[#4E5369]'
                        }`}
                      >
                        <Layers className="h-3.5 w-3.5" />
                        Extracted &amp; Applied
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportTab('preview')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                          reportTab === 'preview' ? 'bg-white text-[#141624] shadow-sm' : 'text-[#4E5369]'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Live Preview &amp; Usage
                      </button>
                    </div>
                  </div>

                  {reportTab === 'details' ? (
                    <div className="space-y-5">
                      {/* Raw Video Measurements */}
                      {selectedJob.metrics && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                          <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/8 p-2.5">
                            <p className="text-[11px] text-[#737890]">Sample Video</p>
                            <p className="font-bold text-[#141624] tabular-nums">
                              {Math.round(selectedJob.metrics.duration)}s · {selectedJob.metrics.aspect}
                            </p>
                          </div>
                          <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/8 p-2.5">
                            <p className="text-[11px] text-[#737890]">Frames Analyzed</p>
                            <p className="font-bold text-[#141624] tabular-nums">
                              {selectedJob.metrics.frames} frames
                            </p>
                          </div>
                          <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/8 p-2.5">
                            <p className="text-[11px] text-[#737890]">Cut &amp; Speech Pace</p>
                            <p className="font-bold text-[#141624] tabular-nums">
                              {selectedJob.metrics.secondsPerCut}s/cut · {selectedJob.metrics.wordsPerSec} w/s
                            </p>
                          </div>
                          <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/8 p-2.5">
                            <p className="text-[11px] text-[#737890]">Audio / AI Tokens</p>
                            <p className="font-bold text-[#141624] tabular-nums">
                              {selectedJob.metrics.audio ? 'Speech Found' : 'Silent'} · {selectedJob.tokens || 0} tok
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Deduplicated Color Palette with EXACT Roles */}
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-[#141624] flex items-center gap-1.5">
                          <Palette className="h-3.5 w-3.5 text-[#4F46E5]" />
                          Exact Colors Extracted (Duplicates Merged — {selectedAudit.colorSwatches.length} unique)
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {selectedAudit.colorSwatches.map((swatch) => (
                            <div
                              key={swatch.hex}
                              className="flex items-center gap-2 rounded-xl border border-[#141624]/10 bg-[#F8F9FC] px-2.5 py-1.5"
                            >
                              <span
                                className="h-5 w-5 rounded-md border border-black/15 shrink-0"
                                style={{ background: swatch.hex }}
                              />
                              <div className="leading-tight">
                                <p className="text-[11px] font-mono font-bold text-[#141624]">{swatch.hex}</p>
                                <p className="text-[10px] text-[#737890]">{swatch.roles.join(', ')}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Exact What Was Extracted vs Internally Applied Matrix */}
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-[#141624]">
                          Kya Nikala vs Internally Kya Implement Hua (Honest Breakdown)
                        </p>
                        <div className="overflow-x-auto rounded-xl border border-[#141624]/10">
                          <table className="w-full text-xs text-left min-w-[580px]">
                            <thead>
                              <tr className="bg-[#F8F9FC] border-b border-[#141624]/8 text-[#737890]">
                                <th className="py-2.5 px-3 font-semibold">Category</th>
                                <th className="py-2.5 px-3 font-semibold">Extracted From Video</th>
                                <th className="py-2.5 px-3 font-semibold">Internal Status</th>
                                <th className="py-2.5 px-3 font-semibold">Where Applied</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#141624]/6">
                              {selectedAudit.implementedItems.map((item) => (
                                <tr key={`${item.category}-${item.label}`}>
                                  <td className="py-2.5 px-3 align-top">
                                    <p className="font-bold text-[#141624]">{item.label}</p>
                                    <p className="text-[10px] text-[#737890]">{item.category}</p>
                                  </td>
                                  <td className="py-2.5 px-3 align-top font-medium text-[#141624] max-w-[210px] break-words">
                                    {item.extractedValue}
                                  </td>
                                  <td className="py-2.5 px-3 align-top">
                                    <StatusPill status={item.status} />
                                  </td>
                                  <td className="py-2.5 px-3 align-top text-[#4E5369]">
                                    {item.whereApplied}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Exact Auto-Match Keywords */}
                      <div className="space-y-1.5">
                        <p className="text-xs font-bold text-[#141624]">
                          Auto-Match Trigger Keywords (jab user ke script me ye words honge)
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedJob.draft.director_legacy_map.trigger_word && (
                            <span className="rounded-lg bg-[#059669] text-white px-2.5 py-0.5 text-[11px] font-bold">
                              Primary: {selectedJob.draft.director_legacy_map.trigger_word}
                            </span>
                          )}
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
                  ) : (
                    <div className="grid sm:grid-cols-12 gap-5 items-start">
                      <div className="sm:col-span-5">
                        <LiveStylePreview style={selectedJob.draft} />
                        <p className="text-[11px] text-[#737890] text-center mt-2">
                          Real-time render using actual <code className="font-mono">paintStyle()</code> engine
                        </p>
                      </div>
                      <div className="sm:col-span-7 space-y-4">
                        <div className="rounded-2xl bg-[#F0FDFA] border border-[#0D9488]/25 p-5 space-y-1.5">
                          <p className="text-xs font-bold text-[#0F766E] uppercase tracking-wider">
                            Real User Video Usage
                          </p>
                          <p className="font-display text-3xl font-extrabold text-[#0D9488] tabular-nums">
                            {selectedJob.uses || 0} user video{(selectedJob.uses || 0) === 1 ? '' : 's'}
                          </p>
                          <p className="text-xs text-[#0F766E]/85 tabular-nums">
                            {selectedJob.uses
                              ? `${selectedJob.downloads || 0} downloaded (${Math.round(((selectedJob.downloads || 0) * 100) / selectedJob.uses)}% download success rate)`
                              : 'Abhi tak kisi user video ne iske keywords match nahi kiye. Jaise hi script match karegi, yeh auto-apply ho jayega.'}
                          </p>
                        </div>

                        <div className="rounded-2xl bg-[#F8F9FC] border border-[#141624]/10 p-4 space-y-3 text-xs">
                          <p className="font-bold text-[#141624]">Visual Asset Tags Match Check</p>
                          <div>
                            <p className="text-[11px] font-semibold text-[#166534] mb-1">
                              Matched Built-in Icons ({selectedAudit.matchedAssetTags.length})
                            </p>
                            {selectedAudit.matchedAssetTags.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {selectedAudit.matchedAssetTags.map((tag) => (
                                  <span key={tag} className="rounded-lg bg-[#DCFCE7] text-[#166534] px-2 py-0.5 font-semibold">
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <p className="text-[11px] text-[#737890]">None matched built-in icon library.</p>
                            )}
                          </div>
                          <div>
                            <p className="text-[11px] font-semibold text-[#475569] mb-1">
                              Saved Reference Only — No Icon Yet ({selectedAudit.unmatchedAssetTags.length})
                            </p>
                            {selectedAudit.unmatchedAssetTags.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {selectedAudit.unmatchedAssetTags.map((tag) => (
                                  <span key={tag} className="rounded-lg bg-[#E2E8F0] text-[#475569] px-2 py-0.5 font-medium">
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <p className="text-[11px] text-[#737890]">All asset tags matched!</p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
