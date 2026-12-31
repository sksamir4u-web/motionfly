// HyperFrames core 0.10.84, Apache-2.0. Tree-shaken audioAnalysis and beats/beatDetection. See public/licenses/hyperframes.txt.

// toolscheck/package/dist/audioSteps.js
function finish(steps) {
  for (; ; ) {
    const next = steps.next();
    if (next.done)
      return next.value;
  }
}

// toolscheck/package/dist/fft.js
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1)
      j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

// toolscheck/package/dist/audioPitch.js
var PITCH_RATE = 8e3;
var LOW_HZ = 70;
var HIGH_HZ = 500;
var MIN_LAG = Math.floor(PITCH_RATE / HIGH_HZ);
var MAX_LAG = Math.ceil(PITCH_RATE / LOW_HZ);

// toolscheck/package/dist/audioResample.js
var ZERO_CROSSINGS = 8;
var STEPS_PER_CROSSING = 256;
var KERNEL = Float64Array.from({ length: ZERO_CROSSINGS * STEPS_PER_CROSSING + 2 }, (_, i) => {
  const x = i / STEPS_PER_CROSSING;
  if (x >= ZERO_CROSSINGS)
    return 0;
  const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
  return sinc * (0.5 + 0.5 * Math.cos(Math.PI * x / ZERO_CROSSINGS));
});

// toolscheck/package/dist/audioRhythm.js
var ANALYSIS_RATE = 22050;
var CHROMA_SIZE = 4096;
var PITCH_CLASS = Array.from({ length: CHROMA_SIZE / 2 }, (_, bin) => {
  const hz = bin * ANALYSIS_RATE / CHROMA_SIZE;
  if (hz < 55 || hz > 2e3)
    return -1;
  return ((Math.round(12 * Math.log2(hz / 440)) + 9) % 12 + 12) % 12;
});
var CHROMA_REACH_SECONDS = CHROMA_SIZE / 2 / ANALYSIS_RATE;

// toolscheck/package/dist/audioSections.js
var KERNEL_BLOCKS = 16;
var CHECKERBOARD = (() => {
  const offsets = Array.from({ length: 2 * KERNEL_BLOCKS }, (_, k) => k - KERNEL_BLOCKS);
  const taper = (k) => Math.exp(-0.5 * (((k < 0 ? -k - 1 : k) + 0.5) / (KERNEL_BLOCKS / 2)) ** 2);
  return offsets.map((a) => offsets.map((b) => (a < 0 === b < 0 ? 1 : -1) * taper(a) * taper(b)));
})();

