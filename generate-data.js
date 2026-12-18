/**
 * paimon-engine/generate-data.js — v2.0.2.0
 *
 * v2.0.1.8:
 *  - все JSON пишутся в data/.
 *  - пассивки: убран фильтр heal/shield (Baizhu снова HP).
 *
 * v2.0.1.7:
 *  - scaling активных талантов из attributes.labels (inferScalingFromLabels).
 *  - основа: 2.0.1.4; inferScaling не изменена (пассивки и fallback).
 *
 * v2.0.1.4:
 *  - inferScaling: принимает passivesList 4-м аргументом (Baizhu, Citlali).
 *  - excludeRe: Inherits? HP (было Inherited HP); absor[bp](?:s|ed|ing|tion)?
 *    в обе стороны (Beidou DMG absorbed); endurance (Ganyu Ice Lotus);
 *    heal/restores/HP restored/regenerate — теперь контекстные: исключают
 *    предложение только если в нём нет DMG/damage/increase/bonus/scales.
 *  - passiveStackRe: "N Max HP ... DMG/damage/increase" — Baizhu passive2.
 *  - tie-break: DEF > HP > ATK > EM (Itto DEF vs HP).
 *  - buildCombatProfile: scaling считается один раз (с passives), constraints
 *    переиспользует scaling.
 *  - BUILD_VERSION 2.0.1.4.
 *
 * v2.0.1.3:
 *  - fetchEnkaWeapons: accept store/gi/weapons.json by entry count (>= 50),
 *    без isActualWeaponsStore. Добавлены sampleEntries в debug (2 примера).
 *  - buildExternalIndexes: unwrap обёртки {data: {...}} / {response: {...}}
 *    для enka weapons (если файл обёрнут).
 *  - inferScaling: расширенный excludeRe — shield/barrier/summon/taunt/construct/
 *    bunny/lotus/ushi/puppet/sprite/creation/spirit/entity/heal/restores HP/
 *    HP restored/regenerate. Плюс уже работавшие Bond of Life/cannot exceed/
 *    health of character/absorbs DMG. Решает Amber/Ganyu/Itto/Beidou/
 *    Dahlia/Bennett/Diona.
 *  - BUILD_VERSION 2.0.1.3.
 *
 * v2.0.1.2:
 *  - inferScaling: исключения Bond of Life/Inherited HP/cannot exceed.
 *  - isActualWeaponsStore permissive (id->string).
 *  - buildExternalIndexes: нормализация строк.
 *  - Лог non-ATK scaling персонажей.
 *
 * v2.0.1.1:
 *  - inferHealerFromTexts: Bennett-style паттерны.
 *  - buffer: "gain an ATK Bonus".
 *  - inferScaling: based on / percentage of / scales off без ведущей цифры.
 *  - fetchEnkaWeapons: jsDelivr + больше кандидатов.
 *
 * v2.0.1:
 *  - parseTalentAttributes: attributes.labels + parameters.
 *  - inferHealerFromTexts: target (self vs team).
 *
 * v2.0:
 *  - character_combat v2 schema.
 *  - fetchGameVersion debug + GAME_VERSION_FALLBACK.
 *
 * v1.9:
 *  - parseReliquaryAffix: propValue, depotId, groupId, id.
 * v1.8:
 *  - gcsim отключён. parseWeaponExcel defensive. getGenshinDbVersion fallback.
 * v1.7:
 *  - AnimeGameData зеркала. gameVersion: API -> genshin-db -> Yatta.
 */

const genshin = require('genshin-db');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LANGUAGES = ['ru', 'en', 'zh'];
const LANG_MAP = { ru: 'Russian', en: 'English', zh: 'ChineseSimplified' };
const YATTA_LANG = { ru: 'ru', en: 'en', zh: 'zh-cn' };

const OVERRIDES_PATH = path.join('overrides', 'combat.json');
const OVERRIDE_MAX_AGE_DAYS = 90;

const BUILD_VERSION = '2.0.2.0';
const DATA_DIR = 'data';
const BUILD_TAG = '2.0';

const CANONICAL_ROLES = ['mainDps', 'subDps', 'support', 'healer', 'shielder', 'driver'];

const ANIMEGAME_FILES = {
  avatarCurve: 'AvatarCurveExcelConfigData.json',
  weaponCurve: 'WeaponCurveExcelConfigData.json',
  reliquaryLevel: 'ReliquaryLevelExcelConfigData.json',
  reliquaryAffix: 'ReliquaryAffixExcelConfigData.json',
  avatarExcel: 'AvatarExcelConfigData.json',
  avatarPromote: 'AvatarPromoteExcelConfigData.json',
  weaponExcel: 'WeaponExcelConfigData.json',
  reactionCandidates: ['ElementalReactionExcelConfigData.json', 'ReactionExcelConfigData.json']
};

const FALLBACK_TRANSFORMATIVE_BASE = {
  '1': 17.165606, '10': 34.143342, '20': 80.584775, '30': 136.29291,
  '40': 207.38205, '50': 323.60175, '60': 492.8849, '70': 765.64005,
  '80': 1077.44385, '90': 1446.853458, '91': 1462.788, '92': 1475.6956,
  '93': 1497.9644, '94': 1516.9423, '95': 1561.468, '96': 1593.5062,
  '97': 1621.0258, '98': 1643.8679, '99': 1662.1382, '100': 1674.8092
};

const FALLBACK_CATALYZE = {
  aggravateMult: 1.15,
  spreadMult: 1.25,
  level90Base: 1446.853458,
  level100Base: 1674.8092,
  level90Aggravate: 1663.881477,
  level90Spread: 1808.566822,
  level100Aggravate: 1926.03058,
  level100Spread: 2093.5115,
  notes: 'Fallback constants; calibrate from curves if available.'
};

const fetchFn = typeof fetch !== 'undefined' ? fetch : null;
const repoTreeCache = new Map();

// =============================================================================
// Утилиты
// =============================================================================
function ensureDir(dir) { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); }

function writeIfChanged(name, content) {
  const file = path.join(DATA_DIR, name);
  ensureDir(path.dirname(file));
  if (fs.existsSync(file)) {
    const old = fs.readFileSync(file, 'utf8');
    if (old === content) { console.log(` без изменений: ${file}`); return false; }
  }
  fs.writeFileSync(file, content, 'utf8');
  console.log(` записан: ${file}`);
  return true;
}

function sha256(content) { return crypto.createHash('sha256').update(content).digest('hex'); }
function nowIso() { return new Date().toISOString(); }

function safeGet(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
  }
  return undefined;
}

function pickFirst(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) { if (obj[k] !== undefined && obj[k] !== null) return obj[k]; }
  return undefined;
}

function unwrapValue(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !Array.isArray(v)) {
    if (v.value !== undefined) return v.value;
    if (v.Value !== undefined) return v.Value;
    if (v.val !== undefined) return v.val;
    if (v.Val !== undefined) return v.Val;
  }
  return v;
}

function pickText(obj) {
  if (typeof obj === 'string') return obj;
  if (obj && typeof obj === 'object') return safeGet(obj, ['info', 'description', 'desc', 'text', 'value']) || '';
  return '';
}

function deepGet(obj, paths) {
  if (!obj) return undefined;
  for (const p of paths) {
    const parts = Array.isArray(p) ? p : p.split('.');
    let cur = obj; let ok = true;
    for (const part of parts) {
      if (cur && typeof cur === 'object' && cur[part] !== undefined && cur[part] !== null) cur = cur[part];
      else { ok = false; break; }
    }
    if (ok && cur !== undefined && cur !== null && cur !== '') return cur;
  }
  return undefined;
}

function slugify(str) {
  return String(str || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown';
}

function normKey(str) {
  return String(str || '').toLowerCase().replace(/['’"`]/g, '').replace(/[^a-z0-9а-яё\u4e00-\u9fff]+/gi, '').trim();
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
    return vals.map(v => {
      if (typeof v === 'number') return v;
      const n = parsePercentText(v);
      return n !== null ? n : null;
    }).filter(v => v !== null);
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
  if (Array.isArray(obj)) return obj.map(item => dumpObject(item, depth + 1, seen)).filter(v => v !== undefined);
  const out = {};
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (typeof val === 'function') continue;
    const dumped = dumpObject(val, depth + 1, seen);
    if (dumped !== undefined) out[key] = dumped;
  }
  return out;
}

function countJsonEntries(resp) {
  if (!resp) return 0;
  if (Array.isArray(resp)) return resp.length;
  if (typeof resp === 'object') {
    const keys = Object.keys(resp);
    if (keys.length === 1) {
      const inner = resp[keys[0]];
      if (Array.isArray(inner)) return inner.length;
      if (inner && typeof inner === 'object') return Object.keys(inner).length;
    }
    return keys.length;
  }
  return 0;
}

// =============================================================================
// HTTP
// =============================================================================
async function fetchJson(url, timeoutMs = 15000, quiet = false) {
  if (!fetchFn) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetchFn(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': `paimon-engine-data-builder/${BUILD_TAG}`, 'Accept': 'application/json,text/plain,*/*' }
    });
    clearTimeout(timer);
    if (!res.ok) { if (!quiet) console.warn(` HTTP ${res.status}: ${url}`); return null; }
    const text = await res.text();
    try { return JSON.parse(text); }
    catch (e) { if (!quiet) console.warn(` не JSON: ${url} (${text.slice(0, 80)}...)`); return null; }
  } catch (e) {
    if (!quiet) console.warn(` fetch failed: ${url} (${e.message})`);
    return null;
  }
}

async function fetchWithDebug(url, timeoutMs = 10000) {
  if (!fetchFn) return { ok: false, error: 'no fetch' };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetchFn(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': `paimon-engine-data-builder/${BUILD_TAG}`, 'Accept': 'application/json,text/plain,*/*' }
    });
    clearTimeout(timer);
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) {}
    return { ok: res.ok, status: res.status, bodyPreview: text.slice(0, 300), data };
  } catch (e) {
    return { ok: false, status: 0, error: e.message };
  }
}

async function fetchFirstJson(urls, timeoutMs = 30000) {
  const attempts = urls.map(url =>
    fetchJson(url, timeoutMs, true).then(data => (data ? { url, data } : null)).catch(() => null)
  );
  const results = await Promise.all(attempts);
  return results.find(Boolean) || { url: null, data: null };
}

async function getRepoTree(repo) {
  if (repoTreeCache.has(repo)) return repoTreeCache.get(repo);
  try {
    const info = await fetchJson(`https://api.github.com/repos/${repo}`, 10000, true);
    const branch = (info && info.default_branch) || 'master';
    const treeResp = await fetchJson(`https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`, 30000, true);
    const entries = (treeResp && Array.isArray(treeResp.tree)) ? treeResp.tree : [];
    const result = { branch, entries, paths: entries.map(e => e.path) };
    repoTreeCache.set(repo, result);
    console.log(` tree ${repo}@${branch}: ${entries.length} entries`);
    return result;
  } catch (e) {
    const result = { branch: 'master', entries: [], paths: [] };
    repoTreeCache.set(repo, result);
    return result;
  }
}

// =============================================================================
// AnimeGameData
// =============================================================================
function animeGameUrlsFor(filename) {
  const names = [filename];
  if (filename.startsWith('ElementalReaction')) names.push('ReactionExcelConfigData.json');
  const urls = [];
  for (const f of names) {
    urls.push(
      `https://gitlab.com/Dimbreath/AnimeGameData/-/raw/master/ExcelBinOutput/${f}`,
      `https://gitlab.com/Dimbreath/AnimeGameData/-/raw/main/ExcelBinOutput/${f}`,
      `https://gitlab.com/Dimbreath/GenshinData/-/raw/master/ExcelBinOutput/${f}`,
      `https://raw.githubusercontent.com/Dimbreath/AnimeGameData/master/ExcelBinOutput/${f}`,
      `https://raw.githubusercontent.com/Dimbreath/AnimeGameData/main/ExcelBinOutput/${f}`,
      `https://raw.githubusercontent.com/Escartem/AnimeGameData/master/ExcelBinOutput/${f}`,
      `https://cdn.jsdelivr.net/gh/Dimbreath/AnimeGameData@master/ExcelBinOutput/${f}`
    );
  }
  return urls;
}

async function fetchAnimeGameDataFile(filename) {
  return await fetchFirstJson(animeGameUrlsFor(filename), 30000);
}

function parseCurveArray(arr) {
  const byLevel = {}; const types = new Set();
  if (!Array.isArray(arr)) return { byLevel, types: [] };
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const level = entry.Level ?? entry.level;
    if (level === undefined || level === null) continue;
    const infos = entry.CurveInfos || entry.CurveInfo || entry.curveInfos || [];
    const obj = {};
    if (Array.isArray(infos)) {
      for (const info of infos) {
        if (!info) continue;
        const type = info.Type || info.type;
        const value = info.Value ?? info.value;
        if (type !== undefined && value !== undefined) { obj[type] = value; types.add(type); }
      }
    }
    byLevel[String(level)] = obj;
  }
  return { byLevel, types: Array.from(types) };
}

