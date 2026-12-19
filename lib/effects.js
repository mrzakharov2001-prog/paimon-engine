'use strict';
// Постоянные эффекты снаряжения (mode passive из data/effect_activation.json) -> бонусы к статам и урону.
// Эффекты с trigger/condition/timed включаются явно: opts.include(effect) === true (допущение вызывающего).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const gear = JSON.parse(fs.readFileSync(path.join(root, 'overrides', 'gear_effects.json'), 'utf8'));
const passives = new Map(JSON.parse(fs.readFileSync(path.join(root, 'data', 'weapon_passives.json'), 'utf8')).map((p) => [p.weaponId, p]));

const FLAT = new Set(['EM', 'HP_flat', 'DEF_flat']);
const ELEMENTS = ['PYRO', 'HYDRO', 'ELECTRO', 'CRYO', 'ANEMO', 'GEO', 'DENDRO', 'PHYSICAL'];

// постоянный = только «простые» поля; любое другое (interval, per_enemy, value_2, ...) делает эффект условным
const PLAIN = new Set(['pc', 'kind', 'stat', 'value', 'applies', 'target', 'element', 'verified', 'source', 'data_source', 'note', 'c']);
const isPassive = (e) => Object.keys(e).every((k) => PLAIN.has(k));

// "$n" — n-е число пассивки для доработки (в % как в тексте), числа — как есть. "~"-значения не разбираются (null).
function resolveValue(v, weaponId, refine) {
  if (typeof v === 'number') return v;
  const m = /^\$(\d+)$/.exec(String(v));
  if (!m) return null;
  const p = passives.get(weaponId);
  const row = p && p.effects && p.effects[refine - 1];
  return row && row[m[1]] !== undefined ? row[m[1]] : null;
}

function emptyBonuses() {
  return { atkPct: 0, hpPct: 0, defPct: 0, em: 0, hpFlat: 0, defFlat: 0, critRate: 0, critDmg: 0, er: 0, dmg: [], skipped: [] };
}

function add(b, e, value, fromWeapon, label) {
  const v = fromWeapon && !FLAT.has(e.stat) ? value / 100 : value;
  switch (e.stat) {
    case 'ATK%': b.atkPct += v; break;
    case 'HP%': b.hpPct += v; break;
    case 'DEF%': b.defPct += v; break;
    case 'EM': b.em += v; break;
    case 'HP_flat': b.hpFlat += v; break;
    case 'DEF_flat': b.defFlat += v; break;
    case 'CRIT_RATE': b.critRate += v; break;
    case 'CRIT_DMG': b.critDmg += v; break;
    case 'ER': b.er += v; break;
    case 'ELEMENTAL_DMG': b.dmg.push({ applies: 'all', element: 'elemental', value: v }); break;
    default: {
      const m = /^([A-Z]+)_DMG$/.exec(e.stat || '');
      if (m && ELEMENTS.includes(m[1])) b.dmg.push({ applies: 'all', element: m[1].toLowerCase(), value: v });
      else b.skipped.push(`${label}: ${e.stat}`);
    }
  }
}

// gearBonuses({ weapon: { id, refine }, artifacts: { setId: pieces }, include })
function gearBonuses({ weapon, artifacts = {}, include = () => false } = {}) {
  const b = emptyBonuses();
  const take = (e) => isPassive(e) || include(e);
  if (weapon) {
    const list = gear.weapons[weapon.id];
    for (const e of Array.isArray(list) ? list : (list && list.effects) || []) {
      if (!take(e)) continue;
      const value = resolveValue(e.value, weapon.id, weapon.refine || 1);
      if (value === null) { b.skipped.push(`${weapon.id}: значение ${e.value}`); continue; }
      if (e.kind === 'stat_bonus') add(b, e, value, true, weapon.id);
      else if (e.kind === 'dmg_bonus') b.dmg.push({ applies: e.applies || 'all', value: value / 100 });
    }
  }
  for (const [setId, pieces] of Object.entries(artifacts)) {
    for (const e of gear.artifacts[setId] || []) {
      if (Number(e.pc) > pieces || !take(e)) continue;
      if (e.kind === 'stat_bonus') add(b, e, e.value, false, setId);
      else if (e.kind === 'dmg_bonus') b.dmg.push({ applies: e.applies || 'all', value: e.value });
    }
  }
  return b;
}

// stats: { baseAtk, baseHp, baseDef, atk, hp, def, em, critRate, critDmg, er } — atk/hp/def уже итоговые «белые+зелёные»;
// процентные бонусы считаются от base*
function applyBonuses(stats, b) {
  return {
    ...stats,
    atk: stats.atk + (stats.baseAtk || 0) * b.atkPct,
    hp: stats.hp + (stats.baseHp || 0) * b.hpPct + b.hpFlat,
    def: stats.def + (stats.baseDef || 0) * b.defPct + b.defFlat,
    em: (stats.em || 0) + b.em,
    critRate: (stats.critRate || 0) + b.critRate,
    critDmg: (stats.critDmg || 0) + b.critDmg,
    er: (stats.er || 1) + b.er
  };
}

