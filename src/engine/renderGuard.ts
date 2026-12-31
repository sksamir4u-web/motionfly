type Progress = (fraction: number, stage: 'rendering' | 'checking_video') => void;
export async function guardedExport<T>(
  signal: AbortSignal | undefined, duration: number, report: Progress | undefined,
  run: (signal: AbortSignal, progress: Progress, recovery: boolean) => Promise<T>
): Promise<T> {
  let lock: WakeLockSentinel | undefined;
  let finished = false;
  if (typeof navigator !== 'undefined' && navigator.wakeLock) {
    void navigator.wakeLock.request('screen').then(token=>{
      if (finished) return token.release();
      lock = token;
    }).catch(()=>{ /* Optional on unsupported or battery-limited devices. */ });
  }
  try {
  for (const recovery of [false,true]) {
    if (signal?.aborted) throw new Error('Export cancelled.');
    const control = new AbortController();
    let last = performance.now(), fraction = -1, started = last;
    let timer: ReturnType<typeof setInterval> | undefined;
    const cancel = () => control.abort(new Error('Export cancelled.'));
    signal?.addEventListener('abort', cancel, {once:true});
    const progress: Progress = (f, stage) => {
      if (control.signal.aborted) return;
      if (f > fraction) { last = performance.now(); fraction = f; }
      report?.(f,stage);
    };
    try {
      const timeout = new Promise<never>((_,reject)=>{
        control.signal.addEventListener('abort',()=>reject(control.signal.reason),{once:true});
        timer = setInterval(()=>{
          const now = performance.now();
          // The optional AAC worker has a 30s deadline. Give it time to return the original on timeout.
          const finishing = !recovery && fraction >= .96;
          const idleLimit = finishing ? 35000 : fraction < 0 ? 15000 : 8000;
          if (now-last > idleLimit || now-started > duration+25000+(finishing ? 35000 : 0))
            control.abort(new Error('Video rendering stalled. Keep this tab open and retry.'));
        },500);
      });
      return await Promise.race([run(control.signal,progress,recovery),timeout]);
    } catch (error) {
      if (signal?.aborted || recovery || (typeof document !== 'undefined' && document.hidden)) throw error;
      console.warn('Retrying local render in compatibility mode',error);
      report?.(0,'rendering');
    } finally {
      clearInterval(timer);
      signal?.removeEventListener('abort',cancel);
    }
  }
  throw new Error('Export unavailable.');
  } finally {
    finished = true;
    void lock?.release().catch(()=>{});
  }
}

export function recordFrames(options: {
  recorder: MediaRecorder; duration: number; signal: AbortSignal; progress: Progress;
  clock: () => number; paint: (ms:number)=>void; cleanup: ()=>void;
  play?: ()=>Promise<void>;
  requestFrame?: ()=>void;
}) {
  const {recorder,duration,signal,progress,clock,paint,cleanup,play,requestFrame} = options;
  return new Promise<void>((resolve,reject)=>{
    let done=false, stopping=false, frame=0, previous=-100, reported=-100;
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: unknown) => {
      if (done) return;
      done=true;
      cancelAnimationFrame(frame);
      clearTimeout(stopTimer);
      signal.removeEventListener('abort',abort);
      recorder.onstop=null;
      recorder.onerror=null;
      try { if (recorder.state !== 'inactive') recorder.stop(); } catch {}
      try { cleanup(); } catch (e) { console.warn('Export cleanup',e); }
      if (error) reject(error); else resolve();
    };
    const abort = () => finish(signal.reason || new Error('Export cancelled.'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort',abort,{once:true});
    recorder.onerror=()=>finish(new Error('Recording interrupted. Please retry.'));
    recorder.onstop=()=>finish(stopping ? undefined : new Error('Recording ended early.'));
    const tick = () => {
      if (done || stopping) return;
      try {
        const elapsed=clock();
        if (!Number.isFinite(elapsed)) throw new Error('Invalid playback clock.');
        const t=Math.min(duration,Math.max(0,elapsed));
        if (t-previous >= 31 || (t===duration && previous<duration)) {
          paint(t);
          requestFrame?.();
          previous=t;
          if (t-reported>=100) { progress(t/duration,'rendering'); reported=t; }
        }
        if (elapsed>=duration) {
          stopping=true;
          progress(1,'checking_video');
          // Let the browser encoder capture the final painted frame + audio tail,
          // then stop directly (calling requestData() right before stop() splits headers
          // in Chromium/Safari and causes truncated ~1s files).
          stopTimer = setTimeout(() => {
            if (done) return;
            try {
              if (recorder.state === 'recording') {
                recorder.stop();
              } else {
                finish();
              }
            } catch (error) { finish(error); }
          }, 350);
          return;
        }
        frame=requestAnimationFrame(tick);
      } catch (error) { finish(error); }
    };
    try {
      // Do NOT pass a small timeslice (e.g. 500ms): fragmented MediaRecorder chunks
      // frequently break duration metadata so players stop after ~1 second.
      recorder.start();
      if (play) void play().catch(finish);
      frame=requestAnimationFrame(tick);
    } catch (error) { finish(error); }
  });
}
