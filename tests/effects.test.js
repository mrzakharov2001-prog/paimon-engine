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
