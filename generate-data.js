const genshin = require('genshin-db');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OWNER = 'mrzakharov2001-prog';
const REPO = 'paimon-engine';
const LANGUAGES = ['ru', 'en', 'zh'];
const LANG_MAP = { ru: 'Russian', en: 'English', zh: 'ChineseSimplified' };

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function writeIfChanged(file, content) {
  ensureDir(path.dirname(file));
  if (fs.existsSync(file)) {
    const old = fs.readFileSync(file, 'utf8');
    if (old === content) {
      console.log(`  без изменений: ${file}`);
      return false;
    }
  }
  fs.writeFileSync(file, content, 'utf8');
  console.log(`  записан: ${file}`);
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
    if (Array.isArray(vals)) {
      const parsed = vals.map(v => {
        if (typeof v === 'number') return v;
        const n = parsePercentText(v);
        return n !== null ? n : null;
      }).filter(v => v !== null);
      return parsed.length ? parsed : null;
    }
    if (vals !== undefined && vals !== null && vals !== '') {
      const n = parsePercentText(vals);
      return n !== null ? [n] : null;
    }
    return null;
  });
  const hasValues = rawValues.some(v => Array.isArray(v) && v.length > 0);
  const effects = hasValues ? [{
    refines: rawValues.map(v => {
      if (!Array.isArray(v) || v.length === 0) return null;
      return v.length === 1 ? v[0] : v;
    }),
    rawDescriptions: refines
  }] : [];
  return { refines, effects };
}

function generateWeapons() {
  const rawWeapons = fetchAllWeapons();
  const weaponsMap = new Map();
  const passivesMap = new Map();
  const locales = { ru: {}, en: {}, zh: {} };
  let duplicates = 0;

  for (const w of rawWeapons) {
    if (!w || typeof w !== 'object') continue;
    try {
      const gameId = safeGet(w, ['id', 'gameId', 'weaponId']);
      const internalName = safeGet(w, ['internalName', 'internal_name']);
      const englishName = safeGet(w, ['englishName', 'name']);
      const type = normWeaponType(safeGet(w, ['weapontype', 'weaponType', 'weaponText', 'type']));
      const dedupKey = String(gameId || internalName || `${englishName}_${type}`);
      if (weaponsMap.has(dedupKey)) {
        duplicates++;
        console.warn(`  дубликат оружия пропущен: ${dedupKey} (${englishName})`);
        continue;
      }

      const id = String(gameId || slugify(internalName || englishName));
      const rarity = Number(safeGet(w, ['rarity', 'stars'])) || 0;
      const iconName = deepGet(w, [
        ['images', 'filename_icon'],
        ['images', 'filename_icon_awaken'],
        ['images', 'icon'],
        'iconName', 'filename'
      ]) || '';

      // baseAtk: сначала пробуем stats(90), затем baseAtkValue, затем fallback-поля
      let baseAtk = 0;
      if (typeof w.stats === 'function') {
        try {
          const stats90 = w.stats(90);
          if (stats90 && typeof stats90 === 'object') {
            baseAtk = Number(safeGet(stats90, ['baseAtk', 'atk', 'baseatk'])) || 0;
          }
        } catch (e) {}
      }
      if (!baseAtk) {
        baseAtk = Number(safeGet(w, ['baseAtkValue', 'baseatk', 'baseAtk', 'base_atk', 'atk', 'baseAttack'])) || 0;
      }

      // subStat: mainStatType + baseStatText
      let subStat = null;
      const mainStatType = safeGet(w, ['mainStatType', 'substat', 'subStat', 'sub_stat']);
      const baseStatText = safeGet(w, ['baseStatText', 'subvalue', 'subValue', 'sub_value']);
      if (mainStatType) {
        let statValue = parsePercentText(baseStatText);
        if (statValue === null) {
          const num = Number(baseStatText);
          statValue = Number.isNaN(num) ? 0 : num;
        }
        subStat = {
          type: mapStatType(mainStatType),
          value: statValue
        };
      } else if (baseStatText !== undefined && baseStatText !== null) {
        const num = parsePercentText(baseStatText);
        if (num !== null) {
          subStat = { type: 'unknown', value: num };
        }
      }

      let baseAtkCurve = deepGet(w, [['baseAtkCurve'], ['curve'], ['stats']]);
      if (!baseAtkCurve || typeof baseAtkCurve !== 'object') {
        baseAtkCurve = { '90': baseAtk };
      } else if (Array.isArray(baseAtkCurve)) {
        baseAtkCurve = { '90': baseAtk };
      }

      const passiveId = `${id}_passive`;
      const passiveNameEn = safeGet(w, ['effectName', 'passiveName', 'passive']) || '';
      const { refines, effects } = extractPassiveRanks(w);

      weaponsMap.set(dedupKey, {
        id,
        gameId: gameId !== undefined ? gameId : null,
        type,
        rarity,
        iconName,
        baseAtk,
        baseAtkCurve,
        subStat,
        passiveId
      });

      passivesMap.set(passiveId, {
        passiveId,
        weaponId: id,
        refines,
        effects
      });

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
              passive: { name: typeof passiveNameEn === 'string' ? passiveNameEn : '', refines }
            };
          }
        } catch (e) {
          locales[lang][id] = {
            name: englishName || id,
            passive: { name: typeof passiveNameEn === 'string' ? passiveNameEn : '', refines }
          };
        }
      }
    } catch (e) {
      console.warn(`  пропущено оружие: ${e.message}`);
    }
  }

  const weapons = Array.from(weaponsMap.values());
  const passives = Array.from(passivesMap.values());

  let badBaseAtk = 0;
  let badSubStat = 0;
  for (const w of weapons) {
    if (!(w.baseAtk > 0)) {
      badBaseAtk++;
      console.warn(`  предупреждение: baseAtk <= 0 у оружия ${w.id}`);
    }
    if (!w.subStat) {
      badSubStat++;
      console.warn(`  предупреждение: subStat = null у оружия ${w.id}`);
    }
  }

  const passiveIds = new Set(passives.map(p => p.passiveId));
  for (const w of weapons) {
    if (!passiveIds.has(w.passiveId)) {
      console.error(`Ошибка: passiveId ${w.passiveId} у оружия ${w.id} не найден`);
      process.exit(1);
    }
  }
  for (const p of passives) {
    if (!Array.isArray(p.refines) || p.refines.length !== 5) {
      console.error(`Ошибка: refines у пассивки ${p.passiveId} имеет неверную длину`);
      process.exit(1);
    }
  }

  if (weapons.length > 0 && ((badBaseAtk + badSubStat) / weapons.length) > 0.1) {
    console.error(`Ошибка: более 10% оружия без baseAtk или subStat (${badBaseAtk + badSubStat}/${weapons.length})`);
    process.exit(1);
  }

  console.log(`Обработано оружия: ${weapons.length}, пассивок: ${passives.length}, дубликатов: ${duplicates}`);

  writeIfChanged('weapons.json', JSON.stringify(weapons, null, 2));
  writeIfChanged('weapon_passives.json', JSON.stringify(passives, null, 2));
  for (const lang of LANGUAGES) {
    writeIfChanged(`locales/${lang}/weapons.json`, JSON.stringify(locales[lang], null, 2));
  }

  return { weapons, passives };
}

