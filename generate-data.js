/**
 * paimon-engine/generate-data.js — v1.5
 *
 * Новое:
 *  - generateCurves(): тянет AvatarCurve / WeaponCurve / ReliquaryLevel /
 *    ReliquaryAffix / AvatarExcel / AvatarPromote / WeaponExcel из
 *    Dimbreath/AnimeGameData (fallback: Dimbreath/GenshinData) и пишет curves.json.
 *  - curves.json: avatarCurve, weaponCurve, artifactMainStats, artifactSubstats,
 *    ascensionByGameId, weaponCurveTypeByGameId, transformativeReactionBase,
 *    catalyze, reactionDataRaw (если найден).
 *  - manifest.json v1.5.0: добавлен curves.json и curvesStatus.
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

const GCSIM_CHAR_URLS = [
  'https://raw.githubusercontent.com/genshinsim/gcsim/main/ui/src/Data/char_data.generated.json',
  'https://raw.githubusercontent.com/genshinsim/gcsim/main/ui/src/Data/character_data.generated.json',
  'https://raw.githubusercontent.com/genshinsim/gcsim/main/ui/src/Data/char_data.json',
  'https://raw.githubusercontent.com/genshinsim/gcsim/main/ui/src/Data/character_data.json',
  'https://raw.githubusercontent.com/genshinsim/gcsim/main/web/src/Data/char_data.generated.json',
  'https://raw.githubusercontent.com/genshinsim/gcsim/main/web/src/Data/char_data.json'
];

const ANIMEGAME_REPOS = ['Dimbreath/AnimeGameData', 'Dimbreath/GenshinData'];
const ANIMEGAME_BRANCHES = ['master', 'main'];
const ANIMEGAME_PATHS = ['ExcelBinOutput/', ''];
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
  '40': 207.38205, '50': 323.60175, '60': 492.38005, '70': 765.64005,
  '80': 1077.44385, '90': 1446.853458, '91': 1503.00881, '92': 1560.20754,
  '93': 1618.47156, '94': 1677.82305, '95': 1738.28445, '96': 1799.87844,
  '97': 1862.62803, '98': 1926.55651, '99': 1991.68746, '100': 2030.071808
};

const FALLBACK_CATALYZE = {
  aggravateMult: 1.15,
  spreadMult: 1.25,
  level90Base: 1446.853458,
  level100Base: 2030.071808,
  level90Aggravate: 1663.881477,
  level90Spread: 1808.566822,
  level100Aggravate: 2334.582579,
  level100Spread: 2537.58976,
  notes: 'Fallback constants; calibrate from curves if available.'
};

const fetchFn = typeof fetch !== 'undefined' ? fetch : null;

// =============================================================================
// Утилиты
// =============================================================================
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

function pickText(obj) {
  if (typeof obj === 'string') return obj;
  if (obj && typeof obj === 'object') {
    return safeGet(obj, ['info', 'description', 'desc', 'text', 'value']) || '';
  }
  return '';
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

function findKeyDeep(obj, keys, maxDepth = 4) {
  if (maxDepth <= 0 || !obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') {
      const found = findKeyDeep(v, keys, maxDepth - 1);
      if (found !== undefined) return found;
    }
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

// =============================================================================
// HTTP
// =============================================================================
async function fetchJson(url, timeoutMs = 15000) {
  if (!fetchFn) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetchFn(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'paimon-engine-data-builder/1.5',
        'Accept': 'application/json,text/plain,*/*'
      }
    });
    clearTimeout(timer);
    if (!res.ok) {
      console.warn(` HTTP ${res.status}: ${url}`);
      return null;
    }
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch (e) {
      console.warn(` не JSON: ${url} (${text.slice(0, 80)}...)`);
      return null;
    }
  } catch (e) {
    console.warn(` fetch failed: ${url} (${e.message})`);
    return null;
  }
}

async function batchFetch(pairs, concurrency = 8) {
  const results = {};
  let idx = 0;
  async function worker() {
    while (idx < pairs.length) {
      const i = idx++;
      const { key, url } = pairs[i];
      results[key] = await fetchJson(url, 12000);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, pairs.length || 1) }, worker));
  return results;
}

// =============================================================================
// Версия игры
// =============================================================================
function extractVersionString(data) {
  if (typeof data === 'string' && /\d+\.\d+/.test(data)) return data;
  if (!data || typeof data !== 'object') return null;
  const direct = data.version || (data.data && data.data.version) ||
    (data.response && data.response.version) || data.v || (data.data && data.data.v);
  if (typeof direct === 'string' && /\d+\.\d+/.test(direct)) return direct;
  const nested = findKeyDeep(data, ['version', 'ver', 'gameVersion', 'game_version'], 3);
  if (typeof nested === 'string' && /\d+\.\d+/.test(nested)) return nested;
  return null;
}

