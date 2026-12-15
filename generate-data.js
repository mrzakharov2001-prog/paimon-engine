const genshin = require('genshin-db');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LANGUAGES = ['ru', 'en', 'zh'];
const LANG_MAP = { ru: 'Russian', en: 'English', zh: 'ChineseSimplified' };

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

function normWeaponType(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('sword') || s.includes('one_hand') || s.includes('one-hand')) return 'sword';
  if (s.includes('claymore') || s.includes('two_hand') || s.includes('two-hand')) return 'claymore';
  if (s.includes('polearm') || s.includes('pole')) return 'polearm';
  if (s.includes('bow')) return 'bow';
  if (s.includes('catalyst')) return 'catalyst';
  return s || 'unknown';
}

function mapStatType(raw) {
  const s = String(raw || '');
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
    FIGHT_PROP_ROCK_ADD_HURT: 'geoDMG'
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

/**
 * Рекурсивно извлекает все сериализуемые данные из объекта genshin-db.
 * Функции и циклические ссылки игнорируются.
 */
function dumpObject(obj, depth = 0) {
  if (depth > 6) return null;
  if (obj === null || obj === undefined) return null;
  if (typeof obj === 'function') return undefined;
  if (typeof obj !== 'object') return obj;

  if (Array.isArray(obj)) {
    return obj.map(item => dumpObject(item, depth + 1)).filter(v => v !== undefined);
  }

  const out = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (typeof val === 'function') continue;
    const dumped = dumpObject(val, depth + 1);
    if (dumped !== undefined) out[key] = dumped;
  }
  return out;
}

/**
 * Извлекает числовые значения из массива или объекта.
 */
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

// ---------- оружие ----------
function fetchAllWeapons() {
  let raw = [];
  try {
    raw = genshin.weapons('all', { resultLanguage: 'English' });
  } catch (e) {}
  if (!Array.isArray(raw) || raw.length === 0) {
    try {
      raw = genshin.weapons('all', { resultLanguage: 'English', matchCategories: true });
    } catch (e) {}
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    try {
      const names = genshin.weapons('names', { matchCategories: true, resultLanguage: 'English' }) || [];
      raw = names.map(n => genshin.weapons(n, { resultLanguage: 'English' })).filter(Boolean);
    } catch (e) {}
  }
  if (Array.isArray(raw) && raw.length && typeof raw[0] === 'string') {
    raw = raw.map(n => genshin.weapons(n, { resultLanguage: 'English' })).filter(Boolean);
  }
  return Array.isArray(raw) ? raw : [];
}

function extractPassiveRanks(w) {
  const ranks = [1, 2, 3, 4, 5].map(i => w[`r${i}`] || w[`r_${i}`] || null);
  const refines = ranks.map(r => {
    if (!r) return null;
    if (typeof r === 'string') return r;
    const d = safeGet(r, ['description', 'desc', 'text']);
    return typeof d === 'string' ? d : null;
  });
  const rawValues = ranks.map(r => {
    if (!r || typeof r !== 'object') return null;
    const vals = safeGet(r, ['values', 'value']);
    const parsed = extractNumbers(vals);
    return parsed.length ? parsed : null;
  });
  return { refines, effects: rawValues };
}

