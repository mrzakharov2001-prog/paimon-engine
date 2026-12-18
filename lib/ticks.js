'use strict';
// Расписание ударов навыков и взрывов из overrides/ticks.json
const fs = require('fs');
const path = require('path');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'overrides', 'ticks.json'), 'utf8')).characters;

const byC = (list, c) => list.filter((x) => x.fromC <= c).pop().frames;

// → [{ hit, frame }] по возрастанию кадра; triggered-части не входят (см. triggeredWaves)
function schedule(id, talent, constellation = 0) {
  const parts = (data[id] && data[id][talent]) || null;
  if (!parts) throw new Error(`${id}: нет разметки ${talent}`);
  const out = [];
  for (const p of parts) {
    if (p.kind === 'fixed') p.frames.forEach((frame) => out.push({ hit: p.hit, frame }));
    else if (p.kind === 'periodic') {
      const window = byC(p.window, constellation);
      for (let t = p.first; p.inclusive ? t - p.window_start <= window : t - p.window_start < window; t += p.interval) {
        out.push({ hit: p.hit, frame: t });
      }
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
module.exports = { schedule, triggeredWaves, has };