function compareVersion(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

async function fetchGameVersion() {
  const candidates = [
    { name: 'ambr', url: 'https://api.ambr.top/v2/en/version' },
    { name: 'ambr-raw', url: 'https://api.ambr.top/v2/raw/version' },
    { name: 'yatta', url: 'https://gi.yatta.moe/api/v2/en/version' }
  ];
  const found = [];
  for (const c of candidates) {
    const data = await fetchJson(c.url, 8000);
    if (!data) continue;
    const ver = extractVersionString(data);
    if (ver) found.push({ version: ver, source: c.name, url: c.url });
  }
  if (!found.length) {
    console.warn(' ⚠ Не удалось получить версию игры');
    return { version: null, source: 'none', fetchedAt: new Date().toISOString(), allCandidates: [] };
  }
  found.sort((a, b) => compareVersion(b.version, a.version));
  return { ...found[0], fetchedAt: new Date().toISOString(), allCandidates: found };
}

// =============================================================================
// AnimeGameData → curves.json
// =============================================================================
async function fetchAnimeGameDataFile(filename) {
  for (const repo of ANIMEGAME_REPOS) {
    for (const branch of ANIMEGAME_BRANCHES) {
      for (const p of ANIMEGAME_PATHS) {
        const url = `https://raw.githubusercontent.com/${repo}/${branch}/${p}${filename}`;
        const data = await fetchJson(url, 90000);
        if (data) return { url, data };
      }
    }
  }
  return { url: null, data: null };
}

function parseCurveArray(arr) {
  const byLevel = {};
  const types = new Set();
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
        if (type !== undefined && value !== undefined) {
          obj[type] = value;
          types.add(type);
        }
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
  if (!Array.isArray(arr)) return byPropType;
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const pt = entry.PropType || entry.propType;
    const val = entry.Value ?? entry.value;
    if (pt === undefined || val === undefined) continue;
    const rarity = entry.Rarity ?? entry.rarity ?? null;
    const id = entry.Id ?? entry.id ?? null;
    if (!byPropType[pt]) byPropType[pt] = [];
    byPropType[pt].push({ value: val, rarity, id });
  }
  for (const pt of Object.keys(byPropType)) {
    const seen = new Set();
    byPropType[pt] = byPropType[pt]
      .filter(x => {
        const k = `${x.value}|${x.rarity}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((a, b) => (a.rarity ?? 0) - (b.rarity ?? 0) || a.value - b.value);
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
  if (!Array.isArray(arr)) return byGameId;
  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const id = entry.Id ?? entry.id;
    if (id === undefined) continue;
    byGameId[String(id)] = {
      weaponCurve: entry.WeaponCurve ?? entry.weaponCurve ?? null,
      weaponType: entry.WeaponType ?? entry.weaponType ?? null,
      rank: entry.Rank ?? entry.rank ?? null,
      baseAttack: entry.BaseAttack ?? entry.baseAttack ?? null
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

  const record = (name, res) => {
    if (res.data) status.fetched[name] = res.url;
    else status.failed[name] = true;
  };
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
  const ascensionByGameId = avatarExcelRes.data && avatarPromoteRes.data
    ? buildAscensionByGameId(avatarExcelParsed, avatarPromoteParsed)
    : {};
  const weaponExcelParsed = weaponExcelRes.data ? parseWeaponExcel(weaponExcelRes.data) : {};
  const weaponCurveTypeByGameId = {};
  for (const [id, w] of Object.entries(weaponExcelParsed)) {
    if (w.weaponCurve) weaponCurveTypeByGameId[id] = w.weaponCurve;
  }

  const curves = {
    meta: {
      generatedAt: new Date().toISOString(),
      source: 'Dimbreath/AnimeGameData',
      sourceFiles: ANIMEGAME_FILES,
      status,
      notes: 'Curves and main stats are generated from AnimeGameData. If a field is null, fallback values from rules.json/engine.json should be used; do not invent numbers.'
    },
    avatarCurve,
    weaponCurve,
    artifactMainStats,
    artifactSubstats,
    ascensionByGameId,
    weaponCurveTypeByGameId,
    transformativeReactionBase: {
      source: 'fallback',
      byLevel: FALLBACK_TRANSFORMATIVE_BASE,
      interpolation: 'linear',
      notes: 'Fallback sparse table from previous engine.json. Replace with full game data when available.'
    },
    catalyze: FALLBACK_CATALYZE,
    reactionDataRaw: reactionRes.data ? dumpObject(reactionRes.data) : null
  };

  writeIfChanged('curves.json', JSON.stringify(curves, null, 2));
  console.log(`curves.json: avatarCurve levels=${Object.keys(avatarCurve.byLevel).length}, weaponCurve levels=${Object.keys(weaponCurve.byLevel).length}, artifactMain rarities=${Object.keys(artifactMainStats).length}, ascension gameIds=${Object.keys(ascensionByGameId).length}`);
  return { status, curves };
}

// =============================================================================
// Внешние справочники (Yatta / Enka)
// =============================================================================
async function fetchExternalData() {
  const result = {
    yatta: { weapons: {}, characters: {}, reliquaries: {} },
    enka: { loc: null, characters: null, weapons: null },
    sourcesStatus: {}
  };

  for (const lang of LANGUAGES) {
    const yl = YATTA_LANG[lang];
    const [w, c, r] = await Promise.all([
      fetchJson(`https://gi.yatta.moe/api/v2/${yl}/weapon`),
      fetchJson(`https://gi.yatta.moe/api/v2/${yl}/character`),
      fetchJson(`https://gi.yatta.moe/api/v2/${yl}/reliquary`)
    ]);
    const extractItems = (x) => {
      if (x && x.data && x.data.response && x.data.response.items) return x.data.response.items;
      if (x && x.data && x.data.items) return x.data.items;
      return null;
    };
    const wi = extractItems(w), ci = extractItems(c), ri = extractItems(r);
    if (wi) { result.yatta.weapons[lang] = wi; result.sourcesStatus[`yatta_weapon_${lang}`] = Object.keys(wi).length; }
    if (ci) { result.yatta.characters[lang] = ci; result.sourcesStatus[`yatta_character_${lang}`] = Object.keys(ci).length; }
    if (ri) { result.yatta.reliquaries[lang] = ri; result.sourcesStatus[`yatta_reliquary_${lang}`] = Object.keys(ri).length; }
  }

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
  if (ext.enka.weapons) for (const [id, item] of Object.entries(ext.enka.weapons)) idx.enkaWeaponById[id] = item;
  return idx;
}

