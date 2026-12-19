'use strict';
const test = require('node:test');
const assert = require('node:assert');
const e = require('../lib/effects');

test('пассивка оружия: значение по доработке', () => {
  assert.strictEqual(e.resolveValue('$0', 'absolution', 1), 20);
  assert.strictEqual(e.resolveValue('$0', 'absolution', 5), 40);
  assert.strictEqual(e.resolveValue('~16', 'absolution', 1), null);
});

test('постоянные бонусы оружия и сета', () => {
  const b = e.gearBonuses({ weapon: { id: 'absolution', refine: 5 }, artifacts: { a_day_carved_from_rising_winds: 4 } });
  assert.ok(Math.abs(b.critDmg - 0.4) < 1e-9);
  assert.ok(Math.abs(b.atkPct - 0.18) < 1e-9); // 4-частевый бонус ATK по триггеру не входит
  const withTrigger = e.gearBonuses({ artifacts: { a_day_carved_from_rising_winds: 4 }, include: (x) => x.trigger });
  assert.ok(Math.abs(withTrigger.atkPct - 0.43) < 1e-9);
  const two = e.gearBonuses({ artifacts: { a_day_carved_from_rising_winds: 2 }, include: () => true });
  assert.ok(Math.abs(two.atkPct - 0.18) < 1e-9);
});

test('статы и бонус к урону', () => {
  const b = e.gearBonuses({ artifacts: { a_day_carved_from_rising_winds: 2 } });
  const s = e.applyBonuses({ baseAtk: 1000, atk: 2000, hp: 1, def: 1, em: 100, critRate: 0.5, critDmg: 1 }, b);
  assert.ok(Math.abs(s.atk - 2180) < 1e-9);
  b.dmg.push({ applies: ['skill', 'burst'], value: 0.2 }, { applies: 'all', element: 'elemental', value: 0.1 });
  assert.ok(Math.abs(e.dmgBonusFor(b, 'skill', 'pyro') - 0.3) < 1e-9);
  assert.ok(Math.abs(e.dmgBonusFor(b, 'normal', 'physical')) < 1e-9);
});

test('эффекты персонажа зависят от созвездия', () => {
  const c0 = e.characterBonuses({ id: 'arataki_itto', constellation: 0 });
  const c6 = e.characterBonuses({ id: 'arataki_itto', constellation: 6 });
  assert.strictEqual(c0.critDmg, 0);
  assert.ok(Math.abs(c6.critDmg - 0.7) < 1e-9);
  const d = e.characterBonuses({ id: 'diona', constellation: 6 });
  assert.ok(Math.abs(e.dmgBonusFor(d, 'skill', 'cryo') - 0.15) < 1e-9);
  const m = e.mergeBonuses(c6, d, null);
  assert.ok(Math.abs(m.critDmg - 0.7) < 1e-9);
});

test('командные эффекты раздаются по отряду', () => {
  const amber = e.characterBonuses({ id: 'amber', constellation: 6, include: () => true });
  assert.ok(amber.party && Math.abs(amber.party.atkPct - 0.15) < 1e-9);
  const t = e.teamBonuses([amber, null, null]);
  assert.ok(t.every((x) => Math.abs(x.atkPct - 0.15) < 1e-9));
  const alh = e.characterBonuses({ id: 'alhaitham', constellation: 6, include: () => true });
  const t2 = e.teamBonuses([alh, amber]);
  assert.ok(Math.abs(t2[0].atkPct - 0.15) < 1e-9);
});

test('эффекты на врага', () => {
  const d = e.enemyDebuffs({ id: 'lisa', constellation: 6, include: () => true });
  assert.ok(Math.abs(d.defShred - 0.15) < 1e-9);
  assert.strictEqual(e.enemyDebuffs({ id: 'lisa', constellation: 6 }).defShred, 0);
  const r = { res: [{ elements: ['cryo'], value: 0.2 }, { elements: ['all'], value: 0.1 }], defShred: 0, defIgnore: [{ applies: 'burst', value: 0.3 }], skipped: [] };
  assert.ok(Math.abs(e.resFor(r, 'cryo') - 0.3) < 1e-9);
  assert.ok(Math.abs(e.resFor(r, 'pyro') - 0.1) < 1e-9);
  assert.ok(Math.abs(e.defIgnoreFor(r, 'burst') - 0.3) < 1e-9 && e.defIgnoreFor(r, 'skill') === 0);
});
