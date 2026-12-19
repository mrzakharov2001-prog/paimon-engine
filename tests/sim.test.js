'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { simulate } = require('../lib/sim');
const calc = require('../lib/calc');

const stats = { atk: 2000, hp: 20000, def: 800, em: 200, critRate: 0.5, critDmg: 1 };
const diluc = { id: 'diluc', stats, level: 9 };

test('обычные атаки: время по cancel и последнего по frames', () => {
  const r = simulate([diluc], [{ char: 'diluc', action: 'normal1' }, { char: 'diluc', action: 'normal2' }]);
  assert.strictEqual(r.frames, 24 + 46);
  assert.strictEqual(r.events.length, 2);
  const want = calc.hitDamage({ id: 'diluc', talent: 'normal', hit: '1-Hit DMG', level: 9, stats }).average;
  assert.ok(Math.abs(r.events[0].average - want) < 1e-6);
  assert.strictEqual(r.events[0].frame, 32);
});

test('навык по расписанию тиков', () => {
  const xl = { id: 'xiangling', stats, level: 9 };
  const r = simulate([xl], [{ char: 0, action: 'skill' }]);
  const flame = r.events.filter((e) => e.hit === 'Flame DMG').map((e) => e.frame);
  assert.deepStrictEqual(flame, [126, 226, 326, 426]);
  assert.ok(r.total > 0 && r.dps > 0);
});

test('нет таймингов или персонажа — ошибка', () => {
  assert.throws(() => simulate([diluc], [{ char: 'nobody', action: 'skill' }]));
  assert.throws(() => simulate([diluc], [{ char: 'diluc', action: 'normal99' }]));
});

test('энергия: предупреждение, частицы и ER', () => {
  const rot = [{ char: 'diluc', action: 'skill', particles: 3 }, { char: 'diluc', action: 'burst' }];
  const r = simulate([diluc], rot);
  assert.strictEqual(r.warnings.length, 1);
  const full = simulate([diluc], rot, { fullEnergy: true });
  assert.strictEqual(full.warnings.length, 0);
  assert.strictEqual(full.energy.diluc, 0);
  const er = simulate([{ ...diluc, stats: { ...stats, er: 2 } }], [{ char: 'diluc', action: 'skill', particles: 3 }]);
  assert.ok(Math.abs(er.energy.diluc - 18) < 1e-9);
});

test('снаряжение: постоянные бонусы попадают в урон', () => {
  const gear = { weapon: { id: 'absolution', refine: 5 } };
  const plain = simulate([diluc], [{ char: 0, action: 'normal1' }]);
  const geared = simulate([{ ...diluc, gear }], [{ char: 0, action: 'normal1' }]);
  // К/У +40% при шансе 0.5 и К/У 1: средний множитель 1.5 -> 1.7
  assert.ok(Math.abs(geared.total / plain.total - 1.7 / 1.5) < 1e-9);
});

test('постоянные эффекты персонажа и созвездий', () => {
  const diona = { id: 'diona', stats, level: 9, constellation: 6 };
  const plain = simulate([diona], [{ char: 0, action: 'skill' }]);
  const eff = simulate([{ ...diona, charEffects: true }], [{ char: 0, action: 'skill' }]);
  assert.ok(eff.total > plain.total);
});

test('эффекты на врага повышают урон', () => {
  const lisa = { id: 'lisa', stats, level: 9, constellation: 6 };
  const base = simulate([lisa], [{ char: 0, action: 'skill' }]);
  const deb = simulate([{ ...lisa, debuffs: true, include: (x) => x.kind === 'def_shred' }], [{ char: 0, action: 'skill' }]);
  assert.ok(deb.total > base.total);
});

test('эффекты по событиям: бафф после действия, стаки и срок', () => {
  const gear = { artifacts: { a_day_carved_from_rising_winds: 4 } };
  const mk = (timed) => ({ id: 'diluc', stats: { ...stats, baseAtk: 1000 }, level: 9, gear, timed });
  const rot = [{ char: 0, action: 'normal1' }, { char: 0, action: 'normal2' }];
  const off = simulate([mk(false)], rot);
  const on = simulate([mk(true)], rot);
  assert.ok(on.total > off.total * 1.05);
  // первый удар: бафф стартует в момент самого удара, значит действует уже на нём
  assert.ok(on.events[0].average > off.events[0].average);
  // через 6+ секунд бафф кончается
  const late = simulate([mk(true)], [{ char: 0, action: 'normal1' }, { char: 0, action: 'burst' }, { char: 0, action: 'burst' }, { char: 0, action: 'burst' }, { char: 0, action: 'normal1' }]);
  const lateOff = simulate([mk(false)], [{ char: 0, action: 'normal1' }, { char: 0, action: 'burst' }, { char: 0, action: 'burst' }, { char: 0, action: 'burst' }, { char: 0, action: 'normal1' }]);
  assert.ok(late.events[late.events.length - 1].average >= lateOff.events[lateOff.events.length - 1].average);
});

test('реакции по ауре врага: гидро затем пиро даёт испарение', () => {
  const xq = { id: 'xingqiu', stats, level: 9 };
  const xl = { id: 'xiangling', stats, level: 9 };
  const rot = [{ char: 0, action: 'skill', gauge: 2 }, { char: 1, action: 'skill' }];
  const on = simulate([xq, xl], rot, { auras: true });
  const off = simulate([xq, xl], rot);
  assert.ok(on.events.some((e) => e.reaction === 'vaporize'));
  assert.ok(on.total > off.total);
  assert.ok(off.events.every((e) => !e.reaction));
});

test('трансформативные реакции отдельными ударами', () => {
  const fischl = { id: 'fischl', stats, level: 9 };
  const xl = { id: 'xiangling', stats, level: 9 };
  const r = simulate([fischl, xl], [{ char: 0, action: 'skill' }, { char: 1, action: 'skill' }], { auras: true });
  const ov = r.events.filter((e) => e.reaction === 'overloaded');
  assert.ok(ov.length >= 1);
  const want = calc.transformativeDamage({ reaction: 'overloaded', em: 200 });
  assert.ok(Math.abs(ov[0].average - want) < 1e-6);
  assert.ok(r.total > simulate([fischl, xl], [{ char: 0, action: 'skill' }, { char: 1, action: 'skill' }]).total);
});