// =============================================================================
// gcsim
// =============================================================================
async function findGcsimUrlsViaTree() {
  const tree = await fetchJson('https://api.github.com/repos/genshinsim/gcsim/git/trees/main?recursive=1', 20000);
  if (!tree || !Array.isArray(tree.tree)) return [];
  const paths = tree.tree
    .map(x => x.path)
    .filter(p => /(char|character).*data.*\.json$/i.test(p) || /Data\/.*char.*\.json$/i.test(p));
  return paths.slice(0, 5).map(p => `https://raw.githubusercontent.com/genshinsim/gcsim/main/${p}`);
}

async function fetchGcsimData() {
  const status = { tried: 0, foundUrl: null, count: 0, error: null };
  let data = null;
  const urls = [...GCSIM_CHAR_URLS];
  for (const url of urls) {
    status.tried++;
    const resp = await fetchJson(url, 15000);
    if (resp && typeof resp === 'object' && Object.keys(resp).length > 0) {
      data = resp; status.foundUrl = url; status.count = Object.keys(resp).length; break;
    }
  }
  if (!data) {
    const treeUrls = await findGcsimUrlsViaTree();
    for (const url of treeUrls) {
      status.tried++;
      const resp = await fetchJson(url, 15000);
      if (resp && typeof resp === 'object' && Object.keys(resp).length > 0) {
        data = resp; status.foundUrl = url; status.count = Object.keys(resp).length; break;
      }
    }
  }
  if (!data) { console.warn(' ⚠ gcsim data не найдена'); status.error = 'not-found'; }
  return { data, status };
}

function parseGcsimCharacterProfile(entry) {
  const out = { frames: null, hitmarks: null, icd: null, particles: null, durations: null, energyCost: null, raw: null, available: false };
  if (!entry || typeof entry !== 'object') return out;
  out.raw = dumpObject(entry);
  out.frames = deepGet(entry, [['frames'], ['charData', 'frames'], ['data', 'frames']]) || null;
  out.hitmarks = deepGet(entry, [['hitmarks'], ['charData', 'hitmarks'], ['data', 'hitmarks']]) || null;
  out.icd = deepGet(entry, [['icd'], ['charData', 'icd'], ['data', 'icd']]) || null;
  out.particles = deepGet(entry, [['particles'], ['charData', 'particles'], ['data', 'particles']]) || null