function parseReliquaryLevel(arr) {
  const byRarityLevel = {};
  if (!Array.isArray(arr)) return byRarityLevel;
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const rarity = entry.Rank ?? entry.rank ?? entry.Rarity ?? entry.rarity;
    const level = entry.Level ?? entry.level;
    if (rarity === undefined || level === undefined) continue;
    const props = entry.AddProps || entry.addProps || [];
    const obj = {};
    if (Array.isArray(props)) {
      for (const p of props) {
        if (!p) continue;
        const pt = p.PropType || p.propType;
        const val = p.Value ?? p.value;
        if (pt !== undefined && val !== undefined) obj[pt] = val;
      }
    }
    const rkey = String(rarity);
    if (!byRarityLevel[rkey]) byRarityLevel[rkey] = {};
    byRarityLevel[rkey][String(level)] = obj;
  }
  return byRarityLevel;
}

function parseReliquaryAffix(arr) {
  const byPropType = {};
  if (!arr) return byPropType;
  let entries;
  if (Array.isArray(arr)) entries = arr;
  else if (typeof arr === 'object') entries = Object.values(arr);
  else return byPropType;
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const ptRaw = pickFirst(entry, ['PropType', 'propType', 'Type', 'type', 'Prop', 'prop']);
    const valRaw = pickFirst(entry, ['propValue', 'PropValue', 'Value', 'value', 'Val', 'val', 'Amount', 'amount']);
    const pt = unwrapValue(ptRaw);
    const val = unwrapValue(valRaw);
    if (pt === undefined || pt === null || val === undefined || val === null) continue;
    const ptStr = String(pt);
    const numVal = typeof val === 'number' ? val : Number(val);
    if (Number.isNaN(numVal)) continue;
    const depotRaw = pickFirst(entry, ['depotId', 'DepotId', 'depot']);
    const depotId = depotRaw !== undefined && depotRaw !== null ? Number(unwrapValue(depotRaw)) : null;
    const groupRaw = pickFirst(entry, ['groupId', 'GroupId', 'group']);
    const groupId = groupRaw !== undefined && groupRaw !== null ? Number(unwrapValue(groupRaw)) : null;
    const idRaw = pickFirst(entry, ['Id', 'id']);
    const id = idRaw !== undefined && idRaw !== null ? unwrapValue(idRaw) : null;
    if (!byPropType[ptStr]) byPropType[ptStr] = [];
    byPropType[ptStr].push({ value: numVal, depotId, groupId, id });
  }
  for (const pt of Object.keys(byPropType)) {
    const seen = new Set();
    byPropType[pt] = byPropType[pt].filter(x => {
      const k = `${x.value}|${x.depotId}|${x.groupId}`;
      if (seen.has(k)) return false; seen.add(k); return true;
    }).sort((a, b) => (a.depotId ?? 0) - (b.depotId ?? 0) || a.value - b.value);
  }
  return byPropType;
}

function parseAvatarExcel(arr) {
  const byGameId = {};
  if (!Array.isArray(arr)) return byGameId;
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const id = entry.Id ?? entry.id;
    if (id === undefined) continue;
    byGameId[String(id)] = {
      avatarPromoteId: entry.AvatarPromoteId ?? entry.avatarPromoteId ?? null,
      qualityType: entry.QualityType ?? entry.qualityType ?? null,
      elementType: entry.ElementType ?? entry.elementType ?? null,
      weaponType: entry.WeaponType ?? entry.weaponType ?? null,
      bodyType: entry.BodyType ?? entry.bodyType ?? null,
      skillDepotId: entry.SkillDepotId ?? entry.skillDepotId ?? null
    };
  }
  return byGameId;
}

function parseAvatarPromote(arr) {
  const byPromoteId = {};
  if (!Array.isArray(arr)) return byPromoteId;
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const pid = entry.AvatarPromoteId ?? entry.avatarPromoteId;
    const lvl = entry.PromoteLevel ?? entry.promoteLevel;
    if (pid === undefined || lvl === undefined) continue;
    const props = entry.AddProps || entry.addProps || [];
    const addProps = {};
    if (Array.isArray(props)) {
      for (const p of props) {
        if (!p) continue;
        const pt = p.PropType || p.propType;
        const val = p.Value ?? p.value;
        if (pt !== undefined && val !== undefined) addProps[pt] = val;
      }
    }
    const key = String(pid);
    if (!byPromoteId[key]) byPromoteId[key] = {};
    byPromoteId[key][String(lvl)] = {
      unlockMaxLevel: entry.UnlockMaxLevel ?? entry.unlockMaxLevel ?? null,
      addProps,
      scoin: entry.Scoin ?? entry.scoin ?? null,
      costItems: dumpObject(entry.CostItems || entry.costItems) || null
    };
  }
  return byPromoteId;
}

function buildAscensionByGameId(avatarExcel, avatarPromote) {
  const out = {};
  for (const [gameId, av] of Object.entries(avatarExcel)) {
    const pid = av.avatarPromoteId;
    if (pid === null || pid === undefined) continue;
    const phases = avatarPromote[String(pid)] || null;
    if (!phases) continue;
    out[gameId] = { avatarPromoteId: pid, phases };
  }
  return out;
}

function parseWeaponExcel(arr) {
  const byGameId = {};
  if (!arr) return byGameId;
  let entries;
  if (Array.isArray(arr)) entries = arr.map(e => [null, e]);
  else if (typeof arr === 'object') entries = Object.entries(arr);
  else return byGameId;
  for (const [key, entry] of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const rawId = pickFirst(entry, ['Id', 'id']) ?? key;
    if (rawId === null || rawId === undefined) continue;
    const id = String(unwrapValue(rawId));
    const curveRaw = pickFirst(entry, ['WeaponCurve', 'weaponCurve', 'GrowCurve', 'growCurve', 'Curve', 'curve', 'CurveType', 'curveType']);
    const curve = unwrapValue(curveRaw);
    const typeRaw = pickFirst(entry, ['WeaponType', 'weaponType', 'weaponBaseType', 'WeaponBaseType', 'type']);
    const rankRaw = pickFirst(entry, ['Rank', 'rank', 'Rarity', 'rarity']);
    const baseRaw = pickFirst(entry, ['BaseAttack', 'baseAttack', 'baseAtk', 'attack']);
    byGameId[id] = {
      weaponCurve: curve !== undefined && curve !== null ? String(curve) : null,
      weaponType: typeRaw !== undefined && typeRaw !== null ? String(unwrapValue(typeRaw)) : null,
      rank: rankRaw !== undefined && rankRaw !== null ? Number(unwrapValue(rankRaw)) : null,
      baseAttack: baseRaw !== undefined && baseRaw !== null ? Number(unwrapValue(baseRaw)) : null
    };
  }
  return byGameId;
}

async function generateCurves() {
  const status = { fetched: {}, failed: {} };
  const [avatarCurveRes, weaponCurveRes, reliquaryLevelRes, reliquaryAffixRes, avatarExcelRes, avatarPromoteRes, weaponExcelRes] = await Promise.all([
    fetchAnimeGameDataFile(ANIMEGAME_FILES.avatarCurve),
    fetchAnimeGameDataFile(ANIMEGAME_FILES.weaponCurve),
    fetchAnimeGameDataFile(ANIMEGAME_FILES.reliquaryLevel),
    fetchAnimeGameDataFile(ANIMEGAME_FILES.reliquaryAffix),
    fetchAnimeGameDataFile(ANIMEGAME_FILES.avatarExcel),
    fetchAnimeGameDataFile(ANIMEGAME_FILES.avatarPromote),
    fetchAnimeGameDataFile(ANIMEGAME_FILES.weaponExcel)
  ]);

  let reactionRes = { url: null, data: null };
  for (const f of ANIMEGAME_FILES.reactionCandidates) {
    const res = await fetchAnimeGameDataFile(f);
    if (res.data) { reactionRes = res; break; }
  }

  const record = (name, res) => { if (res.data) status.fetched[name] = res.url; else status.failed[name] = true; };
  record('avatarCurve', avatarCurveRes);
  record('weaponCurve', weaponCurveRes);
  record('reliquaryLevel', reliquaryLevelRes);
  record('reliquaryAffix', reliquaryAffixRes);
  record('avatarExcel', avatarExcelRes);
  record('avatarPromote', avatarPromoteRes);
  record('weaponExcel', weaponExcelRes);
  record('reaction', reactionRes);

  const avatarCurve = avatarCurveRes.data ? parseCurveArray(avatarCurveRes.data) : { byLevel: {}, types: [] };
  const weaponCurve = weaponCurveRes.data ? parseCurveArray(weaponCurveRes.data) : { byLevel: {}, types: [] };
  const artifactMainStats = reliquaryLevelRes.data ? parseReliquaryLevel(reliquaryLevelRes.data) : {};
  const artifactSubstats = reliquaryAffixRes.data ? parseReliquaryAffix(reliquaryAffixRes.data) : {};
  const avatarExcelParsed = avatarExcelRes.data ? parseAvatarExcel(avatarExcelRes.data) : {};
  const avatarPromoteParsed = avatarPromoteRes.data ? parseAvatarPromote(avatarPromoteRes.data) : {};
  const ascensionByGameId = avatarExcelRes.data && avatarPromoteRes.data ? buildAscensionByGameId(avatarExcelParsed, avatarPromoteParsed) : {};
  const weaponExcelParsed = weaponExcelRes.data ? parseWeaponExcel(weaponExcelRes.data) : {};
  const weaponCurveTypeByGameId = {};
  for (const [id, w] of Object.entries(weaponExcelParsed)) {
    if (w.weaponCurve) weaponCurveTypeByGameId[id] = w.weaponCurve;
  }

  const curves = {
    meta: {
      generatedAt: nowIso(),
      source: 'Dimbreath/AnimeGameData (GitLab) + mirrors',
      sourceFiles: ANIMEGAME_FILES,
      status,
      notes: 'Curves and main stats are generated from AnimeGameData. If a field is null, fallback values from rules.json/engine.json should be used; do not invent numbers.'
    },
    avatarCurve, weaponCurve, artifactMainStats, artifactSubstats, ascensionByGameId, weaponCurveTypeByGameId,
    transformativeReactionBase: { source: 'fallback', byLevel: FALLBACK_TRANSFORMATIVE_BASE, interpolation: 'linear', notes: 'Fallback sparse table. Replace with full game data when available.' },
    catalyze: FALLBACK_CATALYZE,
    reactionDataRaw: reactionRes.data ? dumpObject(reactionRes.data) : null
  };

  // Источник не скачался — оставляем прежние значения, а не пустые поверх хороших
  const prevFile = path.join(DATA_DIR, 'curves.json');
  const prev = fs.existsSync(prevFile) ? JSON.parse(fs.readFileSync(prevFile, 'utf8')) : null;
  const sources = {
    avatarCurve: avatarCurveRes.data, weaponCurve: weaponCurveRes.data,
    artifactMainStats: reliquaryLevelRes.data, artifactSubstats: reliquaryAffixRes.data,
    ascensionByGameId: avatarExcelRes.data && avatarPromoteRes.data,
    weaponCurveTypeByGameId: weaponExcelRes.data
  };
  for (const [key, ok] of Object.entries(sources)) {
    if (!ok && prev && prev[key]) { curves[key] = prev[key]; console.warn(` ${key}: источник недоступен, оставлены прежние данные`); }
  }

  writeIfChanged('curves.json', JSON.stringify(curves, null, 2));
  console.log(`curves.json: avatarCurve levels=${Object.keys(avatarCurve.byLevel).length}, weaponCurve levels=${Object.keys(weaponCurve.byLevel).length}, artifactMain rarities=${Object.keys(artifactMainStats).length}, ascension gameIds=${Object.keys(ascensionByGameId).length}, weaponCurveTypes=${Object.keys(weaponCurveTypeByGameId).length}, artifactSubstats props=${Object.keys(artifactSubstats).length}`);
  console.log(`artifactSubstats: ${Object.keys(artifactSubstats).length} props, total entries: ${Object.values(artifactSubstats).reduce((s, a) => s + a.length, 0)}`);
  return { status, curves };
}

// =============================================================================
// Версия игры
// =============================================================================
function extractVersionString(data) {
  const strings = [];
  function walk(obj, depth) {
    if (depth > 6 || obj === null || obj === undefined) return;
    if (typeof obj === 'string') { strings.push(obj); return; }
    if (typeof obj === 'object') for (const v of Object.values(obj)) walk(v, depth + 1);
  }
  walk(data, 0);
  for (const s of strings) { const m = s.match(/^(\d+\.\d+(?:\.\d+)?)$/); if (m) return m[1]; }
  for (const s of strings) { const m = s.match(/(?:version|ver|game)[^\d]{0,5}(\d+\.\d+(?:\.\d+)?)/i); if (m) return m[1]; }
  return null;
}

function compareVersion(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const va = pa[i] || 0; const vb = pb[i] || 0;
    if (va > vb) return 1; if (va < vb) return -1;
  }
  return 0;
}

