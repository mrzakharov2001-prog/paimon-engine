// generate-data.js
// Автоматически запускается через GitHub Actions (.github/workflows/generate.yml)
// Создаёт characters.json, weapons.json, artifacts.json в корне репозитория.

const genshin = require('genshin-db');
const fs = require('fs');

// Ручные данные для персонажей 7.x (genshin-db обновлён до 6.4)
const manualCharacters = [
  {
    id: 10000150,
    avatarId: 10000150,
    name: "奥黛塔",
    enName: "Odette",
    element: "cryo",
    rarity: 5,
    weaponType: "sword",
    role: "mainDps",
    scalingStat: "atk",
    fieldTime: 10,
    energyCost: 60,
    energyNeed: 1.2,
    source: "7.0 (12.08.2026)"
  },
  {
    id: 10000151,
    avatarId: 10000151,
    name: "安娜丝塔夏",
    enName: "Anastasya",
    element: "cryo",
    rarity: 5,
    weaponType: "bow",
    role: "stellarDps",
    scalingStat: "atk",
    fieldTime: 8,
    energyCost: 70,
    energyNeed: 1.4,
    source: "7.3 (16.12.2026)"
  },
  {
    id: 10000152,
    avatarId: 10000152,
    name: "达妮卡",
    enName: "Danica",
    element: "electro",
    rarity: 5,
    weaponType: "claymore",
    role: "atkBuffer",
    scalingStat: "atk",
    fieldTime: 5,
    energyCost: 60,
    energyNeed: 1.3,
    source: "7.3 (16.12.2026)"
  }
];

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
    const char = genshin.characters(name);
    if (!char) continue;
    if (manualCharacters.some(m => m.enName === char.name)) continue;

    characters.push({
      id: char.id || char.internalId || null,
      avatarId: char.id || char.internalId || null,
      name: char.name,
      enName: char.name,
      element: String(char.element || 'unknown').toLowerCase(),
      rarity: char.rarity || 4,
      weaponType: normalizeWeaponType(char.weaponType),
      role: "unknown",
      scalingStat: "atk",
      fieldTime: 8,
      energyCost:
        char.burstCost ||
        (char.costs && char.costs.burst) ||
        60,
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
    const w = genshin.weapons(name);
    if (!w) continue;

    let subStat = null;
    if (w.mainStat && typeof w.mainStat === 'object') {
      subStat = { type: w.mainStat.type, value: w.mainStat.value };
    } else if (w.substat) {
      subStat = { type: w.substat.type || w.substat, value: w.substat.value || 0 };
    }

    weapons.push({
      id: w.id || null,
      gameId: w.id || null,
      enName: w.name,
      name: w.name,
      type: normalizeWeaponType(w.weaponType),
      rarity: w.rarity || 4,
      baseAtk: w.baseAtkValue || w.baseAtk || 0,
      subStat,
      passive: w.effect
        ? { name: w.effectName || "", description: w.effect }
        : null,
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
    const a = genshin.artifacts(name);
    if (!a) continue;

    const effects = a.setEffects || a.bonuses || {};

    artifacts.push({
      id: a.id || null,
      setId: a.id || null,
      enName: a.name,
      name: a.name,
      rarity: a.maxRarity || a.rarity || 5,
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
  console.log("DONE: all data files generated");
} catch (err) {
  console.error("GENERATION ERROR:", err);
  process.exit(1);
}
