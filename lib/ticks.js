'use strict';
// Расписание ударов навыков и взрывов из overrides/ticks.json
const fs = require('fs');
const path = require('path');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'overrides', 'ticks.json'), 'utf8')).characters;

const byC = (list, c) => list.filter((x) => x.fromC <= c).pop().frames;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// opts: { params: { travel, hold, ... }, variant: 'hold' | 'c6' | ... }
// → [{ hit, frame }] по возрастанию кадра; kind 'window' даёт { hit, frame, end };
// triggered-части не входят (см. triggeredHits и triggeredWaves)
function schedule(id, talent, constellation = 0, opts = {}) {
  const parts = (data[id] && data[id][talent]) || null;
  if (!parts) throw new Error(`${id}: нет разметки ${talent}`);
  const params = opts.params || {};
  const out = [];
  for (const p of parts) {
    const v = opts.variant && p.variants ? p.variants[opts.variant] : undefined;
    if (p.kind === 'fixed') {
      const frames = Array.isArray(v) ? v : p.frames;
      frames.forEach((frame) => out.push({ hit: p.hit, frame }));
    } else if (p.kind === 'fixed_by_param') {
      const o = v && !Array.isArray(v) && typeof v === 'object' ? { ...p, ...v } : p;
      const raw = params[o.param] !== undefined ? params[o.param] : o.default;
      const val = clamp(raw, o.min, o.max);
      out.push({ hit: p.hit, frame: o.offset + val });
    } else if (p.kind === 'window') {
      if (p.frames > 0) out.push({ hit: p.hit, frame: p.start_frame, end: p.start_frame + p.frames });
    } else if (p.kind === 'periodic') {
      const window = byC(p.window, constellation);
      if (!window) continue;
      for (let t = p.first; p.inclusive ? t - p.window_start <= window : t - p.window_start < window; t += p.interval) {
        out.push({ hit: p.hit, frame: t });
      }
    }
  }
  return out.sort((a, b) => a.frame - b.frame);
}

// Попадания triggered-частей (кроме волн Син Цю) по кадрам действий игрока.
// triggerFrames — кадры срабатывания от начала действия. Учитываются окно, min_gap_frames,
// max_triggers, hit_delay / hit_delays / hit_frames_after_trigger. → [{ hit, frame }]
function triggeredHits(id, talent, constellation, triggerFrames) {
  const parts = ((data[id] && data[id][talent]) || []).filter((x) => x.kind === 'triggered' && !x.swords_per_wave);
  const out = [];
  for (const p of parts) {
    const start = p.start_frame || 0;
    const end = p.window_frames ? start + (typeof p.window_frames === 'number' ? p.window_frames : byC(p.window_frames, constellation)) : Infinity;
    const delays = p.hit_frames_after_trigger || p.hit_delays || [p.hit_delay || 0];
    const perTrigger = Array.isArray(delays) && p.hits_per_trigger === 1 ? [delays[0]] : delays;
    let last = -Infinity;
    let n = 0;
    for (const f of [...triggerFrames].sort((a, b) => a - b)) {
      if (f < start || f > end || f - last < (p.min_gap_frames || 0)) continue;
      if (p.max_triggers && n >= p.max_triggers) break;
      perTrigger.forEach((d) => out.push({ hit: p.hit, frame: f + d }));
      last = f;
      n += 1;
    }
  }
  return out.sort((a, b) => a.frame - b.frame);
}

// Волны по действиям игрока: trigger — кадры нормальных атак после начала взрыва
function triggeredWaves(id, talent, constellation, triggerFrames) {
  const p = ((data[id] && data[id][talent]) || []).find((x) => x.kind === 'triggered');
  if (!p) throw new Error(`${id}: нет triggered-разметки ${talent}`);
  const seq = constellation >= 6 && p.swords_per_wave.c6 ? p.swords_per_wave.c6 : p.swords_per_wave.default;
  const end = byC(p.duration_frames, constellation);
  const waves = [];
  let last = -Infinity;
  for (const f of [...triggerFrames].sort((a, b) => a - b)) {
    if (f > end || f - last < p.min_gap_frames) continue;
    waves.push({ hit: p.hit, frame: f, count: seq[waves.length % seq.length] });
    last = f;
  }
  return waves;
}

const has = (id, talent) => Boolean(data[id] && data[id][talent]);
module.exports = { schedule, triggeredHits, triggeredWaves, has };
