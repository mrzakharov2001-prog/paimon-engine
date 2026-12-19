// data/constellation_effects.json: созвездия в структурированном виде.
// Автоматически разбираются только «+3 уровня таланта»; остальные помечены unparsed.
const fs = require('fs');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const skills = read('data/skills.json');
const out = {};
let parsed = 0;
const errors = [];
for (const c of read('data/constellations.json')) {
  if (c.level < 1 || c.level > 6) continue; // в базе есть пустые записи «9»
  const list = out[c.characterId] || (out[c.characterId] = []);
  const text = (c.description || '').replace(/\*/g, '');
  const entry = { c: c.level, kind: 'unparsed' };
  if (/Level of .+? by 3|Level by 3|increases by 3 Levels/i.test(text)) {
    const head = text.split(/\. Maximum/)[0];
    const skill = skills.find((s) => s.characterId === c.characterId && head.includes(s.name));
    const talent = skill ? skill.type : /Normal Attack/.test(head) ? 'normal' : null;
    if (talent) {
      Object.assign(entry, { kind: 'talent_level', talent, value: 3 });
      if ((text.split(/Maximum upgrade level is 15\./)[1] || '').trim()) entry.extra = 'unparsed';
      parsed++;
    } else errors.push(`${c.characterId} C${c.level}: талант не найден: ${head}`);
  }
  list.push(entry);
}
// Ручной разбор: overrides/constellation_effects.json -> { characters: { id: { "1": [эффекты], ... } } }
const ovPath = 'overrides/constellation_effects.json';
let manual = 0;
if (fs.existsSync(ovPath)) {
  const ov = read(ovPath).characters || {};
  for (const [id, levels] of Object.entries(ov)) {
    for (const [lvl, effects] of Object.entries(levels)) {
      const entry = (out[id] || []).find((e) => e.c === Number(lvl));
      if (!entry) { errors.push(`${id} C${lvl}: нет такого созвездия в базе`); continue; }
      if (entry.kind === 'talent_level') { entry.effects = effects; delete entry.extra; } else { entry.kind = 'effects'; entry.effects = effects; }
      manual++;
    }
  }
}
const body = Object.keys(out).sort()
  .map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(out[id].sort((a, b) => a.c - b.c))}`).join(',\n');
fs.writeFileSync('data/constellation_effects.json', `{"schema":1,"characters":{\n${body}\n}}\n`);
console.log(`constellation_effects: персонажей ${Object.keys(out).length}, разобрано ${parsed}, вручную ${manual}`);
if (errors.length) console.warn(errors.join('\n'));