function getGenshinDbVersion() {
  const candidates = [];
  try { if (typeof genshin.getVersion === 'function') candidates.push(genshin.getVersion()); } catch (e) {}
  try { if (typeof genshin.latest === 'function') candidates.push(genshin.latest()); } catch (e) {}
  for (const c of candidates) {
    if (typeof c === 'string' && /\d+\.\d+/.test(c)) return c;
    if (c && typeof c === 'object') { const v = c.version || c.v; if (typeof v === 'string' && /\d+\.\d+/.test(v)) return v; }
  }
  try {
    if (typeof genshin.characters === 'function') {
      const all = genshin.characters('all', { resultLanguage: 'English' });
      if (Array.isArray(all)) {
        const versions = [];
        for (const ch of all) {
          if (!ch || typeof ch !== 'object') continue;
          const v = ch.version || ch.Version;
          if (typeof v === 'string' && /^\d+\.\d+$/.test(v)) versions.push(v);
        }
        if (versions.length) { versions.sort(compareVersion); return versions[versions.length - 1]; }
      }
    }
  } catch (e) {}
  return null;
}

function deriveVersionFromYatta(ext) {
  const found = [];
  const scan = (obj, depth = 0) => {
    if (!obj || depth > 5) return;
    if (typeof obj === 'string') { if (/^\d+\.\d+$/.test(obj)) found.push(obj); return; }
    if (Array.isArray(obj)) { for (const v of obj) scan(v, depth + 1); return; }
    if (typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        if (k.toLowerCase().includes('version') && typeof v === 'string' && /\d+\.\d+/.test(v)) found.push(v);
        else scan(v, depth + 1);
      }
    }
  };
  scan(ext.yatta.characters.en || {});
  scan(ext.yatta.weapons.en || {});
  if (!found.length) return null;
  found.sort(compareVersion);
  return found[found.length - 1];
}

async function fetchGameVersion() {
  const candidates = [
    { name: 'ambr', url: 'https://api.ambr.top/v2/en/version' },
    { name: 'ambr-raw', url: 'https://api.ambr.top/v2/raw/version' },
    { name: 'ambr-alt', url: 'https://api.ambr.top/v2/version' },
    { name: 'yatta', url: 'https://gi.yatta.moe/api/v2/en/version' },
    { name: 'yatta-alt', url: 'https://gi.yatta.moe/api/v2/en/version?vh=32F6' }
  ];
  const found = [];
  const debug = [];
  for (const c of candidates) {
    const r = await fetchWithDebug(c.url, 8000);
    debug.push({ name: c.name, url: c.url, status: r.status, ok: r.ok, error: r.error || null, bodyPreview: r.bodyPreview ? r.bodyPreview.slice(0, 200) : null });
    if (!r.ok || !r.data) continue;
    const ver = extractVersionString(r.data);
    if (ver) found.push({ version: ver, source: c.name, url: c.url });
  }
  if (found.length) {
    found.sort((a, b) => compareVersion(b.version, a.version));
    return { ...found[0], fetchedAt: nowIso(), allCandidates: found, debug };
  }
  const dbVer = getGenshinDbVersion();
  if (dbVer) {
    return { version: dbVer, source: 'genshin-db', url: null, fetchedAt: nowIso(), allCandidates: [], debug };
  }
  if (process.env.GAME_VERSION_FALLBACK) {
    console.warn(` ⚠ Все API пусты. Использую GAME_VERSION_FALLBACK=${process.env.GAME_VERSION_FALLBACK}`);
    return { version: process.env.GAME_VERSION_FALLBACK, source: 'env-fallback', url: null, fetchedAt: nowIso(), allCandidates: [], debug, warning: 'all API candidates empty' };
  }
  console.warn(' ⚠ Не удалось получить версию игры. См. gameVersion.debug в manifest.json');
  return { version: null, source: 'none', fetchedAt: nowIso(), allCandidates: [], debug, warning: 'all API candidates empty; consider setting GAME_VERSION_FALLBACK env' };
}

// =============================================================================
// Внешние справочники
// =============================================================================
function extractYattaItems(x) {
  if (!x || typeof x !== 'object') return null;
  if (x.data && x.data.response && x.data.response.items) return x.data.response.items;
  if (x.data && x.data.items) return x.data.items;
  if (x.response && x.response.items) return x.response.items;
  if (x.data && x.data.response && x.data.response.list) return x.data.response.list;
  return null;
}

function sampleEnkaWeapons(data) {
  try {
    let m = data;
    const keys = Object.keys(m);
    if (keys.length === 1 && !/^\d+$/.test(keys[0]) && m[keys[0]] && typeof m[keys[0]] === 'object') m = m[keys[0]];
    const entries = Object.entries(m).slice(0, 2);
    return entries.map(([k, v]) => ({
      key: k,
      valueType: typeof v,
      valuePreview: typeof v === 'string' ? v.slice(0, 60) : (v && typeof v === 'object' ? Object.keys(v).slice(0, 6) : v)
    }));
  } catch (e) { return null; }
}

// v2.0.1.3: ultra-permissive — accept by entry count (>= 50).
async function fetchEnkaWeapons() {
  const tried = [];
  const exact = [
    'https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/gi/weapons.json',
    'https://cdn.jsdelivr.net/gh/EnkaNetwork/API-docs@master/store/gi/weapons.json'
  ];

  for (const u of exact) {
    const r = await fetchWithDebug(u, 15000);
    const cnt = (r.ok && r.data) ? countJsonEntries(r.data) : 0;
    tried.push({ url: u, status: r.status, ok: r.ok, entryCount: cnt });
    if (r.ok && r.data && cnt >= 50) {
      const sampleEntries = sampleEnkaWeapons(r.data);
      return { data: r.data, tried, storeFiles: null, giFiles: null, resolvedUrl: u, sampleEntries };
    }
  }

  let storeFiles = null; let giFiles = null;

  try {
    const r = await fetchWithDebug('https://data.jsdelivr.com/v1/packages/gh/EnkaNetwork/API-docs@master', 10000);
    tried.push({ url: 'data.jsdelivr.com', status: r.status, ok: r.ok });
    if (r.ok && r.data && Array.isArray(r.data.files)) {
      const flatten = (nodes, prefix = '') => {
        const out = [];
        for (const n of nodes || []) {
          if (n.type === 'directory' && Array.isArray(n.files)) out.push(...flatten(n.files, prefix + n.name + '/'));
          else out.push(prefix + n.name);
        }
        return out;
      };
      const allPaths = flatten(r.data.files);
      storeFiles = allPaths.filter(p => p.startsWith('store/') && !p.slice('store/'.length).includes('/')).map(p => p.slice('store/'.length));
      giFiles = allPaths.filter(p => p.startsWith('store/gi/')).map(p => p.slice('store/gi/'.length));
      const weaponFile = giFiles.find(p => /weapon/i.test(p) && p.endsWith('.json') && !/skin/i.test(p));
      if (weaponFile) {
        const url = `https://cdn.jsdelivr.net/gh/EnkaNetwork/API-docs@master/store/gi/${weaponFile}`;
        const r2 = await fetchWithDebug(url, 15000);
        const cnt = (r2.ok && r2.data) ? countJsonEntries(r2.data) : 0;
        tried.push({ url, status: r2.status, ok: r2.ok, entryCount: cnt });
        if (r2.ok && r2.data && cnt >= 50) {
          const sampleEntries = sampleEnkaWeapons(r2.data);
          return { data: r2.data, tried, storeFiles, giFiles, resolvedUrl: url, sampleEntries };
        }
      }
    }
  } catch (e) {}

  try {
    const r = await fetchWithDebug('https://api.github.com/repos/EnkaNetwork/API-docs/contents/store', 10000);
    tried.push({ url: 'contents/store', status: r.status, ok: r.ok });
    if (r.ok && Array.isArray(r.data)) {
      storeFiles = r.data.map(f => f.name);
      const giDir = r.data.find(f => f.name === 'gi' && f.type === 'dir');
      if (giDir) {
        const r2 = await fetchWithDebug('https://api.github.com/repos/EnkaNetwork/API-docs/contents/store/gi', 10000);
        tried.push({ url: 'contents/store/gi', status: r2.status, ok: r2.ok });
        if (r2.ok && Array.isArray(r2.data)) {
          giFiles = r2.data.map(f => f.name);
          const weaponFile = giFiles.find(n => /weapon/i.test(n) && n.endsWith('.json') && !/skin/i.test(n));
          if (weaponFile) {
            const url = `https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/gi/${weaponFile}`;
            const r3 = await fetchWithDebug(url, 15000);
            const cnt = (r3.ok && r3.data) ? countJsonEntries(r3.data) : 0;
            tried.push({ url, status: r3.status, ok: r3.ok, entryCount: cnt });
            if (r3.ok && r3.data && cnt >= 50) {
              const sampleEntries = sampleEnkaWeapons(r3.data);
              return { data: r3.data, tried, storeFiles, giFiles, resolvedUrl: url, sampleEntries };
            }
          }
        }
      }
    }
  } catch (e) {}
  return { data: null, tried, storeFiles, giFiles, resolvedUrl: null, sampleEntries: null };
}

async function fetchExternalData() {
  const result = {
    yatta: { weapons: {}, characters: {}, reliquaries: {} },
    enka: { loc: null, characters: null, weapons: null },
    sourcesStatus: {},
    enkaWeaponsDebug: null
  };

  for (const lang of LANGUAGES) {
    const yl = YATTA_LANG[lang];
    const weaponUrls = [`https://gi.yatta.moe/api/v2/${yl}/weapon`];
    const characterUrls = [
      `https://gi.yatta.moe/api/v2/${yl}/character`,
      `https://gi.yatta.moe/api/v2/${yl}/avatar`,
      `https://gi.yatta.moe/api/v2/${yl}/characters`
    ];
    const reliquaryUrls = [
      `https://gi.yatta.moe/api/v2/${yl}/reliquary`,
      `https://gi.yatta.moe/api/v2/${yl}/reliquaries`
    ];

    let wi = null;
    for (const u of weaponUrls) { const d = await fetchJson(u, 15000, true); wi = extractYattaItems(d); if (wi) break; }
    if (wi) { result.yatta.weapons[lang] = wi; result.sourcesStatus[`yatta_weapon_${lang}`] = Object.keys(wi).length; }

    let ci = null;
    for (const u of characterUrls) { const d = await fetchJson(u, 15000, true); ci = extractYattaItems(d); if (ci) break; }
    if (ci) { result.yatta.characters[lang] = ci; result.sourcesStatus[`yatta_character_${lang}`] = Object.keys(ci).length; }

    let ri = null;
    for (const u of reliquaryUrls) { const d = await fetchJson(u, 15000, true); ri = extractYattaItems(d); if (ri) break; }
    if (ri) { result.yatta.reliquaries[lang] = ri; result.sourcesStatus[`yatta_reliquary_${lang}`] = Object.keys(ri).length; }
  }

  const [loc, charStore] = await Promise.all([
    fetchJson('https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/loc.json', 15000, true),
    fetchJson('https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/characters.json', 15000, true)
  ]);

  const enkaWeapons = await fetchEnkaWeapons();
  result.enka.loc = loc || null;
  result.enka.characters = charStore || null;
  result.enka.weapons = enkaWeapons.data || null;
  result.sourcesStatus.enka_loc = countJsonEntries(loc);
  result.sourcesStatus.enka_characters = countJsonEntries(charStore);
  result.sourcesStatus.enka_weapons = countJsonEntries(enkaWeapons.data);
  result.enkaWeaponsDebug = {
    tried: enkaWeapons.tried,
    storeFiles: enkaWeapons.storeFiles,
    giFiles: enkaWeapons.giFiles,
    resolvedUrl: enkaWeapons.resolvedUrl,
    sampleEntries: enkaWeapons.sampleEntries || null
  };
  if (enkaWeapons.data === null) {
    console.warn(` ⚠ Enka weapons не найдены. storeFiles=${JSON.stringify(enkaWeapons.storeFiles)} giFiles=${JSON.stringify(enkaWeapons.giFiles)}`);
  }
  return result;
}