const TYPE = { normal: ['normal'], charged: ['charged'], plunge: ['plunge'], skill: ['skill'], burst: ['burst'] };
// бонус к урону для действия: talent — normal|charged|plunge|skill|burst, element — стихия удара
function dmgBonusFor(b, talent, element) {
  let sum = 0;
  for (const d of b.dmg) {
    const list = d.applies === 'all' ? null : [].concat(d.applies);
    if (list && !list.some((a) => (TYPE[talent] || [talent]).includes(a))) continue;
    if (d.element && d.element !== 'elemental' && d.element !== element) continue;
    if (d.element === 'elemental' && element === 'physical') continue;
    sum += d.value;
  }
  return sum;
}

const charEff = JSON.parse(fs.readFileSync(path.join(root, 'overrides', 'effects.json'), 'utf8')).characters;
const consEff = JSON.parse(fs.readFileSync(path.join(root, 'overrides', 'constellation_effects.json'), 'utf8')).characters;
const STAT_ALIAS = { 'CRIT DMG%': 'CRIT_DMG', 'CRIT Rate%': 'CRIT_RATE', 'Energy Recharge%': 'ER' };
const TALENTS = new Set(['normal', 'charged', 'plunge', 'skill', 'burst']);

// Персонаж: пассивки (effects.json), созвездия <= constellation. Берутся постоянные эффекты на себя (target self/нет)
// и всё, что одобрит include(e). Эффекты с from_stat/per/названием способности в applies попадают в skipped.
function characterBonuses({ id, constellation = 0, include = () => false, self = true } = {}) {
  const b = emptyBonuses();
  const list = [...(charEff[id] || []).filter((e) => !/^c\d$/.test(e.source || '') || Number(e.source[1]) <= constellation)];
  for (const [lvl, effs] of Object.entries(consEff[id] || {})) if (Number(lvl) <= constellation) list.push(...effs);
  for (const e of list) {
    if (!(isPassive(e) || include(e))) continue;
    if (e.kind !== 'stat_bonus' && e.kind !== 'dmg_bonus') continue;
    let dest = b;
    if (e.target && e.target !== 'self') {
      if (['party', 'active', 'in_field'].includes(e.target)) dest = b.party || (b.party = emptyBonuses());
      else if (['party_except_self', 'party_others'].includes(e.target)) dest = b.others || (b.others = emptyBonuses());
      else { b.skipped.push(`${id}: цель ${e.target}`); continue; }
    }
    if (e.from_stat || e.per || e.by_count || typeof e.value !== 'number') { b.skipped.push(`${id}: ${e.kind} зависит от статов/числа`); continue; }
    if (e.kind === 'stat_bonus') {
      add(dest, { ...e, stat: STAT_ALIAS[e.stat] || e.stat }, e.value, false, id);
    } else {
      const ap = e.applies === undefined || e.applies === null ? 'all' : e.applies;
      const names = [].concat(ap);
      if (ap !== 'all' && !names.every((n) => TALENTS.has(n) || n === 'all')) { b.skipped.push(`${id}: applies ${JSON.stringify(ap)}`); continue; }
      dest.dmg.push({ applies: ap, value: e.value });
    }
  }
  return b;
}

// Командные эффекты: owner.party достаётся всем, owner.others — всем, кроме владельца.
function teamBonuses(owners) {
  return owners.map((_, j) => mergeBonuses(...owners.map((o) => (o && o.party ? o.party : null)),
    ...owners.map((o, k) => (o && o.others && k !== j ? o.others : null))));
}

function mergeBonuses(...list) {
  const r = emptyBonuses();
  for (const b of list) {
    if (!b) continue;
    for (const k of ['atkPct', 'hpPct', 'defPct', 'em', 'hpFlat', 'defFlat', 'critRate', 'critDmg', 'er']) r[k] += b[k];
    r.dmg.push(...b.dmg); r.skipped.push(...b.skipped);
  }
  return r;
}

// Эффекты на врага: res_shred (по стихиям), def_shred, def_ignore. Постоянные или одобренные include.
// Значения без числа (value_by_level, из текста) пропускаются в skipped.
function enemyDebuffs({ id, constellation = 0, weapon, artifacts = {}, include = () => false } = {}) {
  const d = { res: [], defShred: 0, defIgnore: [], skipped: [] };
  const list = (charEff[id] || []).filter((e) => !/^c\d$/.test(e.source || '') || Number(e.source[1]) <= constellation);
  for (const [lvl, effs] of Object.entries(consEff[id] || {})) if (Number(lvl) <= constellation) list.push(...effs);
  if (weapon && gear.weapons[weapon.id]) {
    const w = gear.weapons[weapon.id];
    for (const e of Array.isArray(w) ? w : w.effects || []) list.push({ ...e, value: resolveValue(e.value, weapon.id, weapon.refine || 1) === null ? e.value : resolveValue(e.value, weapon.id, weapon.refine || 1) / 100 });
  }
  for (const [setId, pieces] of Object.entries(artifacts)) for (const e of gear.artifacts[setId] || []) if (Number(e.pc) <= pieces) list.push(e);
  for (const e of list) {
    if (!['res_shred', 'def_shred', 'def_ignore'].includes(e.kind)) continue;
    if (!(Object.keys(e).every((k) => PLAIN.has(k) || k === 'duration') || include(e))) continue;
    if (typeof e.value !== 'number') { d.skipped.push(`${id || 'gear'}: ${e.kind} без числа`); continue; }
    if (e.kind === 'res_shred') d.res.push({ elements: [].concat(e.element || 'all').map((x) => String(x).toLowerCase()), value: e.value });
    else if (e.kind === 'def_shred') d.defShred += e.value;
    else d.defIgnore.push({ applies: e.applies === undefined ? 'all' : e.applies, value: e.value });
  }
  return d;
}

