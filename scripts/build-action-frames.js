// data/action_frames.json: длительности действий (кадры, 60 в секунду) из data/combat_timing.json.
// frames — полная анимация, cancel — кадр, с которого можно начать следующее действие той же цепочки.
const fs = require('fs');
const timing = JSON.parse(fs.readFileSync('data/combat_timing.json', 'utf8')).characters;

const pick = (c, names) => names.map((n) => c[n]).find(Boolean);
const action = (f, next) => f && { frames: f.default, cancel: f[next] ?? f.ActionSwap ?? f.default };

const out = {};
for (const [id, t] of Object.entries(timing)) {
  const c = t.cancels || {};
  const normal = [];
  for (let i = 0; (c[`attackFrames[${i}]`] || c[`attackFramesNormal[${i}]`]); i++) {
    normal.push(action(c[`attackFrames[${i}]`] || c[`attackFramesNormal[${i}]`], 'ActionAttack'));
  }
  const e = {
    normal,
    charged: action(pick(c, ['chargeFrames', 'aimedFrames[1]', 'chargeFramesNormal']), 'ActionSwap'),
    skill: action(pick(c, ['skillFrames', 'skillPressFrames', 'skillTapFrames', 'skillFrames[0]', 'skillPressFrames[0]',
      'skillFrames[0][0]', 'skillHitFrames', 'skillLeapFrames[0]', 'skillThrustFrames', 'skillEndFrames', 'skillMeleeFrames', 'skillFramesNormal']), 'ActionSwap'),
    burst: action(pick(c, ['burstFrames', 'burstFramesGrounded', 'burstMeleeFrames', 'burstFramesNormal', 'kickFrames']), 'ActionSwap')
  };
  for (const k of ['charged', 'skill', 'burst']) if (!e[k]) delete e[k];
  if (!normal.length) delete e.normal;
  out[id] = e;
}
const body = Object.keys(out).sort().map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(out[id])}`).join(',\n');
fs.writeFileSync('data/action_frames.json', `{"schema":1,"fps":60,"characters":{\n${body}\n}}\n`);
const n = (k) => Object.values(out).filter((e) => e[k]).length;
console.log(`action_frames: ${Object.keys(out).length}; normal ${n('normal')}, charged ${n('charged')}, skill ${n('skill')}, burst ${n('burst')}`);
