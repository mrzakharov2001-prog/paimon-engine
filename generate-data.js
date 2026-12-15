const genshin = require('genshin-db');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LANGUAGES = ['ru', 'en', 'zh'];
const LANG_MAP = { ru: 'Russian', en: 'English', zh: 'ChineseSimplified' };
const YATTA_LANG = { ru: 'ru', en: 'en', zh: 'zh-cn' };
const ENKA_LOC_LANG = { ru: 'ru', en: 'en', zh: 'zh-cn' };

const fetchFn = typeof fetch !== 'undefined' ? fetch : null;

// ---------- утилиты ----------
function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function writeIfChanged(file, content) {
  ensureDir(path.dirname(file));
  if (fs.existsSync(file)) {
    const old = fs.readFileSync(file, 'utf8');
    if (old === content) {
      console.log(` без изменений: ${file}`);
      return false;
    }
  }
  fs.writeFileSync(file, content, 'utf8');
  console.log(` записан: ${file}`);
  return true;
}

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function safeGet(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return undefined;
}

function deepGet(obj, paths) {
  if (!obj) return undefined;
  for (const p of paths) {
    const parts = Array.isArray(p) ? p : p.split('.');
    let cur = obj;
    let ok = true;
    for (const part of parts) {
      if (cur && typeof cur === 'object' && cur[part] !== undefined && cur[part] !== null) {
        cur = cur[part];
      } else {
        ok = false;
        break;
      }
    }
    if (ok && cur !== undefined && cur !== null && cur !== '') return cur;
  }
  return undefined;
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'unknown';
}

function normKey(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['’"`]/g, '')
    .replace(/[^a-z0-9а-яё\u4e00-\u9fff]+/gi, '')
    .trim();
}

function normWeaponType(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('sword') || s.includes('one_hand') || s.includes('one-hand')) return 'sword';
  if (s.includes('claymore') || s.includes('two_hand') || s.includes('two-hand')) return 'claymore';
  if (s.includes('polearm') || s.includes('pole')) return 'polearm';
  if (s.includes('bow')) return 'bow';
  if (s.includes('catalyst')) return 'catalyst';
  return s || 'unknown';
}

function normElement(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('pyro') || s.includes('fire')) return 'pyro';
  if (s.includes('hydro') || s.includes('water')) return 'hydro';
  if (s.includes('anemo') || s.includes('wind')) return 'anemo';
  if (s.includes('electro') || s.includes('elec')) return 'electro';
  if (s.includes('dendro') || s.includes('grass')) return 'dendro';
  if (s.includes('cryo') || s.includes('ice')) return 'cryo';
  if (s.includes('geo') || s.includes('rock')) return 'geo';
  return s || 'unknown';
}

function mapStatType(raw) {
  const s = String(raw || '').toUpperCase();
  const map = {
    FIGHT_PROP_CRITICAL: 'critRate',
    FIGHT_PROP_CRITICAL_HURT: 'critDMG',
    FIGHT_PROP_ATTACK_PERCENT: 'atkPercent',
    FIGHT_PROP_ATTACK: 'atk',
    FIGHT_PROP_DEFENSE_PERCENT: 'defPercent',
    FIGHT_PROP_DEFENSE: 'def',
    FIGHT_PROP_HP_PERCENT: 'hpPercent',
    FIGHT_PROP_HP: 'hp',
    FIGHT_PROP_CHARGE_EFFICIENCY: 'energyRecharge',
    FIGHT_PROP_ELEMENT_MASTERY: 'elementalMastery',
    FIGHT_PROP_PHYSICAL_ADD_HURT: 'physicalDMG',
    FIGHT_PROP_FIRE_ADD_HURT: 'pyroDMG',
    FIGHT_PROP_WATER_ADD_HURT: 'hydroDMG',
    FIGHT_PROP_WIND_ADD_HURT: 'anemoDMG',
    FIGHT_PROP_ELEC_ADD_HURT: 'electroDMG',
    FIGHT_PROP_GRASS_ADD_HURT: 'dendroDMG',
    FIGHT_PROP_ICE_ADD_HURT: 'cryoDMG',
    FIGHT_PROP_ROCK_ADD_HURT: 'geoDMG',
    FIGHT_PROP_HEAL_ADD: 'healingBonus',
    FIGHT_PROP_SHIELD_COST_MINUS_RATIO: 'shieldStrength'
  };
  if (map[s]) return map[s];
  if (s.startsWith('FIGHT_PROP_')) return s.slice('FIGHT_PROP_'.length).toLowerCase();
  return s.toLowerCase() || 'unknown';
}

function parsePercentText(text) {
  if (text === undefined || text === null) return null;
  const str = String(text).trim();
  if (!str) return null;
  const cleaned = str.replace('%', '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isNaN(num) ? null : num;
}

function extractNumbers(vals) {
  if (Array.isArray(vals)) {
    return vals
      .map(v => {
        if (typeof v === 'number') return v;
        const n = parsePercentText(v);
        return n !== null ? n : null;
      })
      .filter(v => v !== null);
  }
  if (vals !== undefined && vals !== null) {
    const n = typeof vals === 'number' ? vals : parsePercentText(vals);
    return n !== null ? [n] : [];
  }
  return [];
}

function dumpObject(obj, depth = 0, seen = new WeakSet()) {
  if (depth > 8) return null;
  if (obj === null || obj === undefined) return null;
  if (typeof obj === 'function') return undefined;
  if (typeof obj !== 'object') return obj;
  if (seen.has(obj)) return undefined;
  seen.add(obj);

  if (Array.isArray(obj)) {
    return obj.map(item => dumpObject(item, depth + 1, seen)).filter(v => v !== undefined);
  }

  const out = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (typeof val === 'function') continue;
    const dumped = dumpObject(val, depth + 1, seen);
    if (dumped !== undefined) out[key] = dumped;
  }
  return out;
}

function pickFirstText(obj) {
  if (typeof obj === 'string') return obj;
  if (obj && typeof obj === 'object') {
    return safeGet(obj, ['description', 'desc', 'text', 'value']) || '';
  }
  return '';
}

// ---------- HTTP ----------
async function fetchJson(url, timeoutMs = 15000) {
  if (!fetchFn) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetchFn(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'paimon-engine-data-builder/1.2' }
    });
    clearTimeout(timer);
    if (!res.ok) {
      console.warn(` HTTP ${res.status}: ${url}`);
      return null;
    }
    return await res.json();
  } catch (e) {
    console.warn(` fetch failed: ${url} (${e.message})`);
    return null;
  }
}

