'use strict';
const test = require('node:test');
const assert = require('node:assert');
const t = require('../lib/ticks');
const db = require('../lib/calc').loadDb();

const n = (list, hit) => list.filter((x) => x.hit === hit).length;

test('Сянлин: число ударов торнадо и Гобы', () => {
  assert.strictEqual(n(t.schedule('xiangling', 'burst', 0), 'Pyronado DMG'), 9);
  assert.strictEqual(n(t.schedule('xiangling', 'burst', 4), 'Pyronado DMG'), 12);
  assert.deepStrictEqual(t.schedule('xiangling', 'skill').map((x) => x.frame), [126, 226, 326, 426]);
});

test('Фишль: тики Оза', () => {
  assert.strictEqual(n(t.schedule('fischl', 'skill', 0), "Oz's ATK DMG"), 10);
  assert.strictEqual(n(t.schedule('fischl', 'skill', 6), "Oz's ATK DMG"), 12);
});

test('Син Цю: волны мечей', () => {
  const frames = [0, 30, 70, 130, 200, 260, 1000, 1100];
  const w = t.triggeredWaves('xingqiu', 'burst', 0, frames);
  assert.deepStrictEqual(w.map((x) => [x.frame, x.count]), [[0, 2], [70, 3], [130, 2], [200, 3], [260, 2]]);
  assert.strictEqual(t.triggeredWaves('xingqiu', 'burst', 0, [901]).length, 0);
  assert.strictEqual(t.triggeredWaves('xingqiu', 'burst', 2, [901]).length, 1);
  assert.deepStrictEqual(t.triggeredWaves('xingqiu', 'burst', 6, [0, 60, 120, 180]).map((x) => x.count), [2, 3, 5, 2]);
});

test('названия ударов есть в combat_hits', () => {
  for (const id of ['xiangling', 'fischl', 'xingqiu']) for (const talent of ['skill', 'burst']) {
    if (!t.has(id, talent)) continue;
    const names = new Set(db.hits[id].talents[talent].map((e) => e.name));
    const parts = t.has(id, talent) && require('../overrides/ticks.json').characters[id][talent];
    for (const p of parts) assert.ok(names.has(p.hit), `${id} ${talent}: ${p.hit}`);
  }
});

test('fixed_by_param: Дори, Кинич, Эмбер', () => {
  assert.deepStrictEqual(t.schedule('dori', 'skill').map((x) => x.frame).slice(0, 1), [26]);
  assert.strictEqual(t.schedule('dori', 'skill', 0, { params: { travel: 20 } })[0].frame, 36);
  assert.strictEqual(t.schedule('amber', 'skill', 0, { params: { hold: 10 } })[0].frame, 540);
  assert.strictEqual(t.schedule('kinich', 'skill', 0, { params: { hold: 50 }, variant: 'hold' })[0].frame, 80);
});

test('variants и window', () => {
  assert.deepStrictEqual(t.schedule('chongyun', 'burst', 6, { variant: 'c6' }).map((x) => x.frame), [50, 59, 67, 77]);
  assert.deepStrictEqual(t.schedule('chongyun', 'burst', 0).map((x) => x.frame), [50, 59, 67]);
  const w = t.schedule('razor', 'burst').find((x) => x.hit === 'Normal ATK SPD Bonus');
  assert.deepStrictEqual([w.frame, w.end], [32, 932]);
});

test('triggeredHits: Бэй Доу, Нин Гуан не ломается', () => {
  const h = t.triggeredHits('beidou', 'burst', 0, [10, 40, 100, 130, 1000]);
  assert.deepStrictEqual(h.map((x) => x.frame), [41, 101]);
  assert.strictEqual(h[0].hit, 'Lightning DMG');
  assert.strictEqual(t.triggeredHits('xingqiu', 'burst', 0, [0, 100]).length, 0);
});

test('периодики новых персонажей', () => {
  assert.strictEqual(n(t.schedule('sayu', 'burst'), 'Muji-Muji Daruma DMG'), 6);
  assert.strictEqual(n(t.schedule('rosaria', 'burst', 0), 'Ice Lance DoT'), 4);
  assert.strictEqual(n(t.schedule('rosaria', 'burst', 2), 'Ice Lance DoT'), 6);
  assert.strictEqual(n(t.schedule('layla', 'burst'), 'Starlight Slug DMG'), 8);
});