function generateArtifacts() {
  const rawArtifacts = fetchAllArtifacts();
  const setsMap = new Map();
  const effects = [];
  const locales = { ru: {}, en: {}, zh: {} };
  let duplicates = 0;

  for (const a of rawArtifacts) {
    if (!a || typeof a !== 'object') continue;
    try {
      const englishName = safeGet(a, ['englishName', 'name']);
      if (!englishName) continue;
      const internalName = safeGet(a, ['internalName', 'internal_name']);
      const setId = slugify(internalName || englishName);
      if (setsMap.has(setId)) {
        duplicates++;
        console.warn(`  дубликат сета артефактов пропущен: ${setId}`);
        continue;
      }

      const rarityRaw = safeGet(a, ['rarity', 'rarities', 'maxRarity', 'stars']);
      const rarity = Array.isArray(rarityRaw)
        ? rarityRaw.map(Number).filter(n => !Number.isNaN(n))
        : (Number(rarityRaw) || 0);

      const images = a.images || {};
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
        rarity,
        iconName,
        slots,
        effectIds: { '2': effect2, '4': effect4 }
      });

      effects.push({ effectId: effect2, setId, pc: '2', calc: null });
      effects.push({ effectId: effect4, setId, pc: '4', calc: null });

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
          locales[lang][setId] = { name: englishName, bonuses: { '2': '', '4': '' } };
        }
      }
    } catch (e) {
      console.warn(`  пропущен артефакт: ${e.message}`);
    }
  }

  const artifacts = Array.from(setsMap.values());
  console.log(`Обработано сетов артефактов: ${artifacts.length}, эффектов: ${effects.length}, дубликатов: ${duplicates}`);

  writeIfChanged('artifacts.json', JSON.stringify(artifacts, null, 2));
  writeIfChanged('artifact_effects.json', JSON.stringify(effects, null, 2));
  for (const lang of LANGUAGES) {
    writeIfChanged(`locales/${lang}/artifacts.json`, JSON.stringify(locales[lang], null, 2));
  }

  return { artifacts, effects };
}

