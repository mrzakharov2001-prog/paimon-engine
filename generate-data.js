const genshin = require('genshin-db');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OWNER = 'mrzakharov2001-prog';
const REPO = 'paimon-engine';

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
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null) return obj[k];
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

function normType(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('sword') || s.includes('one_hand')) return 'sword';
  if (s.includes('claymore') || s.includes('two_hand')) return 'claymore';
  if (s.includes('polearm') || s.includes('pole')) return 'polearm';
  if (s.includes('bow')) return 'bow';
  if (s.includes('catalyst')) return 'catalyst';
  return s.replace('weapon_', '') || 'unknown';
}

function normSlot(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('flower')) return 'flower';
  if (s.includes('plume') || s.includes('feather') || s.includes('death')) return 'plume';
  if (s.includes('sands') || s.includes('time')) return 'sands';
  if (s.includes('goblet') || s.includes('cup')) return 'goblet';
  if (s.includes('circlet') || s.includes('crown')) return 'circlet';
  return s || 'unknown';
}

function generateWeapons() {
  const names = genshin.weapons('names', { matchCategories: true }) || [];
  const weapons = [];
  const passives = [];
  const locales = { ru: {}, en: {}, zh: {} };
  const langMap = { ru: 'Russian', en: 'English', zh: 'ChineseSimplified' };

  for (const name of names) {
    try {
      const w = genshin.weapons(name, { resultLanguage: 'English' });
      if (!w) continue;

      const id = String(safeGet(w, ['internalName', 'id', 'name']) || slugify(name));
      const type = normType(safeGet(w, ['weaponType', 'type', 'weaponText']));
      const rarity = Number(safeGet(w, ['rarity', 'stars'])) || 0;
      const iconName = safeGet(w, ['iconName', 'icon', 'filename']) || '';
      const baseAtk = Number(safeGet(w, ['baseAtk', 'atk', 'baseAttack'])) || 0;
      const subStatRaw = safeGet(w, ['mainStat', 'subStat', 'secondaryStat']);
      let subStat = null;
      if (subStatRaw && typeof subStatRaw === 'object') {
        subStat = {
          type: safeGet(subStatRaw, ['type', 'name', 'statType']) || 'unknown',
          value: Number(safeGet(subStatRaw, ['value', 'statValue'])) || 0
        };
      } else if (typeof subStatRaw === 'string') {
        subStat = { type: subStatRaw, value: 0 };
      }

      const passiveId = `${id}_passive`;
      const passiveRaw = safeGet(w, ['passive', 'effect', 'passiveName']);
      let passiveName = '';
      let refines = [];
      if (passiveRaw && typeof passiveRaw === 'object') {
        passiveName = safeGet(passiveRaw, ['name', 'title']) || '';
        const r = safeGet(passiveRaw, ['refines', 'ranks', 'values']);
        if (Array.isArray(r)) refines = r.map(v => Number(v) || 0);
      } else if (typeof passiveRaw === 'string') {
        passiveName = passiveRaw;
      }

      weapons.push({
        id,
        gameId: safeGet(w, ['id', 'gameId']) || null,
        type,
        rarity,
        iconName,
        baseAtk,
        baseAtkCurve: null,
        subStat,
        passiveId
      });

      passives.push({
        passiveId,
        weaponId: id,
        refines,
        effects: []
      });

      for (const lang of ['ru', 'en', 'zh']) {
        try {
          const loc = genshin.weapons(name, { resultLanguage: langMap[lang] });
          if (loc) {
            locales[lang][id] = {
              name: safeGet(loc, ['name', 'englishName']) || name,
              passive: {
                name: safeGet(loc, ['passiveName', 'passive']) || passiveName,
                refines: refines.map(v => String(v))
              }
            };
          }
        } catch (e) {}
      }
    } catch (e) {
      console.warn(`  пропущено оружие ${name}: ${e.message}`);
    }
  }

  console.log(`Обработано оружия: ${weapons.length}, пассивок: ${passives.length}`);

  writeIfChanged('weapons.json', JSON.stringify(weapons, null, 2));
  writeIfChanged('weapon_passives.json', JSON.stringify(passives, null, 2));
  writeIfChanged('locales/ru/weapons.json', JSON.stringify(locales.ru, null, 2));
  writeIfChanged('locales/en/weapons.json', JSON.stringify(locales.en, null, 2));
  writeIfChanged('locales/zh/weapons.json', JSON.stringify(locales.zh, null, 2));

  const passiveIds = new Set(passives.map(p => p.passiveId));
  for (const w of weapons) {
    if (!passiveIds.has(w.passiveId)) {
      console.error(`Ошибка: passiveId ${w.passiveId} у оружия ${w.id} не найден`);
      process.exit(1);
    }
  }

  return { weapons, passives };
}

