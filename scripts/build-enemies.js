// База врагов из genshin-db: data/enemies.json и data/locales/{ru,en,zh}/enemies.json.
// Защита врага = уровень * 5 + 500 (см. engine.json → formulas.defenseMultiplier).
const fs = require('fs');
const db = require('genshin-db/src/min/data.min.json');

const LANGS = { ru: 'Russian', en: 'English', zh: 'ChineseSimplified' };
const ELEMENTS = ['pyro', 'hydro', 'anemo', 'electro', 'dendro', 'cryo', 'geo', 'physical'];
const stats = db.stats.enemies;
const curve = db.curve.enemies;
const data = (lang) => db.data[LANGS[lang]].enemies;

const enemies = Object.keys(stats).sort().map((id) => {
  const s = stats[id];
  const d = data('en')[id];
  if (!d) throw new Error(`нет описания врага: ${id}`);
  return {
    id,
    gameId: d.id,
    type: d.enemyType,
    category: d.categoryType,
    resistance: Object.fromEntries(ELEMENTS.map((e) => [e, s.resistance[e]])),
    hp: { base: s.base.hp, curve: s.curve.hp },
    atk: { base: s.base.attack, curve: s.curve.attack }
  };
});
if (enemies.length < 300) throw new Error(`подозрительно мало врагов: ${enemies.length}`);

// Кривые роста: только используемые, индекс массива = уровень - 1
const levels = Object.keys(curve).map(Number).sort((a, b) => a - b);
const curves = {};
for (const name of [...new Set(enemies.flatMap((e) => [e.hp.curve, e.atk.curve]))].sort()) {
  curves[name] = levels.map((l) => curve[l][name]);
}

const write = (file, obj) => fs.writeFileSync(file, JSON.stringify(obj, null, 1) + '\n');
write('data/enemies.json', {
  source: 'genshin-db',
  note: 'Базовые значения: без щитов, фаз боя и множителей Бездны/коопа. HP на уровне L = hp.base * curves[hp.curve][L - 1].',
  curves,
  enemies
});
for (const lang of Object.keys(LANGS)) {
  const names = {};
  for (const e of enemies) {
    const d = data(lang)[e.id] || data('en')[e.id];
    names[e.id] = { name: d.name, category: d.categoryText };
  }
  write(`data/locales/${lang}/enemies.json`, names);
}
console.log(`enemies.json: ${enemies.length} врагов`);