function buildExternalIndexes(ext) {
  const idx = {
    yattaWeaponsById: {}, yattaWeaponsByName: {}, yattaWeaponsByRoute: {},
    yattaCharsById: {}, yattaCharsByName: {}, yattaCharsByRoute: {},
    yattaArtifactsById: {}, yattaArtifactsByName: {},
    enkaCharById: {}, enkaWeaponById: {},
    externalWeapons: {}, externalCharacters: {}, externalReliquaries: {}
  };
  const enW = ext.yatta.weapons.en || {};
  for (const [id, item] of Object.entries(enW)) {
    idx.yattaWeaponsById[id] = item;
    if (item.route) idx.yattaWeaponsByRoute[normKey(item.route)] = item;
    if (item.name) idx.yattaWeaponsByName[normKey(item.name)] = item;
  }
  const enC = ext.yatta.characters.en || {};
  for (const [id, item] of Object.entries(enC)) {
    idx.yattaCharsById[id] = item;
    if (item.route) idx.yattaCharsByRoute[normKey(item.route)] = item;
    if (item.name) idx.yattaCharsByName[normKey(item.name)] = item;
  }
  const enR = ext.yatta.reliquaries.en || {};
  for (const [id, item] of Object.entries(enR)) {
    idx.yattaArtifactsById[id] = item;
    if (item.name) idx.yattaArtifactsByName[normKey(item.name)] = item;
  }
  for (const lang of LANGUAGES) {
    idx.externalWeapons[lang] = ext.yatta.weapons[lang] || {};
    idx.externalCharacters[lang] = ext.yatta.characters[lang] || {};
    idx.externalReliquaries[lang] = ext.yatta.reliquaries[lang] || {};
  }
  if (ext.enka.characters) for (const [id, item] of Object.entries(ext.enka.characters)) idx.enkaCharById[id] = item;

  // v2.0.1.3: unwrap обёртки {data: {...}} / {response: {...}} для enka weapons
  if (ext.enka.weapons) {
    let weaponMap = ext.enka.weapons;
    try {
      const wmKeys = Object.keys(weaponMap);
      if (wmKeys.length === 1 && !/^\d+$/.test(wmKeys[0]) && weaponMap[wmKeys[0]] && typeof weaponMap[wmKeys[0]] === 'object' && !Array.isArray(weaponMap[wmKeys[0]])) {
        weaponMap = weaponMap[wmKeys[0]];
      }
    } catch (e) {}
    for (const [id, item] of Object.entries(weaponMap)) {
      if (typeof item === 'string') idx.enkaWeaponById[id] = { icon: item };
      else idx.enkaWeaponById[id] = item;
    }
  }
  return idx;
}

// =============================================================================
// gcsim — ОТКЛЮЧЁН
// =============================================================================
async function fetchGcsimData() {
  console.log(' ⚠ gcsim отключён (v2.0): Go-парсер в v2.1.');
  return { data: null, status: { tried: 0, foundUrl: null, count: 0, error: 'disabled' } };
}

function findGcsimEntry(data, names) {
  if (!data || typeof data !== 'object') return null;
  for (const n of names) if (n && data[n] && typeof data[n] === 'object') return data[n];
  for (const v of Object.values(data)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const n of names) if (n && v[n] && typeof v[n] === 'object') return v[n];
    }
  }
  return null;
}

function parseGcsimCharacterProfile(entry) {
  const out = { frames: null, hitmarks: null, icd: null, particles: null, durations: null, energyCost: null, raw: null, available: false };
  if (!entry || typeof entry !== 'object') return out;
  out.raw = dumpObject(entry);
  out.frames = deepGet(entry, [['frames'], ['charData', 'frames'], ['data', 'frames']]) || null;
  out.hitmarks = deepGet(entry, [['hitmarks'], ['charData', 'hitmarks'], ['data', 'hitmarks']]) || null;
  out.icd = deepGet(entry, [['icd'], ['charData', 'icd'], ['data', 'icd']]) || null;
  out.particles = deepGet(entry, [['particles'], ['charData', 'particles'], ['data', 'particles']]) || null;
  out.durations = deepGet(entry, [['durations'], ['charData', 'durations'], ['data', 'durations']]) || null;
  out.energyCost = deepGet(entry, [['energyCost'], ['energy', 'cost'], ['charData', 'energyCost'], ['data', 'energyCost']]) || null;
  out.available = !!(out.frames || out.hitmarks || out.icd || out.particles);
  return out;
}

// =============================================================================
// Overrides
// =============================================================================
function loadOverrides(currentVersion) {
  const result = { characters: {}, weapons: {}, artifacts: {}, warnings: [], loaded: false };
  if (!fs.existsSync(OVERRIDES_PATH)) return result;
  let raw;
  try { raw = JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8')); }
  catch (e) { result.warnings.push(`overrides/combat.json: невалидный JSON (${e.message})`); return result; }
  result.loaded = true;
  const now = Date.now();
  const checkMeta = (meta, entityDesc) => {
    if (!meta || typeof meta !== 'object') { result.warnings.push(`${entityDesc}: отсутствует meta`); return; }
    if (meta.source !== 'manual') result.warnings.push(`${entityDesc}: meta.source="${meta.source}", ожидается "manual"`);
    if (meta.verifiedAt) {
      const t = Date.parse(meta.verifiedAt);
      if (!Number.isNaN(t)) {
        const ageDays = (now - t) / (1000 * 60 * 60 * 24);
        if (ageDays > OVERRIDE_MAX_AGE_DAYS) result.warnings.push(`${entityDesc}: verifiedAt старше ${OVERRIDE_MAX_AGE_DAYS} дн.`);
      }
    } else result.warnings.push(`${entityDesc}: отсутствует verifiedAt`);
    if (meta.gameVersion && currentVersion && meta.gameVersion !== currentVersion)
      result.warnings.push(`${entityDesc}: gameVersion="${meta.gameVersion}" ≠ текущей "${currentVersion}"`);
  };
  for (const [id, entry] of Object.entries(raw.characters || {})) { checkMeta(entry.meta, `character:${id}`); result.characters[id] = entry; }
  for (const [id, entry] of Object.entries(raw.weapons || {})) { checkMeta(entry.meta, `weapon:${id}`); result.weapons[id] = entry; }
  for (const [id, entry] of Object.entries(raw.artifacts || {})) { checkMeta(entry.meta, `artifact:${id}`); result.artifacts[id] = entry; }
  return result;
}

// =============================================================================
// Парсеры текстов (оружие/артефакты)
// =============================================================================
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
    durationSeconds: null, cooldownSeconds: null, icdSeconds: null, maxStacks: null, stackDurationSeconds: null,
    particleGeneration: /(elemental particle|particle)/i.test(lower),
    triggerKeywords: [],
    conditions: {}
  };
  hints.conditions = {
    hpCondition: hints.hpCondition, energyCondition: hints.energyCondition, critCondition: hints.critCondition,
    reactionCondition: hints.reactionCondition, shieldCondition: hints.shieldCondition,
    healingCondition: hints.healingCondition, nightsoul: hints.nightsoul, bondOfLife: hints.bondOfLife
  };
  const triggers = [
    ['normal attack', 'normalAttack'], ['charged attack', 'chargedAttack'], ['plunging attack', 'plungingAttack'],
    ['elemental skill', 'elementalSkill'], ['elemental burst', 'elementalBurst'], ['elemental reaction', 'elementalReaction'],
    ['taking damage', 'takingDamage'], ['healing', 'healing'], ['shield', 'shield'], ['crit', 'crit'], ['hp', 'hpCondition'], ['switch', 'switch']
  ];
  for (const [kw, key] of triggers) if (lower.includes(kw)) hints.triggerKeywords.push(key);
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
  const valuesByRefine = [];
  for (let i = 0; i < 5; i++) valuesByRefine.push(extractNumbers(Array.isArray(values) ? values[i] : null));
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
  for (const [re, key] of patterns) { const m = text.match(re); if (m) out[key] = Number(m[1]); }
  return out;
}

// =============================================================================
// Ручные карты (оружие/артефакты)
// =============================================================================
const MANUAL_WEAPON_SIM = {
  favonius_sword: { role: 'support', teamBuff: false, offField: true, onField: false, particleGeneration: true, trigger: ['crit'], icd: 12, cooldownSeconds: 12 },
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
  aqua_simulacra: { role: 'dps', teamBuff: true, offField: true, onField: false, hpCondition: true, buff: { stat: 'dmgBonus', valueByRefine: [20, 25, 30, 35, 40] } },
  polar_star: { role: 'dps', teamBuff: false, offField: false, onField: true, maxStacks: 4, durationSeconds: 12, trigger: ['normalAttack', 'chargedAttack', 'elementalSkill', 'elementalBurst'] },
  mistsplitter_reforged: { role: 'dps', teamBuff: false, offField: false, onField: true, maxStacks: 3, durationSeconds: 5, trigger: ['normalAttack', 'elementalBurst'] },
  redhorn_stonethresher: { role: 'dps', teamBuff: false, offField: false, onField: true },
  beacon_of_the_reed_sea: { role: 'dps', teamBuff: false, offField: false, onField: true, trigger: ['elementalSkill'], durationSeconds: 20, cooldownSeconds: 20 },
  tome_of_the_eternal_flow: { role: 'dps', teamBuff: false, offField: false, onField: true, maxStacks: 3, durationSeconds: 4, trigger: ['normalAttack', 'elementalSkill', 'chargedAttack'] },
  cashflow_supervision: { role: 'dps', teamBuff: false, offField: false, onField: true, buff: { stat: 'critRate', valueByRefine: [16, 20, 24, 28, 32] } },
  uraku_misugiri: { role: 'dps', teamBuff: false, offField: false, onField: true }
};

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

// =============================================================================
// genshin-db helpers
// =============================================================================
function fetchAllGenshinDB(category, minExpected = 10) {
  const fn = genshin[category];
  if (typeof fn !== 'function') return [];
  const tryAll = (opts) => {
    try { const r = fn('all', opts); return Array.isArray(r) ? r : []; } catch (e) { return []; }
  };
  let raw = tryAll({ resultLanguage: 'English' });
  if (raw.length < minExpected) {
    const raw2 = tryAll({ resultLanguage: 'English', matchCategories: true });
    if (raw2.length > raw.length) raw = raw2;
  }
  if (raw.length < minExpected) {
    let names = [];
    try { names = fn('names', { matchCategories: true, resultLanguage: 'English' }) || []; } catch (e) {}
    if (Array.isArray(names) && names.length) {
      const mapped = names.map(n => { try { return fn(n, { resultLanguage: 'English' }); } catch (e) { return null; } }).filter(Boolean);
      if (mapped.length > raw.length) raw = mapped;
    }
  }
  return Array.isArray(raw) ? raw : [];
}

function extractPassiveRanks(w) {
  const ranks = [1, 2, 3, 4, 5].map(i => w[`r${i}`] || w[`r_${i}`] || null);
  const refines = ranks.map(r => {
    if (!r) return null;
    if (typeof r === 'string') return r;
    return pickText(r) || null;
  });
  const rawValues = ranks.map(r => {
    if (!r || typeof r !== 'object') return null;
    const vals = safeGet(r, ['values', 'value']);
    const parsed = extractNumbers(vals);
    return parsed.length ? parsed : null;
  });
  return { refines, effects: rawValues };
}

function inferWeaponRoles(type, subStat) {
  const roles = [];
  const st = subStat && subStat.type;
  if (type === 'catalyst' || type === 'sword' || type === 'polearm') roles.push('dps');
  if (st === 'energyRecharge' || st === 'hpPercent' || st === 'defPercent') roles.push('support');
  if (st === 'critRate' || st === 'critDMG' || st === 'atkPercent' || st === 'elementalMastery') roles.push('dps');
  return roles.length ? Array.from(new Set(roles)) : ['dps'];
}

