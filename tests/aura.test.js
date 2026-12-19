'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { AuraTracker, decayPerSecond } = require('../lib/aura');

test('распад ауры: 1U живёт 9.5 с', () => {
  assert.ok(Math.abs(1 / decayPerSecond(1) - 9.5) < 1e-9);
  assert.ok(Math.abs(2 / decayPerSecond(2) - 12) < 1e-9);
  assert.ok(Math.abs(4 / decayPerSecond(4) - 17) < 1e-9);
});

test('ICD: применяется 1-й и 4-й удар либо через 2.5 с', () => {
  const a = new AuraTracker();
  assert.deepStrictEqual([0, 10, 20, 30, 40].map((f) => a.hit({ frame: f, element: 'pyro', source: 'x' }).applied), [true, false, false, true, false]);
  const b = new AuraTracker();
  assert.strictEqual(b.hit({ frame: 0, element: 'pyro', source: 'x' }).applied, true);
  assert.strictEqual(b.hit({ frame: 151, element: 'pyro', source: 'x' }).applied, true);
});

test('vaporize и melt, расход ауры', () => {
  const a = new AuraTracker();
  a.hit({ frame: 0, element: 'hydro', gauge: 2, source: 'a' }); // 1.6U
  assert.strictEqual(a.hit({ frame: 0, element: 'pyro', gauge: 0.5, source: 'b' }).reaction, 'vaporize'); // -1U
  assert.ok(Math.abs(a.gauge(0, 'hydro') - 0.6) < 1e-9);
  const c = new AuraTracker();
  c.hit({ frame: 0, element: 'pyro', gauge: 1, source: 'a' });
  assert.strictEqual(c.hit({ frame: 0, element: 'cryo', source: 'b' }).reaction, 'melt');
  assert.strictEqual(c.hit({ frame: 0, element: 'electro', source: 'c' }).reaction, null);
});

test('Overloaded, Superconduct, Swirl, Quicken', () => {
  const a = new AuraTracker();
  a.hit({ frame: 0, element: 'electro', source: 'a' });
  assert.deepStrictEqual(a.hit({ frame: 0, element: 'pyro', source: 'b' }).transformative.map((x) => x.reaction), ['overloaded']);
  const b = new AuraTracker();
  b.hit({ frame: 0, element: 'cryo', source: 'a' });
  assert.strictEqual(b.hit({ frame: 0, element: 'electro', source: 'b' }).transformative[0].reaction, 'superconduct');
  const c = new AuraTracker();
  c.hit({ frame: 0, element: 'hydro', source: 'a' });
  const sw = c.hit({ frame: 0, element: 'anemo', source: 'b' }).transformative[0];
  assert.deepStrictEqual(sw, { reaction: 'swirl', element: 'hydro' });
  const q = new AuraTracker();
  q.hit({ frame: 0, element: 'electro', source: 'a' });
  assert.strictEqual(q.hit({ frame: 0, element: 'dendro', source: 'b' }).transformative.length, 0);
  assert.ok(q.gauge(0, 'quicken') > 0);
  assert.strictEqual(q.hit({ frame: 10, element: 'electro', source: 'c' }).reaction, 'aggravate');
  assert.strictEqual(q.hit({ frame: 10, element: 'dendro', source: 'd' }).reaction, 'spread');
});

test('Electro-Charged: гидро и электро сосуществуют', () => {
  const a = new AuraTracker();
  a.hit({ frame: 0, element: 'hydro', source: 'a' });
  const r = a.hit({ frame: 0, element: 'electro', source: 'b' });
  assert.strictEqual(r.transformative[0].reaction, 'electroCharged');
  assert.ok(a.gauge(0, 'hydro') > 0 && a.gauge(0, 'electro') > 0);
});