// toolscheck/package/dist/audioAnalysis.js
function energyMix(signal) {
  return finish(energyMixSteps(signal));
}
var MIX_SAMPLES_PER_STEP = 65536;
function* energyMixSteps(signal) {
  const [first, ...rest] = signal.channels;
  if (!first)
    return new Float32Array(0);
  if (!rest.length)
    return first;
  const mixed = new Float32Array(first.length);
  for (let start = 0; start < mixed.length; start += MIX_SAMPLES_PER_STEP) {
    const end = Math.min(mixed.length, start + MIX_SAMPLES_PER_STEP);
    energyMixInto(signal.channels, start, end, mixed.subarray(start, end));
    yield;
  }
  return mixed;
}
function energyMixInto(channels, from, to, into) {
  const scale = 1 / channels.length;
  into.fill(0, 0, to - from);
  for (const channel of channels)
    for (let i = from; i < to; i++)
      into[i - from] += channel[i] * channel[i];
  for (let i = 0; i < to - from; i++)
    into[i] = Math.sqrt(into[i] * scale);
}
var hopSamples = (sampleRate, hopMs) => Math.max(1, Math.round(sampleRate * hopMs / 1e3));
var round = (t) => Math.round(t * 1e4) / 1e4;
function rmsFrames(signal, hopMs, windowMs) {
  const [first, ...rest] = signal.channels;
  if (!first)
    return [];
  const hop = hopSamples(signal.sampleRate, hopMs);
  const half = Math.max(1, Math.round(signal.sampleRate * windowMs / 2e3));
  const block = rest.length ? new Float32Array(Math.min(first.length, MIX_SAMPLES_PER_STEP + 2 * half)) : first;
  let blockStart = 0;
  let blockEnd = rest.length ? 0 : first.length;
  const frames = [];
  for (let center = 0; center < first.length; center += hop) {
    const from = Math.max(0, center - half);
    const to = Math.min(first.length, center + half);
    if (to > blockEnd) {
      const kept = Math.max(0, blockEnd - from);
      block.copyWithin(0, from - blockStart, blockEnd - blockStart);
      blockStart = from;
      const end = Math.min(first.length, from + block.length);
      energyMixInto(signal.channels, from + kept, end, block.subarray(kept));
      blockEnd = end;
    }
    let sum = 0;
    for (let i = from - blockStart; i < to - blockStart; i++)
      sum += block[i] * block[i];
    frames.push(to > from ? Math.sqrt(sum / (to - from)) : 0);
  }
  return frames;
}
var windowSizeFor = (sampleRate, seconds) => 2 ** Math.round(Math.log2(sampleRate * seconds));
var fftSizeFor = (sampleRate) => windowSizeFor(sampleRate, 0.023);
function bandBins(sampleRate, size, band) {
  const binHz = sampleRate / size;
  const low = Math.max(1, Math.floor((band?.[0] ?? 0) / binHz));
  return [low, Math.max(low, Math.min(size / 2, Math.ceil((band?.[1] ?? sampleRate / 2) / binHz)))];
}
function loadFrame(samples, center, window, re, im) {
  const first = center - window.length / 2;
  for (let i = 0; i < window.length; i++) {
    const at = first + i;
    re[i] = at >= 0 && at < samples.length ? samples[at] * window[i] : 0;
    im[i] = 0;
  }
}
function forEachMeanSpectrum(signal, hopMs, band, visit) {
  const sampleCount = signal.channels[0]?.length ?? 0;
  if (sampleCount === 0)
    return;
  const size = fftSizeFor(signal.sampleRate);
  const hop = hopSamples(signal.sampleRate, hopMs);
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
  const [low, high] = bandBins(signal.sampleRate, size, band);
  const bins = high - low;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const mixed = new Float64Array(bins);
  const scale = signal.channels.length || 1;
  let frameIndex = 0;
  for (let center = 0; center < sampleCount; center += hop) {
    mixed.fill(0);
    for (const channel of signal.channels) {
      loadFrame(channel, center, window, re, im);
      fft(re, im);
      for (let k = low; k < high; k++)
        mixed[k - low] += Math.hypot(re[k], im[k]);
    }
    for (let b = 0; b < bins; b++)
      mixed[b] /= scale;
    visit(mixed, frameIndex);
    frameIndex += 1;
  }
}
function noveltyCurve(signal, method, hopMs, band) {
  if (method === "energy") {
    const rms = rmsFrames(signal, hopMs, hopMs * 2);
    return rms.map((value, i) => Math.max(0, value - (rms[i - 1] ?? 0)));
  }
  const sampleCount = signal.channels[0]?.length ?? 0;
  const lastWhole = Math.floor((sampleCount - fftSizeFor(signal.sampleRate) / 2) / hopSamples(signal.sampleRate, hopMs));
  const curve = [];
  let previous = null;
  forEachMeanSpectrum(signal, hopMs, band, (frame, i) => {
    if (!previous) {
      previous = new Float64Array(frame.length);
      for (let k = 0; k < frame.length; k++)
        previous[k] = Math.log1p(100 * frame[k]);
      curve.push(0);
      return;
    }
    if (i > lastWhole) {
      curve.push(0);
      return;
    }
    let flux = 0;
    for (let k = 0; k < frame.length; k++) {
      const current = Math.log1p(100 * frame[k]);
      flux += Math.max(0, current - previous[k]);
      previous[k] = current;
    }
    curve.push(flux);
  });
  return curve;
}
function isOnsetPeak(curve, i, gap, context, top) {
  const value = curve[i];
  let sum = 0;
  let count = 0;
  for (let j = Math.max(0, i - context); j <= Math.min(curve.length - 1, i + context); j++) {
    if (Math.abs(j - i) <= gap && curve[j] > value)
      return false;
    sum += curve[j];
    count++;
  }
  return value >= sum / count + 0.05 * top;
}
function maxInArray(values, initial) {
  let max = initial;
  for (let i = 0; i < values.length; i++) {
    max = Math.max(max, values[i]);
  }
  return max;
}
function onsets(signal, options = {}) {
  const { method = "spectral-flux", band, threshold = 0.1, minGapMs = 30, hopMs = 5 } = options;
  const curve = noveltyCurve(signal, method, hopMs, band);
  const top = maxInArray(curve, 0);
  if (top <= 0)
    return { method, events: [] };
  const gap = Math.max(1, Math.round(minGapMs / hopMs));
  const context = Math.max(gap, Math.round(100 / hopMs));
  const hopSeconds = hopSamples(signal.sampleRate, hopMs) / signal.sampleRate;
  const events = [];
  for (let i = 0; i < curve.length; i++) {
    const strength = curve[i] / top;
    if (strength < threshold || !isOnsetPeak(curve, i, gap, context, top))
      continue;
    const onset = { t: round(i * hopSeconds), strength: round(strength) };
    const last = events[events.length - 1];
    if (!last || onset.t - last.t >= minGapMs / 1e3)
      events.push(onset);
    else if (onset.strength > last.strength)
      events[events.length - 1] = onset;
  }
  return { method, events };
}
var TRUE_PEAK_OVERSAMPLE = 4;
var TRUE_PEAK_TAPS = 12;
var TRUE_PEAK_KERNELS = Array.from({ length: TRUE_PEAK_OVERSAMPLE - 1 }, (_, phase) => {
  const offset = (phase + 1) / TRUE_PEAK_OVERSAMPLE;
  return Float64Array.from({ length: 2 * TRUE_PEAK_TAPS }, (_2, tap) => {
    const x = tap - TRUE_PEAK_TAPS + 1 - offset;
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    return sinc * (0.5 + 0.5 * Math.cos(Math.PI * x / TRUE_PEAK_TAPS));
  });
});

// toolscheck/package/dist/audioDecode.js
var PEAK_BYTES_PER_SECOND = 48e3 * 2 * 4 * 2;
var DECODE_PEAK_BUDGET_BYTES = 1.5 * 1024 ** 3;
var UNREAD_LENGTH_MAX_BYTES = DECODE_PEAK_BUDGET_BYTES / PEAK_BYTES_PER_SECOND * 1e3;

// toolscheck/package/dist/beats/beatDetection.js
var STRENGTH_WINDOW_S = 0.05;
function computeRmsAt(channelData, sampleRate, time) {
  const halfWindow = Math.floor(sampleRate * STRENGTH_WINDOW_S);
  const center = Math.floor(time * sampleRate);
  const start = Math.max(0, center - halfWindow);
  const end = Math.min(channelData.length, center + halfWindow);
  let sum = 0;
  for (let i = start; i < end; i++) {
    const s = channelData[i] ?? 0;
    sum += s * s;
  }
  return Math.sqrt(sum / Math.max(end - start, 1));
}
export {
  computeRmsAt,
  energyMix,
  onsets
};
