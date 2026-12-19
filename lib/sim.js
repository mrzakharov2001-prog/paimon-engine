'use strict';
// Ядро симулятора ротации: последовательность действий -> удары по кадрам -> суммарный урон и DPS.
// Не делает: энергию, частицы, реакции между героями, автоприменение баффов (они задаются в team[i].buffs).
const calc = require('./calc');
const ticks = require('./ticks');

// team: [{ id, stats, buffs, level (уровень таланта), constellation, charLevel, element }]
// rotation: [{ char: индекс или id, action: 'normal1'..|'skill'|'burst', buffs? }]
// opts: { enemy, db, tickParams: { id: { skill: {params,variant} } } }
function simulate(team, rotation, opts = {}) {
  const db = opts.db || calc.loadDb();
  const enemy = opts.enemy || {};
  const events = [];
  const skipped = [];
  let cursor = 0;
  rotation.forEach((step, i) => {
    const idx = typeof step.char === 'number' ? step.char : team.findIndex((m) => m.id === step.char);
    const m = team[idx];
    if (!m) throw new Error(`шаг ${i}: нет персонажа ${step.char}`);
    const frames = db.frames[m.id];
    if (!frames) throw new Error(`${m.id}: нет таймингов`);
    const nm = /^normal(\d+)$/.exec(step.action);
    const timing = nm ? (frames.normal || [])[nm[1] - 1] : frames[step.action];
    if (!timing) throw new Error(`${m.id}: нет таймингов для ${step.action}`);
    const talent = nm ? 'normal' : step.action;
    const rows = ((db.hits[m.id] && db.hits[m.id].talents[talent]) || []).filter((r) => r.type === 'damage');
    const hits = []; // [{ row, frame }]
    if (nm) {
      const row = rows.find((r) => r.name === `${nm[1]}-Hit DMG`) || rows[nm[1] - 1];
      if (row) hits.push({ row, frame: timing.frames });
    } else {
      let sched = null;
      try { sched = ticks.schedule(m.id, talent, m.constellation || 0, ((opts.tickParams || {})[m.id] || {})[talent]); } catch (e) { /* разметки нет */ }
      if (sched) {
        for (const t of sched) {
          const row = rows.find((r) => r.name === t.hit);
          if (row) hits.push({ row, frame: t.frame }); else skipped.push(`${m.id} ${talent}: нет строки "${t.hit}"`);
        }
      } else rows.forEach((row) => hits.push({ row, frame: timing.frames }));
    }
    for (const h of hits) {
      const buffs = { ...(m.buffs || {}), ...(step.buffs || {}) };
      const d = calc.hitDamage({ id: m.id, talent, hit: h.row, level: m.level || 9, constellation: m.constellation || 0,
        charLevel: m.charLevel || 90, stats: m.stats, buffs, enemy, element: m.element, reaction: step.reaction, db });
      events.push({ frame: cursor + h.frame, char: m.id, action: step.action, hit: h.row.name, average: d.average, nonCrit: d.nonCrit, crit: d.crit });
    }
    const last = i === rotation.length - 1;
    cursor += last ? timing.frames : timing.cancel;
  });
  events.sort((a, b) => a.frame - b.frame);
  const end = Math.max(cursor, ...events.map((e) => e.frame));
  const total = events.reduce((s, e) => s + e.average, 0);
  const perChar = {};
  for (const e of events) perChar[e.char] = (perChar[e.char] || 0) + e.average;
  return { events, skipped, frames: end, seconds: end / 60, total, dps: end ? total / (end / 60) : 0, perChar };
}

module.exports = { simulate };
