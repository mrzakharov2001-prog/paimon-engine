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

function normType(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('sword') || s.includes('one_hand')) return 'sword';
  if (s.includes('claymore') || s.includes('two_hand')) return 'claymore';
  if (s.includes('polearm') || s.includes('pole')) return 'polearm';
  if (s.includes('bow')) return 'bow';
  if (s.includes('catalyst')) return 'catalyst';
  return s.replace('weapon_', '') || 'unknown';
}

function safeGet(obj, keys) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null) return obj[k];
  }
  return undefined;
}

function generateWeapons() {
  const names = genshin.weapons('names', { matchCategories: true }) || [];
  const weapons = [];
  const passives = [];
  const locales = { ru: {}, en: {}, zh: {} };

  for (const name of names) {
    try {
      const w = genshin.weapons(name, { resultLanguage: 'English' });
      if (!w) continue;

      const id = safeGet(w, ['internalName', 'id', 'name']) || String(name).toLowerCase().replace(/\s+/g, '_');
      const type = normType(safeGet(w, ['weaponType', 'type', 'weaponText']));
      const rarity = safeGet(w, ['rarity', 'stars']) || 0;
      const iconName = safeGet(w, ['iconName', 'icon', 'filename']) || '';
      const baseAtk = safeGet(w, ['baseAtk', 'atk', 'baseAttack']) || 0;
      const subStatRaw = safeGet(w, ['mainStat', 'subStat', 'secondaryStat']);
      let subStat = null;
      if (subStatRaw && typeof subStatRaw === 'object') {
        subStat = {
          type: safeGet(subStatRaw, ['type', 'name', 'statType']) || 'unknown',
          value: safeGet(subStatRaw, ['value', 'statValue']) || 0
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
        if (Array.isArray(r)) refines = r.map(v => (typeof v === 'number' ? v : Number(v) || 0));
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
        const langMap = { ru: 'Russian', en: 'English', zh: 'ChineseSimplified' };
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

  return { weapons, passives };
}

function generateArtifacts() {
  console.log('generateArtifacts: заглушка');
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
      engine: '1.0.0'
    }
  };

  if (fs.existsSync(manifestPath)) {
    try {
      manifest = { ...manifest, ...JSON.parse(fs.readFileSync(manifestPath, 'utf8')) };
    } catch (e) {}
  }

  manifest.meta.generatedAt = new Date().toISOString();

  for (const [file, info] of Object.entries(files)) {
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
  const { weapons, passives } = generateWeapons();

  // Валидация ссылочной целостности
  const passiveIds = new Set(passives.map(p => p.passiveId));
  for (const w of weapons) {
    if (!passiveIds.has(w.passiveId)) {
      console.error(`Ошибка: passiveId ${w.passiveId} у оружия ${w.id} не найден в weapon_passives.json`);
      process.exit(1);
    }
  }
  console.log('Валидация ссылочной целостности пройдена');

  generateArtifacts();
  generateCharacters();
  generateSkills();

  updateManifest({
    'weapons.json': true,
    'weapon_passives.json': true,
    'locales/ru/weapons.json': true,
    'locales/en/weapons.json': true,
    'locales/zh/weapons.json': true
  });

  console.log('DONE');
}

try {
  main();
} catch (e) {
  console.error('FATAL', e);
  process.exit(1);
}
