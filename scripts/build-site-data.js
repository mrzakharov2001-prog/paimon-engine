// Компактные данные для сайта: data/site.json (чтобы телефон не качал 10 МБ)
const fs = require('fs');
const L = f => JSON.parse(fs.readFileSync(`data/${f}.json`, 'utf8'));
const loc = { ru: {}, en: {} };
for (const l of ['ru', 'en']) for (const k of ['characters', 'weapons', 'artifacts']) loc[l][k] = L(`locales/${l}/${k}`);
const both = (kind, id, pick) => ['ru', 'en'].map(l => pick(loc[l][kind][id] || {}) || '');
const name = (kind, x, id) => both(kind, id, o => o.name).map(n => n || x.name);
const passives = L('weapon_passives');
const characters = L('characters').map(c => {
  const im = (c.raw && c.raw.images) || {};
  return { id: c.id, g: +c.gameId, n: name('characters', c, c.id), el: c.element, w: c.weaponType, r: c.rarity,
    icon: im.filename_icon || '', art: im.filename_gachaSplash || '' };
});
const weapons = L('weapons').map(w => {
  const p = passives.find(x => x.weaponId === w.id);
  return { id: w.id, g: +w.gameId, n: name('weapons', w, w.id), t: w.type, r: w.rarity, icon: w.iconName,
    text: both('weapons', w.id, o => o.passive && o.passive.refines && o.passive.refines[0]).map((t, i) => t || (i && p && p.refines[0]) || '') };
});
const artifacts = L('artifacts').map(a => ({ id: a.setId, g: +a.gameId, n: name('artifacts', a, a.setId), icon: a.iconName,
  b: ['effect2Pc', 'effect4Pc'].map((k, i) => ['ru', 'en'].map(l => {
    const raw = (loc[l].artifacts[a.setId] || {}).raw || {};
    return raw[k] || (i === 0 && raw.effect1Pc) || (a.raw && a.raw[k]) || '';
  })) }));
fs.writeFileSync('data/site.json', JSON.stringify({ characters, weapons, artifacts }));
console.log(`site.json: ${characters.length} / ${weapons.length} / ${artifacts.length}, ${(fs.statSync('data/site.json').size / 1024) | 0} КБ`);