// =============================================================================
// Оружие
// =============================================================================
function generateWeaponsAndPassives(extIdx, overrides) {
  const rawWeapons = fetchAllGenshinDB('weapons', 100);
  const weaponsMap = new Map();
  const passivesMap = new Map();
  const locales = { ru: {}, en: {}, zh: {} };
  const sourcesCount = { genshin_db: 0, yatta: 0, enka: 0, overrides: 0 };
  const addLocale = (lang, id, data) => { if (!locales[lang]) locales[lang] = {}; locales[lang][id] = data; };

  for (const w of rawWeapons) {
    try {
      const englishName = safeGet(w, ['name', 'englishName']) || '';
      const internalName = safeGet(w, ['internalName', 'internalname']) || '';
      const id = slugify(englishName || internalName);
      if (weaponsMap.has(id)) continue;

      let yatta = null;
      const wIdGuess = safeGet(w, ['id', 'gameId']);
      if (wIdGuess && extIdx.yattaWeaponsById[String(wIdGuess)]) yatta = extIdx.yattaWeaponsById[String(wIdGuess)];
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
      let enkaIcon = '';
      if (enkaWeapon) enkaIcon = enkaWeapon.icon || enkaWeapon.Icon || enkaWeapon.filename_icon || '';
      const iconName = safeGet(w, ['filename_icon', 'icon', 'iconName', 'filename']) || (yatta && yatta.icon) || enkaIcon || '';
      const baseAtk = Number(safeGet(w, ['baseAtkValue', 'baseAtk', 'baseAttack'])) || Number(yatta && yatta.base && yatta.base.attack) || 0;

      let subStat = null;
      const mainStatType = safeGet(w, ['mainStatType', 'substat', 'subStat', 'sub_stat']) || (yatta && yatta.specialize && yatta.specialize.prop);
      const baseStatText = safeGet(w, ['mainStatText', 'baseStatText', 'subvalue', 'subValue', 'sub_value']) || (yatta && yatta.specialize && yatta.specialize.value);
      if (mainStatType) {
        let statValue = parsePercentText(baseStatText);
        if (statValue === null) { const num = Number(baseStatText); statValue = Number.isNaN(num) ? 0 : num; }
        subStat = { type: mapStatType(mainStatType), value: statValue };
      } else if (baseStatText !== undefined && baseStatText !== null) {
        const num = parsePercentText(baseStatText);
        if (num !== null) subStat = { type: 'unknown', value: num };
      }

      let baseAtkCurve = deepGet(w, [['baseAtkCurve'], ['curve'], ['stats']]);
      if (!baseAtkCurve || typeof baseAtkCurve !== 'object' || Array.isArray(baseAtkCurve))
        baseAtkCurve = (yatta && yatta.upgrade) ? yatta.upgrade : { '90': baseAtk };

      const costs = dumpObject(safeGet(w, ['costs', 'ascendCosts', 'ascension']));
      const ascendMaterials = dumpObject(safeGet(w, ['ascendMaterials', 'ascensionMaterials', 'ascend']));
      const source = safeGet(w, ['source', 'sources', 'obtain']) || (yatta && yatta.story && yatta.story.obtain) || null;
      const releaseDate = safeGet(w, ['releaseDate', 'release', 'version']);

      const passiveId = `${id}_passive`;
      const passiveNameEn = safeGet(w, ['effectName', 'passiveName', 'passive']) || '';
      const { refines, effects } = extractPassiveRanks(w);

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
      const override = overrides.weapons[id] || null;
      if (override) sourcesCount.overrides++;
      const statsByRefine = finalRefines.map(txt => parseStatsFromText(txt));

      const weaponObj = {
        id, gameId: gameId !== undefined ? gameId : null, enkaId: gameId !== undefined ? String(gameId) : null,
        name: englishName || (yatta && yatta.name) || id, internalName: internalName || null,
        route: yatta && yatta.route ? yatta.route : null, type, rarity, iconName, baseAtk, baseAtkCurve, subStat,
        passiveId, affixId: yattaAffix ? (Object.keys(yatta.affix)[0] || null) : null,
        costs: costs || null, ascendMaterials: ascendMaterials || null, source: source || null, releaseDate: releaseDate || null,
        roles: (override && override.roles) || (manual && manual.role ? [manual.role] : inferWeaponRoles(type, subStat)),
        sources: ['genshin-db', yatta ? 'yatta' : null, enkaWeapon ? 'enka' : null, override ? 'override' : null].filter(Boolean),
        raw: dumpObject(w), externalRaw: yatta ? dumpObject(yatta) : null
      };
      if (override && override.weapon) Object.assign(weaponObj, override.weapon);
      weaponsMap.set(id, weaponObj);

      const passiveObj = {
        passiveId, weaponId: id, gameId: gameId !== undefined ? gameId : null,
        name: passiveNameEn || (yattaAffix && yattaAffix.name) || '',
        refines: finalRefines, effects, refineDescriptions: finalRefines,
        simulation: {
          ...simHints, statsByRefine, manual: manual || null,
          yattaAffix: yattaAffix ? dumpObject(yattaAffix) : null,
          override: override && override.simulation ? override.simulation : null,
          sources: ['genshin-db', yattaAffix ? 'yatta' : null, manual ? 'manual' : null, override ? 'override' : null, 'heuristic-parser'].filter(Boolean)
        },
        rawPassiveRanks: dumpObject({ effectName: w.effectName, r1: w.r1, r2: w.r2, r3: w.r3, r4: w.r4, r5: w.r5 })
      };
      if (override && override.simulation) Object.assign(passiveObj.simulation, override.simulation);
      passivesMap.set(passiveId, passiveObj);

      for (const lang of LANGUAGES) {
        let locObj = null;
        try { locObj = genshin.weapons(englishName || internalName || id, { resultLanguage: LANG_MAP[lang] }); } catch (e) {}
        let yLoc = null;
        if (gameId && extIdx.externalWeapons[lang] && extIdx.externalWeapons[lang][String(gameId)])
          yLoc = extIdx.externalWeapons[lang][String(gameId)];
        const locName = (locObj && safeGet(locObj, ['name', 'englishName'])) || (yLoc && yLoc.name) || englishName || id;
        const locPassiveName = (locObj && safeGet(locObj, ['effectName', 'passiveName', 'passive'])) || (yLoc && yLoc.affix && Object.values(yLoc.affix)[0] && Object.values(yLoc.affix)[0].name) || passiveNameEn || '';
        const locRanks = locObj ? extractPassiveRanks(locObj) : { refines: [null, null, null, null, null] };
        let finalLocRefines = locRanks.refines.length === 5 ? locRanks.refines : [null, null, null, null, null];
        if (yLoc && yLoc.affix) {
          const yAffixObj = Object.values(yLoc.affix)[0];
          if (yAffixObj && yAffixObj.upgrade) {
            for (let r = 1; r <= 5; r++) {
              if (!finalLocRefines[r - 1] && yAffixObj.upgrade[String(r)] && yAffixObj.upgrade[String(r)].description)
                finalLocRefines[r - 1] = yAffixObj.upgrade[String(r)].description;
            }
          }
        }
        addLocale(lang, id, {
          name: locName,
          passive: { name: typeof locPassiveName === 'string' ? locPassiveName : '', refines: finalLocRefines },
          raw: dumpObject(locObj), yattaRaw: yLoc ? dumpObject(yLoc) : null
        });
      }
    } catch (e) { console.warn(` пропущено оружие: ${e.message}`); }
  }

  const weapons = Array.from(weaponsMap.values());
  const passives = Array.from(passivesMap.values());
  writeIfChanged('weapons.json', JSON.stringify(weapons, null, 2));
  writeIfChanged('weapon_passives.json', JSON.stringify(passives, null, 2));
  for (const lang of LANGUAGES) writeIfChanged(`locales/${lang}/weapons.json`, JSON.stringify(locales[lang], null, 2));
  console.log(`Оружие: ${weapons.length}, пассивок: ${passives.length}, источники: ${JSON.stringify(sourcesCount)}`);
  return { weapons, passives };
}

// =============================================================================
// Артефакты
// =============================================================================
function generateArtifacts(extIdx, overrides) {
  const rawArtifacts = fetchAllGenshinDB('artifacts', 20);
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
      if (aIdGuess && extIdx.yattaArtifactsById[String(aIdGuess)]) yatta = extIdx.yattaArtifactsById[String(aIdGuess)];
      if (!yatta) yatta = extIdx.yattaArtifactsByName[normKey(englishName)] || null;

      const rarity = Number(safeGet(a, ['rarity', 'maxRarity', 'stars']) || (yatta && yatta.rank) || 0);
      const images = safeGet(a, ['images', 'icons']) || {};
      const getIcon = (keys) => { for (const k of keys) if (images[k]) return images[k]; return ''; };
      const slots = {
        flower: getIcon(['filename_flower', 'flower', 'flowerIcon']),
        plume: getIcon(['filename_plume', 'plume', 'feather', 'filename_plume_icon']),
        sands: getIcon(['filename_sands', 'sands', 'time', 'filename_sands_icon']),
        goblet: getIcon(['filename_goblet', 'goblet', 'cup', 'filename_goblet_icon']),
        circlet: getIcon(['filename_circlet', 'circlet', 'crown', 'filename_circlet_icon'])
      };
      const iconName = slots.flower || getIcon(['filename_icon', 'icon']) || (yatta && yatta.icon) || '';
      const effect2 = `${setId}_2pc`, effect4 = `${setId}_4pc`;
      const bonus2 = safeGet(a, ['effect2Pc', '2pc', 'twoPiece', 'pc2']) || '';
      const bonus4 = safeGet(a, ['effect4Pc', '4pc', 'fourPiece', 'pc4']) || '';
      const manual = MANUAL_ARTIFACT_SIM[setId] || null;
      const override = overrides.artifacts[setId] || null;

      const sim2 = { ...parseSimulationFromTexts([bonus2], []), stats: parseStatsFromText(bonus2), manual: manual && manual['2'] ? manual['2'] : null, override: override && override.simulation && override.simulation['2'] ? override.simulation['2'] : null };
      const sim4 = { ...parseSimulationFromTexts([bonus4], []), stats: parseStatsFromText(bonus4), manual: manual && manual['4'] ? manual['4'] : null, override: override && override.simulation && override.simulation['4'] ? override.simulation['4'] : null };

      setsMap.set(setId, {
        setId, gameId: aIdGuess !== undefined ? aIdGuess : (yatta && yatta.id ? yatta.id : null),
        name: englishName || setId, internalName: internalName || null, rarity, iconName, slots,
        effectIds: { '2': effect2, '4': effect4 }, bonuses: { '2': bonus2, '4': bonus4 },
        simulation: { '2': sim2, '4': sim4 },
        sources: ['genshin-db', yatta ? 'yatta' : null, manual ? 'manual' : null, override ? 'override' : null, 'heuristic-parser'].filter(Boolean),
        raw: dumpObject(a), externalRaw: yatta ? dumpObject(yatta) : null
      });
      effects.push({ effectId: effect2, setId, pc: '2', calc: null, simulation: sim2 });
      effects.push({ effectId: effect4, setId, pc: '4', calc: null, simulation: sim4 });

      for (const lang of LANGUAGES) {
        let locObj = null;
        try { locObj = genshin.artifacts(englishName, { resultLanguage: LANG_MAP[lang] }); } catch (e) {}
        let yLoc = null;
        if (yatta && extIdx.externalReliquaries[lang] && extIdx.externalReliquaries[lang][String(yatta.id)])
          yLoc = extIdx.externalReliquaries[lang][String(yatta.id)];
        const locName = (locObj && safeGet(locObj, ['name', 'englishName'])) || (yLoc && yLoc.name) || englishName;
        const locB2 = (locObj && safeGet(locObj, ['effect2Pc', '2pc', 'twoPiece', 'pc2'])) || bonus2;
        const locB4 = (locObj && safeGet(locObj, ['effect4Pc', '4pc', 'fourPiece', 'pc4'])) || bonus4;
        locales[lang][setId] = { name: locName, bonuses: { '2': locB2, '4': locB4 }, raw: dumpObject(locObj), yattaRaw: yLoc ? dumpObject(yLoc) : null };
      }
    } catch (e) { console.warn(` пропущен артефакт: ${e.message}`); }
  }

  const artifacts = Array.from(setsMap.values());
  writeIfChanged('artifacts.json', JSON.stringify(artifacts, null, 2));
  writeIfChanged('artifact_effects.json', JSON.stringify(effects, null, 2));
  for (const lang of LANGUAGES) writeIfChanged(`locales/${lang}/artifacts.json`, JSON.stringify(locales[lang], null, 2));
  console.log(`Артефакты: ${artifacts.length}, эффектов: ${effects.length}`);
  return { artifacts, effects };
}

// =============================================================================
// Парсеры боевых полей из talents
// =============================================================================
function normalizeTalentKey(key) {
  const k = String(key || '').toLowerCase();
  if (k === 'combat1' || k.includes('normal')) return 'normal';
  if (k === 'combat2' || k.includes('skill')) return 'skill';
  if (k === 'combat3' || k.includes('burst')) return 'burst';
  if (k.startsWith('passive') || k.includes('passive')) return 'passive';
  return 'other';
}

function parseTalentAttributes(rawTalent) {
  const out = { cooldown: null, pressCooldown: null, holdCooldown: null, duration: null, energyCost: null };
  if (!rawTalent || typeof rawTalent !== 'object') return out;
  const attrs = rawTalent.attributes;
  if (!attrs || typeof attrs !== 'object') return out;
  const labels = Array.isArray(attrs.labels) ? attrs.labels : [];
  const params = attrs.parameters && typeof attrs.parameters === 'object' ? attrs.parameters : {};

  const firstValue = (key) => {
    const v = params[key];
    if (Array.isArray(v) && v.length) {
      const n = Number(v[0]);
      return Number.isNaN(n) ? null : n;
    }
    const n = Number(v);
    return Number.isNaN(n) ? null : n;
  };

  for (const label of labels) {
    if (typeof label !== 'string') continue;
    const pipeIdx = label.indexOf('|');
    if (pipeIdx < 0) continue;
    const name = label.slice(0, pipeIdx).trim().toLowerCase();
    const template = label.slice(pipeIdx + 1);
    const pm = template.match(/\{(param\d+)[^}]*\}/);
    if (!pm) continue;
    const value = firstValue(pm[1]);
    if (value === null) continue;

    if (name === 'cd' || name === 'cooldown') out.cooldown = value;
    else if (name === 'press cd' || name === 'press cooldown') out.pressCooldown = value;
    else if (name === 'hold cd' || name === 'hold cooldown') out.holdCooldown = value;
    else if (name === 'duration' || name === 'field duration' || name === 'blessing duration') out.duration = value;
    else if (name === 'energy cost' || name === 'elemental burst cost' || name === 'burst cost') out.energyCost = value;
  }

  if (out.cooldown === null) {
    if (out.pressCooldown !== null) out.cooldown = out.pressCooldown;
    else if (out.holdCooldown !== null) out.cooldown = out.holdCooldown;
  }
  return out;
}

