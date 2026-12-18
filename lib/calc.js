'use strict';
// Расчётное ядро: урон одного удара по формулам data/engine.json.
// Баффы и дебаффы передаются явно: сами по себе эффекты персонажей и снаряжения не применяются.
const fs = require('fs');
const path = require('path');

const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
let cache;
function loadDb() {
  if (cache) return cache;
  const enemies = read('enemies.json');
  cache = {
    characters: Object.fromEntries(read('characters.json').map((c) => [c.id, c])),
    hits: read('combat_hits.json').characters,
    constellations: read('constellation_effects.json').characters,
    frames: read('action_frames.json').characters,
    enemies: Object.fromEntries(enemies.enemies.map((e) => [e.id, e])),
    enemyCurves: enemies.curves,
    reactionBase: read('curves.json').transformativeReactionBase.byLevel,
    formulas: read('engine.json').formulas
  };
  return cache;
}

function defenseMultiplier(charLevel, enemyLevel, { reduction = 0, ignore = 0 } = {}) {
  const a = charLevel + 100;
  return a / (a + (enemyLevel + 100) * (1 - Math.min(reduction, 0.9)) * (1 - Math.min(ignore, 1)));
}

function resistanceMultiplier(res) {
  if (res < 0) return 1 - res / 2;
  if (res < 0.75) return 1 - res;
  return 1 / (4 * res + 1);
}

// enemy: { id?, level = 90, resistance? } → сопротивление элементу за вычетом снижения
function enemyResistance(db, enemy, element, shred = 0) {
  let table = enemy.resistance;
  if (enemy.id) {
    if (!db.enemies[enemy.id]) throw new Error(`нет врага: ${enemy.id}`);
    table = { ...db.enemies[enemy.id].resistance, ...enemy.resistance };
  }
  const base = table ? table[element] : 0.1;
  if (base === undefined) throw new Error(`нет сопротивления: ${element}`);
  return base - shred;
}

function enemyHp(db, id, level = 90) {
  const e = db.enemies[id];
  return e.hp.base * db.enemyCurves[e.hp.curve][level - 1];
}

function talentLevel(db, id, talent, base, constellation = 0) {
  const bonus = (db.constellations[id] || [])
    .filter((c) => c.kind === 'talent_level' && c.talent === talent && c.c <= constellation)
    .reduce((s, c) => s + c.value, 0);
  return Math.min(base + bonus, 15);
}

// Элемент удара по умолчанию; infusion и особые режимы задаются параметром element
function defaultElement(character, talent, name) {
  if (talent === 'skill' || talent === 'burst' || character.weaponType === 'catalyst') return character.element;
  if (character.weaponType === 'bow' && /Fully-Charged|Charge Level/i.test(name)) return character.element;
  return 'physical';
}

const AMPLIFYING = { vaporize: { hydro: 2, pyro: 1.5 }, melt: { pyro: 2, cryo: 1.5 } };
const CATALYZE = { aggravate: ['electro', 1.15], spread: ['dendro', 1.25] };

/**
 * stats: { atk, hp, def, em, critRate, critDmg } — итоговые, крит в долях.
 * buffs: { dmgBonus, flatDamage, reactionBonus, resShred, defReduction, defIgnore } — доли.
 */
