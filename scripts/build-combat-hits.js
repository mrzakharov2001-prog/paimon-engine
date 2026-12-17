// Боевая база: data/skills.json (attributes.labels) -> data/combat_hits.json
// Плюс overrides/combat_hits.json: персонажи с "fallback": true берутся только
// пока их нет в genshin-db.
'use strict';
const fs = require('fs');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

const REACTIONS = [['stellar_swirl', /Stellar[- ]Swirl/], ['stellar_conduct', /Stellar[- ]Conduct/],
  ['lunar_charged', /Lunar-Charged/], ['lunar_bloom', /Lunar-Bloom/], ['lunar_crystallize', /Lunar-Crystallize/]];

// без явного стата: у ударов это ATK, у прочих строк стата нет
function statOf(text, isHit) {
  if (/Elemental Mastery/.test(text)) return 'EM';
  if (/\bDEF\b/.test(text)) return 'DEF';
  if (/\bHP\b/.test(text)) return 'HP';
  return isHit || /\bATK\b/.test(text) ? 'ATK' : null;
}

function classify(name) {
  if (/DMG (Bonus|Increase)$/.test(name)) return 'modifier';
  if (/\bDMG( \(.*\))?$/.test(name) && !/Absorption|Shield|Reduction|Interval/.test(name)) return 'damage';
  if (/Cost|Consumption|HP Loss|Drain/i.test(name)) return 'cost';
  if (/\bCD\b|Duration|Interval|Point|Limit|Quota|Charges|Count|Instances|Maximum|Stacks/i.test(name)) return 'param';
  if (/Absorption|Shield/i.test(name)) return 'shield';
  if (/Heal|Regeneration|HP Restored/i.test(name)) return 'heal';
  if (/Bonus|Increase|Ratio|Conversion|Reduction|Decrease|Mitigation|Per (Stack|Gem|Star)|per Star|Inherited/i.test(name)) return 'modifier';
  if (/\bDMG\b|Aimed Shot|Riptide Slash|^Fully-Charged|^Charged Attack|\bDoT\b/.test(name)) return 'damage';
  return 'other';
}

// "{param1:F1P} ATK+{param2:F1P} Elemental Mastery" -> два слагаемых
function parseVariant(text, params, isHit) {
  const count = Number((text.match(/×(\d+)/) || [])[1] || 1);
  const terms = [];
  let flat = null;
  for (const part of text.split(/\+\s*(?=\{)/)) {
    const m = part.match(/\{(param\d+):([^}]*)\}(.*)/);
    if (!m) continue;
    const values = params[m[1]] || null;
    if (m[2].includes('P')) terms.push({ stat: statOf(m[3], isHit), multiplier: values });
    else flat = values;
  }
  return { count, terms, flat };
}