function generateArtifacts() {
  let rawList = [];
  try {
    rawList = genshin.artifacts('all', { matchCategories: true }) || [];
    if (!Array.isArray(rawList)) rawList = [];
  } catch (e) {
    try {
      rawList = genshin.artifacts('all') || [];
      if (!Array.isArray(rawList)) rawList = [];
    } catch (e2) {
      console.warn('  не удалось получить список артефактов:', e2.message);
      rawList = [];
    }
  }

  const setsMap = new Map();
  const langMap = { ru: 'Russian', en: 'English', zh: 'ChineseSimplified' };
  const locales = { ru: {}, en: {}, zh: {} };

  for (const item of rawList) {
    try {
      const a = typeof item === 'string'
        ? genshin.artifacts(item, { resultLanguage: 'English' })
        : item;
      if (!a) continue;

      const setName = String(safeGet(a, ['set', 'setName', 'artifactSet', 'name']) || '');
      if (!setName) continue;

      const setId = slugify(setName);
      const rarity = Number(safeGet(a, ['rarity', 'maxRarity', 'stars'])) || 0;
      const slot = normSlot(safeGet(a, ['slot', 'pieceType', 'type']));
      const iconName = safeGet(a, ['iconName', 'icon', 'filename']) || '';

      if (!setsMap.has(setId)) {
        setsMap.set(setId, {
          id: setId,
          gameId: safeGet(a, ['setId', 'id']) || null,
          rarities: new Set(),
          pieces: {},
          iconName: '',
          effectId: `${setId}_effect`,
          bonuses: {}
        });
      }

      const setObj = setsMap.get(setId);
      if (rarity) setObj.rarities.add(rarity);
      if (slot) setObj.pieces[slot] = { iconName };
      if (!setObj.iconName && iconName) setObj.iconName = iconName;

      const bonuses = safeGet(a, ['bonuses', 'setBonus', 'effects']);
      if (bonuses && typeof bonuses === 'object') {
        if (bonuses['2pc'] || bonuses['2']) setObj.bonuses.twoPiece = bonuses['2pc'] || bonuses['2'];
        if (bonuses['4pc'] || bonuses['4']) setObj.bonuses.fourPiece = bonuses['4pc'] || bonuses['4'];
      }

      for (const lang of ['ru', 'en', 'zh']) {
        try {
          const loc = typeof item === 'string'
            ? genshin.artifacts(item, { resultLanguage: langMap[lang] })
            : genshin.artifacts(safeGet(a, ['name', 'setName']), { resultLanguage: langMap[lang] });
          if (loc) {
            if (!locales[lang][setId]) {
              locales[lang][setId] = { name: setName, bonuses: {}, pieces: {} };
            }
            if (slot) {
              locales[lang][setId].pieces[slot] = safeGet(loc, ['name', 'englishName']) || '';
            }
            const locBonuses = safeGet(loc, ['bonuses', 'setBonus', 'effects']);
            if (locBonuses && typeof locBonuses === 'object') {
              if (locBonuses['2pc'] || locBonuses['2']) locales[lang][setId].bonuses.twoPiece = locBonuses['2pc'] || locBonuses['2'];
              if (locBonuses['4pc'] || locBonuses['4']) locales[lang][setId].bonuses.fourPiece = locBonuses['4pc'] || locBonuses['4'];
            }
          }
        } catch (e) {}
      }
    } catch (e) {
      console.warn(`  пропущен артефакт: ${e.message}`);
    }
  }

  const artifacts = [];
  const effects = [];

  for (const [, setObj] of setsMap.entries()) {
    artifacts.push({
      id: setObj.id,
      gameId: setObj.gameId,
      rarities: Array.from(setObj.rarities).sort((a, b) => a - b),
      iconName: setObj.iconName,
      pieces: setObj.pieces,
      effectId: setObj.effectId
    });

    effects.push({
      effectId: setObj.effectId,
      artifactId: setObj.id,
      twoPiece: [],
      fourPiece: [],
      rawBonuses: setObj.bonuses
    });

    if (locales.en[setObj.id] && setObj.bonuses.twoPiece) {
      locales.en[setObj.id].bonuses.twoPiece = setObj.bonuses.twoPiece;
    }
    if (locales.en[setObj.id] && setObj.bonuses.fourPiece) {
      locales.en[setObj.id].bonuses.fourPiece = setObj.bonuses.fourPiece;
    }
  }

  console.log(`Обработано сетов артефактов: ${artifacts.length}, эффектов: ${effects.length}`);

  writeIfChanged('artifacts.json', JSON.stringify(artifacts, null, 2));
  writeIfChanged('artifact_effects.json', JSON.stringify(effects, null, 2));
  writeIfChanged('locales/ru/artifacts.json', JSON.stringify(locales.ru, null, 2));
  writeIfChanged('locales/en/artifacts.json', JSON.stringify(locales.en, null, 2));
  writeIfChanged('locales/zh/artifacts.json', JSON.stringify(locales.zh, null, 2));

  const effectIds = new Set(effects.map(e => e.effectId));
  for (const a of artifacts) {
    if (!effectIds.has(a.effectId)) {
      console.error(`Ошибка: effectId ${a.effectId} у артефакта ${a.id} не найден`);
      process.exit(1);
    }
  }

  return { artifacts, effects };
}

function generateCharacters() {
  console.log('generateCharacters: заглушка');
}
function generateSkills() {
  console.log('generateSkills: заглушка');
}

function updateManifest(files) {
  const manifestPath = 'manifest.json';
  let manifest = {
    meta: {
      schemaVersion: '1.0.0',
      generatedAt: new Date().toISOString(),
      generatorVersion: '1.0.0',
      patch: null,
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
      engine: '1.0.0'
    }
  };

  if (fs.existsSync(manifestPath)) {
    try {
      manifest = { ...manifest, ...JSON.parse(fs.readFileSync(manifestPath, 'utf8')) };
    } catch (e) {}
  }

  manifest.meta.generatedAt = new Date().toISOString();

  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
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
