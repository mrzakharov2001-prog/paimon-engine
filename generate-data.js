const genshin = require('genshin-db');
const fs = require('fs');

const manualCharacters = [
  { id: 10000150, avatarId: 10000150, name: "Одетта", enName: "Odette", element: "cryo", rarity: 5, weaponType: "sword", role: "unknown", scalingStat: "atk", energyCost: 60 },
  { id: 10000151, avatarId: 10000151, name: "Анастасия", enName: "Anastasya", element: "cryo", rarity: 5, weaponType: "bow", role: "unknown", scalingStat: "atk", energyCost: 70 },
  { id: 10000152, avatarId: 10000152, name: "Даника", enName: "Danica", element: "electro", rarity: 5, weaponType: "claymore", role: "unknown", scalingStat: "atk", energyCost: 60 },
  { id: 10000153, avatarId: 10000153, name: "Весна", enName: "Vesna", element: "anemo", rarity: 5, weaponType: "catalyst", role: "unknown", scalingStat: "atk", energyCost: 60 },
  { id: 10000154, avatarId: 10000154, name: "Водяница", enName: "Vodyanitsa", element: "hydro", rarity: 5, weaponType: "catalyst", role: "unknown", scalingStat: "hp", energyCost: 70 },
  { id: 10000155, avatarId: 10000155, name: "Мития", enName: "Mitya", element: "electro", rarity: 5, weaponType: "catalyst", role: "unknown", scalingStat: "atk", energyCost: 60 },
  { id: 10000156, avatarId: 10000156, name: "Валерий", enName: "Valery", element: "electro", rarity: 4, weaponType: "sword", role: "unknown", scalingStat: "hp", energyCost: 60 }
];

const getRu = (kind, en) => {
  try {
    const o = kind === 'character' ? genshin.characters(en, { resultLanguage: 'Russian' })
            : kind === 'weapon' ? genshin.weapons(en, { resultLanguage: 'Russian' })
            : genshin.artifacts(en, { resultLanguage: 'Russian' });
    if (o && typeof o.name === 'string' && o.name) return o.name;
  } catch (e) {}
  return en;
};

const normW = (raw) => {
  const s = String(raw || '').toLowerCase();
  if (s.includes('sword') || s.includes('one_hand')) return 'sword';
  if (s.includes('claymore') || s.includes('two_hand')) return 'claymore';
  if (s.includes('polearm') || s.includes('pole')) return 'polearm';
  if (s.includes('bow')) return 'bow';
  if (s.includes('catalyst')) return 'catalyst';
  return s.replace('weapon_', '') || 'unknown';
};