function generateWeaponsAndPassives() {
  const rawWeapons = fetchAllWeapons();
  const weaponsMap = new Map();
  const passivesMap = new Map();
  const locales = { ru: {}, en: {}, zh: {} };

  for (const w of rawWeapons) {
    try {
      const englishName = safeGet(w, ['name', 'englishName']) || '';
      const internalName = safeGet(w, ['internalName', 'internalname']) || '';
      const id = slugify(englishName || internalName);
      const dedupKey = id;
      if (weaponsMap.has(dedupKey)) continue;

      const gameId = safeGet(w, ['id', 'gameId']);
      const type = normWeaponType(safeGet(w, ['weaponType', 'type', 'weapon_type']));
      const rarity = safeGet(w, ['rarity', 'stars', 'quality']) || 0;
      const iconName = safeGet(w, ['filename_icon', 'icon', 'iconName', 'filename']) || '';
      const baseAtk = Number(safeGet(w, ['baseAtkValue', 'baseAtk', 'baseAttack'])) || 0;

      let subStat = null;
      const mainStatType = safeGet(w, ['mainStatType', 'substat', 'subStat', 'sub_stat']);
      const baseStatText = safeGet(w, ['mainStatText', 'baseStatText', 'subvalue', 'subValue', 'sub_value']);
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

      // Кривая baseAtk по уровням (если есть)
      let baseAtkCurve = deepGet(w, [['baseAtkCurve'], ['curve'], ['stats']]);
      if (!baseAtkCurve || typeof baseAtkCurve !== 'object') {
        baseAtkCurve = { '90': baseAtk };
      } else if (Array.isArray(baseAtkCurve)) {
        baseAtkCurve = { '90': baseAtk };
      }

      // Дополнительные поля, которые могут быть полезны симуляции
      const costs = dumpObject(safeGet(w, ['costs', 'ascendCosts', 'ascension']));
      const ascendMaterials = dumpObject(safeGet(w, ['ascendMaterials', 'ascensionMaterials', 'ascend']));
      const source = safeGet(w, ['source', 'sources', 'obtain']);
      const releaseDate = safeGet(w, ['releaseDate', 'release', 'version']);

      const passiveId = `${id}_passive`;
      const passiveNameEn = safeGet(w, ['effectName', 'passiveName', 'passive']) || '';
      const { refines, effects } = extractPassiveRanks(w);

      weaponsMap.set(dedupKey, {
        id,
        gameId: gameId !== undefined ? gameId : null,
        name: englishName || id,
        internalName: internalName || null,
        type,
        rarity,
        iconName,
        baseAtk,
        baseAtkCurve,
        subStat,
        passiveId,
        costs: costs || null,
        ascendMaterials: ascendMaterials || null,
        source: source || null,
        releaseDate: releaseDate || null
      });

      passivesMap.set(passiveId, {
        passiveId,
        weaponId: id,
        refines,
        effects,
        refineDescriptions: refines
      });

      // Локализации
      for (const lang of LANGUAGES) {
        try {
          const query = englishName || internalName || id;
          const loc = genshin.weapons(query, { resultLanguage: LANG_MAP[lang] });
          if (loc) {
            const locPassiveName = safeGet(loc, ['effectName', 'passiveName', 'passive']) || passiveNameEn;
            const locRanks = extractPassiveRanks(loc);
            locales[lang][id] = {
              name: safeGet(loc, ['name', 'englishName']) || englishName || id,
              passive: {
                name: typeof locPassiveName === 'string' ? locPassiveName : '',
                refines: locRanks.refines.length === 5 ? locRanks.refines : [null, null, null, null, null]
              }
            };
          } else {
            locales[lang][id] = {
              name: englishName || id,
              passive: {
                name: typeof passiveNameEn === 'string' ? passiveNameEn : '',
                refines
              }
            };
          }
        } catch (e) {
          locales[lang][id] = {
            name: englishName || id,
            passive: {
              name: typeof passiveNameEn === 'string' ? passiveNameEn : '',
              refines
            }
          };
        }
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

  console.log(`Оружие: ${weapons.length}, пассивок: ${passives.length}`);
  return { weapons, passives, locales };
}

// ---------- артефакты ----------
function fetchAllArtifacts() {
  let raw = [];
  try {
    raw = genshin.artifacts('all', { resultLanguage: 'English' });
  } catch (e) {}
  if (!Array.isArray(raw) || raw.length === 0) {
    try {
      raw = genshin.artifacts('all', { resultLanguage: 'English', matchCategories: true });
    } catch (e) {}
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    try {
      const names = genshin.artifacts('names', { matchCategories: true, resultLanguage: 'English' }) || [];
      raw = names.map(n => genshin.artifacts(n, { resultLanguage: 'English' })).filter(Boolean);
    } catch (e) {}
  }
  if (Array.isArray(raw) && raw.length && typeof raw[0] === 'string') {
    raw = raw.map(n => genshin.artifacts(n, { resultLanguage: 'English' })).filter(Boolean);
  }
  return Array.isArray(raw) ? raw : [];
}

function generateArtifacts() {
  const rawArtifacts = fetchAllArtifacts();
  const setsMap = new Map();
  const effects = [];
  const locales = { ru: {}, en: {}, zh: {} };

  for (const a of rawArtifacts) {
    try {
      const englishName = safeGet(a, ['name', 'englishName']) || '';
      const internalName = safeGet(a, ['internalName', 'internalname']) || '';
      const setId = slugify(englishName || internalName);
      if (setsMap.has(setId)) continue;

      const rarity = safeGet(a, ['rarity', 'maxRarity', 'stars']) || 0;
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
      const iconName = slots.flower || getIcon(['filename_icon', 'icon']) || '';

      const effect2 = `${setId}_2pc`;
      const effect4 = `${setId}_4pc`;

      setsMap.set(setId, {
        setId,
        name: englishName || setId,
        internalName: internalName || null,
        rarity,
        iconName,
        slots,
        effectIds: { '2': effect2, '4': effect4 },
        bonuses: {
          '2': safeGet(a, ['2pc', 'twoPiece', 'pc2']) || '',
          '4': safeGet(a, ['4pc', 'fourPiece', 'pc4']) || ''
        }
      });

      effects.push({ effectId: effect2, setId, pc: '2', calc: null });
      effects.push({ effectId: effect4, setId, pc: '4', calc: null });

      // Локализации
      for (const lang of LANGUAGES) {
        try {
          const loc = genshin.artifacts(englishName, { resultLanguage: LANG_MAP[lang] });
          if (loc) {
            locales[lang][setId] = {
              name: safeGet(loc, ['name', 'englishName']) || englishName,
              bonuses: {
                '2': safeGet(loc, ['2pc', 'twoPiece', 'pc2']) || '',
                '4': safeGet(loc, ['4pc', 'fourPiece', 'pc4']) || ''
              }
            };
          } else {
            locales[lang][setId] = {
              name: englishName,
              bonuses: { '2': '', '4': '' }
            };
          }
        } catch (e) {
          locales[lang][setId] = {
            name: englishName,
            bonuses: { '2': '', '4': '' }
          };
        }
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

// ---------- персонажи, навыки, пассивки, созвездия ----------
function fetchAllCharacters() {
  let raw = [];
  try {
    raw = genshin.characters('all', { resultLanguage: 'English' });
  } catch (e) {}
  if (!Array.isArray(raw) || raw.length === 0) {
    try {
      raw = genshin.characters('all', { resultLanguage: 'English', matchCategories: true });
    } catch (e) {}
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    try {
      const names = genshin.characters('names', { matchCategories: true, resultLanguage: 'English' }) || [];
      raw = names.map(n => genshin.characters(n, { resultLanguage: 'English' })).filter(Boolean);
    } catch (e) {}
  }
  if (Array.isArray(raw) && raw.length && typeof raw[0] === 'string') {
    raw = raw.map(n => genshin.characters(n, { resultLanguage: 'English' })).filter(Boolean);
  }
  return Array.isArray(raw) ? raw : [];
}

function generateCharactersAndTalents() {
  const rawCharacters = fetchAllCharacters();
  const characters = [];
  const skills = [];
  const passives = [];
  const constellations = [];
  const locales = { ru: {}, en: {}, zh: {} };

  for (const c of rawCharacters) {
    try {
      const englishName = safeGet(c, ['name', 'englishName']) || '';
      const internalName = safeGet(c, ['internalName', 'internalname']) || '';
      const id = slugify(englishName || internalName);
      if (characters.some(ch => ch.id === id)) continue;

      const gameId = safeGet(c, ['id', 'gameId']);
      const element = safeGet(c, ['element', 'elementType', 'elementText']) || '';
      const weaponType = normWeaponType(safeGet(c, ['weaponType', 'weapon_type', 'weapon']));
      const rarity = safeGet(c, ['rarity', 'stars', 'quality']) || 0;
      const iconName = safeGet(c, ['filename_icon', 'icon', 'iconName', 'filename']) || '';

      const baseStats = {
        hp: safeGet(c, ['baseHp', 'hp', 'baseHP']),
        atk: safeGet(c, ['baseAtk', 'atk', 'baseATK']),
        def: safeGet(c, ['baseDef', 'def', 'baseDEF']),
        ascensionStat: safeGet(c, ['ascensionStat', 'ascensionBonus', 'specialized'])
      };

      const ascensionStats = dumpObject(safeGet(c, ['ascensionStats', 'statsByLevel', 'levelStats']));
      const costs = dumpObject(safeGet(c, ['costs', 'ascendCosts', 'ascension']));
      const ascendMaterials = dumpObject(safeGet(c, ['ascendMaterials', 'ascensionMaterials', 'ascend']));
      const skillOrder = safeGet(c, ['skillOrder', 'talentOrder', 'skillPriority']);

      characters.push({
        id,
        gameId: gameId !== undefined ? gameId : null,
        name: englishName || id,
        internalName: internalName || null,
        element,
        weaponType,
        rarity,
        iconName,
        baseStats,
        ascensionStats: ascensionStats || null,
        costs: costs || null,
        ascendMaterials: ascendMaterials || null,
        skillOrder: skillOrder || null
      });

      // Навыки
      const talents = safeGet(c, ['talents', 'skills', 'combatSkills']) || {};
      for (const [key, t] of Object.entries(talents)) {
        if (!t || typeof t !== 'object') continue;
        const skillId = `${id}_${key}`;
        const skillType = key === 'normal' ? 'normal' : key === 'skill' ? 'skill' : key === 'burst' ? 'burst' : key;
        skills.push({
          id: skillId,
          characterId: id,
          type: skillType,
          name: safeGet(t, ['name', 'englishName']) || '',
          description: safeGet(t, ['description', 'desc', 'text']) || '',
          params: dumpObject(safeGet(t, ['params', 'parameters', 'values', 'attributes'])) || null
        });
      }

      // Пассивки
      const passiveList = safeGet(c, ['passives', 'passiveTalents', 'talentsPassive']) || [];
      if (Array.isArray(passiveList)) {
        passiveList.forEach((p, idx) => {
          if (!p || typeof p !== 'object') return;
          passives.push({
            id: `${id}_passive_${idx}`,
            characterId: id,
            name: safeGet(p, ['name', 'englishName']) || '',
            description: safeGet(p, ['description', 'desc', 'text']) || '',
            unlock: safeGet(p, ['unlock', 'unlockLevel', 'ascension']) || null
          });
        });
      }

      // Созвездия
      const constellationList = safeGet(c, ['constellations', 'constellation']) || [];
      if (Array.isArray(constellationList)) {
        constellationList.forEach((co, idx) => {
          if (!co || typeof co !== 'object') return;
          constellations.push({
            id: `${id}_constellation_${idx + 1}`,
            characterId: id,
            name: safeGet(co, ['name', 'englishName']) || '',
            level: idx + 1,
            description: safeGet(co, ['description', 'desc', 'text']) || '',
            effects: dumpObject(safeGet(co, ['effects', 'values', 'params'])) || null
          });
        });
      }

      // Локализации персонажа
      for (const lang of LANGUAGES) {
        try {
          const loc = genshin.characters(englishName, { resultLanguage: LANG_MAP[lang] });
          if (loc) {
            locales[lang][id] = {
              name: safeGet(loc, ['name', 'englishName']) || englishName,
              element: safeGet(loc, ['elementText', 'element']) || element,
              weaponType: safeGet(loc, ['weaponText', 'weaponType']) || weaponType
            };
          }
        } catch (e) {}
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

  console.log(`Персонажи: ${characters.length}, навыки: ${skills.length}, пассивки: ${passives.length}, созвездия: ${constellations.length}`);
  return { characters, skills, passives, constellations };
}

// ---------- манифест ----------
function generateManifest() {
  const files = [
    'weapons.json',
    'weapon_passives.json',
    'characters.json',
    'skills.json',
    'character_passives.json',
    'constellations.json',
    'artifacts.json',
    'artifact_effects.json'
  ];

  const manifest = {
    generatedAt: new Date().toISOString(),
    version: '1.0.0',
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
function main() {
  console.log('=== Генерация данных ===');
  generateWeaponsAndPassives();
  generateArtifacts();
  generateCharactersAndTalents();
  generateManifest();
  console.log('=== Готово ===');
}

main();
