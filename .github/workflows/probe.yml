const genshin = require('genshin-db');
const fs = require('fs');

const opts = { resultLanguage: 'English' };
const out = { packageVersion: require('genshin-db/package.json').version, team: {} };

for (const name of ['Vesna', 'Anastasya', 'Odette', 'Vodyanitsa']) {
  const data = {
    character: genshin.characters(name, opts) || null,
    talents: genshin.talents(name, opts) || null,
    constellations: genshin.constellations(name, opts) || null
  };
  out.team[name] = data;
  console.log(name, Object.entries(data).map(([k, v]) => k + ':' + (v ? 'есть' : 'НЕТ')).join(' '));
}

console.log('genshin-db', out.packageVersion);
fs.writeFileSync('vesna_team.json', JSON.stringify(out, null, 1));