// ---------- внешние источники ----------
async function fetchExternalData() {
  const result = {
    yatta: { weapons: {}, characters: {}, reliquaries: {} },
    enka: { loc: null, characters: null, weapons: null },
    sourcesStatus: {}
  };

  // Yatta / Project Amber
  for (const lang of LANGUAGES) {
    const yl = YATTA_LANG[lang];
    const [w, c, r] = await Promise.all([
      fetchJson(`https://gi.yatta.moe/api/v2/${yl}/weapon`),
      fetchJson(`https://gi.yatta.moe/api/v2/${yl}/character`),
      fetchJson(`https://gi.yatta.moe/api/v2/${yl}/reliquary`)
    ]);
    if (w && w.data && w.data.response && w.data.response.items) {
      result.yatta.weapons[lang] = w.data.response.items;
      result.sourcesStatus[`yatta_weapon_${lang}`] = Object.keys(w.data.response.items).length;
    }
    if (c && c.data && c.data.response && c.data.response.items) {
      result.yatta.characters[lang] = c.data.response.items;
      result.sourcesStatus[`yatta_character_${lang}`] = Object.keys(c.data.response.items).length;
    }
    if (r && r.data && r.data.response && r.data.response.items) {
      result.yatta.reliquaries[lang] = r.data.response.items;
      result.sourcesStatus[`yatta_reliquary_${lang}`] = Object.keys(r.data.response.items).length;
    }
  }

  // Enka API docs
  const [loc, charStore, weapStore] = await Promise.all([
    fetchJson('https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/loc.json'),
    fetchJson('https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/characters.json'),
    fetchJson('https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/weapons.json')
  ]);
  result.enka.loc = loc || null;
  result.enka.characters = charStore || null;
  result.enka.weapons = weapStore || null;
  result.sourcesStatus.enka_loc = loc ? Object.keys(loc).length : 0;
  result.sourcesStatus.enka_characters = charStore ? Object.keys(charStore).length : 0;
  result.sourcesStatus.enka_weapons = weapStore ? Object.keys(weapStore).length : 0;

  return result;
}

function buildExternalIndexes(ext) {
  const idx = {
    yattaWeaponsByRoute: {},
    yattaWeaponsById: {},
    yattaWeaponsByName: {},
    yattaCharsByRoute: {},
    yattaCharsById: {},
    yattaCharsByName: {},
    yattaArtifactsById: {},
    yattaArtifactsByName: {},
    enkaCharById: {},
    enkaWeaponById: {},
    enkaLoc: ext.enka.loc || {},
    externalWeapons: {},
    externalCharacters: {},
    externalReliquaries: {}
  };

  // Yatta weapons (en основа + ru/zh для локалей)
  const enW = ext.yatta.weapons.en || {};
  for (const [id, item] of Object.entries(enW)) {
    idx.yattaWeaponsById[id] = item;
    if (item.route) idx.yattaWeaponsByRoute[normKey(item.route)] = item;
    if (item.name) idx.yattaWeaponsByName[normKey(item.name)] = item;
  }
  for (const lang of LANGUAGES) {
    idx.externalWeapons[lang] = ext.yatta.weapons[lang] || {};
  }

  // Yatta characters
  const enC = ext.yatta.characters.en || {};
  for (const [id, item] of Object.entries(enC)) {
    idx.yattaCharsById[id] = item;
    if (item.route) idx.yattaCharsByRoute[normKey(item.route)] = item;
    if (item.name) idx.yattaCharsByName[normKey(item.name)] = item;
  }
  for (const lang of LANGUAGES) {
    idx.externalCharacters[lang] = ext.yatta.characters[lang] || {};
  }

  // Yatta reliquaries
  const enR = ext.yatta.reliquaries.en || {};
  for (const [id, item] of Object.entries(enR)) {
    idx.yattaArtifactsById[id] = item;
    if (item.name) idx.yattaArtifactsByName[normKey(item.name)] = item;
  }
  for (const lang of LANGUAGES) {
    idx.externalReliquaries[lang] = ext.yatta.reliquaries[lang] || {};
  }

  // Enka stores
  if (ext.enka.characters) {
    for (const [id, item] of Object.entries(ext.enka.characters)) {
      idx.enkaCharById[id] = item;
    }
  }
  if (ext.enka.weapons) {
    for (const [id, item] of Object.entries(ext.enka.weapons)) {
      idx.enkaWeaponById[id] = item;
    }
  }

  return idx;
}

// ---------- парсер пассивок / бонусов ----------
function parseSimulationFromTexts(texts, values) {
  const text = (texts || []).filter(Boolean).join(' \n ');
  const lower = text.toLowerCase();

  const hints = {
    textRaw: text || null,
    teamBuff: /(party|all nearby|all characters|team|nearby characters)/i.test(lower),
    offField: /(off[- ]?field|not on the field|while the character is not active)/i.test(lower),
    onFieldOnly: /(active character|on the field|while on the field|when the character is on the field)/i.test(lower),
    hpCondition: /(max hp|hp above|hp below|hp less|hp greater|% of hp|increase this effect based on hp)/i.test(lower),
    energyCondition: /(energy|elemental burst)/i.test(lower),
    critCondition: /(crit)/i.test(lower),
    reactionCondition: /(elemental reaction|vaporize|melt|overload|electro[- ]?charged|swirl|superconduct|bloom|hyperbloom|burgeon|crystallize|burning|quicken|aggravate|spread|lunar)/i.test(lower),
    shieldCondition: /(shield)/i.test(lower),
    healingCondition: /(healing|healed)/i.test(lower),
    normalAttackTrigger: /(normal attack)/i.test(lower),
    chargedAttackTrigger: /(charged attack)/i.test(lower),
    plungingAttackTrigger: /(plunging attack)/i.test(lower),
    skillTrigger: /(elemental skill|skill)/i.test(lower),
    burstTrigger: /(elemental burst|burst)/i.test(lower),
    switchTrigger: /(switch|when the character leaves the field)/i.test(lower),
    nightsoul: /(nightsoul)/i.test(lower),
    bondOfLife: /(bond of life)/i.test(lower),
    durationSeconds: null,
    durationByRefine: [],
    cooldownSeconds: null,
    icdSeconds: null,
    maxStacks: null,
    stackDurationSeconds: null,
    particleGeneration: /(elemental particle|particle)/i.test(lower),
    triggerKeywords: [],
    statsByRefine: [],
    conditions: {
      hpCondition: false,
      energyCondition: false,
      critCondition: false,
      reactionCondition: false,
      shieldCondition: false,
      healingCondition: false,
      nightsoul: false,
      bondOfLife: false
    }
  };

  hints.conditions = {
    hpCondition: hints.hpCondition,
    energyCondition: hints.energyCondition,
    critCondition: hints.critCondition,
    reactionCondition: hints.reactionCondition,
    shieldCondition: hints.shieldCondition,
    healingCondition: hints.healingCondition,
    nightsoul: hints.nightsoul,
    bondOfLife: hints.bondOfLife
  };

  const triggers = [
    ['normal attack', 'normalAttack'],
    ['charged attack', 'chargedAttack'],
    ['plunging attack', 'plungingAttack'],
    ['elemental skill', 'elementalSkill'],
    ['elemental burst', 'elementalBurst'],
    ['elemental reaction', 'elementalReaction'],
    ['taking damage', 'takingDamage'],
    ['healing', 'healing'],
    ['shield', 'shield'],
    ['crit', 'crit'],
    ['hp', 'hpCondition'],
    ['switch', 'switch']
  ];
  for (const [kw, key] of triggers) {
    if (lower.includes(kw)) hints.triggerKeywords.push(key);
  }

  const durMatch = lower.match(/(?:for|lasts?|duration of)\s*(\d+(?:\.\d+)?)\s*s\b/) || lower.match(/(\d+(?:\.\d+)?)\s*seconds?/);
  if (durMatch) hints.durationSeconds = Number(durMatch[1]);

  const cdMatch = lower.match(/once every\s*(\d+(?:\.\d+)?)\s*s\b/) || lower.match(/cooldown[^.]{0,20}?(\d+(?:\.\d+)?)\s*s/);
  if (cdMatch) hints.cooldownSeconds = Number(cdMatch[1]);

  const icdMatch = lower.match(/(?:once every|every)\s*(\d+(?:\.\d+)?)\s*s/) || lower.match(/(\d+(?:\.\d+)?)\s*s\s*cooldown/);
  if (icdMatch) hints.icdSeconds = Number(icdMatch[1]);

  const stackMatch = lower.match(/max(?:imum)?\s*(\d+)\s*stack/) || lower.match(/(\d+)\s*stack/);
  if (stackMatch) hints.maxStacks = Number(stackMatch[1]);

  const stackDurMatch = lower.match(/stack[^.]{0,30}?for\s*(\d+(?:\.\d+)?)\s*s/);
  if (stackDurMatch) hints.stackDurationSeconds = Number(stackDurMatch[1]);

  // Числовые значения по рефайнам
  const valuesByRefine = [];
  for (let i = 0; i < 5; i++) {
    const arr = Array.isArray(values) ? values[i] : null;
    valuesByRefine.push(extractNumbers(arr));
  }
  hints.firstNumericValues = valuesByRefine[0] || [];
  hints.numericValuesByRefine = valuesByRefine;

  return hints;
}

