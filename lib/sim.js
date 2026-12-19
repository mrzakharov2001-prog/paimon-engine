'use strict';
// Ядро симулятора ротации: последовательность действий -> удары по кадрам -> суммарный урон и DPS.
// Энергия: step.particles = число частиц (стихия персонажа действия), step.energy = плоская энергия; ER берётся из stats.er (1 = 100%).
// Не делает: реакции между героями, автоприменение баффов (они задаются в team[i].buffs), сами числа частиц навыков (нет в БД).
const calc = require('./calc');
const ticks = require('./ticks');
const fx = require('./effects');
const { AuraTracker } = require('./aura');

// team: [{ id, stats, buffs, gear: { weapon: {id, refine}, artifacts: {setId: штук} }, auras: true в opts (реакции по ауре врага: vaporize/melt/aggravate/spread в ударе, overloaded/superconduct/electroCharged/bloom/burning/swirl отдельными ударами; step.gauge — единицы применения, по умолчанию 1), timed: true (эффекты с триггером и длительностью включаются действиями ротации, со стаками), debuffs: true (эффекты на врага от персонажа и снаряжения), charEffects: true (постоянные эффекты персонажа и созвездий), include(e) для условных, level (уровень таланта), constellation, charLevel, element }]
// rotation: [{ char: индекс или id, action: 'normal1'..|'skill'|'burst', buffs? }]
// opts: { enemy, db, tickParams: { id: { skill: {params,variant} } } }
function simulate(team, rotation, opts = {}) {
  const db = opts.db || calc.loadDb();
  const enemy = opts.enemy || {};
  const events = [];
  const transformative = [];
  const skipped = [];
  const warnings = [];
  const costOf = (m) => { const c = db.combat[m.id]; return (c && c.energyCost && c.energyCost.burst) || 0; };
  const own = team.map((m) => (m.charEffects ? fx.characterBonuses({ id: m.id, constellation: m.constellation || 0, include: m.include }) : null));
  const shared = fx.teamBonuses(own);
  const bonus = team.map((m, j) => (m.gear || m.charEffects ? fx.mergeBonuses(own[j], shared[j], m.gear ? fx.gearBonuses({ ...m.gear, include: m.include || m.gear.include }) : null) : null));
  const final = team.map((m, j) => (bonus[j] ? fx.applyBonuses(m.stats, bonus[j]) : m.stats));
  bonus.forEach((b, j) => b && b.skipped.length && warnings.push(`${team[j].id}: не учтено ${b.skipped.join('; ')}`));
  const debuffs = team.map((m) => (m.debuffs ? fx.enemyDebuffs({ id: m.id, constellation: m.constellation || 0, include: m.include, weapon: m.gear && m.gear.weapon, artifacts: m.gear && m.gear.artifacts }) : null)).filter(Boolean);
  debuffs.forEach((d) => d.skipped.length && warnings.push(...d.skipped));
  const timed = team.map((m) => (m.timed ? fx.timedEffects({ id: m.id, constellation: m.constellation || 0, weapon: m.gear && m.gear.weapon, artifacts: m.gear && m.gear.artifacts }).map((t) => ({ t, starts: [] })) : []));
  const dynamicFor = (j, frame) => {
    const parts = [];
    timed.forEach((list, owner) => list.forEach(({ t, starts }) => {
      const applies = t.target === 'party' || (t.target === 'others' && owner !== j) || (t.target === 'self' && owner === j);
      if (!applies) return;
      const live = starts.filter((f) => frame >= f && frame < f + t.duration * 60).length;
      if (live) parts.push(fx.effectToBonuses(t, Math.min(live, t.maxStacks)));
    }));
    return parts;
  };
  const aura = opts.auras ? new AuraTracker() : null;
  const energy = team.map((m) => (opts.fullEnergy ? costOf(m) : 0));
  const PARTICLE = { same: 3, other: 1, clear: 2 };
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
    if (timed.some((l) => l.length) && hits.length) {
      const tags = fx.ACTION_TAGS(step.action);
      const first = cursor + Math.min(...hits.map((h) => h.frame));
      timed.forEach((list) => list.forEach(({ t, starts }) => { if (t.events.some((x) => tags.includes(x))) starts.push(first); }));
    }
    for (const h of hits) {
      const buffs = { ...(m.buffs || {}), ...(step.buffs || {}) };
      const dyn = timed.length ? dynamicFor(idx, cursor + h.frame) : [];
      const eff = dyn.length ? fx.mergeBonuses(bonus[idx] || fx.mergeBonuses(), ...dyn) : bonus[idx];
      const args = { id: m.id, talent, hit: h.row, level: m.level || 9, constellation: m.constellation || 0,
        charLevel: m.charLevel || 90, stats: dyn.length ? fx.applyBonuses(m.stats, eff) : final[idx], buffs, enemy, element: m.element, reaction: step.reaction, db };
      let d = calc.hitDamage(args);
      if (eff || debuffs.length) {
        if (eff) buffs.dmgBonus = (buffs.dmgBonus || 0) + fx.dmgBonusFor(eff, talent, d.element);
        buffs.resShred = (buffs.resShred || 0) + debuffs.reduce((a, x) => a + fx.resFor(x, d.element), 0);
        buffs.defReduction = (buffs.defReduction || 0) + debuffs.reduce((a, x) => a + x.defShred, 0);
        buffs.defIgnore = (buffs.defIgnore || 0) + debuffs.reduce((a, x) => a + fx.defIgnoreFor(x, talent), 0);
        d = calc.hitDamage({ ...args, buffs });
      }
      let reaction = step.reaction;
      if (aura) {
        const res = aura.hit({ frame: cursor + h.frame, element: d.element, gauge: step.gauge || 1, source: m.id });
        if (res.reaction && !reaction) {
          reaction = res.reaction;
          d = calc.hitDamage({ ...args, buffs, reaction });
        }
        for (const t of res.transformative) {
          if (t.reaction === 'crystallize') continue; // щит, урона нет
          const tr = calc.transformativeDamage({ reaction: t.reaction, element: t.element, charLevel: m.charLevel || 90, em: args.stats.em || 0,
            reactionBonus: buffs.reactionBonus || 0, resShred: buffs.resShred || 0, enemy, db });
          transformative.push({ frame: cursor + h.frame, char: m.id, action: step.action, hit: t.reaction, reaction: t.reaction, average: tr, nonCrit: tr, crit: tr });
        }
      }
      events.push({ frame: cursor + h.frame, char: m.id, action: step.action, hit: h.row.name, reaction: reaction || null, average: d.average, nonCrit: d.nonCrit, crit: d.crit });
    }
    if (step.action === 'burst') {
      const cost = costOf(m);
      if (cost && energy[idx] + 1e-9 < cost) warnings.push(`шаг ${i} ${m.id}: энергии ${energy[idx].toFixed(1)} из ${cost}`);
      energy[idx] = 0;
    }
    if (step.particles || step.energy) {
      team.forEach((t, j) => {
        const same = (db.characters[m.id] || {}).element === (db.characters[t.id] || {}).element;
        const per = step.particleElement === 'clear' ? PARTICLE.clear : same ? PARTICLE.same : PARTICLE.other;
        const gain = ((step.particles || 0) * per * (j === idx ? 1 : 0.6) + (j === idx ? step.energy || 0 : 0)) * ((t.stats && t.stats.er) || 1);
        const cap = costOf(t) || Infinity;
        energy[j] = Math.min(energy[j] + gain, cap);
      });
    }
    const last = i === rotation.length - 1;
    cursor += last ? timing.frames : timing.cancel;
  });
  events.push(...transformative);
  events.sort((a, b) => a.frame - b.frame);
  const end = Math.max(cursor, ...events.map((e) => e.frame));
  const total = events.reduce((s, e) => s + e.average, 0);
  const perChar = {};
  for (const e of events) perChar[e.char] = (perChar[e.char] || 0) + e.average;
  return { events, skipped, warnings, energy: Object.fromEntries(team.map((m, j) => [m.id, energy[j]])), frames: end, seconds: end / 60, total, dps: end ? total / (end / 60) : 0, perChar };
}

module.exports = { simulate };
