import { AUDIO_ENGINE as C } from '../data/audio.js';
import { soundHash } from './director.js';

/** One offline render at a time, at most two waiting jobs; every output is a mono spatial stem. */
export function createBedRenderer(mixer) {
  let generation = 0, disposed = false, running = false;
  const queue = [], ready = new Map(), rmsCache = new WeakMap();
  const stats = { renderMs: 0, maxRenderMs: 0, bytes: 0, misses: 0, stale: 0, failures: 0, rendered: 0 };
  const rms = buffer => {
    if (rmsCache.has(buffer)) return rmsCache.get(buffer);
    const samples = buffer.getChannelData(0); let energy = 0;
    for (let i = 0; i < samples.length; i += 16) energy += samples[i] ** 2;
    const value = Math.sqrt(energy / Math.ceil(samples.length / 16)); rmsCache.set(buffer, value); return value;
  };
  async function pump() {
    if (running || disposed || !queue.length) return;
    running = true;
    const job = queue.shift(), token = generation, began = performance.now();
    try {
      if (!job.zones.length) {
        ready.set(job.key, { ...job, stems: [], bytes: 0 });
      } else {
        const Offline = globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext;
        if (!Offline) throw new Error('OfflineAudioContext unavailable');
        const rate = mixer.sampleRate, length = Math.ceil((C.blockSeconds + C.overlap) * rate);
        const context = new Offline(job.zones.length, length, rate);
        const merger = context.createChannelMerger(job.zones.length); merger.connect(context.destination);
        for (let channel = 0; channel < job.zones.length; channel++) {
          const zone = job.zones[channel], filter = context.createBiquadFilter();
          filter.type = 'lowpass'; filter.frequency.value = 1800; filter.Q.value = 0.3;
          filter.connect(merger, 0, channel);
          const entries = zone.entries.filter(e => mixer.variants(e.kind, true).length);
          const weight = entries.reduce((sum, e) => sum + e.count, 0);
          const elements = Math.min(Math.floor(C.maxElementsPerBlock / job.zones.length), Math.max(4, Math.ceil(8 + Math.log1p(zone.density) * 3)));
          for (let i = 0; i < elements && weight > 0; i++) {
            const random = n => soundHash(`${job.key}/${zone.key}/${i}/${n}`, job.seed);
            let pick = random(1) * weight, entry = entries.at(-1);
            for (const candidate of entries) { pick -= candidate.count; if (pick <= 0) { entry = candidate; break; } }
            const variants = mixer.variants(entry.kind, true), buffer = variants[Math.floor(random(2) * variants.length)];
            const source = context.createBufferSource(), gain = context.createGain();
            source.buffer = buffer; source.playbackRate.value = 0.96 + random(3) * 0.08;
            // Each grain belongs to a tick with real activity. No marching in silent intervals.
            const first = Math.max(0, (entry.tick - job.startTick) / job.tickRate);
            const last = Math.min(C.blockSeconds, (entry.tick + 1 - job.startTick) / job.tickRate);
            if (last <= first) continue;
            const at = first + random(4) * (last - first);
            const duration = Math.min(buffer.duration / source.playbackRate.value, entry.moving ? last - at : C.blockSeconds + C.overlap - at, 0.65);
            if (duration < 0.012) continue;
            const amplitude = Math.min(2, 0.09 / Math.max(0.025, rms(buffer))) * 0.8 / Math.sqrt(elements / 4);
            gain.gain.setValueAtTime(0, at);
            gain.gain.linearRampToValueAtTime(amplitude, at + Math.min(0.04, duration / 3));
            gain.gain.setValueAtTime(amplitude, at + duration * 0.6);
            gain.gain.linearRampToValueAtTime(0, at + duration);
            source.connect(gain); gain.connect(filter); source.start(at); source.stop(at + duration);
          }
        }
        const rendered = await context.startRendering();
        if (disposed || token !== generation) { stats.stale++; return; }
        const stems = job.zones.map((zone, channel) => {
          const buffer = context.createBuffer(1, length, rate); buffer.copyToChannel(rendered.getChannelData(channel), 0);
          return { buffer, position: { x: zone.x, z: zone.z }, gain: zone.gain, key: zone.key };
        });
        const bytes = stems.length * length * 4;
        while (ready.size && stats.bytes + bytes > C.maxCacheBytes) remove(ready.keys().next().value);
        if (bytes <= C.maxCacheBytes) { ready.set(job.key, { ...job, stems, bytes }); stats.bytes += bytes; }
      }
      stats.rendered++; stats.renderMs = performance.now() - began; stats.maxRenderMs = Math.max(stats.maxRenderMs, stats.renderMs);
    } catch { stats.failures++; }
    finally { running = false; pump(); }
  }
  function remove(key) { const result = ready.get(key); if (result) stats.bytes -= result.bytes; ready.delete(key); return result; }
  return {
    submit(job) {
      if (disposed || ready.has(job.key) || queue.some(j => j.key === job.key)) return false;
      if (queue.length >= C.maxQueuedRenders) return false;
      queue.push(job); pump(); return true;
    },
    take(key) { const result = remove(key); if (!result) stats.misses++; return result; },
    discardBefore(tick) { for (const [key, result] of ready) if (result.startTick + result.tickRate <= tick) remove(key); },
    reset() { generation++; queue.length = 0; ready.clear(); stats.bytes = 0; },
    getStats: () => ({ ...stats, queued: queue.length, running, cached: ready.size }),
    dispose() { disposed = true; generation++; queue.length = 0; ready.clear(); stats.bytes = 0; },
  };
}