function hitDamage({ id, talent, hit, level = 9, constellation = 0, charLevel = 90, stats, buffs = {}, enemy = {},
  element, reaction, db = loadDb() }) {
  const character = db.characters[id];
  if (!character) throw new Error(`нет персонажа: ${id}`);
  const list = (db.hits[id] && db.hits[id].talents[talent]) || [];
  const entry = typeof hit === 'string' ? list.find((e) => e.name === hit) : hit;
  if (!entry) throw new Error(`${id}: нет строки "${hit}" в ${talent}`);
  if (entry.type !== 'damage') throw new Error(`${id} "${entry.name}": тип ${entry.type} пока не считается`);

  const lvl = talentLevel(db, id, talent, level, constellation);
  const el = element || defaultElement(character, talent, entry.name);
  const statOf = { ATK: stats.atk, HP: stats.hp, DEF: stats.def, EM: stats.em };
  let base = entry.flat ? entry.flat[lvl - 1] : 0;
  for (const t of entry.terms) {
    if (statOf[t.stat] === undefined) throw new Error(`${id} "${entry.name}": нет стата ${t.stat}`);
    base += t.multiplier[lvl - 1] * statOf[t.stat];
  }
  base += buffs.flatDamage || 0;

  const em = stats.em || 0;
  const reactionBonus = buffs.reactionBonus || 0;
  let amp = 1;
  if (reaction) {
    if (AMPLIFYING[reaction]) {
      const mult = AMPLIFYING[reaction][el];
      if (!mult) throw new Error(`${reaction} не запускается элементом ${el}`);
      amp = mult * (1 + (2.78 * em) / (em + 1400) + reactionBonus);
    } else if (CATALYZE[reaction]) {
      const [need, mult] = CATALYZE[reaction];
      if (need !== el) throw new Error(`${reaction} не запускается элементом ${el}`);
      base += db.reactionBase[charLevel] * mult * (1 + (5 * em) / (em + 1200) + reactionBonus);
    } else throw new Error(`неизвестная реакция: ${reaction}`);
  }

  const nonCrit = base * (1 + (buffs.dmgBonus || 0)) * amp
    * defenseMultiplier(charLevel, enemy.level || 90, { reduction: buffs.defReduction, ignore: buffs.defIgnore })
    * resistanceMultiplier(enemyResistance(db, enemy, el, buffs.resShred));
  const critRate = Math.min(Math.max(stats.critRate || 0, 0), 1);
  const critDmg = stats.critDmg || 0;
  const count = entry.count || 1;
  return {
    element: el,
    talentLevel: lvl,
    count,
    nonCrit: nonCrit * count,
    crit: nonCrit * (1 + critDmg) * count,
    average: nonCrit * (1 + critRate * critDmg) * count
  };
}

// Перегрузка, сверхпроводник и т. п.: без крита, защиты и бонуса урона
function transformativeDamage({ reaction, element, charLevel = 90, em = 0, reactionBonus = 0, resShred = 0, enemy = {}, db = loadDb() }) {
  const t = db.formulas.reactions.transformative;
  const mult = t.reactionMults[reaction];
  if (!mult) throw new Error(`неизвестная реакция: ${reaction}`);
  const fixed = { overloaded: 'pyro', superconduct: 'cryo', electroCharged: 'electro', shatter: 'physical', bloom: 'dendro', hyperbloom: 'dendro', burgeon: 'dendro', burning: 'pyro' };
  const el = fixed[reaction] || element;
  if (!el) throw new Error(`${reaction}: укажите element`);
  return db.reactionBase[charLevel] * mult * (1 + (16 * em) / (em + 2000) + reactionBonus)
    * resistanceMultiplier(enemyResistance(db, enemy, el, resShred));
}

// Длительность цепочки действий в секундах: все, кроме последнего, отменяются следующим
function actionSeconds(id, actions, db = loadDb()) {
  const f = db.frames[id];
  if (!f) throw new Error(`${id}: нет таймингов`);
  const list = actions.map((a) => {
    const m = /^normal(\d+)$/.exec(a);
    const x = m ? (f.normal || [])[m[1] - 1] : f[a];
    if (!x) throw new Error(`${id}: нет таймингов для ${a}`);
    return x;
  });
  return list.reduce((s, x, i) => s + (i === list.length - 1 ? x.frames : x.cancel), 0) / 60;
}

module.exports = { loadDb, hitDamage, transformativeDamage, defenseMultiplier, resistanceMultiplier, talentLevel, enemyHp, actionSeconds };