function extractParticlesFromInfo(info) {
  if (!info) return null;
  const re = /(?:generates?|produce[sd]?|create[sd]?|restore[sd]?)\s*(\d+(?:[-–]\d+)?)\s*(?:elemental\s*)?(?:particles?|energy)/gi;
  const results = [];
  let m;
  while ((m = re.exec(info)) !== null) {
    const raw = m[1];
    const nums = raw.split(/[-–]/).map(Number);
    results.push(nums.length === 2 ? { min: nums[0], max: nums[1] } : { value: nums[0] });
  }
  return results.length ? results : null;
}

// =============================================================================
// Healer inference
// =============================================================================
function inferHealerFromTexts(allText) {
  const t = allText || '';
  const teamPatterns = [
    /(?:\b(?:heals?|restores?|regenerates?)\b[^.]{0,40}\b(?:all\s+characters|characters?\s+within|nearby\s+characters|party|team|allies|them)\b)/i,
    /(?:\b(?:characters?|party|allies|them)\b[^.]{0,40}\b(?:heal(?:ed|s)?|restore[sd]?|regenerates?)\b)/i,
    /(?:\b(?:heals?|restores?|regenerates?)\b[^.]{0,20}\b(?:hp|health)\b[^.]{0,30}\b(?:for|to)\s+(?:all|nearby|other|party)\b)/i,
    /(?:health|hp)\s+of\s+(?:a\s+|an\s+|the\s+)?(?:character|ally)[^.]{0,100}(?:regenerat|restore[sd]?|heal)/i,
    /(?:character|ally)\s+within\s+(?:the\s+)?(?:AoE|field|area)[^.]{0,100}(?:regenerat|restore[sd]?|heal)/i,
    /\b(?:their|allies['']?|the\s+party['']?s?)\s+(?:health|hp)\b[^.]{0,60}(?:regenerat|restore[sd]?|heal)/i
  ];
  const anyHealPattern = /(?:\bheals?\b[^.]{0,40}\b(?:hp|health|character|them)\b|\brestores?\b[^.]{0,40}\b(?:hp|health)\b|\bregenerates?\b[^.]{0,40}\b(?:hp|health)\b|\bhp\s+regenerat(?:e|es|ed|ion|ing)\b|\b(?:continuous|continuous\s+hp)\s+regeneration\b|\bhp\s+restor(?:ed|es|ing)\b|\brestor(?:ed|es|ing)\b[^.]{0,20}\bhp\b|\bhealth\b[^.]{0,40}\bregenerat(?:e|es|ed|ion|ing)\b)/i;

  const isTeamHeal = teamPatterns.some(p => p.test(t));
  const isAnyHeal = anyHealPattern.test(t) || isTeamHeal;

  return {
    has: isAnyHeal,
    target: isTeamHeal ? 'team' : (isAnyHeal ? 'self' : null),
    source: isAnyHeal ? 'skill/burst/passive' : null
  };
}

// =============================================================================
// Capability inference
// =============================================================================
function inferFunctionalFromTexts(element, normalDesc, skillDesc, burstDesc, passivesList) {
  const all = [normalDesc, skillDesc, burstDesc, ...passivesList.map(p => p.description || '')].join(' ').toLowerCase();
  const healInfo = inferHealerFromTexts(all);
  const shieldRe = /(?:creates?\s+(?:a\s+)?shield|shield\s+absorbs?|grants?\s+a\s+shield|gains?\s+a\s+shield|forms?\s+a\s+shield|generates?\s+a\s+shield)/i;
  const atkBuffRe = /(?:(?:increase[sd]?|boost[sd]?|grant[sd]?|gain[sd]?|receives?|obtains?|provides?)\s+[^.]{0,40}\b(?:atk|attack)\b|\b(?:atk|attack)\s+(?:bonus|increase|boost)\b)/i;
  const dmgBuffRe = /(?:increase[sd]?|boost[sd]?|grant[sd]?)\s+[^.]{0,40}\b(?:dmg|damage bonus)\b/i;
  const erBuffRe = /energy recharge/i;
  const emBuffRe = /elemental mastery/i;
  const critBuffRe = /crit(?:ical)?\s+(?:rate|damage|dmg)/i;
  const onFieldDpsRe = /(?:infusion|convert(?:s|ed)?\s+(?:normal|charged|plunging|attack)|normal attack dmg|charged attack dmg)/i;
  const offFieldDpsRe = /(?:off[- ]?field|turret|summon|coordinated|remains on the field|stays on the field|while (?:the character is )?not on the field)/i;
  const hasNumbers = /(?:%|\d)/.test(normalDesc);

  return {
    healer: healInfo,
    shielder: { has: shieldRe.test(all), source: shieldRe.test(all) ? 'skill/burst/passive' : null, strength: null, uptime: null },
    buffer: {
      has: atkBuffRe.test(all) || dmgBuffRe.test(all) || erBuffRe.test(all) || emBuffRe.test(all) || critBuffRe.test(all),
      stats: [
        atkBuffRe.test(all) ? 'atkPercent' : null,
        dmgBuffRe.test(all) ? 'dmgBonus' : null,
        erBuffRe.test(all) ? 'energyRecharge' : null,
        emBuffRe.test(all) ? 'elementalMastery' : null,
        critBuffRe.test(all) ? 'crit' : null
      ].filter(Boolean),
      conditions: [],
      source: 'skill/burst/passive'
    },
    battery: { has: /(?:particle|energy)/i.test(all), element, particlesPerCast: null },
    enabler: { has: true, elements: [element], application: { skill: null, burst: null } },
    onFieldDps: onFieldDpsRe.test(all) || hasNumbers,
    offFieldDps: offFieldDpsRe.test(all),
    driver: false
  };
}

function inferCharacterRolesV2(info, functional) {
  const roles = {};
  let mainFit = 0;
  if (info.isMainDPS) mainFit = 0.8;
  else if (functional.onFieldDps && info.weaponType !== 'catalyst') mainFit = 0.5;
  else if (functional.onFieldDps) mainFit = 0.6;
  if (mainFit > 0) roles.mainDps = { fit: Math.min(1, mainFit) };

  let subFit = 0;
  if (functional.offFieldDps) subFit = 0.75;
  else if (info.isSubDPS) subFit = 0.4;
  if (subFit > 0) roles.subDps = { fit: Math.min(1, subFit) };

  let supportFit = 0;
  if (functional.buffer.has) supportFit = 0.7;
  else if (info.isBuffer) supportFit = 0.35;
  if (supportFit > 0) roles.support = { fit: Math.min(1, supportFit) };

  if (functional.healer.has && functional.healer.target === 'team') roles.healer = { fit: 0.9 };
  if (functional.shielder.has) roles.shielder = { fit: 0.9 };

  if (functional.onFieldDps && !info.isMainDPS && (functional.enabler.has || functional.buffer.has)) {
    roles.driver = { fit: 0.4 };
  }

  const out = {};
  for (const [k, v] of Object.entries(roles)) {
    let canon = k;
    if (k === 'dps' || k === 'mainDPS' || k === 'main_dps') canon = 'mainDps';
    if (k === 'subDPS' || k === 'sub_dps') canon = 'subDps';
    if (!CANONICAL_ROLES.includes(canon)) continue;
    out[canon] = v;
  }
  return out;
}

// v2.0.1.4: passivesList читается, контекстный heal, Inherits? HP,
// absor[bp](s|ed|ing|tion) в обе стороны, endurance (Ice Lotus),
// passiveStackRe для Baizhu, tie-break DEF > HP > ATK > EM.
function inferScaling(normalDesc, skillDesc, burstDesc, passivesList = []) {
  const sentences = [];
  for (const text of [normalDesc, skillDesc, burstDesc]) {
    if (!text) continue;
    const parts = text.split(/[.!?]+/).map(s => s.trim()).filter(Boolean);
    for (const s of parts) sentences.push(s);
  }
  const passiveSentences = [];
  for (const p of (passivesList || [])) {
    const text = (p && p.description) || (typeof p === 'string' ? p : '');
    if (!text) continue;
    const parts = text.split(/[.!?]+/).map(s => s.trim()).filter(Boolean);
    for (const s of parts) passiveSentences.push(s);
  }

  const damageContextRe = /\b(?:DMG|damage|increase[sd]?|bonus|scales?|scaling)\b/i;
  const healContextRe = /\b(?:heal(?:s|ed|ing)?|restores?\s+(?:HP|health)|HP\s+restor(?:ed|es|ing)|regenerat(?:e|es|ed|ion|ing))\b/i;
  const excludeRe = /(?:Bond\s+of\s+Life|Inherit(?:ed|s)?\s+HP|cannot\s+exceed|\bhealth\s+of\s+(?:a\s+|an\s+|the\s+)?(?:summon|construct|taunt|object|character|ally)|absor[bp](?:s|ed|ing|tion)?\s+(?:DMG|damage)|(?:DMG|damage)\s+absor[bp](?:s|ed|ing|tion)?|\bshield\b|\bbarrier\b|\b(?:summon|taunt|construct|bunny|lotus|ushi|puppet|sprite|creation|spirit|entity|endurance)\b)/i;

  const shouldExclude = (s) => {
    if (excludeRe.test(s)) return true;
    if (healContextRe.test(s) && !damageContextRe.test(s)) return true;
    return false;
  };

  const relevant = sentences.filter(s => !shouldExclude(s));
  const relevantPassive = passiveSentences.filter(s => !shouldExclude(s));
  const all = relevant.join(' . ');
  const allPassive = relevantPassive.join(' . ');
  const combined = allPassive ? (all ? all + ' . ' + allPassive : allPassive) : all;

  const scaleCount = (statPattern) => {
    const reA = new RegExp(`\\d+(?:\\.\\d+)?%\\s*(?:of|based\\s+on)\\s+(?:[\\w''\\-]+[''']?s?\\s+){0,3}(?:max\\s+|base\\s+)?${statPattern}\\b`, 'gi');
    const reB = new RegExp(`(?:based\\s+on|scales?\\s+(?:off|on|with)|percentage\\s+of|percent\\s+of)\\s+(?:[\\w''\\-]+[''']?s?\\s+){0,3}(?:max\\s+|base\\s+)?${statPattern}\\b`, 'gi');
    return ((combined.match(reA) || []).length) + ((combined.match(reB) || []).length);
  };

  const passiveStackRe = (statPattern) => {
    const re = new RegExp(`\\d[\\d,]*\\s+(?:Max\\s+)?${statPattern}\\b[^.]*?\\b(?:DMG|damage|increase)`, 'gi');
    return (allPassive.match(re) || []).length;
  };

  const hp = scaleCount('hp') + passiveStackRe('hp');
  const atk = scaleCount('atk') + passiveStackRe('atk');
  const def = scaleCount('def') + passiveStackRe('def');
  const em = scaleCount('elemental\\s+mastery') + passiveStackRe('elemental\\s+mastery');

  const scores = { HP: hp, ATK: atk, DEF: def, EM: em };
  const tieOrder = { DEF: 3, HP: 2, ATK: 1, EM: 0 };
  const sorted = Object.entries(scores).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return (tieOrder[b[0]] || 0) - (tieOrder[a[0]] || 0);
  });
  const main = sorted[0][1] > 0 ? sorted[0][0] : 'ATK';
  const alt = sorted.slice(1).filter(([k, v]) => v > 0).map(([k]) => k);
  return { main, alt, scores };
}