function parseLabel(label, params, names) {
  const [name, template = ''] = label.split('|');
  let type = classify(name);
  const variants = template.split(/\/(?=\s*\{)/);
  const dual = /Stellar-Conduct\/Stellar Swirl/.test(name);
  const out = [];
  variants.forEach((v, i) => {
    const p = parseVariant(v, params, type === 'damage');
    const e = { name, type, count: p.count, terms: p.terms };
    if (p.flat) e.flat = p.flat;
    if (!p.terms.length && !p.flat) e.template = v;
    if (variants.length > 1) e.variant = i + 1;
    const hit = dual ? [REACTIONS[1], REACTIONS[0]][i] : REACTIONS.find(([, re]) => re.test(name));
    if (hit && type === 'damage') {
      e.type = 'reaction_damage';
      e.reaction = hit[0];
      e.condition = 'radiance:' + hit[0];
      const base = name.replace(dual ? / Stellar-Conduct\/Stellar Swirl/ : /(Lunar-\w+|Stellar[- ](Swirl|Conduct)) /, '');
      if (base !== name && names.has(base)) e.replaces = base;
      if (!hit[0].startsWith('stellar')) delete e.condition;
    }
    out.push(e);
  });
  return out;
}

const skills = read('data/skills.json');
const characters = {};
for (const s of skills) {
  const a = (s.raw && s.raw.attributes) || {};
  const labels = a.labels || [];
  const names = new Set(labels.map((l) => l.split('|')[0]));
  const c = characters[s.characterId] || (characters[s.characterId] = { source: 'genshin-db', talents: {} });
  c.talents[s.type] = labels.flatMap((l) => parseLabel(l, a.parameters || {}, names));
}

if (fs.existsSync('overrides/combat_hits.json')) {
  for (const [id, o] of Object.entries(read('overrides/combat_hits.json').characters)) {
    if (o.fallback && characters[id]) { console.log(`override ${id}: уже есть в genshin-db, пропущен`); continue; }
    characters[id] = o;
  }
}

const body = Object.keys(characters).sort()
  .map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(characters[id])}`).join(',\n');
fs.writeFileSync('data/combat_hits.json', `{"schema":1,"levels":"индекс 0 = 1 уровень таланта","characters":{\n${body}\n}}\n`);

// чего не хватает по каждому персонажу
const timing = fs.existsSync('data/combat_timing.json') ? read('data/combat_timing.json').characters : {};
const effects = fs.existsSync('overrides/effects.json') ? read('overrides/effects.json').characters : {};
const ids = [...new Set([...read('data/characters.json').map((c) => c.id), ...Object.keys(characters)])].sort();
const coverage = {
  total: ids.length,
  noHits: ids.filter((id) => !characters[id]),
  noTiming: ids.filter((id) => !timing[id]),
  noEffects: ids.filter((id) => !effects[id])
};
fs.writeFileSync('data/coverage.json', JSON.stringify(coverage, null, 1) + '\n');

const all = Object.values(characters).flatMap((c) => Object.values(c.talents).flat());
const by = all.reduce((m, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {});
console.log('combat_hits.json:', Object.keys(characters).length, 'персонажей', JSON.stringify(by));

// --- эффекты оружия и комплектов артефактов: overrides -> data/gear_effects.json
{
  const fs = require('fs');
  const gear = JSON.parse(fs.readFileSync('overrides/gear_effects.json', 'utf8'));
  const passives = JSON.parse(fs.readFileSync('data/weapon_passives.json', 'utf8'));
  const nums = t => ((t || "").match(/\d+(?:[.,]\d+)?/g) || []).map(x => Number(x.replace(',', '')) );
  const errors = [], weapons = {};
  for (const [id, list] of Object.entries(gear.weapons)) {
    const p = passives.find(x => x.weaponId === id);
    if (!p) { errors.push(`${id}: нет пассивки`); continue; }
    const texts = p.refines.map(nums);
    weapons[id] = list.map(e => {
      const out = {};
      for (const [k, v] of Object.entries(e)) {
        if (typeof v !== 'string' || !/^[$~]/.test(v)) { out[k] = v; continue; }
        out[k] = texts.map((t, r) => {
          if (v[0] === '$') return (p.effects[r] || [])[Number(v.slice(1))];
          const [n, nth = 1] = v.slice(1).split(':').map(Number);
          const idx = texts[0].map((x, i) => x === n ? i : -1).filter(i => i >= 0)[nth - 1];
          return t[idx];
        });
        if (out[k].some(x => x === undefined)) errors.push(`${id}.${k}: ${v} не найдено`);
      }
      return out;
    });
  }
  const missing = passives.filter(p => p.effects && p.effects[0] && p.effects[0].length && !weapons[p.weaponId]).map(p => p.weaponId);
  fs.writeFileSync('data/gear_effects.json', JSON.stringify({ unit: 'weapons: проценты в процентах, по R1..R5; artifacts: доли', weapons, artifacts: gear.artifacts, missingWeapons: missing }));
  console.log(`gear_effects: оружие ${Object.keys(weapons).length}, комплекты ${Object.keys(gear.artifacts).length}, без эффектов ${missing.length}`);
  if (errors.length) console.warn(errors.join('\n'));
}
require('./build-site-data.js');
