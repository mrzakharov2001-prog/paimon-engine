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
