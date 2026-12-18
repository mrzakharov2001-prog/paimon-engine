'use strict';
const fs = require('fs');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const expected = read('tests/expected.json');
const combat = read('data/character_combat.json');
const hits = read('data/combat_hits.json').characters;
const effects = read('overrides/effects.json').characters;
const errors = [];
const warnings = [];

for (const [id, main] of Object.entries(expected.scaling)) {
  const c = combat.find((x) => x.id === id);
  const got = c && c.scaling.main;
  if (got === main) continue;
  const msg = `scaling ${id}: ожидалось ${main}, получено ${got}`;
  if (expected.knownFailures.includes(id)) console.warn('известная ошибка:', msg);
  else errors.push(msg);
}

for (const c of combat) if (!hits[c.id] && !expected.noHits.includes(c.id)) warnings.push(`нет ударов: ${c.id}`);
for (const [id, c] of Object.entries(hits)) {
  for (const t of ['normal', 'skill', 'burst']) {
    for (const e of c.talents[t] || []) {
      if (['damage', 'reaction_damage'].includes(e.type) && !e.terms.length && !e.flat) errors.push(`${id} ${t}: пустой удар "${e.name}"`);
      for (const term of e.terms) if (!term.multiplier || term.multiplier.length !== 15) errors.push(`${id} ${t}: не 15 уровней "${e.name}"`);
    }
  }
}
for (const id of Object.keys(effects)) if (!hits[id]) errors.push(`эффекты без персонажа: ${id}`);
// from_hit должен указывать на существующую строку таланта
for (const [id, list] of Object.entries(effects)) {
  const names = new Set(Object.values((hits[id] || { talents: {} }).talents).flat().map((e) => e.name));
  for (const e of list) if (e.from_hit && !names.has(e.from_hit)) errors.push(`${id}: нет строки "${e.from_hit}"`);
}

// база врагов
const foes = read('data/enemies.json');
const foeNames = ['ru', 'en', 'zh'].map((l) => read(`data/locales/${l}/enemies.json`));
for (const e of foes.enemies) {
  if (Object.values(e.resistance).filter(Number.isFinite).length !== 8) errors.push(`враг ${e.id}: не 8 сопротивлений`);
  for (const s of [e.hp, e.atk]) if (!(s.base > 0) || !foes.curves[s.curve]) errors.push(`враг ${e.id}: нет базы или кривой`);
  if (foeNames.some((n) => !n[e.id] || !n[e.id].name)) errors.push(`враг ${e.id}: нет названия`);
}
const guard = foes.enemies.find((e) => e.id === 'ruinguard');
if (!guard || guard.resistance.physical !== 0.7) errors.push('враг ruinguard: физическое сопротивление должно быть 0.7');

// кривые не должны пустеть из-за сбоя скачивания
const curves = read('data/curves.json');
if (!Object.keys(curves.weaponCurve.byLevel || {}).length) errors.push('curves.json: пустая кривая оружия');
if (!Object.keys(curves.avatarCurve.byLevel || {}).length) errors.push('curves.json: пустая кривая персонажей');
for (const k of ['artifactMainStats', 'artifactSubstats']) if (!Object.keys(curves[k] || {}).length) errors.push(`curves.json: пусто ${k}`);

if (warnings.length) console.warn(warnings.join('\n'));
if (errors.length) { console.error(errors.slice(0, 40).join('\n')); console.error('ошибок:', errors.length); process.exit(1); }
console.log('проверки пройдены');
