// Song recognition through Shazam's public recognition endpoint.
//
// Shazam takes a compact "signature" of the audio, not the audio itself: the loudest spectral peaks over time,
// in four frequency bands. This file builds that signature from 16 kHz mono PCM and asks Shazam what it is.
// The signature format was worked out publicly (the SongRec project documents it); this is an independent implementation.

const N = 2048; // FFT size
const HOP = 128; // samples between FFTs
const BINS = N / 2 + 1;
const RATE = 16000;

const WINDOW = Float64Array.from({ length: N }, (_v, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 1)) / (N + 1)));
const REV = Uint16Array.from({ length: N }, (_v, i) => {
  let r = 0;
  for (let b = 0; b < 11; b++) r |= ((i >> b) & 1) << (10 - b);
  return r;
});
const COS = Float64Array.from({ length: N / 2 }, (_v, i) => Math.cos((2 * Math.PI * i) / N));
const SIN = Float64Array.from({ length: N / 2 }, (_v, i) => Math.sin((2 * Math.PI * i) / N));

/** In-place radix-2 FFT of N points. */
function fft(re, im) {
  for (let i = 0; i < N; i++) {
    const j = REV[i];
    if (j > i) {
      const t = re[i];
      re[i] = re[j];
      re[j] = t;
    }
  }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1;
    const step = N / size;
    for (let start = 0; start < N; start += size) {
      for (let k = 0; k < half; k++) {
        const c = COS[k * step];
        const s = SIN[k * step];
        const a = start + k;
        const b = a + half;
        const xr = re[b] * c + im[b] * s;
        const xi = im[b] * c - re[b] * s;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

const level = (v) => Math.max(Math.log(v), 1 / 64) * 1477.3 + 6144;

/** The spectral peaks of the clip, grouped into Shazam's four frequency bands (250–520, 520–1450, 1450–3500, 3500–5500 Hz). */
function findPeaks(samples) {
  const ring = new Float64Array(N);
  let ringPos = 0;
  const spectra = Array.from({ length: 256 }, () => new Float32Array(BINS));
  const spread = Array.from({ length: 256 }, () => new Float32Array(BINS));
  let pos = 0; // next slot in both rings (they advance together)
  let done = 0;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const peaks = [[], [], [], []];

  for (let off = 0; off + HOP <= samples.length; off += HOP) {
    for (let i = 0; i < HOP; i++) ring[ringPos + i] = samples[off + i];
    ringPos = (ringPos + HOP) % N;
    for (let i = 0; i < N; i++) {
      re[i] = ring[(ringPos + i) % N] * WINDOW[i];
      im[i] = 0;
    }
    fft(re, im);
    const now = spectra[pos];
    for (let i = 0; i < BINS; i++) now[i] = Math.max((re[i] * re[i] + im[i] * im[i]) / 131072, 1e-10);

    // Spread each peak over its neighbours in frequency, then back over the previous few frames.
    const sp = spread[pos];
    sp.set(now);
    for (let i = 0; i <= BINS - 3; i++) sp[i] = Math.max(sp[i], sp[i + 1], sp[i + 2]);
    for (const back of [1, 3, 6]) {
      const former = spread[(pos - back) & 255];
      for (let i = 0; i < BINS; i++) if (sp[i] > former[i]) former[i] = sp[i];
    }
    pos = (pos + 1) & 255;
    done++;
    if (done < 46) continue;

    // A frame 46 back is a peak where it stands above everything around it, in frequency and in time.
    const frame = spectra[(pos - 46) & 255];
    const around = spread[(pos - 49) & 255];
    for (let bin = 10; bin <= 1014; bin++) {
      const v = frame[bin];
      if (v < 1 / 64 || v < around[bin - 1]) continue;
      let max = 0;
      for (const o of [-10, -7, -4, -3, 1, 2, 5, 8]) max = Math.max(max, around[bin + o]);
      if (v <= max) continue;
      for (const o of [-53, -45, 165, 172, 179, 186, 193, 200, 214, 221, 228, 235, 242, 249]) max = Math.max(max, spread[(pos + o) & 255][bin - 1]);
      if (v <= max) continue;

      const mag = level(v);
      const before = level(frame[bin - 1]);
      const after = level(frame[bin + 1]);
      const curve = mag * 2 - before - after;
      if (!(curve > 0)) continue;
      const fine = bin * 64 + Math.trunc(((after - before) * 32) / curve);
      const hz = Math.trunc((fine * RATE) / 2 / 1024 / 64);
      const band = hz < 250 || hz > 5500 ? -1 : hz < 520 ? 0 : hz < 1450 ? 1 : hz < 3500 ? 2 : 3;
      if (band < 0) continue;
      peaks[band].push({ pass: done - 46, mag: Math.trunc(mag) & 0xffff, bin: fine & 0xffff });
    }
  }
  return peaks;
}

const CRC = Uint32Array.from({ length: 256 }, (_v, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Shazam's binary signature for a clip of 16 kHz mono 16-bit samples. */
export function signature(samples) {
  const peaks = findPeaks(samples);
  const parts = [];
  peaks.forEach((list, band) => {
    if (!list.length) return;
    const bytes = [];
    let last = 0;
    for (const p of list) {
      if (p.pass - last >= 255) {
        bytes.push(0xff, p.pass & 0xff, (p.pass >> 8) & 0xff, (p.pass >> 16) & 0xff, (p.pass >>> 24) & 0xff);
        last = p.pass;
      }
      bytes.push(p.pass - last, p.mag & 0xff, p.mag >> 8, p.bin & 0xff, p.bin >> 8);
      last = p.pass;
    }
    const pad = (4 - (bytes.length % 4)) % 4;
    const block = Buffer.alloc(8 + bytes.length + pad);
    block.writeUInt32LE(0x60030040 + band, 0);
    block.writeUInt32LE(bytes.length, 4);
    Buffer.from(bytes).copy(block, 8);
    parts.push(block);
  });
  const body = Buffer.concat(parts);
  const out = Buffer.alloc(48 + 8 + body.length);
  out.writeUInt32LE(0xcafe2580, 0);
  out.writeUInt32LE(8 + body.length, 8);
  out.writeUInt32LE(0x94119c00, 12);
  out.writeUInt32LE((3 << 27) >>> 0, 28); // 3 = 16 kHz
  out.writeUInt32LE(Math.trunc(samples.length + RATE * 0.24), 40);
  out.writeUInt32LE((15 << 19) + 0x40000, 44);
  out.writeUInt32LE(0x40000000, 48);
  out.writeUInt32LE(8 + body.length, 52);
  body.copy(out, 56);
  out.writeUInt32LE(crc32(out.subarray(8)), 4);
  return { bytes: out, count: peaks.reduce((n, l) => n + l.length, 0) };
}

const uuid = () => crypto.randomUUID().toUpperCase();

/** Ask Shazam what a clip is. Resolves to the matched song, or null when it doesn't recognise it. */
export async function shazam(samples) {
  const sig = signature(samples);
  if (sig.count < 20) return null; // silence, or far too quiet to tell
  const url = `https://amp.shazam.com/discovery/v5/en/US/iphone/-/tag/${uuid()}/${uuid()}?sync=true&webv3=true&sampling=true&connected=&shazamapiversion=v3&sharehub=true&video=v3`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'X-Shazam-Platform': 'IPHONE', 'X-Shazam-AppVersion': '14.1.0', Accept: '*/*', 'Content-Type': 'application/json', 'Accept-Language': 'en', 'User-Agent': 'Shazam/3685 CFNetwork/1485 Darwin/23.1.0' },
    body: JSON.stringify({
      timezone: 'Europe/London',
      signature: { uri: `data:audio/vnd.shazam.sig;base64,${sig.bytes.toString('base64')}`, samplems: Math.round((samples.length / RATE) * 1000) },
      timestamp: Date.now(),
      context: {},
      geolocation: {},
    }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw new Error(`Shazam responded ${res.status}`);
  const data = await res.json();
  const t = data?.track;
  if (!data?.matches?.length || !t?.title) return null;
  const meta = t.sections?.find((s) => s.type === 'SONG')?.metadata || [];
  return {
    title: t.title,
    artist: t.subtitle || '',
    album: meta.find((m) => m.title === 'Album')?.text || '',
    thumb: t.images?.coverarthq || t.images?.coverart || '',
    year: meta.find((m) => m.title === 'Released')?.text || '',
    isrc: t.isrc || '',
    engine: 'Shazam',
  };
}

/** The same clip sent to AudD as a WAV file, for when Shazam doesn't know it. AudD allows a few requests a day without an account. */
export async function audd(samples) {
  const pcm = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  const form = new FormData();
  form.append('file', new Blob([head, pcm], { type: 'audio/wav' }), 'clip.wav');
  const res = await fetch('https://api.audd.io/', { method: 'POST', body: form, signal: AbortSignal.timeout(12000) });
  const data = await res.json().catch(() => null);
  if (data?.status !== 'success') throw new Error(data?.error?.error_message || 'AudD is unavailable');
  const r = data.result;
  return r?.title ? { title: r.title, artist: String(r.artist || '').replace(/;/g, ', '), album: r.album || '', thumb: '', year: String(r.release_date || '').slice(0, 4), isrc: '', engine: 'AudD' } : null;
}