// v2.0.1.7: active talents (normal/skill/burst) читаются из attributes.labels.
// Один голос за стат от таланта; normal учитывается, только если в skill/burst
// нет ни одной подходящей метки или текстового совпадения.
// Приоритет main: конвертация (ATK Increase/Bonus от HP/DEF/EM) > DMG-метка с
// HP/DEF/EM > пассивка с HP/DEF/EM > подсчёт голосов.
// Откат: в buildCombatProfile вернуть вызов inferScaling(...).
function inferScalingFromLabels(talentMap, passivesList = []) {
  const STATS = [['HP', /HP\b/], ['DEF', /\bDEF\b/], ['ATK', /\bATK\b/], ['EM', /Elemental Mastery/i]];
  const scores = { HP: 0, ATK: 0, DEF: 0, EM: 0 };
  const converted = new Set();
  const explicit = new Set();

  const readTalent = (cls) => {
    const t = talentMap[cls];
    const found = new Set();
    const labels = (t && t.raw && t.raw.attributes && t.raw.attributes.labels) || [];
    for (const label of labels) {
      if (typeof label !== 'string') continue;
      const [name, template = ''] = label.split('|');
      if (/Absorption|Shield|Reduction|\bRES\b|Cost|Heal|Regeneration/i.test(name)) continue;
      if (!/\{param\d+:[^}]*P\}/.test(template)) continue;
      const stats = STATS.filter(([, re]) => re.test(template)).map(([k]) => k);
      const other = stats.filter(k => k !== 'ATK');
      if (/\bATK (?:Increase|Bonus)\b/i.test(name)) {
        for (const k of other) { converted.add(k); found.add(k); }
      } else if (/\bDMG\b/.test(name)) {
        const isBonus = /Bonus|Increase/i.test(name);
        if (isBonus && !other.length) continue;
        for (const k of (stats.length ? stats : ['ATK'])) found.add(k);
        if (!isBonus) for (const k of other) explicit.add(k);
      }
    }
    // fallback на текст только для этого таланта
    if (!found.size && t && t.description) {
      const text = inferScaling(t.description, '', '').scores;
      for (const k of Object.keys(text)) if (text[k] > 0) found.add(k);
    }
    return found;
  };

  let votes = [readTalent('skill'), readTalent('burst')];
  if (!votes.some(v => v.size)) votes = [readTalent('normal')];
  for (const v of votes) for (const k of v) scores[k] += 1;

  // пассивки: прежний текстовый разбор, без предложений про ATK SPD и восстановление HP
  const passiveText = (passivesList || [])
    .map(p => (p && p.description) || '')
    .join('. ')
    .split(/[.!?]+(?!\d)/)
    .filter(x => !/ATK\s*SPD|\bregains?\b.*\bHP\b/i.test(x))
    .join('. ');
  const passive = inferScaling('', '', '', [{ description: passiveText }]).scores;
  for (const k of Object.keys(passive)) scores[k] += passive[k];

  const tieOrder = { DEF: 3, HP: 2, ATK: 1, EM: 0 };
  const byScore = (a, b) => (scores[b] - scores[a]) || (tieOrder[b] - tieOrder[a]);
  const passiveStats = ['HP', 'DEF', 'EM'].filter(k => passive[k] > 0);
  const pool = [[...converted], [...explicit], passiveStats].find(x => x.length);
  const ranked = Object.keys(scores).sort(byScore);
  const main = pool ? pool.sort(byScore)[0] : (scores[ranked[0]] > 0 ? ranked[0] : 'ATK');
  const alt = ranked.filter(k => k !== main && scores[k] > 0);
  return { main, alt, scores };
}

function inferPlaystyle(abilities, functional, scaling) {
  let onFieldDuration = null;
  if (abilities.burst && abilities.burst.duration && functional.onFieldDps) onFieldDuration = abilities.burst.duration;
  else if (abilities.skill && abilities.skill.duration && functional.onFieldDps) onFieldDuration = abilities.skill.duration;
  let offFieldDuration = null;
  if (abilities.burst && abilities.burst.duration && functional.offFieldDps) offFieldDuration = abilities.burst.duration;
  else if (abilities.skill && abilities.skill.duration && functional.offFieldDps) offFieldDuration = abilities.skill.duration;
  const hasSkill = abilities.skill && abilities.skill.cooldown !== null;
  const hasBurst = abilities.burst && abilities.burst.cost !== null;
  const intensity = hasSkill && hasBurst ? 'high' : (hasSkill || hasBurst ? 'medium' : 'low');
  return { onFieldDuration, offFieldDuration, rotationIntensity: intensity, fieldTimeNeed: onFieldDuration };
}

function inferConstraints(skillDesc, burstDesc, passivesList, scaling) {
  const all = [skillDesc, burstDesc, ...passivesList.map(p => p.description || '')].join(' ').toLowerCase();
  const requiresLowHP = /(?:hp\s+(?:is\s+)?(?:less than|below|under)|below\s+\d+%\s*hp|when hp is less than)/i.test(all);
  const requiresReaction = /(?:when (?:a |an )?elemental reaction|after elemental reaction|when vaporize|when melt)/i.test(all) ? 'any' : null;
  return {
    wantsShield: false,
    hatesHealer: false,
    requiresLowHP,
    requiresReaction,
    mustNotBeHealed: false,
    _note: 'auto: requiresLowHP/requiresReaction — regex; остальное — manual override'
  };
}

// =============================================================================
// build combat profile
// =============================================================================
function buildCombatProfile(id, gameId, name, element, weaponType, talentMap, passivesList, override, gcsimProfile) {
  const normalDesc = (talentMap.normal && talentMap.normal.description) || '';
  const skillDesc = (talentMap.skill && talentMap.skill.description) || '';
  const burstDesc = (talentMap.burst && talentMap.burst.description) || '';

  const functional = inferFunctionalFromTexts(element, normalDesc, skillDesc, burstDesc, passivesList);
  const heuristicInfo = {
    name, element, weaponType,
    isMainDPS: /(?:infusion|convert(?:s|ed)?\s+(?:normal|charged|plunging|attack)|normal attack dmg|charged attack dmg)/i.test([normalDesc, skillDesc, burstDesc].join(' ').toLowerCase()),
    isSubDPS: /(?:elemental skill dmg|elemental burst dmg|off[- ]?field|turret|summon)/i.test([normalDesc, skillDesc, burstDesc].join(' ').toLowerCase()),
    isBuffer: functional.buffer.has,
    isHealer: functional.healer.has && functional.healer.target === 'team',
    isShielder: functional.shielder.has,
    isOffField: functional.offFieldDps
  };
  let roles = inferCharacterRolesV2(heuristicInfo, functional);

  // v2.0.1.4: scaling считается один раз (с passives), constraints переиспользует.
  const scaling = inferScalingFromLabels(talentMap, passivesList);
  const constraints = inferConstraints(skillDesc, burstDesc, passivesList, scaling);
  if (constraints.requiresLowHP && roles.healer) delete roles.healer;

  const makeAbility = (cls) => {
    const t = talentMap[cls];
    const parsed = parseTalentAttributes(t && t.raw);
    const obj = {
      cooldown: parsed.cooldown,
      duration: parsed.duration,
      cost: cls === 'burst' ? parsed.energyCost : null,
      energy: null,
      icd: null, gauge: null, hitlag: null, snapshot: null, hits: null
    };
    if (t && t.description) {
      const parts = extractParticlesFromInfo(t.description);
      if (parts && parts.length) obj.energy = parts;
    }
    return obj;
  };
  const abilities = {
    normal: makeAbility('normal'),
    charged: { cooldown: null, duration: null, cost: null, energy: null, icd: null, gauge: null, hitlag: null, snapshot: null, hits: null },
    plunge: { cooldown: null, duration: null, cost: null, energy: null, icd: null, gauge: null, hitlag: null, snapshot: null, hits: null },
    skill: makeAbility('skill'),
    burst: makeAbility('burst')
  };

  if (gcsimProfile && gcsimProfile.available) {
    if (gcsimProfile.frames) abilities.normal.hitlag = gcsimProfile.frames;
  }

  const playstyle = inferPlaystyle(abilities, functional, scaling);

  const energyCost = abilities.burst.cost !== null ? { burst: abilities.burst.cost } : null;
  const cooldowns = (abilities.skill.cooldown !== null || abilities.burst.cooldown !== null) ? {
    skill: abilities.skill.cooldown, burst: abilities.burst.cooldown
  } : null;
  const durations = (abilities.skill.duration !== null || abilities.burst.duration !== null) ? {
    skill: abilities.skill.duration, burst: abilities.burst.duration
  } : null;

  const particles = {};
  if (abilities.skill.energy) particles.skill = abilities.skill.energy;
  if (abilities.burst.energy) particles.burst = abilities.burst.energy;
  const particlesOut = Object.keys(particles).length ? particles : null;

  const now = nowIso();
  const provenance = {
    roles: { source: override && override.roles ? 'override' : 'heuristic', method: 'regex+functional', verifiedAt: now },
    functional: { source: 'heuristic', method: 'regex', verifiedAt: now },
    abilities: { source: 'genshin-db.talents', method: 'labels+parameters', verifiedAt: now },
    energy: { source: 'genshin-db.talents', method: 'labels+parameters', verifiedAt: now },
    cooldowns: { source: 'genshin-db.talents', method: 'labels+parameters', verifiedAt: now },
    durations: { source: 'genshin-db.talents', method: 'labels+parameters', verifiedAt: now },
    scaling: { source: 'heuristic', method: 'regex-scaling-pattern', verifiedAt: now },
    playstyle: { source: 'heuristic', method: 'regex', verifiedAt: now },
    constraints: { source: 'heuristic', method: 'regex', verifiedAt: now },
    icd: { source: gcsimProfile && gcsimProfile.icd ? 'gcsim' : null, method: 'null', verifiedAt: gcsimProfile && gcsimProfile.icd ? now : null }
  };

  const profile = {
    id, gameId: gameId !== undefined ? gameId : null, name, element, weaponType,
    roles, functional, abilities, scaling, playstyle, constraints,
    energyCost, cooldowns, durations, particles: particlesOut,
    icd: gcsimProfile && gcsimProfile.icd ? gcsimProfile.icd : null,
    frames: gcsimProfile && gcsimProfile.frames ? gcsimProfile.frames : null,
    hitmarks: gcsimProfile && gcsimProfile.hitmarks ? gcsimProfile.hitmarks : null,
    provenance,
    raw: {
      genshinDbTalents: null,
      genshinDbConstellations: null,
      gcsim: gcsimProfile && gcsimProfile.raw ? gcsimProfile.raw : null,
      override: override ? (override.combat || override) : null
    }
  };

  if (override) {
    if (override.roles) {
      const out = {};
      for (const [k, v] of Object.entries(override.roles)) {
        let canon = k;
        if (k === 'dps' || k === 'mainDPS') canon = 'mainDps';
        if (k === 'subDPS') canon = 'subDps';
        if (CANONICAL_ROLES.includes(canon)) out[canon] = typeof v === 'number' ? { fit: v } : v;
      }
      profile.roles = out;
      provenance.roles = { source: 'override', method: 'manual', verifiedAt: override.meta && override.meta.verifiedAt || now };
    }
    if (override.functional) {
      for (const [k, v] of Object.entries(override.functional)) profile.functional[k] = v;
      provenance.functional = { source: 'override', method: 'manual', verifiedAt: override.meta && override.meta.verifiedAt || now };
    }
    if (override.abilities) {
      for (const [cls, v] of Object.entries(override.abilities)) {
        if (profile.abilities[cls]) Object.assign(profile.abilities[cls], v);
        else profile.abilities[cls] = v;
      }
      provenance.abilities = { source: 'override', method: 'manual', verifiedAt: override.meta && override.meta.verifiedAt || now };
    }
    if (override.scaling) { Object.assign(profile.scaling, override.scaling); provenance.scaling = { source: 'override', method: 'manual', verifiedAt: override.meta && override.meta.verifiedAt || now }; }
    if (override.playstyle) { Object.assign(profile.playstyle, override.playstyle); provenance.playstyle = { source: 'override', method: 'manual', verifiedAt: override.meta && override.meta.verifiedAt || now }; }
    if (override.constraints) { Object.assign(profile.constraints, override.constraints); provenance.constraints = { source: 'override', method: 'manual', verifiedAt: override.meta && override.meta.verifiedAt || now }; }
    if (override.combat) {
      for (const [k, v] of Object.entries(override.combat)) {
        profile[k] = v;
        provenance[k] = { source: 'override', method: 'manual', verifiedAt: override.meta && override.meta.verifiedAt || now };
      }
    }
  }
  return profile;
}

