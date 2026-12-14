// generate-data.js
// Генерирует characters.json, weapons.json, artifacts.json с полями name (рус) и enName (англ).
const genshin = require('genshin-db');
const fs = require('fs');

const manualCharacters = [
  { id: 10000150, avatarId: 10000150, name: "Одетта", enName: "Odette", element: "cryo", rarity: 5, weaponType: "sword", role: "unknown", scalingStat: "atk", fieldTime: 10, energyCost: 60, energyNeed: 1.2, source: "7.0" },
  { id: 10000151, avatarId: 10000151, name: "Анастасия", enName: "Anastasya", element: "cryo", rarity: 5, weaponType: "bow", role: "unknown", scalingStat: "atk", fieldTime: 8, energyCost: 70, energyNeed: 1.4, source: "7.3" },
  { id: 10000152, avatarId: 10000152, name: "Даника", enName: "Danica", element: "electro", rarity: 5, weaponType: "claymore", role: "unknown", scalingStat: "atk", fieldTime: 5, energyCost: 60, energyNeed: 1.3, source: "7.3" }
];

function getRuName(kind, enName) {
  try {
    let obj = null;
    if (kind === 'character') obj = genshin.characters(enName, { resultLanguage: 'Russian' });
    else if (kind === 'weapon') obj = genshin.weapons(enName, { resultLanguage: 'Russian' });
    else if (kind === 'artifact') obj = genshin.artifacts(enName, { resultLanguage: 'Russian' });
    if (obj && obj.name && typeof obj.name === 'string') return obj.name;
  } catch (e) {
    // если русского перевода нет — оставляем английское имя
  }
  return enName;
}

function normalizeWeaponType(raw) {
  if (!raw) return 'unknown';
  const s = String(raw).toLowerCase();
  if (s.includes('sword') || s.includes('one_hand')) return 'sword';
  if (s.includes('claymore') || s.includes('two_hand')) return 'claymore';
  if (s.includes('polearm') || s.includes('pole')) return 'polearm';
  if (s.includes('bow')) return 'bow';
  if (s.includes('catalyst')) return 'catalyst';
  return s.replace('weapon_', '');
}

function generateCharacters() {
  const allNames = genshin.characters('names', { matchCategories: true }) || [];
  const characters = [];

  for (const name of allNames) {
    const charEn = genshin.characters(name);
    if (!charEn) continue;
    if (manualCharacters.some(m => m.enName === charEn.name)) continue;

    const ruName = getRuName('character', charEn.name);

    characters.push({
      id: charEn.id || charEn.internalId || null,
      avatarId: charEn.id || charEn.internalId || null,
      name: ruName,
      enName: charEn.name,
      element: String(charEn.element || 'unknown').toLowerCase(),
      rarity: charEn.rarity || 4,
      weaponType: normalizeWeaponType(charEn.weaponType),
      role: "unknown",
      scalingStat: "atk",
      fieldTime: 8,
      energyCost: charEn.burstCost || (charEn.costs && charEn.costs.burst) || 60,
      energyNeed: 1.2,
      source: "genshin-db"
    });
  }

  characters.push(...manualCharacters);
  fs.writeFileSync('characters.json', JSON.stringify(characters, null, 2));
  console.log(`characters.json: ${characters.length}`);
}

function generateWeapons() {
  const allNames = genshin.weapons('names', { matchCategories: true }) || [];
  const weapons = [];

  for (const name of allNames) {
    const wEn = genshin.weapons(name);
    if (!wEn) continue;

    const ruName = getRuName('weapon', wEn.name || name);

    let subStat = null;
    if (wEn.mainStat && typeof wEn.mainStat === 'object') {
      subStat = { type: wEn.mainStat.type, value: wEn.mainStat.value };
    } else if (wEn.substat) {
      subStat = { type: wEn.substat.type || wEn.substat, value: wEn.substat.value || 0 };
    }

    weapons.push({
      id: wEn.id || null,
      gameId: wEn.id || null,
      enName: wEn.name,
      name: ruName,
      type: normalizeWeaponType(wEn.weaponType),
      rarity: wEn.rarity || 4,
      baseAtk: wEn.baseAtkValue || wEn.baseAtk || 0,
      subStat,
      passive: wEn.effect ? { name: wEn.effectName || "", description: wEn.effect } : null,
      source: "genshin-db"
    });
  }

  fs.writeFileSync('weapons.json', JSON.stringify(weapons, null, 2));
  console.log(`weapons.json: ${weapons.length}`);
}

function generateArtifacts() {
  const allNames = genshin.artifacts('names', { matchCategories: true }) || [];
  const artifacts = [];

  for (const name of allNames) {
    const aEn = genshin.artifacts(name);
    if (!aEn) continue;

    const ruName = getRuName('artifact', aEn.name || name);
    const effects = aEn.setEffects || aEn.bonuses || {};

    artifacts.push({
      id: aEn.id || null,
      setId: aEn.id || null,
      enName: aEn.name,
      name: ruName,
      rarity: aEn.maxRarity || aEn.rarity || 5,
      bonuses: {
        "2": effects["2"] || effects[2] || null,
        "4": effects["4"] || effects[4] || null
      },
      calc: { "2pc": {}, "4pc": {} },
      source: "genshin-db"
    });
  }

  fs.writeFileSync('artifacts.json', JSON.stringify(artifacts, null, 2));
  console.log(`artifacts.json: ${artifacts.length}`);
}

try {
  generateCharacters();
  generateWeapons();
  generateArtifacts();
  console.log("DONE: all data files generated with Russian names");
} catch (err) {
  console.error("GENERATION ERROR:", err);
  process.exit(1);
}