function generateCharacters() { console.log('generateCharacters: заглушка'); }
function generateSkills() { console.log('generateSkills: заглушка'); }
function generatePassives() { console.log('generatePassives: заглушка'); }
function generateBuffs() { console.log('generateBuffs: заглушка'); }
function generateMechanics() { console.log('generateMechanics: заглушка'); }
function generateConditions() { console.log('generateConditions: заглушка'); }
function generateTriggers() { console.log('generateTriggers: заглушка'); }
function generateModifiers() { console.log('generateModifiers: заглушка'); }
function generateEnemy() { console.log('generateEnemy: заглушка'); }
function generateReactions() { console.log('generateReactions: заглушка'); }
function generateArtifactRules() { console.log('generateArtifactRules: заглушка'); }
function generateRules() { console.log('generateRules: заглушка'); }
function generateGrading() { console.log('generateGrading: заглушка'); }

function getPatch() {
  try {
    if (typeof genshin.getVersion === 'function') {
      const v = genshin.getVersion();
      if (v) return String(v);
    }
    if (genshin.version) return String(genshin.version);
  } catch (e) {}
  return 'unknown';
}

function updateManifest(generatedFiles) {
  const manifestPath = 'manifest.json';
  let manifest = {
    meta: {
      schemaVersion: '1.0.0',
      generatedAt: new Date().toISOString(),
      generatorVersion: '1.0.0',
      patch: 'unknown',
      project: "Paimon's Choice",
      repository: `${OWNER}/${REPO}`
    },
    files: {},
    dependencies: [
      { name: 'genshin-db', version: 'latest', role: 'source' },
      { name: 'genshinsim/gcsim', version: 'latest', role: 'mechanics-source' }
    ],
    locales: ['ru', 'en', 'zh'],
    schema: {
      weapons: '1.0.0',
      weapon_passives: '1.0.0',
      artifacts: '1.0.0',
      artifact_effects: '1.0.0',
      locales: '1.0.0',
      engine: '1.0.0'
    }
  };

  if (fs.existsSync(manifestPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      manifest = {
        ...manifest,
        ...existing,
        meta: { ...manifest.meta, ...(existing.meta || {}) },
        files: { ...(existing.files || {}) },
        schema: { ...manifest.schema, ...(existing.schema || {}) }
      };
    } catch (e) {
      console.warn('  не удалось прочитать существующий manifest.json:', e.message);
    }
  }

  manifest.meta.generatedAt = new Date().toISOString();
  manifest.meta.patch = getPatch();

  for (const file of generatedFiles) {
    if (!fs.existsSync(file)) {
      console.warn(`  файл не найден при обновлении манифеста: ${file}`);
      continue;
    }
    const content = fs.readFileSync(file, 'utf8');
    if (content.trim().length <= 2) {
      console.warn(`  предупреждение: сгенерированный файл пуст или почти пуст: ${file}`);
    }
    manifest.files[file] = {
      version: '1.0.0',
      hash: sha256(content),
      size: Buffer.byteLength(content, 'utf8'),
      generatedAt: new Date().toISOString()
    };
  }

  writeIfChanged(manifestPath, JSON.stringify(manifest, null, 2));
}

function main() {
  generateWeapons();
  generateArtifacts();
  generateCharacters();
  generateSkills();
  generatePassives();
  generateBuffs();
  generateMechanics();
  generateConditions();
  generateTriggers();
  generateModifiers();
  generateEnemy();
  generateReactions();
  generateArtifactRules();
  generateRules();
  generateGrading();

  updateManifest([
    'weapons.json',
    'weapon_passives.json',
    'locales/ru/weapons.json',
    'locales/en/weapons.json',
    'locales/zh/weapons.json',
    'artifacts.json',
    'artifact_effects.json',
    'locales/ru/artifacts.json',
    'locales/en/artifacts.json',
    'locales/zh/artifacts.json'
  ]);

  console.log('DONE');
}

try {
  main();
} catch (e) {
  console.error('FATAL', e);
  process.exit(1);
}