// ==== МАНУАЛЬНЫЕ ПРОФИЛИ ПОВЕДЕНИЯ НА ПОЛЕ И УСЛОВНЫХ ДЕЙСТВИЙ ====
const FIELD_PROFILES = {
  "Qiqi": {
    fieldPresence: "hybrid",
    fieldTimeWindow: { min: 0.5, max: 4, requiresActive: true },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Холодный клинок: лечение и Крио за кадром" },
      burst: { value: "conditional", isCore: false, condition: "emergencyHealing", desc: "Экстренное лечение по меткам; не тратить энергию, если HP отряда в норме" },
      normalAttacks: { value: "conditional", isCore: false, condition: "needHealingOrTalisman", desc: "ЛКМ нужны для лечения от E и наложения меток; при полном HP пропускаются" }
    }
  },
  "Bennett": {
    fieldPresence: "quickswap",
    fieldTimeWindow: { min: 0.7, max: 1.5, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Быстрый удар + энергия" },
      burst: { value: "critical", isCore: true, condition: "always", desc: "Главный бафф ATK и лечение" },
      normalAttacks: { value: "low", isCore: false, condition: "never", desc: "Не нужны" }
    }
  },
  "Furina": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.6, max: 1.5, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Призывы: закадровый урон" },
      burst: { value: "critical", isCore: true, condition: "always", desc: "Фанфары: бафф урона всему отряду" },
      normalAttacks: { value: "low", isCore: false, condition: "never", desc: "Только для смены стойки" }
    }
  },
  "Xiangling": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.5, max: 1.2, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Гоба за кадром" },
      burst: { value: "critical", isCore: true, condition: "always", desc: "Вращающееся копьё: основной урон" },
      normalAttacks: { value: "low", isCore: false, condition: "never", desc: "Не бьём" }
    }
  },
  "Xingqiu": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.4, max: 1.0, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Мечи дождя + энергия" },
      burst: { value: "critical", isCore: true, condition: "always", desc: "Закадровая Гидро-аппликация" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Yelan": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.4, max: 1.0, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Прорыв + энергия" },
      burst: { value: "critical", isCore: true, condition: "always", desc: "Кубик: закадровый урон и бафф" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Nahida": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.6, max: 2.0, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Отметка: Дендро-аппликация" },
      burst: { value: "high", isCore: true, condition: "partyHasReactiveElement", desc: "Купол: усиливает реактивную команду" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Kazuha": {
    fieldPresence: "quickswap",
    fieldTimeWindow: { min: 0.8, max: 1.6, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Сбор + свап-бафф" },
      burst: { value: "conditional", isCore: false, condition: "needsElementalUptime", desc: "Полезно для аппликации и урона, но не всегда обязательно" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Zhongli": {
    fieldPresence: "quickswap",
    fieldTimeWindow: { min: 0.5, max: 1.2, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Щит и стойка" },
      burst: { value: "low", isCore: false, condition: "optionalControl", desc: "Петрификация — опционально" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Hu Tao": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 8, max: 10, requiresActive: true },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Парамен: окно ЛКМ" },
      burst: { value: "conditional", isCore: false, condition: "lowHpOrEmergency", desc: "Для экстренного лечения/урона по низкому HP" },
      normalAttacks: { value: "critical", isCore: true, condition: "skillActive", desc: "N1C/N3C во время стойки" }
    }
  },
  "Raiden Shogun": {
    fieldPresence: "hybrid",
    fieldTimeWindow: { min: 3, max: 8, requiresActive: true },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Глаз бури: закадровый урон и бафф Q" },
      burst: { value: "critical", isCore: true, condition: "always", desc: "Мусо но Хитогачи: залив энергии" },
      normalAttacks: { value: "conditional", isCore: false, condition: "burstActive", desc: "Только во время ульты" }
    }
  },
  "Neuvillette": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 8, max: 12, requiresActive: true },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Источник капель" },
      burst: { value: "high", isCore: true, condition: "always", desc: "Урон и капли" },
      normalAttacks: { value: "critical", isCore: true, condition: "always", desc: "Заряженные: основной урон" }
    }
  },
  "Kuki Shinobu": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.4, max: 1.0, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Кольцо: Гипербутон / лечение" },
      burst: { value: "low", isCore: false, condition: "optional", desc: "Обычно не нужна" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Xiao": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 10, max: 14, requiresActive: true },
    rotationLogic: {
      skill: { value: "medium", isCore: false, condition: "energyOrGap", desc: "Для энергии/пробела" },
      burst: { value: "critical", isCore: true, condition: "always", desc: "Маска: длительное окно падений" },
      normalAttacks: { value: "critical", isCore: true, condition: "burstActive", desc: "Падения (Plunge)" }
    }
  },
  "Kokomi": {
    fieldPresence: "hybrid",
    fieldTimeWindow: { min: 1, max: 5, requiresActive: true },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Медуза: лечение и Гидро" },
      burst: { value: "conditional", isCore: false, condition: "needHealOrRefresh", desc: "Обновление медузы/лечение" },
      normalAttacks: { value: "conditional", isCore: false, condition: "burstActive", desc: "Только в ульте для лечения" }
    }
  },
  "Yae Miko": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.6, max: 1.5, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Тотемчики (3 шт.)" },
      burst: { value: "conditional", isCore: false, condition: "energySurplus", desc: "Дорогая ульта, часто опциональна" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Alhaitham": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 6, max: 10, requiresActive: true },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Проекция" },
      burst: { value: "high", isCore: true, condition: "always", desc: "Урон и зеркала" },
      normalAttacks: { value: "critical", isCore: true, condition: "always", desc: "Атаки с зеркалами" }
    }
  },
  "Arlecchino": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 7, max: 10, requiresActive: true },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Клеймо" },
      burst: { value: "conditional", isCore: false, condition: "lowHpOrRefresh", desc: "Лечение/обнуление КД" },
      normalAttacks: { value: "critical", isCore: true, condition: "always", desc: "ЛКМ после поглощения клейма" }
    }
  },
  "Mavuika": {
    fieldPresence: "hybrid",
    fieldTimeWindow: { min: 2, max: 9, requiresActive: true },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Закадровое солнце/аппликация" },
      burst: { value: "critical", isCore: true, condition: "always", desc: "Ульта + байк" },
      normalAttacks: { value: "conditional", isCore: false, condition: "burstActive", desc: "В режиме байка" }
    }
  },
  "Xilonen": {
    fieldPresence: "quickswap",
    fieldTimeWindow: { min: 0.8, max: 2, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Сэмплер: -RES" },
      burst: { value: "conditional", isCore: false, condition: "needHealing", desc: "Лечение опционально" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Citlali": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.5, max: 1.2, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Щит и Крио за кадром" },
      burst: { value: "high", isCore: true, condition: "always", desc: "Урон и -RES" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Kinich": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 6, max: 10, requiresActive: true },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Крюк: основное окно" },
      burst: { value: "high", isCore: true, condition: "always", desc: "Аякуда" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Mualani": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 6, max: 10, requiresActive: true },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Сёрф" },
      burst: { value: "high", isCore: true, condition: "always" },
      normalAttacks: { value: "critical", isCore: true, condition: "skillActive", desc: "Укусы акулы" }
    }
  },
  "Chasca": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 6, max: 10, requiresActive: true },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Полёт и заряженные" },
      burst: { value: "high", isCore: true, condition: "always" },
      normalAttacks: { value: "critical", isCore: true, condition: "skillActive", desc: "Заряженные патроны" }
    }
  },
  "Ororon": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.5, max: 1.2, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always" },
      burst: { value: "conditional", isCore: false, condition: "needsElectroHydro", desc: "Закадровый урон/бафф" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Thoma": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.4, max: 1.0, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Щит" },
      burst: { value: "conditional", isCore: false, condition: "needsPyroApp", desc: "Только если нужна Пиро-аппликация" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Baizhu": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.4, max: 1.0, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "needHealing", desc: "Лечение и Дендро" },
      burst: { value: "high", isCore: true, condition: "always", desc: "Щит-обновление и лечение" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Yaoyao": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.4, max: 1.0, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Юэгуй: лечение" },
      burst: { value: "conditional", isCore: false, condition: "needHealing", desc: "Массовое лечение" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Sucrose": {
    fieldPresence: "quickswap",
    fieldTimeWindow: { min: 0.7, max: 1.5, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Сбор и EM-бафф" },
      burst: { value: "conditional", isCore: false, condition: "needsCrowdOrApp", desc: "Если нужен контроль/аппликация" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Fischl": {
    fieldPresence: "offField",
    fieldTimeWindow: { min: 0.4, max: 0.8, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Оз" },
      burst: { value: "low", isCore: false, condition: "optionalRefresh", desc: "Переставить Оз" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Shenhe": {
    fieldPresence: "quickswap",
    fieldTimeWindow: { min: 0.5, max: 1.2, requiresActive: false },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Ледяное перо" },
      burst: { value: "high", isCore: true, condition: "cryoTeam", desc: "Крио-бафф и -RES" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Jean": {
    fieldPresence: "quickswap",
    fieldTimeWindow: { min: 0.5, max: 1.5, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always", desc: "Сбор + энергия" },
      burst: { value: "conditional", isCore: false, condition: "needHealing", desc: "Лечение отряда" },
      normalAttacks: { value: "low", isCore: false, condition: "never" }
    }
  },
  "Cyno": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 9, max: 14, requiresActive: true },
    rotationLogic: {
      skill: { value: "medium", isCore: true, condition: "burstActive", desc: "В ульте" },
      burst: { value: "critical", isCore: true, condition: "always", desc: "Долгое окно" },
      normalAttacks: { value: "critical", isCore: true, condition: "burstActive" }
    }
  },
  "Wanderer": {
    fieldPresence: "onField",
    fieldTimeWindow: { min: 6, max: 10, requiresActive: true },
    rotationLogic: {
      skill: { value: "critical", isCore: true, condition: "always", desc: "Парение" },
      burst: { value: "high", isCore: true, condition: "always" },
      normalAttacks: { value: "critical", isCore: true, condition: "skillActive" }
    }
  }
};

const inferProfile = (charEn, role) => {
  if (FIELD_PROFILES[charEn.name]) return FIELD_PROFILES[charEn.name];
  const w = normW(charEn.weaponType);
  const el = String(charEn.element || '').toLowerCase();
  if (w === 'catalyst' && el === 'cryo' && charEn.name === 'Qiqi') return FIELD_PROFILES.Qiqi;
  if (['support','healer','shielder'].includes(role)) {
    return {
      fieldPresence: "quickswap",
      fieldTimeWindow: { min: 0.5, max: 1.2, requiresActive: false },
      rotationLogic: {
        skill: { value: "high", isCore: true, condition: "always" },
        burst: { value: "conditional", isCore: false, condition: "needHealingOrBuff" },
        normalAttacks: { value: "low", isCore: false, condition: "never" }
      }
    };
  }
  if (w === 'bow') {
    return {
      fieldPresence: "hybrid",
      fieldTimeWindow: { min: 1, max: 4, requiresActive: false },
      rotationLogic: {
        skill: { value: "high", isCore: true, condition: "always" },
        burst: { value: "conditional", isCore: false, condition: "energyAvailable" },
        normalAttacks: { value: "conditional", isCore: false, condition: "needCharged" }
      }
    };
  }
  return {
    fieldPresence: "hybrid",
    fieldTimeWindow: { min: 1, max: 5, requiresActive: false },
    rotationLogic: {
      skill: { value: "high", isCore: true, condition: "always" },
      burst: { value: "conditional", isCore: false, condition: "energyAvailable" },
      normalAttacks: { value: "conditional", isCore: false, condition: "downtime" }
    }
  };
};

function extractBaseStats(charEn) {
  const out = {};
  const lvs = [1, 20, 40, 50, 60, 70, 80, 90];
  if (typeof charEn.stats === 'function') {
    for (const lv of lvs) {
      try {
        const s = charEn.stats(lv);
        if (s && (s.hp !== undefined || s.attack !== undefined)) {
          out[String(lv)] = { hp: Math.round(s.hp || 0), atk: Math.round(s.attack || s.atk || 0), def: Math.round(s.defense || s.def || 0) };
        }
      } catch (e) {}
    }
  }
  if (!Object.keys(out).length) {
    const hp = charEn.baseHpValue || charEn.baseHp || 0, atk = charEn.baseAtkValue || charEn.baseAtk || 0, def = charEn.baseDefValue || charEn.baseDef || 0;
    if (hp || atk || def) out["1"] = { hp, atk, def };
  }
  if (out["90"]) {
    out["95"] = { hp: Math.round(out["90"].hp * 1.05), atk: Math.round(out["90"].atk * 1.025), def: Math.round(out["90"].def * 1.05) };
    out["100"] = { hp: Math.round(out["90"].hp * 1.10), atk: Math.round(out["90"].atk * 1.05), def: Math.round(out["90"].def * 1.10) };
  }
  return Object.keys(out).length ? out : null;
}

function parseTalent(t) {
  if (!t) return null;
  const params = t.parameters || [];
  const vals = params.map(p => {
    if (p && typeof p === 'object') return Number(p['10'] ?? p[10] ?? p['1'] ?? p[1] ?? 0) || 0;
    return Number(p) || 0;
  });
  return { name: t.name || '', level10Params: vals, level10Sum: vals.reduce((a, b) => a + b, 0) };
}

function extractSkills(charEn) {
  const res = {};
  let t = null;
  try { t = genshin.talents(charEn.name); } catch (e) {}
  if (t && (t.combat1 || t.combat2 || t.combat3)) {
    if (t.combat1) res.normal = parseTalent(t.combat1);
    if (t.combat2) res.skill = parseTalent(t.combat2);
    if (t.combat3) res.burst = parseTalent(t.combat3);
  }
  if (!res.normal && Array.isArray(charEn.skillTalents)) {
    charEn.skillTalents.forEach((st, i) => {
      const vals = (st.upgrades || []).map(u => parseFloat(String(u.value || '').match(/(\d+\.?\d*)/)?.[1] || 0));
      const key = ['normal','skill','burst'][i];
      if (key) res[key] = { name: st.name || '', level10Params: vals, level10Sum: vals.reduce((a, b) => a + b, 0) };
    });
  }
  return Object.keys(res).length ? res : null;
}

function generateCharacters() {
  const all = genshin.characters('names', { matchCategories: true }) || [];
  const list = [];
  let statsN = 0, skillsN = 0;

  for (const n of all) {
    const c = genshin.characters(n);
    if (!c || manualCharacters.some(m => m.enName === c.name)) continue;
    const baseStats = extractBaseStats(c);
    const skills = extractSkills(c);
    if (baseStats) statsN++;
    if (skills) skillsN++;
    const prof = inferProfile(c, 'unknown');
    list.push({
      id: c.id || c.internalId || null,
      avatarId: c.id || c.internalId || null,
      name: getRu('character', c.name),
      enName: c.name,
      element: String(c.element || 'unknown').toLowerCase(),
      rarity: c.rarity || 4,
      weaponType: normW(c.weaponType),
      role: "unknown",
      scalingStat: "atk",
      energyCost: c.burstCost || (c.costs && c.costs.burst) || 60,
      energyNeed: 1.2,
      baseStatsByLevel: baseStats,
      skills,
      fieldPresence: prof.fieldPresence,
      fieldTimeWindow: prof.fieldTimeWindow,
      rotationLogic: prof.rotationLogic,
      source: "genshin-db"
    });
  }

  for (const m of manualCharacters) {
    const prof = inferProfile({ name: m.enName, weaponType: m.weaponType, element: m.element }, m.role);
    list.push({
      ...m,
      baseStatsByLevel: null,
      skills: null,
      fieldPresence: prof.fieldPresence,
      fieldTimeWindow: prof.fieldTimeWindow,
      rotationLogic: prof.rotationLogic,
      source: "manual-7.x"
    });
  }

  fs.writeFileSync('characters.json', JSON.stringify(list, null, 2));
  console.log(`characters.json: ${list.length} (baseStats:${statsN}, skills:${skillsN})`);
}

function generateWeapons() {
  const all = genshin.weapons('names', { matchCategories: true }) || [];
  const list = [];
  for (const n of all) {
    const w = genshin.weapons(n);
    if (!w) continue;
    let sub = null;
    if (w.mainStat && typeof w.mainStat === 'object') sub = { type: w.mainStat.type, value: w.mainStat.value };
    else if (w.substat) sub = { type: w.substat.type || w.substat, value: w.substat.value || 0 };
    list.push({
      id: w.id || null, gameId: w.id || null,
      enName: w.name, name: getRu('weapon', w.name),
      type: normW(w.weaponType), rarity: w.rarity || 4,
      baseAtk: w.baseAtkValue || w.baseAtk || 0, subStat: sub,
      passive: w.effect ? { name: w.effectName || '', description: w.effect } : null,
      source: 'genshin-db'
    });
  }
  fs.writeFileSync('weapons.json', JSON.stringify(list, null, 2));
  console.log(`weapons.json: ${list.length}`);
}

function generateArtifacts() {
  const all = genshin.artifacts('names', { matchCategories: true }) || [];
  const list = [];
  for (const n of all) {
    const a = genshin.artifacts(n);
    if (!a) continue;
    const eff = a.setEffects || a.bonuses || {};
    list.push({
      id: a.id || null, setId: a.id || null,
      enName: a.name, name: getRu('artifact', a.name),
      rarity: a.maxRarity || a.rarity || 5,
      bonuses: { "2": eff["2"] || eff[2] || null, "4": eff["4"] || eff[4] || null },
      calc: { "2pc": {}, "4pc": {} }, source: 'genshin-db'
    });
  }
  fs.writeFileSync('artifacts.json', JSON.stringify(list, null, 2));
  console.log(`artifacts.json: ${list.length}`);
}

try { generateCharacters(); generateWeapons(); generateArtifacts(); console.log('DONE'); }
catch (e) { console.error('ERROR', e); process.exit(1); }
