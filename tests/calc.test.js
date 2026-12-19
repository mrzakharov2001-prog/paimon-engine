'use strict';
const test = require('node:test');
const assert = require('node:assert');
const c = require('../lib/calc');

const db = c.loadDb();
const close = (got, want, eps = 1e-6) => assert.ok(Math.abs(got - want) < eps * Math.max(1, Math.abs(want)), `${got} != ${want}`);
const stats = { atk: 2000, hp: 20000, def: 800, em: 200, critRate: 0.5, critDmg: 1 };
const first = db.hits.diluc.talents.normal[0];
const m9 = first.terms[0].multiplier[8];

test('защита и сопротивление', () => {
  close(c.defenseMultiplier(90, 90), 0.5);
  close(c.defenseMultiplier(90, 100), 190 / 390);
  close(c.defenseMultiplier(90, 90, { reduction: 0.3 }), 190 / (190 + 190 * 0.7));
  close(c.resistanceMultiplier(-0.3), 1.15);
  close(c.resistanceMultiplier(0.1), 0.9);
  close(c.resistanceMultiplier(0.8), 1 / 4.2);
});

test('обычный удар: физический урон по стражу руин', () => {
  const r = c.hitDamage({ id: 'diluc', talent: 'normal', hit: first.name, stats, enemy: { id: 'ruinguard' } });
  assert.strictEqual(r.element, 'physical');
  close(r.nonCrit, m9 * 2000 * 0.5 * 0.3);
  close(r.average, r.nonCrit * 1.5);
  close(r.crit, r.nonCrit * 2);
});

test('бонус урона, снижение сопротивления, пар', () => {
  const r = c.hitDamage({ id: 'diluc', talent: 'normal', hit: first.name, stats, element: 'pyro', reaction: 'vaporize', buffs: { dmgBonus: 0.466, resShred: 0.4 } });
  close(r.nonCrit, m9 * 2000 * 1.466 * 1.5 * (1 + (2.78 * 200) / 1600) * 0.5 * 1.15);
});

test('усиление добавляется к базовому урону', () => {
  const plain = c.hitDamage({ id: 'fischl', talent: 'skill', hit: db.hits.fischl.talents.skill[0].name, stats });
  const agg = c.hitDamage({ id: 'fischl', talent: 'skill', hit: db.hits.fischl.talents.skill[0].name, stats, reaction: 'aggravate' });
  const add = 1446.853458 * 1.15 * (1 + 1000 / 1400);
  close(agg.nonCrit - plain.nonCrit, add * 0.5 * 0.9 * plain.count);
});

test('C3/C5 поднимают уровень таланта', () => {
  assert.strictEqual(c.talentLevel(db, 'diluc', 'skill', 9, 2), 9);
  assert.strictEqual(c.talentLevel(db, 'diluc', 'skill', 9, 3), 12);
  assert.strictEqual(c.talentLevel(db, 'diluc', 'burst', 13, 6), 15);
});

test('реакции без крита', () => {
  close(c.transformativeDamage({ reaction: 'overloaded', em: 0 }), 1446.853458 * 2.75 * 0.9);
  close(c.transformativeDamage({ reaction: 'swirl', element: 'pyro', charLevel: 100, em: 0 }), 1674.8092 * 0.6 * 0.9, 1e-4);
});

test('лунные и звёздные реакции', () => {
  const base = 1446.853458;
  close(c.specialReactionDamage({ reaction: 'lunarCharged', contributors: [{ em: 0 }] }), base * 3 * 0.6 * 0.9, 1e-4);
  close(c.specialReactionDamage({ reaction: 'lunarCrystallize', contributors: [{ em: 0 }, { em: 0 }] }), base * 1.6 * 0.9 * 0.9, 1e-4);
  close(c.specialReactionDamage({ reaction: 'stellarSwirl', stackMult: 3, contributors: [{ em: 0, critRate: 1, critDmg: 1 }] }), base * 3 * 0.6 * 2 * 0.9, 1e-4);
  assert.throws(() => c.specialReactionDamage({ reaction: 'lunarBloom' }));
});

test('длительность действий по кадрам', () => {
  close(c.actionSeconds('diluc', ['normal1', 'normal2']), (24 + 46) / 60);
  assert.throws(() => c.actionSeconds('diluc', ['normal9']));
});

test('неподдерживаемое не считается молча', () => {
  assert.throws(() => c.hitDamage({ id: 'diluc', talent: 'normal', hit: first.name, stats, reaction: 'vaporize' }));
  assert.throws(() => c.hitDamage({ id: 'diluc', talent: 'normal', hit: 'нет такого', stats }));
});
