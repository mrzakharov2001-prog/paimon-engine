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
  assert.ok(Math.abs(a.gauge(0) - 0.6) < 1e-9);
  const c = new AuraTracker();
  c.hit({ frame: 0, element: 'pyro', gauge: 1, source: 'a' });
  assert.strictEqual(c.hit({ frame: 0, element: 'cryo', source: 'b' }).reaction, 'melt');
  assert.strictEqual(c.hit({ frame: 0, element: 'electro', source: 'c' }).reaction, null);
});
