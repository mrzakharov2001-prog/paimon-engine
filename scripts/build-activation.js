// data/effect_activation.json: как применять эффект в симуляции.
// mode: passive (всегда), timed (длительность/стаки без триггера), event (есть trigger), conditional (есть condition).
// events/needs — нормализованные теги по ключевым словам; raw хранится рядом, нераспознанное помечено 'other'.
const fs = require('fs');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const RULES = [
  ['skill_cast', /skill|навык|\bE\b|применени/i], ['burst_cast', /burst|взрыв|\bQ\b/i],
  ['normal', /normal|обычн/i], ['charged', /charged|заряж/i], ['plunge', /plunge|падени|ground impact/i],
  ['hit', /попадани|попал|\bhit|удар|по цели|по врагу|атак/i],
  ['reaction', /реакци|swirl|bloom|crystallize|glimmer|conduct|overload|vaporize|melt|burning|quicken|spread|frozen|shatter|superconduct|electro-charged/i],
  ['dmg_dealt', /^элементальный урон$|оба эффекта/i], ['kill', /убийств|defeat|\bkill/i], ['damage_taken', /получени[ея] (элементального )?урона|получен[а-я]* урон|не получал урон|damaged/i],
  ['crit', /крит|crit/i], ['heal', /лечен|heal/i], ['hp', /\bhp\b|здоровь/i],
  ['particle', /частиц|сфер|particle|orb|лист/i], ['shield', /щит|shield/i], ['sprint', /рывок|спринт|sprint|dash/i],
  ['field_enter', /выход на поле|появлени|вход в|takes the field/i], ['field_leave', /вне поля|уход с поля|off-?field|смена/i],
  ['energy', /энерг|energy/i], ['stacks', /стак|stack|сигил|sigil/i],
  ['moonsign', /moonsign|lunar|moondrift|radiance|stellar/i], ['periodic', /каждые|\bтик|interval|через \d/i],
  ['team', /отряд|участник|Путешественник|катализатор|меч,|другого элемента|слайм/i], ['weak_point', /слаб/i],
  ['state', /на поле|в бою|вне боя|в зоне|приземлен|удержание|абсорбци|максимум|очков|эффекта/i], ['summon', /sword rain|Birgitta|зеркал|пузыр|клинок|луч|поле|Мелюзин/i],
  ['loot', /сундук|мор[аы]/i], ['rng', /случайн/i],
  ['ally_action', /союзник|партии|активного|активному/i], ['enemy_state', /враг|враги|врага|цель с|метк/i],
];
const tag = (s) => { const t = RULES.filter(([, re]) => re.test(s)).map(([n]) => n); if (t.length) return t;
  return /[A-Z][a-z]|→/.test(s) ? ['ability'] : ['other']; };
const mode = (e) => {
  if (e.trigger) return 'event';
  if (e.condition) return 'conditional';
  if (e.duration || e.max_stacks || e.cooldown || e.stacking) return 'timed';
  return 'passive';
};
const describe = (e) => {
  const r = { kind: e.kind, mode: mode(e) };
  if (e.trigger) { r.trigger = e.trigger; r.events = tag(e.trigger); }
  if (e.condition) { r.condition = e.condition; r.needs = tag(e.condition); }
  return r;
};
const out = { schema: 1, note: 'Автоклассификация по ключевым словам (scripts/build-activation.js); ability = срабатывание от названной способности, other = не распознано, требует ручной проверки.', gear: {}, characters: {}, constellations: {} };
const g = read('overrides/gear_effects.json');
for (const sec of ['weapons', 'artifacts']) {
  for (const [id, v] of Object.entries(g[sec])) {
    const list = Array.isArray(v) ? v : v.effects || [];
    (out.gear[sec] || (out.gear[sec] = {}))[id] = list.map(describe);
  }
}
for (const [id, list] of Object.entries(read('overrides/effects.json').characters)) {
  out.characters[id] = list.map((e) => ({ source: e.source, ...describe(e) }));
}
for (const [id, lv] of Object.entries(read('overrides/constellation_effects.json').characters)) {
  out.constellations[id] = {};
  for (const [c, list] of Object.entries(lv)) out.constellations[id][c] = list.map(describe);
}
let total = 0, other = 0; const modes = {};
const stat = (x) => { if (Array.isArray(x)) x.forEach(stat); else if (x && typeof x === 'object') { if (x.mode) { total++; modes[x.mode] = (modes[x.mode] || 0) + 1; if ((x.events || []).includes('other') || (x.needs || []).includes('other')) other++; } else Object.values(x).forEach(stat); } };
stat(out.gear); stat(out.characters); stat(out.constellations);
fs.writeFileSync('data/effect_activation.json', JSON.stringify(out));
console.log(`effect_activation: эффектов ${total}`, modes, `с нераспознанным тегом: ${other}`);