function parseStatsFromText(text) {
  const out = {};
  if (!text) return out;
  const patterns = [
    [/atk(?: is| will| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'atkPercent'],
    [/hp(?: is| will| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'hpPercent'],
    [/def(?: is| will| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'defPercent'],
    [/elemental mastery(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)/i, 'elementalMastery'],
    [/energy recharge(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'energyRecharge'],
    [/crit rate(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'critRate'],
    [/crit dmg|critical damage(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'critDMG'],
    [/(?:normal attack dmg|normal attack damage)(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'normalAttackDMG'],
    [/(?:charged attack dmg|charged attack damage)(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'chargedAttackDMG'],
    [/(?:plunging attack dmg|plunging attack damage)(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'plungingAttackDMG'],
    [/(?:elemental skill dmg|elemental skill damage)(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'elementalSkillDMG'],
    [/(?:elemental burst dmg|elemental burst damage)(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'elementalBurstDMG'],
    [/(?:physical dmg|physical damage)(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'physicalDMG'],
    [/(?:healing bonus)(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'healingBonus'],
    [/(?:shield strength)(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'shieldStrength'],
    [/(?:all elemental dmg|all elemental damage)(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'elementalDMG'],
    [/dmg dealt(?: is| increased| boosted)? (?:by )?(\d+(?:\.\d+)?)%/i, 'dmgBonus']
  ];
  for (const [re, key] of patterns) {
    const m = text.match(re);
    if (m) out[key] = Number(m[1]);
  }
  return out;
}

// ---------- ручные карты для ключевых пассивок оружия ----------
const MANUAL_WEAPON_SIM = {
  favonius_sword: { role: 'support', teamBuff: false, offField: true, onField: false, particleGeneration: true, trigger: ['crit'], icd: 12, cooldownSeconds: 12, notes: 'Крит попаданием генерирует элементальные частицы; работает у неактивного персонажа.' },
  favonius_lance: { role: 'support', teamBuff: false, offField: true, onField: false, particleGeneration: true, trigger: ['crit'], icd: 12, cooldownSeconds: 12 },
  favonius_warbow: { role: 'support', teamBuff: false, offField: true, onField: false, particleGeneration: true, trigger: ['crit'], icd: 12, cooldownSeconds: 12 },
  favonius_codex: { role: 'support', teamBuff: false, offField: true, onField: false, particleGeneration: true, trigger: ['crit'], icd: 12, cooldownSeconds: 12 },
  favonius_greatsword: { role: 'support', teamBuff: false, offField: true, onField: false, particleGeneration: true, trigger: ['crit'], icd: 12, cooldownSeconds: 12 },
  thrilling_tales_of_dragon_slayers: { role: 'support', teamBuff: true, offField: true, onField: false, trigger: ['switch'], durationSeconds: 10, cooldownSeconds: 20, buff: { stat: 'atkPercent', valueByRefine: [24, 30, 36, 42, 48] } },
  sacrificial_sword: { role: 'support', teamBuff: false, offField: true, onField: false, trigger: ['elementalSkill'], cooldownSeconds: 30, resetChanceByRefine: [40, 50, 60, 70, 80] },
  sacrificial_greatsword: { role: 'support', teamBuff: false, offField: true, onField: false, trigger: ['elementalSkill'], cooldownSeconds: 30, resetChanceByRefine: [40, 50, 60, 70, 80] },
  sacrificial_fragments: { role: 'support', teamBuff: false, offField: true, onField: false, trigger: ['elementalSkill'], cooldownSeconds: 30, resetChanceByRefine: [40, 50, 60, 70, 80] },
  sacrificial_bow: { role: 'support', teamBuff: false, offField: true, onField: false, trigger: ['elementalSkill'], cooldownSeconds: 30, resetChanceByRefine: [40, 50, 60, 70, 80] },
  sacrificial_jade_cutter: { role: 'support', teamBuff: false, offField: true, onField: false, trigger: ['elementalSkill'], cooldownSeconds: 30, resetChanceByRefine: [40, 50, 60, 70, 80] },
  elegy_for_the_end: { role: 'support', teamBuff: true, offField: true, onField: false, trigger: ['elementalSkill', 'elementalBurst'], maxStacks: 4, durationSeconds: 12, cooldownSeconds: 20, buff: { stat: 'elementalMastery', valueByRefine: [100, 125, 150, 175, 200], atkPercentByRefine: [20, 25, 30, 35, 40] } },
  freedom_sworn: { role: 'support', teamBuff: true, offField: true, onField: false, trigger: ['elementalReaction', 'normalAttack', 'chargedAttack', 'plungingAttack'], maxStacks: 2, durationSeconds: 12, cooldownSeconds: 20, buff: { stat: 'normalAttackDMG', valueByRefine: [16, 20, 24, 28, 32], atkPercentByRefine: [20, 25, 30, 35, 40] } },
  staff_of_homa: { role: 'dps', teamBuff: false, offField: false, onField: true, trigger: [], passiveStat: { hpPercentByRefine: [20, 25, 30, 35, 40], atkBonusFromHpPercentByRefine: [0.8, 1.0, 1.2, 1.4, 1.6], below50HpAdditionalAtkPercentByRefine: [20, 25, 30, 35, 40] } },
  engulfing_lightning: { role: 'dps', teamBuff: false, offField: false, onField: true, trigger: ['elementalBurst'], durationSeconds: 12, cooldownSeconds: 20, buff: { energyRechargeToAtkPercentByRefine: [28, 35, 42, 49, 56], maxAtkPercentFromER: 80, energyRechargeByRefine: [30, 35, 40, 45, 50] } },
  key_of_khaj_nisut: { role: 'support', teamBuff: true, offField: true, onField: true, trigger: ['elementalSkill'], maxStacks: 3, durationSeconds: 20, buff: { hpPercentByRefine: [20, 25, 30, 35, 40], emPerStackByRefine: [0.12, 0.15, 0.18, 0.21, 0.24], teamEmByRefine: [0.2, 0.25, 0.3, 0.35, 0.4] } },
  xiphos_moonlight: { role: 'support', teamBuff: true, offField: true, onField: false, trigger: [], passiveStat: { emPerERPercentByRefine: [0.036, 0.045, 0.054, 0.063, 0.072] } },
  wandering_evenstar: { role: 'support', teamBuff: true, offField: true, onField: false, trigger: [], passiveStat: { emToAtkPercentByRefine: [24, 30, 36, 42, 48] } },
  sapwood_blade: { role: 'support', teamBuff: true, offField: true, onField: false, trigger: ['elementalReaction'], durationSeconds: 12, cooldownSeconds: 20, buff: { stat: 'elementalMastery', valueByRefine: [60, 75, 90, 105, 120] } },
  aquila_favonia: { role: 'dps', teamBuff: false, offField: false, onField: true, trigger: ['takingDamage'], durationSeconds: 15, cooldownSeconds: 15 },
  wolfs_gravestone: { role: 'dps', teamBuff: true, offField: true, onField: false, trigger: ['hpBelow30'], durationSeconds: 12, cooldownSeconds: 30, buff: { stat: 'atkPercent', valueByRefine: [40, 50, 60, 70, 80] } },
  skyward_harp: { role: 'dps', teamBuff: false, offField: false, onField: true, trigger: ['normalAttack', 'chargedAttack'], durationSeconds: 10, cooldownSeconds: 30 },
  primordial_jade_cutter: { role: 'dps', teamBuff: false, offField: false, onField: true, maxStacks: 20, durationSeconds: 6, buff: { stat: 'atkPercent', valueByRefine: [3.2, 4.0, 4.8, 5.6, 6.4], hpPercentByRefine: [1.2, 1.5, 1.8, 2.1, 2.4] } },
  primordial_jade_winged_spear: { role: 'dps', teamBuff: false, offField: false, onField: true, maxStacks: 7, durationSeconds: 6, buff: { stat: 'atkPercent', valueByRefine: [3.2, 4.0, 4.8, 5.6, 6.4] } },
  primordial_jade_winged_spear_2: { role: 'dps', teamBuff: false, offField: false, onField: true },
  aqua_simulacra: { role: 'dps', teamBuff: true, offField: true, onField: false, hpCondition: true, buff: { stat: 'dmgBonus', valueByRefine: [20, 25, 30, 35, 40] } },
  polar_star: { role: 'dps', teamBuff: false, offField: false, onField: true, maxStacks: 4, durationSeconds: 12, trigger: ['normalAttack', 'chargedAttack', 'elementalSkill', 'elementalBurst'] },
  mistsplitter_reforged: { role: 'dps', teamBuff: false, offField: false, onField: true, maxStacks: 3, durationSeconds: 5, trigger: ['normalAttack', 'elementalBurst'] },
  redhorn_stonethresher: { role: 'dps', teamBuff: false, offField: false, onField: true },
  beacon_of_the_reed_sea: { role: 'dps', teamBuff: false, offField: false, onField: true, trigger: ['elementalSkill'], durationSeconds: 20, cooldownSeconds: 20 },
  tome_of_the_eternal_flow: { role: 'dps', teamBuff: false, offField: false, onField: true, maxStacks: 3, durationSeconds: 4, trigger: ['normalAttack', 'elementalSkill', 'chargedAttack'] },
  cashflow_supervision: { role: 'dps', teamBuff: false, offField: false, onField: true, buff: { stat: 'critRate', valueByRefine: [16, 20, 24, 28, 32] } },
  uraku_misugiri: { role: 'dps', teamBuff: false, offField: false, onField: true }
};

// ---------- ручные карты артефактов ----------
const MANUAL_ARTIFACT_SIM = {
  viridescent_venerer: { '2': { stats: { anemoDMG: 15 } }, '4': { stats: {}, trigger: ['swirl'], durationSeconds: 10, teamBuff: true, offField: true, shred: { element: 'swirled', value: 40, durationSeconds: 10 } } },
  noblesse_oblige: { '2': { stats: { elementalBurstDMG: 20 } }, '4': { stats: { atkPercent: 20 }, trigger: ['elementalBurst'], durationSeconds: 12, teamBuff: true, offField: true } },
  tenacity_of_the_millelith: { '2': { stats: { hpPercent: 20 } }, '4': { stats: { atkPercent: 20, shieldStrength: 30 }, trigger: ['elementalSkill'], durationSeconds: 3, cooldownSeconds: 0.5, teamBuff: true, offField: true } },
  emblem_of_severed_fate: { '2': { stats: { energyRecharge: 20 } }, '4': { stats: {}, scaling: { burstDMGFromER: 25, maxBurstDMG: 75 } } },
  crimson_witch_of_flames: { '2': { stats: { pyroDMG: 15 } }, '4': { stats: {}, trigger: ['elementalSkill'], maxStacks: 3, durationSeconds: 10, reactionBonus: { vaporize: 15, melt: 15, overload: 40, burning: 40, burgeon: 40 } } },
  blizzard_strayer: { '2': { stats: { cryoDMG: 15 } }, '4': { stats: {}, conditions: { cryoAffected: 20, frozen: 20 } } },
  gilded_dreams: { '2': { stats: { elementalMastery: 80 } }, '4': { stats: {}, teamBuff: true, offField: true, durationSeconds: 8, conditions: { sameElement: 14, diffElement: 50 }, maxStacks: 3 } },
  deepwood_memories: { '2': { stats: { dendroDMG: 15 } }, '4': { stats: {}, trigger: ['elementalSkill', 'elementalBurst'], durationSeconds: 8, cooldownSeconds: 8, teamBuff: true, offField: true, shred: { element: 'dendro', value: 30, durationSeconds: 8 } } },
  golden_troupe: { '2': { stats: { elementalSkillDMG: 20 } }, '4': { stats: { elementalSkillDMG: 25 }, offField: true, durationSeconds: 2, conditions: { offField: 25, onField: 15 } } },
  marechaussee_hunter: { '2': { stats: { normalAttackDMG: 15, chargedAttackDMG: 15 } }, '4': { stats: {}, trigger: ['hpChange'], maxStacks: 3, durationSeconds: 5, buff: { critRateByStack: 12 } } },
  scroll_of_the_hero_of_cinder_city: { '2': { stats: { energyRecharge: 20 } }, '4': { stats: {}, trigger: ['elementalReaction'], durationSeconds: 20, teamBuff: true, offField: true, buff: { elementalDMGByTrigger: 12, elementalDMGOther: 28 } } },
  obsidian_codex: { '2': { stats: { nightsoul: 20 } }, '4': { stats: {}, trigger: ['nightsoul'], durationSeconds: 6, buff: { dmgBonusByConsumption: 40 } } }
};

// ---------- вспомогательные fetchers genshin-db ----------
function fetchAllGenshinDB(category) {
  const fn = genshin[category];
  if (typeof fn !== 'function') return [];
  let raw = [];
  try { raw = fn('all', { resultLanguage: 'English' }); } catch (e) {}
  if (!Array.isArray(raw) || raw.length === 0) {
    try { raw = fn('all', { resultLanguage: 'English', matchCategories: true }); } catch (e) {}
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    try {
      const names = fn('names', { matchCategories: true, resultLanguage: 'English' }) || [];
      raw = names.map(n => fn(n, { resultLanguage: 'English' })).filter(Boolean);
    } catch (e) {}
  }
  if (Array.isArray(raw) && raw.length && typeof raw[0] === 'string') {
    raw = raw.map(n => fn(n, { resultLanguage: 'English' })).filter(Boolean);
  }
  return Array.isArray(raw) ? raw : [];
}

function extractPassiveRanks(w) {
  const ranks = [1, 2, 3, 4, 5].map(i => w[`r${i}`] || w[`r_${i}`] || null);
  const refines = ranks.map(r => {
    if (!r) return null;
    if (typeof r === 'string') return r;
    return pickFirstText(r) || null;
  });
  const rawValues = ranks.map(r => {
    if (!r || typeof r !== 'object') return null;
    const vals = safeGet(r, ['values', 'value']);
    const parsed = extractNumbers(vals);
    return parsed.length ? parsed : null;
  });
  return { refines, effects: rawValues };
}

// ---------- генерация оружия ----------
function generateWeaponsAndPassives(extIdx) {
  const rawWeapons = fetchAllGenshinDB('weapons');
  const weaponsMap = new Map();
  const passivesMap = new Map();
  const locales = { ru: {}, en: {}, zh: {} };
  const sourcesCount = { genshin_db: 0, yatta: 0, enka: 0 };

  const addLocale = (lang, id, data) => {
    if (!locales[lang]) locales[lang] = {};
    locales[lang][id] = data;
  };

  for (const w of rawWeapons) {
    try {
      const englishName = safeGet(w, ['name', 'englishName']) || '';
      const internalName = safeGet(w, ['internalName', 'internalname']) || '';
      const id = slugify(englishName || internalName);
      if (weaponsMap.has(id)) continue;

      let yatta = null;
      const wIdGuess = safeGet(w, ['id', 'gameId']);
      if (wIdGuess && extIdx.yattaWeaponsById[String(wIdGuess)]) {
        yatta = extIdx.yattaWeaponsById[String(wIdGuess)];
      }
      if (!yatta) yatta = extIdx.yattaWeaponsByName[normKey(englishName)] || null;
      if (!yatta && internalName) yatta = extIdx.yattaWeaponsByRoute[normKey(internalName)] || null;

      let enkaWeapon = null;
      if (wIdGuess && extIdx.enkaWeaponById[String(wIdGuess)]) enkaWeapon = extIdx.enkaWeaponById[String(wIdGuess)];

      sourcesCount.genshin_db++;
      if (yatta) sourcesCount.yatta++;
      if (enkaWeapon) sourcesCount.enka++;

      const gameId = yatta && yatta.id ? yatta.id : (wIdGuess !== undefined ? wIdGuess : null);
      const type = normWeaponType(safeGet(w, ['weaponType', 'type', 'weapon_type']) || (yatta && yatta.type));
      const rarity = Number(safeGet(w, ['rarity', 'stars', 'quality']) || (yatta && yatta.rank) || 0);
      const iconName = safeGet(w, ['filename_icon', 'icon', 'iconName', 'filename']) || (yatta && yatta.icon) || (enkaWeapon && enkaWeapon.icon) || '';
      const baseAtk = Number(safeGet(w, ['baseAtkValue', 'baseAtk', 'baseAttack'])) || Number(yatta && yatta.base && yatta.base.attack) || 0;

      let subStat = null;
      const mainStatType = safeGet(w, ['mainStatType', 'substat', 'subStat', 'sub_stat']) || (yatta && yatta.specialize && yatta.specialize.prop);
      const baseStatText = safeGet(w, ['mainStatText', 'baseStatText', 'subvalue', 'subValue', 'sub_value']) || (yatta && yatta.specialize && yatta.specialize.value);
      if (mainStatType) {
        let statValue = parsePercentText(baseStatText);
        if (statValue === null) {
          const num = Number(baseStatText);
          statValue = Number.isNaN(num) ? 0 : num;
        }
        subStat = { type: mapStatType(mainStatType), value: statValue };
      } else if (baseStatText !== undefined && baseStatText !== null) {
        const num = parsePercentText(baseStatText);
        if (num !== null) subStat = { type: 'unknown', value: num };
      }

      let baseAtkCurve = deepGet(w, [['baseAtkCurve'], ['curve'], ['stats']]);
      if (!baseAtkCurve || typeof baseAtkCurve !== 'object' || Array.isArray(baseAtkCurve)) {
        baseAtkCurve = (yatta && yatta.upgrade) ? yatta.upgrade : { '90': baseAtk };
      }

      const costs = dumpObject(safeGet(w, ['costs', 'ascendCosts', 'ascension']));
      const ascendMaterials = dumpObject(safeGet(w, ['ascendMaterials', 'ascensionMaterials', 'ascend']));
      const source = safeGet(w, ['source', 'sources', 'obtain']) || (yatta && yatta.story && yatta.story.obtain) || null;
      const releaseDate = safeGet(w, ['releaseDate', 'release', 'version']);

      const passiveId = `${id}_passive`;
      const passiveNameEn = safeGet(w, ['effectName', 'passiveName', 'passive']) || '';
      const { refines, effects } = extractPassiveRanks(w);

      // Yatta affix fallback
      let yattaAffix = null;
      let yattaRefines = [null, null, null, null, null];
      if (yatta && yatta.affix) {
        const affixKeys = Object.keys(yatta.affix);
        if (affixKeys.length) {
          const affixObj = yatta.affix[affixKeys[0]];
          yattaAffix = affixObj;
          if (affixObj && affixObj.upgrade) {
            for (let r = 1; r <= 5; r++) {
              const up = affixObj.upgrade[String(r)];
              if (up && up.description) yattaRefines[r - 1] = up.description;
            }
          }
        }
      }

      const finalRefines = refines.map((r, i) => r || yattaRefines[i] || null);
      const simHints = parseSimulationFromTexts(finalRefines, effects);
      const manual = MANUAL_WEAPON_SIM[id] || null;

      // парсим статы по каждому рефайну
      const statsByRefine = finalRefines.map(txt => parseStatsFromText(txt));

      weaponsMap.set(id, {
        id,
        gameId: gameId !== undefined ? gameId : null,
        enkaId: gameId !== undefined ? String(gameId) : null,
        name: englishName || (yatta && yatta.name) || id,
        internalName: internalName || null,
        route: yatta && yatta.route ? yatta.route : null,
        type,
        rarity,
        iconName,
        baseAtk,
        baseAtkCurve,
        subStat,
        passiveId,
        affixId: yattaAffix ? (Object.keys(yatta.affix)[0] || null) : null,
        costs: costs || null,
        ascendMaterials: ascendMaterials || null,
        source: source || null,
        releaseDate: releaseDate || null,
        roles: manual && manual.role ? [manual.role] : inferWeaponRoles(type, subStat),
        sources: ['genshin-db', yatta ? 'yatta' : null, enkaWeapon ? 'enka' : null].filter(Boolean),
        raw: dumpObject(w),
        externalRaw: yatta ? dumpObject(yatta) : null
      });

      passivesMap.set(passiveId, {
        passiveId,
        weaponId: id,
        gameId: gameId !== undefined ? gameId : null,
        name: passiveNameEn || (yattaAffix && yattaAffix.name) || '',
        refines: finalRefines,
        effects,
        refineDescriptions: finalRefines,
        simulation: {
          ...simHints,
          statsByRefine,
          manual: manual || null,
          yattaAffix: yattaAffix ? dumpObject(yattaAffix) : null,
          sources: ['genshin-db', yattaAffix ? 'yatta' : null, manual ? 'manual' : null, 'heuristic-parser'].filter(Boolean)
        },
        rawPassiveRanks: dumpObject({ effectName: w.effectName, r1: w.r1, r2: w.r2, r3: w.r3, r4: w.r4, r5: w.r5 })
      });

      // локали
      for (const lang of LANGUAGES) {
        let locObj = null;
        try {
          const query = englishName || internalName || id;
          locObj = genshin.weapons(query, { resultLanguage: LANG_MAP[lang] });
        } catch (e) {}

        let yLoc = null;
        if (gameId && extIdx.externalWeapons[lang] && extIdx.externalWeapons[lang][String(gameId)]) {
          yLoc = extIdx.externalWeapons[lang][String(gameId)];
        }

        const locName = (locObj && safeGet(locObj, ['name', 'englishName'])) || (yLoc && yLoc.name) || englishName || id;
        const locPassiveName = (locObj && safeGet(locObj, ['effectName', 'passiveName', 'passive'])) || (yLoc && yLoc.affix && Object.values(yLoc.affix)[0] && Object.values(yLoc.affix)[0].name) || passiveNameEn || '';

        const locRanks = locObj ? extractPassiveRanks(locObj) : { refines: [null, null, null, null, null] };
        let finalLocRefines = locRanks.refines.length === 5 ? locRanks.refines : [null, null, null, null, null];

        // fallback из Yatta affix для языка
        if (yLoc && yLoc.affix) {
          const yAffixObj = Object.values(yLoc.affix)[0];
          if (yAffixObj && yAffixObj.upgrade) {
            for (let r = 1; r <= 5; r++) {
              if (!finalLocRefines[r - 1] && yAffixObj.upgrade[String(r)] && yAffixObj.upgrade[String(r)].description) {
                finalLocRefines[r - 1] = yAffixObj.upgrade[String(r)].description;
              }
            }
          }
        }

        addLocale(lang, id, {
          name: locName,
          passive: {
            name: typeof locPassiveName === 'string' ? locPassiveName : '',
            refines: finalLocRefines
          },
          raw: dumpObject(locObj),
          yattaRaw: yLoc ? dumpObject(yLoc) : null
        });
      }
    } catch (e) {
      console.warn(` пропущено оружие: ${e.message}`);
    }
  }

  const weapons = Array.from(weaponsMap.values());
  const passives = Array.from(passivesMap.values());

  writeIfChanged('weapons.json', JSON.stringify(weapons, null, 2));
  writeIfChanged('weapon_passives.json', JSON.stringify(passives, null, 2));
  for (const lang of LANGUAGES) {
    writeIfChanged(`locales/${lang}/weapons.json`, JSON.stringify(locales[lang], null, 2));
  }

  console.log(`Оружие: ${weapons.length}, пассивок: ${passives.length}, источники: ${JSON.stringify(sourcesCount)}`);
  return { weapons, passives };
}

function inferWeaponRoles(type, subStat) {
  const roles = [];
  const st = subStat && subStat.type;
  if (type === 'catalyst' || type === 'sword' || type === 'polearm') roles.push('dps');
  if (st === 'energyRecharge' || st === 'hpPercent' || st === 'defPercent') roles.push('support');
  if (st === 'critRate' || st === 'critDMG' || st === 'atkPercent' || st === 'elementalMastery') roles.push('dps');
  return roles.length ? Array.from(new Set(roles)) : ['dps'];
}

// ---------- генерация артефактов ----------
function generateArtifacts(extIdx) {
  const rawArtifacts = fetchAllGenshinDB('artifacts');
  const setsMap = new Map();
  const effects = [];
  const locales = { ru: {}, en: {}, zh: {} };

  for (const a of rawArtifacts) {
    try {
      const englishName = safeGet(a, ['name', 'englishName']) || '';
      const internalName = safeGet(a, ['internalName', 'internalname']) || '';
      const setId = slugify(englishName || internalName);
      if (setsMap.has(setId)) continue;

      let yatta = null;
      const aIdGuess = safeGet(a, ['id', 'gameId']);
      if (aIdGuess && extIdx.yattaArtifactsById[String(aIdGuess)]) {
        yatta = extIdx.yattaArtifactsById[String(aIdGuess)];
      }
      if (!yatta) yatta = extIdx.yattaArtifactsByName[normKey(englishName)] || null;

      const rarity = Number(safeGet(a, ['rarity', 'maxRarity', 'stars']) || (yatta && yatta.rank) || 0);
      const images = safeGet(a, ['images', 'icons']) || {};
      const getIcon = (keys) => {
        for (const k of keys) {
          if (images[k]) return images[k];
        }
        return '';
      };

      const slots = {
        flower: getIcon(['filename_flower', 'flower', 'flowerIcon']),
        plume: getIcon(['filename_plume', 'plume', 'feather', 'filename_plume_icon']),
        sands: getIcon(['filename_sands', 'sands', 'time', 'filename_sands_icon']),
        goblet: getIcon(['filename_goblet', 'goblet', 'cup', 'filename_goblet_icon']),
        circlet: getIcon(['filename_circlet', 'circlet', 'crown', 'filename_circlet_icon'])
      };
      const iconName = slots.flower || getIcon(['filename_icon', 'icon']) || (yatta && yatta.icon) || '';

      const effect2 = `${setId}_2pc`;
      const effect4 = `${setId}_4pc`;

      const bonus2 = safeGet(a, ['2pc', 'twoPiece', 'pc2']) || (yatta && yatta.affix && Object.values(yatta.affix)[0] && Object.values(yatta.affix)[0].upgrade && Object.values(yatta.affix)[0].upgrade['2'] && Object.values(yatta.affix)[0].upgrade['2'].description) || '';
      const bonus4 = safeGet(a, ['4pc', 'fourPiece', 'pc4']) || (yatta && yatta.affix && Object.values(yatta.affix)[0] && Object.values(yatta.affix)[0].upgrade && Object.values(yatta.affix)[0].upgrade['4'] && Object.values(yatta.affix)[0].upgrade['4'].description) || '';

      const manual = MANUAL_ARTIFACT_SIM[setId] || null;
      const sim2 = {
        ...parseSimulationFromTexts([bonus2], []),
        stats: parseStatsFromText(bonus2),
        manual: manual && manual['2'] ? manual['2'] : null
      };
      const sim4 = {
        ...parseSimulationFromTexts([bonus4], []),
        stats: parseStatsFromText(bonus4),
        manual: manual && manual['4'] ? manual['4'] : null
      };

      setsMap.set(setId, {
        setId,
        gameId: aIdGuess !== undefined ? aIdGuess : (yatta && yatta.id ? yatta.id : null),
        name: englishName || setId,
        internalName: internalName || null,
        rarity,
        iconName,
        slots,
        effectIds: { '2': effect2, '4': effect4 },
        bonuses: { '2': bonus2, '4': bonus4 },
        simulation: { '2': sim2, '4': sim4 },
        sources: ['genshin-db', yatta ? 'yatta' : null, manual ? 'manual' : null, 'heuristic-parser'].filter(Boolean),
        raw: dumpObject(a),
        externalRaw: yatta ? dumpObject(yatta) : null
      });

      effects.push({ effectId: effect2, setId, pc: '2', calc: null, simulation: sim2 });
      effects.push({ effectId: effect4, setId, pc: '4', calc: null, simulation: sim4 });

      for (const lang of LANGUAGES) {
        let locObj = null;
        try {
          locObj = genshin.artifacts(englishName, { resultLanguage: LANG_MAP[lang] });
        } catch (e) {}

        let yLoc = null;
        if (yatta && extIdx.externalReliquaries[lang] && extIdx.externalReliquaries[lang][String(yatta.id)]) {
          yLoc = extIdx.externalReliquaries[lang][String(yatta.id)];
        }

        const locName = (locObj && safeGet(locObj, ['name', 'englishName'])) || (yLoc && yLoc.name) || englishName;
        const locB2 = (locObj && safeGet(locObj, ['2pc', 'twoPiece', 'pc2'])) || (yLoc && yLoc.affix && Object.values(yLoc.affix)[0] && Object.values(yLoc.affix)[0].upgrade && Object.values(yLoc.affix)[0].upgrade['2'] && Object.values(yLoc.affix)[0].upgrade['2'].description) || bonus2;
        const locB4 = (locObj && safeGet(locObj, ['4pc', 'fourPiece', 'pc4'])) || (yLoc && yLoc.affix && Object.values(yLoc.affix)[0] && Object.values(yLoc.affix)[0].upgrade && Object.values(yLoc.affix)[0].upgrade['4'] && Object.values(yLoc.affix)[0].upgrade['4'].description) || bonus4;

        locales[lang][setId] = {
          name: locName,
          bonuses: { '2': locB2, '4': locB4 },
          raw: dumpObject(locObj),
          yattaRaw: yLoc ? dumpObject(yLoc) : null
        };
      }
    } catch (e) {
      console.warn(` пропущен артефакт: ${e.message}`);
    }
  }

  const artifacts = Array.from(setsMap.values());
  writeIfChanged('artifacts.json', JSON.stringify(artifacts, null, 2));
  writeIfChanged('artifact_effects.json', JSON.stringify(effects, null, 2));
  for (const lang of LANGUAGES) {
    writeIfChanged(`locales/${lang}/artifacts.json`, JSON.stringify(locales[lang], null, 2));
  }

  console.log(`Артефакты: ${artifacts.length}, эффектов: ${effects.length}`);
  return { artifacts, effects };
}

// ---------- генерация персонажей ----------
function generateCharactersAndTalents(extIdx) {
  const rawCharacters = fetchAllGenshinDB('characters');
  const characters = [];
  const skills = [];
  const passives = [];
  const constellations = [];
  const locales = { ru: {}, en: {}, zh: {} };
  const sourcesCount = { genshin_db: 0, yatta: 0, enka: 0 };

  for (const c of rawCharacters) {
    try {
      const englishName = safeGet(c, ['name', 'englishName']) || '';
      const internalName = safeGet(c, ['internalName', 'internalname']) || '';
      const id = slugify(englishName || internalName);
      if (characters.some(ch => ch.id === id)) continue;

      let yatta = null;
      const cIdGuess = safeGet(c, ['id', 'gameId']);
      if (cIdGuess && extIdx.yattaCharsById[String(cIdGuess)]) {
        yatta = extIdx.yattaCharsById[String(cIdGuess)];
      }
      if (!yatta) yatta = extIdx.yattaCharsByName[normKey(englishName)] || null;
      if (!yatta && internalName) yatta = extIdx.yattaCharsByRoute[normKey(internalName)] || null;

      let enkaChar = null;
      if (cIdGuess && extIdx.enkaCharById[String(cIdGuess)]) enkaChar = extIdx.enkaCharById[String(cIdGuess)];

      sourcesCount.genshin_db++;
      if (yatta) sourcesCount.yatta++;
      if (enkaChar) sourcesCount.enka++;

      const gameId = yatta && yatta.id ? yatta.id : (cIdGuess !== undefined ? cIdGuess : null);
      const element = normElement(safeGet(c, ['element', 'elementType', 'elementText']) || (yatta && yatta.element));
      const weaponType = normWeaponType(safeGet(c, ['weaponType', 'weapon_type', 'weapon']) || (yatta && yatta.weaponType));
      const rarity = Number(safeGet(c, ['rarity', 'stars', 'quality']) || (yatta && yatta.rank) || 0);
      const iconName = safeGet(c, ['filename_icon', 'icon', 'iconName', 'filename']) || (yatta && yatta.icon) || (enkaChar && enkaChar.Icon) || '';

      const baseStats = {
        hp: safeGet(c, ['baseHp', 'hp', 'baseHP']),
        atk: safeGet(c, ['baseAtk', 'atk', 'baseATK']),
        def: safeGet(c, ['baseDef', 'def', 'baseDEF']),
        ascensionStat: safeGet(c, ['ascensionStat', 'ascensionBonus', 'specialized'])
      };

      const ascensionStats = dumpObject(safeGet(c, ['ascensionStats', 'statsByLevel', 'levelStats'])) || (yatta && yatta.upgrade ? dumpObject(yatta.upgrade) : null);
      const costs = dumpObject(safeGet(c, ['costs', 'ascendCosts', 'ascension']));
      const ascendMaterials = dumpObject(safeGet(c, ['ascendMaterials', 'ascensionMaterials', 'ascend']));
      const skillOrder = safeGet(c, ['skillOrder', 'talentOrder', 'skillPriority']);

      let talentsRaw = null;
      try {
        if (typeof genshin.talents === 'function') {
          talentsRaw = dumpObject(genshin.talents(englishName, { resultLanguage: 'English' }));
        }
      } catch (e) {}
      let constellationsRaw = null;
      try {
        if (typeof genshin.constellations === 'function') {
          constellationsRaw = dumpObject(genshin.constellations(englishName, { resultLanguage: 'English' }));
        }
      } catch (e) {}

      const skillIds = [];
      const passiveIds = [];
      const constellationIds = [];

      // Навыки
      const talentsSources = [
        safeGet(c, ['talents', 'skills', 'combatSkills']),
        talentsRaw
      ].filter(Boolean);

      for (const talents of talentsSources) {
        if (!talents || typeof talents !== 'object') continue;
        for (const [key, t] of Object.entries(talents)) {
          if (!t || typeof t !== 'object') continue;
          const skillId = `${id}_${key}`;
          if (skills.some(s => s.id === skillId)) continue;
          const skillType = key === 'normal' ? 'normal' : key === 'skill' ? 'skill' : key === 'burst' ? 'burst' : key;
          skillIds.push(skillId);
          skills.push({
            id: skillId,
            characterId: id,
            type: skillType,
            name: safeGet(t, ['name', 'englishName']) || '',
            description: safeGet(t, ['description', 'desc', 'text']) || '',
            params: dumpObject(safeGet(t, ['params', 'parameters', 'values', 'attributes'])) || null,
            raw: dumpObject(t)
          });
        }
        break;
      }

      // Пассивки
      const passiveList = safeGet(c, ['passives', 'passiveTalents', 'talentsPassive']) || [];
      if (Array.isArray(passiveList)) {
        passiveList.forEach((p, idx) => {
          if (!p || typeof p !== 'object') return;
          const pid = `${id}_passive_${idx}`;
          passiveIds.push(pid);
          passives.push({
            id: pid,
            characterId: id,
            name: safeGet(p, ['name', 'englishName']) || '',
            description: safeGet(p, ['description', 'desc', 'text']) || '',
            unlock: safeGet(p, ['unlock', 'unlockLevel', 'ascension']) || null,
            raw: dumpObject(p)
          });
        });
      }

      // Созвездия
      const constellationSources = [
        safeGet(c, ['constellations', 'constellation']),
        constellationsRaw
      ].filter(Boolean);
      for (const constellationList of constellationSources) {
        if (!Array.isArray(constellationList)) continue;
        constellationList.forEach((co, idx) => {
          if (!co || typeof co !== 'object') return;
          const cid = `${id}_constellation_${idx + 1}`;
          if (constellations.some(x => x.id === cid)) return;
          constellationIds.push(cid);
          constellations.push({
            id: cid,
            characterId: id,
            name: safeGet(co, ['name', 'englishName']) || '',
            level: idx + 1,
            description: safeGet(co, ['description', 'desc', 'text']) || '',
            effects: dumpObject(safeGet(co, ['effects', 'values', 'params'])) || null,
            raw: dumpObject(co)
          });
        });
        break;
      }

      characters.push({
        id,
        gameId: gameId !== undefined ? gameId : null,
        enkaId: gameId !== undefined ? String(gameId) : null,
        name: englishName || (yatta && yatta.name) || id,
        internalName: internalName || null,
        route: yatta && yatta.route ? yatta.route : null,
        element,
        weaponType,
        rarity,
        iconName,
        baseStats,
        ascensionStats: ascensionStats || null,
        costs: costs || null,
        ascendMaterials: ascendMaterials || null,
        skillOrder: skillOrder || null,
        skillIds,
        passiveIds,
        constellationIds,
        sources: ['genshin-db', yatta ? 'yatta' : null, enkaChar ? 'enka' : null].filter(Boolean),
        raw: dumpObject(c),
        externalRaw: yatta ? dumpObject(yatta) : null
      });

      // Локали
      for (const lang of LANGUAGES) {
        let locObj = null;
        try {
          locObj = genshin.characters(englishName, { resultLanguage: LANG_MAP[lang] });
        } catch (e) {}

        let yLoc = null;
        if (gameId && extIdx.externalCharacters[lang] && extIdx.externalCharacters[lang][String(gameId)]) {
          yLoc = extIdx.externalCharacters[lang][String(gameId)];
        }

        locales[lang][id] = {
          name: (locObj && safeGet(locObj, ['name', 'englishName'])) || (yLoc && yLoc.name) || englishName,
          element: (locObj && safeGet(locObj, ['elementText', 'element'])) || (yLoc && yLoc.element) || element,
          weaponType: (locObj && safeGet(locObj, ['weaponText', 'weaponType'])) || (yLoc && yLoc.weaponType) || weaponType,
          raw: dumpObject(locObj),
          yattaRaw: yLoc ? dumpObject(yLoc) : null
        };
      }
    } catch (e) {
      console.warn(` пропущен персонаж: ${e.message}`);
    }
  }

  writeIfChanged('characters.json', JSON.stringify(characters, null, 2));
  writeIfChanged('skills.json', JSON.stringify(skills, null, 2));
  writeIfChanged('character_passives.json', JSON.stringify(passives, null, 2));
  writeIfChanged('constellations.json', JSON.stringify(constellations, null, 2));
  for (const lang of LANGUAGES) {
    writeIfChanged(`locales/${lang}/characters.json`, JSON.stringify(locales[lang], null, 2));
  }

  console.log(`Персонажи: ${characters.length}, навыки: ${skills.length}, пассивки: ${passives.length}, созвездия: ${constellations.length}, источники: ${JSON.stringify(sourcesCount)}`);
  return { characters, skills, passives, constellations };
}

// ---------- uid_map для Enka ----------
function generateUidMap(weapons, characters, artifacts) {
  const map = {
    characters: { byGameId: {}, byIcon: {}, byName: {} },
    weapons: { byGameId: {}, byIcon: {}, byName: {} },
    artifacts: { byGameId: {}, byIcon: {}, bySetId: {} }
  };

  for (const c of characters) {
    if (c.gameId !== null && c.gameId !== undefined) map.characters.byGameId[String(c.gameId)] = c.id;
    if (c.iconName) map.characters.byIcon[c.iconName] = c.id;
    if (c.name) map.characters.byName[normKey(c.name)] = c.id;
  }
  for (const w of weapons) {
    if (w.gameId !== null && w.gameId !== undefined) map.weapons.byGameId[String(w.gameId)] = w.id;
    if (w.iconName) map.weapons.byIcon[w.iconName] = w.id;
    if (w.name) map.weapons.byName[normKey(w.name)] = w.id;
  }
  for (const a of artifacts) {
    if (a.gameId !== null && a.gameId !== undefined) map.artifacts.byGameId[String(a.gameId)] = a.setId;
    if (a.iconName) map.artifacts.byIcon[a.iconName] = a.setId;
    map.artifacts.bySetId[a.setId] = a.setId;
  }

  writeIfChanged('uid_map.json', JSON.stringify(map, null, 2));
  console.log('uid_map.json обновлён');
}

// ---------- манифест ----------
function generateManifest(sourcesStatus) {
  const files = [
    'weapons.json',
    'weapon_passives.json',
    'characters.json',
    'skills.json',
    'character_passives.json',
    'constellations.json',
    'artifacts.json',
    'artifact_effects.json',
    'uid_map.json'
  ];

  const manifest = {
    generatedAt: new Date().toISOString(),
    version: '1.2.0',
    sourcesStatus: sourcesStatus || {},
    files: {}
  };

  for (const file of files) {
    if (fs.existsSync(file)) {
      const content = fs.readFileSync(file, 'utf8');
      manifest.files[file] = {
        sha256: sha256(content),
        size: content.length
      };
    }
  }

  writeIfChanged('manifest.json', JSON.stringify(manifest, null, 2));
  console.log('Манифест обновлён');
}

// ---------- main ----------
async function main() {
  console.log('=== Генерация данных ===');
  console.log('Загрузка внешних источников (Yatta, Enka)...');
  const ext = await fetchExternalData();
  console.log('Статус источников:', ext.sourcesStatus);

  const extIdx = buildExternalIndexes(ext);

  const { weapons, passives } = generateWeaponsAndPassives(extIdx);
  const { artifacts } = generateArtifacts(extIdx);
  const { characters } = generateCharactersAndTalents(extIdx);

  generateUidMap(weapons, characters, artifacts);
  generateManifest(ext.sourcesStatus);

  console.log('=== Готово ===');
}

main().catch(err => {
  console.error('Критическая ошибка:', err);
  process.exit(1);
});