// =============================================================================
// Персонажи + talents/passives/combat
// =============================================================================
function generateCharactersAndTalents(extIdx, gcsimData, overrides) {
  const rawCharacters = fetchAllGenshinDB('characters', 50);
  const characters = [];
  const skills = [];
  const passives = [];
  const constellations = [];
  const combatProfiles = [];
  const locales = { ru: {}, en: {}, zh: {} };
  const sourcesCount = { genshin_db: 0, talents: 0, constellations: 0, enka: 0, gcsim: 0, overrides: 0 };
  const nonAtkScaling = [];

  for (const c of rawCharacters) {
    try {
      const englishName = safeGet(c, ['name', 'englishName']) || '';
      const internalName = safeGet(c, ['internalName', 'internalname']) || '';
      const id = slugify(englishName || internalName);
      if (characters.some(ch => ch.id === id)) continue;

      let enkaChar = null;
      const cIdGuess = safeGet(c, ['id', 'gameId']);
      if (cIdGuess && extIdx.enkaCharById[String(cIdGuess)]) enkaChar = extIdx.enkaCharById[String(cIdGuess)];

      sourcesCount.genshin_db++;
      if (enkaChar) sourcesCount.enka++;

      const gameId = cIdGuess !== undefined ? cIdGuess : null;
      const element = normElement(safeGet(c, ['element', 'elementType', 'elementText']));
      const weaponType = normWeaponType(safeGet(c, ['weaponType', 'weapon_type', 'weapon']));
      const rarity = Number(safeGet(c, ['rarity', 'stars', 'quality']) || 0);
      const iconName = safeGet(c, ['filename_icon', 'icon', 'iconName', 'filename']) || (enkaChar && enkaChar.Icon) || '';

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

      let talentsObj = null;
      try { if (typeof genshin.talents === 'function') talentsObj = genshin.talents(englishName, { resultLanguage: 'English' }); } catch (e) {}
      const talentsRaw = dumpObject(talentsObj);
      if (talentsObj) sourcesCount.talents++;

      let constellationsObj = null;
      try { if (typeof genshin.constellations === 'function') constellationsObj = genshin.constellations(englishName, { resultLanguage: 'English' }); } catch (e) {}
      const constellationsRaw = dumpObject(constellationsObj);
      if (constellationsObj) sourcesCount.constellations++;

      const skillIds = [];
      const passiveIds = [];
      const constellationIds = [];
      const talentMap = { normal: null, skill: null, burst: null };
      const passivesList = [];
      let passiveIdx = 0;

      if (talentsObj && typeof talentsObj === 'object') {
        for (const [key, t] of Object.entries(talentsObj)) {
          if (!t || typeof t !== 'object') continue;
          const cls = normalizeTalentKey(key);
          const name = safeGet(t, ['name', 'englishName']) || '';
          const desc = pickText(t);
          const params = dumpObject(safeGet(t, ['attributes', 'params', 'parameters', 'values'])) || null;
          if (cls === 'normal' || cls === 'skill' || cls === 'burst') {
            const skillId = `${id}_${cls}`;
            if (!skills.some(s => s.id === skillId)) {
              skillIds.push(skillId);
              const skillObj = { id: skillId, characterId: id, type: cls, name, description: desc, params, raw: dumpObject(t) };
              skills.push(skillObj);
              if (!talentMap[cls]) talentMap[cls] = skillObj;
            }
          } else if (cls === 'passive') {
            const pid = `${id}_passive_${passiveIdx++}`;
            passiveIds.push(pid);
            const passiveObj = {
              id: pid, characterId: id, key, name, description: desc,
              unlock: safeGet(t, ['unlock', 'unlockLevel', 'ascension', 'level']) || null,
              raw: dumpObject(t)
            };
            passives.push(passiveObj);
            passivesList.push({ description: desc, name });
          }
        }
      }

      if (skillIds.length === 0) {
        const talentsSources = [safeGet(c, ['talents', 'skills', 'combatSkills']), talentsRaw].filter(Boolean);
        for (const talents of talentsSources) {
          if (!talents || typeof talents !== 'object') continue;
          for (const [key, t] of Object.entries(talents)) {
            if (!t || typeof t !== 'object') continue;
            const cls = normalizeTalentKey(key);
            if (cls === 'normal' || cls === 'skill' || cls === 'burst') {
              const skillId = `${id}_${cls}`;
              if (!skills.some(s => s.id === skillId)) {
                skillIds.push(skillId);
                const skillObj = { id: skillId, characterId: id, type: cls, name: safeGet(t, ['name', 'englishName']) || '', description: pickText(t), params: dumpObject(safeGet(t, ['attributes', 'params', 'parameters', 'values'])) || null, raw: dumpObject(t) };
                skills.push(skillObj);
                if (!talentMap[cls]) talentMap[cls] = skillObj;
              }
            } else if (cls === 'passive') {
              const pid = `${id}_passive_${passiveIdx++}`;
              passiveIds.push(pid);
              const desc = pickText(t);
              const passiveObj = { id: pid, characterId: id, key, name: safeGet(t, ['name', 'englishName']) || '', description: desc, unlock: safeGet(t, ['unlock', 'unlockLevel', 'ascension']) || null, raw: dumpObject(t) };
              passives.push(passiveObj);
              passivesList.push({ description: desc, name: passiveObj.name });
            }
          }
          break;
        }
      }

      if (passiveIds.length === 0) {
        const passiveList = safeGet(c, ['passives', 'passiveTalents', 'talentsPassive']) || [];
        if (Array.isArray(passiveList)) {
          passiveList.forEach((p) => {
            if (!p || typeof p !== 'object') return;
            const pid = `${id}_passive_${passiveIdx++}`;
            passiveIds.push(pid);
            const desc = pickText(p);
            const passiveObj = { id: pid, characterId: id, name: safeGet(p, ['name', 'englishName']) || '', description: desc, unlock: safeGet(p, ['unlock', 'unlockLevel', 'ascension']) || null, raw: dumpObject(p) };
            passives.push(passiveObj);
            passivesList.push({ description: desc, name: passiveObj.name });
          });
        }
      }

      if (constellationsObj && typeof constellationsObj === 'object') {
        const entries = Array.isArray(constellationsObj) ? constellationsObj.map((v, i) => [`c${i + 1}`, v]) : Object.entries(constellationsObj);
        entries.forEach(([key, co], idx) => {
          if (!co || typeof co !== 'object') return;
          const level = Number(String(key).replace(/[^0-9]/g, '')) || idx + 1;
          const cid = `${id}_constellation_${level}`;
          if (constellations.some(x => x.id === cid)) return;
          constellationIds.push(cid);
          constellations.push({ id: cid, characterId: id, name: safeGet(co, ['name', 'englishName']) || '', level, description: pickText(co), effects: dumpObject(safeGet(co, ['effects', 'values', 'params'])) || null, raw: dumpObject(co) });
        });
      } else {
        const constellationSources = [safeGet(c, ['constellations', 'constellation'])].filter(Boolean);
        for (const constellationList of constellationSources) {
          if (!Array.isArray(constellationList)) continue;
          constellationList.forEach((co, idx) => {
            if (!co || typeof co !== 'object') return;
            const cid = `${id}_constellation_${idx + 1}`;
            if (constellations.some(x => x.id === cid)) return;
            constellationIds.push(cid);
            constellations.push({ id: cid, characterId: id, name: safeGet(co, ['name', 'englishName']) || '', level: idx + 1, description: pickText(co), effects: dumpObject(safeGet(co, ['effects', 'values', 'params'])) || null, raw: dumpObject(co) });
          });
          break;
        }
      }

      characters.push({
        id, gameId, enkaId: gameId !== undefined ? String(gameId) : null,
        name: englishName || id, internalName: internalName || null,
        element, weaponType, rarity, iconName,
        baseStats, ascensionStats: ascensionStats || null, costs: costs || null, ascendMaterials: ascendMaterials || null,
        skillOrder: skillOrder || null, skillIds, passiveIds, constellationIds,
        sources: ['genshin-db', enkaChar ? 'enka' : null, talentsObj ? 'genshin-db-talents' : null, constellationsObj ? 'genshin-db-constellations' : null].filter(Boolean),
        raw: dumpObject(c),
        talentsRaw: talentsRaw || null,
        constellationsRaw: constellationsRaw || null,
        externalRaw: null
      });

      const override = overrides.characters[id] || null;
      if (override) sourcesCount.overrides++;

      const gcsimEntry = findGcsimEntry(gcsimData.data, [englishName, id, slugify(englishName)]);
      const gcsimProfile = parseGcsimCharacterProfile(gcsimEntry);
      if (gcsimProfile.available) sourcesCount.gcsim++;

      const combat = buildCombatProfile(id, gameId, englishName || id, element, weaponType, talentMap, passivesList, override, gcsimProfile);
      combat.raw.genshinDbTalents = talentsRaw || null;
      combat.raw.genshinDbConstellations = constellationsRaw || null;
      combatProfiles.push(combat);

      if (combat.scaling && combat.scaling.main && combat.scaling.main !== 'ATK') {
        nonAtkScaling.push({ id, name: englishName, main: combat.scaling.main, scores: combat.scaling.scores });
      }

      for (const lang of LANGUAGES) {
        let locObj = null;
        try { locObj = genshin.characters(englishName, { resultLanguage: LANG_MAP[lang] }); } catch (e) {}
        locales[lang][id] = {
          name: (locObj && safeGet(locObj, ['name', 'englishName'])) || englishName,
          element: (locObj && safeGet(locObj, ['elementText', 'element'])) || element,
          weaponType: (locObj && safeGet(locObj, ['weaponText', 'weaponType'])) || weaponType,
          raw: dumpObject(locObj)
        };
      }
    } catch (e) { console.warn(` пропущен персонаж: ${e.message}`); }
  }

  writeIfChanged('characters.json', JSON.stringify(characters, null, 2));
  writeIfChanged('skills.json', JSON.stringify(skills, null, 2));
  writeIfChanged('character_passives.json', JSON.stringify(passives, null, 2));
  writeIfChanged('constellations.json', JSON.stringify(constellations, null, 2));
  writeIfChanged('character_combat.json', JSON.stringify(combatProfiles, null, 2));
  for (const lang of LANGUAGES) writeIfChanged(`locales/${lang}/characters.json`, JSON.stringify(locales[lang], null, 2));
  console.log(`Персонажи: ${characters.length}, навыки: ${skills.length}, пассивки: ${passives.length}, созвездия: ${constellations.length}, бой: ${combatProfiles.length}`);
  console.log(`Источники: ${JSON.stringify(sourcesCount)}`);
  console.log(`Non-ATK scaling персонажи (${nonAtkScaling.length}): ${nonAtkScaling.map(x => `${x.id}=${x.main}(${JSON.stringify(x.scores)})`).join(', ')}`);
  return { characters, skills, passives, constellations, combatProfiles };
}

// =============================================================================
// uid_map
// =============================================================================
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

// =============================================================================
// manifest
// =============================================================================
function generateManifest(context) {
  const files = [
    'curves.json',
    'weapons.json', 'weapon_passives.json', 'characters.json', 'skills.json',
    'character_passives.json', 'constellations.json', 'character_combat.json',
    'artifacts.json', 'artifact_effects.json', 'uid_map.json'
  ];
  const manifest = {
    generatedAt: nowIso(),
    version: BUILD_VERSION,
    gameVersion: context.gameVersion,
    sourcesStatus: context.sourcesStatus,
    enkaWeaponsDebug: context.enkaWeaponsDebug,
    gcsimStatus: context.gcsimStatus,
    curvesStatus: context.curvesStatus,
    overridesStatus: {
      loaded: context.overrides.loaded,
      warnings: context.overrides.warnings,
      counts: {
        characters: Object.keys(context.overrides.characters).length,
        weapons: Object.keys(context.overrides.weapons).length,
        artifacts: Object.keys(context.overrides.artifacts).length
      }
    },
    files: {}
  };
  for (const file of files) {
    const full = path.join(DATA_DIR, file);
    if (fs.existsSync(full)) {
      const content = fs.readFileSync(full, 'utf8');
      manifest.files[file] = { sha256: sha256(content), size: content.length };
    }
  }
  writeIfChanged('manifest.json', JSON.stringify(manifest, null, 2));
  console.log('Манифест обновлён');
}

// =============================================================================
// main
// =============================================================================
async function main() {
  console.log(`=== Генерация данных (v${BUILD_VERSION}) ===`);

  console.log('→ Внешние справочники...');
  const ext = await fetchExternalData();
  console.log('   статус:', ext.sourcesStatus);
  if (ext.enkaWeaponsDebug) {
    console.log(`   Enka storeFiles: ${JSON.stringify(ext.enkaWeaponsDebug.storeFiles)}`);
    console.log(`   Enka giFiles: ${JSON.stringify(ext.enkaWeaponsDebug.giFiles)}`);
    if (ext.enkaWeaponsDebug.sampleEntries) {
      console.log(`   Enka sample: ${JSON.stringify(ext.enkaWeaponsDebug.sampleEntries)}`);
    }
  }
  const extIdx = buildExternalIndexes(ext);

  console.log('→ Версия игры...');
  let gameVersion = await fetchGameVersion();
  if (!gameVersion.version) {
    const yv = deriveVersionFromYatta(ext);
    if (yv) {
      gameVersion = {
        version: yv,
        source: 'yatta-items',
        url: null,
        fetchedAt: nowIso(),
        allCandidates: gameVersion.allCandidates || [],
        debug: gameVersion.debug,
        warning: gameVersion.warning
      };
    }
  }
  console.log(`   version=${gameVersion.version} (${gameVersion.source})`);

  const overrides = loadOverrides(gameVersion.version);
  if (overrides.loaded) {
    console.log(`   overrides: chars=${Object.keys(overrides.characters).length}, weap=${Object.keys(overrides.weapons).length}, art=${Object.keys(overrides.artifacts).length}`);
    for (const w of overrides.warnings) console.warn(`   ⚠ ${w}`);
  } else console.log('   overrides/combat.json отсутствует');

  console.log('→ AnimeGameData curves (GitLab + mirrors)...');
  const curvesResult = await generateCurves();
  console.log('   curves status:', curvesResult.status);

  console.log('→ gcsim...');
  const gcsim = await fetchGcsimData();
  console.log('   статус:', gcsim.status);

  console.log('→ Оружие...');
  const { weapons } = generateWeaponsAndPassives(extIdx, overrides);

  console.log('→ Артефакты...');
  const { artifacts } = generateArtifacts(extIdx, overrides);

  console.log('→ Персонажи...');
  const { characters } = generateCharactersAndTalents(extIdx, gcsim, overrides);

  generateUidMap(weapons, characters, artifacts);
  generateManifest({
    gameVersion,
    sourcesStatus: ext.sourcesStatus,
    enkaWeaponsDebug: ext.enkaWeaponsDebug,
    gcsimStatus: gcsim.status,
    curvesStatus: curvesResult.status,
    overrides
  });
  console.log('=== Готово ===');
}

main().catch(err => { console.error('Критическая ошибка:', err); process.exit(1); });