const resFor = (d, element) => d.res.filter((r) => r.elements.includes('all') || r.elements.includes(element)).reduce((a, r) => a + r.value, 0);
const defIgnoreFor = (d, talent) => d.defIgnore.filter((x) => x.applies === 'all' || [].concat(x.applies).includes(talent)).reduce((a, x) => a + x.value, 0);

const act = JSON.parse(fs.readFileSync(path.join(root, 'data', 'effect_activation.json'), 'utf8'));
// События, которые симулятор умеет распознавать по действию ротации; эффект с другими тегами (реакция, крит, убийство...) не включается.
const SIMULATABLE = new Set(['skill_cast', 'burst_cast', 'normal', 'charged', 'plunge', 'hit']);
const ACTION_TAGS = (action) => (/^normal/.test(action) ? ['normal', 'hit'] : action === 'charged' ? ['charged', 'hit'] : action === 'plunge' ? ['plunge', 'hit'] : action === 'skill' ? ['skill_cast', 'hit'] : action === 'burst' ? ['burst_cast', 'hit'] : ['hit']);

// Эффекты с триггером и длительностью, которые можно включить по действиям ротации.
// → [{ kind, stat?, applies?, value, target, duration (с), maxStacks, events, label }]
function timedEffects({ id, constellation = 0, weapon, artifacts = {} } = {}) {
  const out = [];
  const push = (e, tag, value, fromWeapon) => {
    if (!tag || tag.mode !== 'event' || !e.duration) return;
    if (!['stat_bonus', 'dmg_bonus'].includes(e.kind) || typeof value !== 'number') return;
    if (e.from_stat || e.per || e.by_count) return;
    const events = tag.events || [];
    if (!events.length || !events.every((x) => SIMULATABLE.has(x))) return;
    const dest = e.target === 'party' || e.target === 'active' ? 'party' : e.target === 'party_except_self' || e.target === 'party_others' ? 'others' : !e.target || e.target === 'self' ? 'self' : null;
    if (!dest) return;
    out.push({ kind: e.kind, stat: STAT_ALIAS[e.stat] || e.stat, applies: e.applies === undefined || e.applies === null ? 'all' : e.applies, value: fromWeapon && !FLAT.has(e.stat) ? value / 100 : value, target: dest, duration: e.duration, maxStacks: e.max_stacks || 1, events, label: `${id || 'gear'}:${e.kind}` });
  };
  (charEff[id] || []).forEach((e, i) => { if (!/^c\d$/.test(e.source || '') || Number(e.source[1]) <= constellation) push(e, (act.characters[id] || [])[i], e.value, false); });
  for (const [lvl, effs] of Object.entries(consEff[id] || {})) if (Number(lvl) <= constellation) effs.forEach((e, i) => push(e, ((act.constellations[id] || {})[lvl] || [])[i], e.value, false));
  if (weapon && gear.weapons[weapon.id]) {
    const w = gear.weapons[weapon.id];
    (Array.isArray(w) ? w : w.effects || []).forEach((e, i) => push(e, ((act.gear.weapons || {})[weapon.id] || [])[i], resolveValue(e.value, weapon.id, weapon.refine || 1), true));
  }
  for (const [setId, pieces] of Object.entries(artifacts)) (gear.artifacts[setId] || []).forEach((e, i) => { if (Number(e.pc) <= pieces) push(e, ((act.gear.artifacts || {})[setId] || [])[i], e.value, false); });
  return out;
}

// Один эффект -> объект бонусов (как у gearBonuses), value умножается на число стаков
function effectToBonuses(t, stacks) {
  const b = emptyBonuses();
  const v = t.value * stacks;
  if (t.kind === 'dmg_bonus') b.dmg.push({ applies: t.applies, value: v });
  else add(b, { stat: t.stat }, v, false, t.label);
  return b;
}

module.exports = { timedEffects, effectToBonuses, ACTION_TAGS, enemyDebuffs, resFor, defIgnoreFor, teamBonuses, characterBonuses, mergeBonuses, gearBonuses, applyBonuses, dmgBonusFor, resolveValue };
