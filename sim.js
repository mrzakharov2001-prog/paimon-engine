(function(global) {
  'use strict';
  const TALENT_LEVEL_RATIO = { 1:0.444,2:0.5,3:0.556,4:0.611,5:0.667,6:0.722,7:0.778,8:0.833,9:0.889,10:1,11:1.055,12:1.111,13:1.166 };
  const ROLE_MV_FALLBACK = { unknown:1800, mainDps:2600, subDps:1500, support:600, healer:300, shielder:250, emTrigger:900, hpScaler:2400, defScaler:2400, stellarDps:2800, stellarSupport:700, atkBuffer:500 };

  const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
  const lvlMult = (lvl, DB) => {
    const c = (DB.engine && DB.engine.levelCurve && DB.engine.levelCurve.multiplierByLevel) || {};
    const ks = Object.keys(c).map(Number).sort((a,b)=>a-b);
    if (!ks.length) return 1446.85;
    if (lvl <= ks[0]) return c[ks[0]];
    if (lvl >= ks[ks.length-1]) return c[ks[ks.length-1]];
    for (let i=0;i<ks.length-1;i++) if (lvl >= ks[i] && lvl <= ks[i+1]) {
      const t = (lvl - ks[i]) / (ks[i+1] - ks[i]);
      return c[ks[i]] + t * (c[ks[i+1]] - c[ks[i]]);
    }
    return 1446.85;
  };
  const emAmp = em => 2.78 * em / (em + 1400);
  const emTrans = em => 16 * em / (em + 2000);
  const defMult = (cl, el=100, dr=0, di=0) => (cl + 100) / ((cl + 100) + (el + 100) * (1 - dr) * (1 - di));
  const resMult = (r=0.1) => r > 0.75 ? 1/(4*r+1) : r >= 0 ? 1-r : 1-r/2;

  function computeMV(meta, role, talentLevel) {
    const ratio = TALENT_LEVEL_RATIO[talentLevel] || 1;
    const sk = meta && meta.skills;
    if (sk) {
      const n = (sk.normal && sk.normal.level10Sum) || 0;
      const s = (sk.skill && sk.skill.level10Sum) || 0;
      const b = (sk.burst && sk.burst.level10Sum) || 0;
      if (n + s + b > 0) {
        if (['mainDps','hpScaler','defScaler','stellarDps'].includes(role)) return { mv: (b + 3*n + s) * ratio, source: 'skills' };
        if (['subDps','emTrigger'].includes(role)) return { mv: (b + s) * ratio, source: 'skills' };
        if (['support','stellarSupport','atkBuffer'].includes(role)) return { mv: (b*0.7 + s*0.5) * ratio, source: 'skills' };
        return { mv: (b*0.3 + s*0.3) * ratio, source: 'skills' };
      }
    }
    return { mv: (ROLE_MV_FALLBACK[role] || 1800) * ratio, source: 'fallback' };
  }

  function getMeta(char, DB) {
    return DB.characters.find(c => Number(c.avatarId) === Number(char.avatarId) || Number(c.id) === Number(char.avatarId)) || null;
  }

  function resonanceMult(team, char) {
    const cnt = {};
    team.forEach(c => cnt[c.element] = (cnt[c.element] || 0) + 1);
    let m = 1;
    if ((cnt.pyro||0) >= 2) m *= 1.10;
    if ((cnt.hydro||0) >= 2 && char.role === 'healer') m *= 1.08;
    if ((cnt.cryo||0) >= 2) m *= 1.08;
    if ((cnt.electro||0) >= 2) m *= 1.06;
    if ((cnt.dendro||0) >= 2) m *= 1.08;
    if ((cnt.anemo||0) >= 2) m *= 1.05;
    if ((cnt.geo||0) >= 2) m *= 1.10;
    if (Object.keys(cnt).length >= 4) m *= 1.05;
    return m;
  }

  function estimateCharDps(char, team, DB, talentLevel, hpState) {
    const s = char.stats || {};
    const lvl = char.level || 90;
    const role = char.role || 'unknown';
    const meta = getMeta(char, DB);
    const scalingStat = (meta && meta.scalingStat) || 'atk';
    let baseScaling = s.atk || 1000;
    if (scalingStat === 'hp') baseScaling = s.hp || 15000;
    if (scalingStat === 'def') baseScaling = s.def || 1000;

    const mvInfo = computeMV(meta, role, talentLevel);
    const dmgBonus = 1 + (s.elemBonus || 0) + (s.physBonus || 0) * 0.1;
    const critMult = 1 + clamp(s.cr || 0.05, 0, 1) * (s.cd || 0.5);

    const els = new Set((team || []).map(c => c.element));
    let reactionMult = 1, reactionLabel = 'Без реакции';
    if (char.element === 'pyro' && els.has('hydro')) { reactionMult = 1.5 * (1 + emAmp(s.em || 0)); reactionLabel = 'Пар'; }
    else if (char.element === 'pyro' && els.has('cryo')) { reactionMult = 2.0 * (1 + emAmp(s.em || 0)); reactionLabel = 'Таяние'; }
    else if (char.element === 'hydro' && els.has('pyro')) { reactionMult = 2.0 * (1 + emAmp(s.em || 0)); reactionLabel = 'Пар'; }
    else if (char.element === 'cryo' && els.has('pyro')) { reactionMult = 1.5 * (1 + emAmp(s.em || 0)); reactionLabel = 'Таяние'; }
    else if (['electro','dendro'].includes(char.element) && els.has('dendro') && els.has('hydro') && role === 'emTrigger') { reactionMult = 1.2; reactionLabel = 'Гипербутон'; }
    else if (char.element === 'anemo' && els.has('cryo')) { reactionMult = 1.15; reactionLabel = 'Звёздное рассеивание'; }
    else if (char.element === 'electro' && els.has('cryo')) { reactionMult = 1.15; reactionLabel = 'Звёздный сверхпроводник'; }

    const dm = defMult(lvl, 100, 0, 0);
    const rm = resMult(0.1);
    let raw;
    if (role === 'emTrigger') raw = 3.0 * lvlMult(lvl, DB) * (1 + emTrans(s.em || 0)) * dm * rm;
    else raw = baseScaling * (mvInfo.mv / 100) * dmgBonus * critMult * reactionMult * dm * rm;

    const dps = (raw * resonanceMult(team || [], char)) / 20;
    return { dps, reactionLabel, mv: mvInfo.mv, mvSource: mvInfo.source };
  }

  function fieldPenalties(team, DB) {
    let penalty = 1;
    const notes = [];
    const heavy = team.filter(c => {
      const m = getMeta(c, DB);
      return m && m.fieldPresence === 'onField' && ((m.fieldTimeWindow && m.fieldTimeWindow.min) || 0) >= 5;
    });
    if (heavy.length > 1) {
      const p = Math.pow(0.5, heavy.length - 1);
      penalty *= p;
      notes.push(`Анти-синергия: ${heavy.length} полевых ДД (${heavy.map(c => c.enName || c.name).join(', ')}) — штраф ×${p.toFixed(2)}`);
    }
    const minField = team.reduce((sum, c) => {
      const m = getMeta(c, DB);
      if (!m || m.fieldPresence === 'offField' || m.fieldPresence === 'quickswap') return sum;
      return sum + ((m.fieldTimeWindow && m.fieldTimeWindow.min) || 0);
    }, 0);
    const budget = 13;
    if (minField > budget) {
      penalty *= 0.55;
      notes.push(`Перегрузка поля: требуется ${minField.toFixed(1)}с > ${budget}с бюджета — штраф ×0.55`);
    }
    const offCount = team.filter(c => {
      const m = getMeta(c, DB);
      return m && (m.fieldPresence === 'offField' || m.fieldPresence === 'quickswap');
    }).length;
    if (offCount === 0) {
      penalty *= 0.65;
      notes.push('Нет закадровых/быстрых саппортов — штраф ×0.65');
    }
    return { penalty, notes };
  }

  function scoreTeam(team, DB, talentLevel = 10) {
    const fp = fieldPenalties(team, DB);
    let totalDps = 0;
    const breakdown = [];
    team.forEach(c => {
      const d = estimateCharDps(c, team, DB, talentLevel);
      totalDps += d.dps;
      breakdown.push({ char: c, ...d });
    });
    totalDps *= fp.penalty;

    const cnt = {};
    team.forEach(c => cnt[c.element] = (cnt[c.element] || 0) + 1);
    const resonances = [];
    for (const [el, n] of Object.entries(cnt)) {
      if (n >= 2 && DB.rules && DB.rules.resonances && DB.rules.resonances.effects[el]) {
        resonances.push(DB.rules.resonances.effects[el].name);
      }
    }
    if (Object.keys(cnt).length >= 4) resonances.push('交织之护 / Protective Canopy');

    let templateKey = 'standard';
    const els = new Set(team.map(c => c.element));
    if (els.has('anemo') && els.has('cryo')) templateKey = 'stellar';
    else if (els.has('electro') && els.has('cryo')) templateKey = 'stellar';
    else if (team.filter(c => ['mainDps','hpScaler','defScaler','stellarDps'].includes(c.role)).length >= 2) templateKey = 'doubleDps';
    else if (team.filter(c => c.role === 'support').length >= 2) templateKey = 'quickswap';

    return { team, totalDps, breakdown, resonances, templateKey, score: totalDps, penalties: fp };
  }

  function findOptimalTeams(roster, DB, talentLevel = 10) {
    if (!roster || roster.length < 4) return [];
    const sorted = [...roster].sort((a,b) => estimateCharDps(b, [b], DB, talentLevel).dps - estimateCharDps(a, [a], DB, talentLevel).dps);
    const pool = sorted.slice(0, 12);
    const teams = [];
    for (let i=0;i<pool.length;i++)
      for (let j=i+1;j<pool.length;j++)
        for (let k=j+1;k<pool.length;k++)
          for (let l=k+1;l<pool.length;l++)
            teams.push([pool[i], pool[j], pool[k], pool[l]]);
    return teams.map(t => scoreTeam(t, DB, talentLevel)).sort((a,b) => b.totalDps - a.totalDps).slice(0, 5);
  }

  // ==== АДАПТИВНАЯ СИМУЛЯЦИЯ РОТАЦИИ ====
  function simulateRotation(team, templateKey, DB, talentLevel = 10) {
    const tpl = (DB.rules && DB.rules.rotationTemplates && DB.rules.rotationTemplates.templates[templateKey]) || { name: 'Adaptive 20s' };
    const defaults = (DB.engine && DB.engine.animationDefaults) || { normalAttackFrame: 0.35, skillFrame: 0.6, burstFrame: 1.8, swapFrame: 0.5 };
    const hitlag = (DB.engine && DB.engine.hitlag) || { defaultHaltTime: 0.05, defaultScale: 1.0 };
    const halt = hitlag.defaultHaltTime * hitlag.defaultScale;

    const actions = [];
    const notes = [];
    const energy = {};
    const fieldUsed = {};
    team.forEach(c => { energy[c.uidKey] = 60; fieldUsed[c.uidKey] = 0; });

    let time = 0;
    let partyHp = 0.62; // старт в середине боя
    let lockUntil = 0;
    let lockChar = null;
    const ROTATION = 20;

    const push = (char, type, label, dur, deltaEnergy, heal) => {
      actions.push({ time, char, type, label, duration: dur, hitlag: halt, total: dur + halt });
      time += dur + halt;
      if (char) {
        fieldUsed[char.uidKey] = (fieldUsed[char.uidKey] || 0) + dur;
        energy[char.uidKey] = clamp((energy[char.uidKey] || 0) + deltaEnergy, 0, 100);
      }
      if (heal) partyHp = clamp(partyHp + heal, 0, 1);
    };

    const nm = c => {
      const m = getMeta(c, DB);
      return (m && (m.name || m.enName)) || c.name || c.enName;
    };
    const metaOf = c => getMeta(c, DB);

    // Определяем полевого ДД (если есть)
    const onField = team.find(c => {
      const m = metaOf(c);
      return m && m.fieldPresence === 'onField';
    }) || team.find(c => c.role === 'mainDps') || team[0];

    // Проходим по персонажам, кроме основного полевого (его вставим в окно)
    const supports = team.filter(c => c !== onField);

    const doChar = (c, isMainField) => {
      const m = metaOf(c);
      const logic = (m && m.rotationLogic) || {
        skill: { isCore: true }, burst: { isCore: false, condition: 'energyAvailable' }, normalAttacks: { isCore: false }
      };
      const pres = (m && m.fieldPresence) || 'hybrid';
      const win = (m && m.fieldTimeWindow) || { min: 0.5, max: 3, requiresActive: false };
      const cost = (m && m.energyCost) || 60;
      const charKey = c.uidKey;

      // 1) E
      if (logic.skill && (logic.skill.isCore || logic.skill.condition === 'always')) {
        if (time + defaults.skillFrame <= ROTATION) {
          push(c, 'E', `${nm(c)}: E`, defaults.skillFrame, 4, 0.04);
        }
      }

      // 2) Q с условием
      if (logic.burst) {
        const b = logic.burst;
        let ok = b.isCore;
        if (!ok && b.condition === 'emergencyHealing') ok = partyHp < 0.55;
        else if (!ok && b.condition === 'needHealing') ok = partyHp < 0.75;
        else if (!ok && b.condition === 'energyAvailable') ok = energy[charKey] >= cost;
        else if (!ok && b.condition === 'always') ok = energy[charKey] >= cost;

        if (energy[charKey] >= cost && ok) {
          if (time + defaults.burstFrame <= ROTATION) {
            const heal = (m && m.rotationLogic && m.rotationLogic.burst && m.rotationLogic.burst.condition === 'emergencyHealing') ? 0.35 : 0.15;
            push(c, 'Q', `${nm(c)}: Q`, defaults.burstFrame, -cost, heal);
            if (b.condition === 'emergencyHealing') notes.push(`${nm(c)}: ульта использована экстренно (HP был < 55%)`);
          }
        } else if (b.condition === 'emergencyHealing' && energy[charKey] >= cost && partyHp >= 0.55) {
          notes.push(`${nm(c)}: ульта пропущена — HP отряда ${Math.round(partyHp*100)}%, экстренное лечение не требуется`);
        }
      }

      // 3) ЛКМ (условно)
      const na = logic.normalAttacks;
      if (na) {
        let useNA = na.isCore;
        if (!useNA && na.condition === 'needHealingOrTalisman') useNA = partyHp < 0.75;
        if (!useNA && na.condition === 'skillActive') useNA = isMainField;
        if (!useNA && na.condition === 'burstActive') useNA = isMainField;
        if (useNA && time + 1.0 <= ROTATION) {
          const dur = isMainField ? Math.min(3.2, Math.max(1.0, win.max - fieldUsed[charKey])) : 1.1;
          if (dur > 0.2) {
            push(c, 'N3', `${nm(c)}: N3C${isMainField ? ' (поле)' : ''}`, dur, 2, 0.05);
          }
        } else if (na.condition === 'needHealingOrTalisman' && partyHp >= 0.75) {
          notes.push(`${nm(c)}: ЛКМ пропущены — HP отряда ${Math.round(partyHp*100)}%, дополнительное лечение не нужно`);
        }
      }

      // Если requiresActive — блокируем переключение до min
      if (win.requiresActive && fieldUsed[charKey] < win.min) {
        lockUntil = time + (win.min - fieldUsed[charKey]);
        lockChar = c;
      }
    };

    // Сначала саппорты (кроме основного полевого), затем полевой
    supports.forEach(s => doChar(s, false));
    doChar(onField, true);

    // Если полевому нужно ещё поле — добиваем ЛКМ до min/max
    const mField = metaOf(onField);
    if (mField && mField.fieldTimeWindow) {
      const need = Math.min(mField.fieldTimeWindow.max, 10) - fieldUsed[onField.uidKey];
      if (need > 0.5 && time + need <= ROTATION) {
        const dur = Math.min(need, ROTATION - time - 0.2);
        push(onField, 'N3', `${nm(onField)}: добор поля N3C`, dur, 2, 0.03);
      }
    }

    const fp = fieldPenalties(team, DB);
    const baseScore = scoreTeam(team, DB, talentLevel);
    const totalDmg = baseScore.totalDps * ROTATION;
    const rotDps = totalDmg / Math.max(time, 1);

    if (time > ROTATION) {
      notes.push(`Цикл превышает 20с (${time.toFixed(1)}с) — часть действий обрезана`);
    }

    return {
      templateName: tpl.name || templateKey,
      actions, totalTime: time, totalDmg, rotDps,
      energyWarnings: [],
      notes: [...fp.notes, ...notes],
      penalties: fp,
      finalHp: partyHp
    };
  }

  // ==== ГРЕЙДИНГ (перенесено) ====
  const PCT_STATS = new Set(['critRate','critDmg','atkPercent','hpPercent','defPercent','energyRecharge']);
  const APPKEY = {
    FIGHT_PROP_CRITICAL:'critRate', FIGHT_PROP_CRITICAL_HURT:'critDmg', FIGHT_PROP_ATTACK_PERCENT:'atkPercent',
    FIGHT_PROP_HP_PERCENT:'hpPercent', FIGHT_PROP_DEFENSE_PERCENT:'defPercent', FIGHT_PROP_CHARGE_EFFICIENCY:'energyRecharge',
    FIGHT_PROP_ELEMENT_MASTERY:'elementalMastery', FIGHT_PROP_ATTACK:'flatAtk', FIGHT_PROP_DEFENSE:'flatDef', FIGHT_PROP_HP:'flatHp'
  };
  const PREF_MAIN = {
    mainDps:{sands:['ATK%','EM'],goblet:['Elem%','ATK%'],circlet:['CR','CD']},
    subDps:{sands:['ATK%','ER','EM'],goblet:['Elem%','ATK%'],circlet:['CR','CD']},
    support:{sands:['ER','ATK%','HP%'],goblet:['Elem%','HP%','ATK%'],circlet:['ER','HP%','ATK%']},
    healer:{sands:['HP%','ER','ATK%'],goblet:['HP%','ATK%'],circlet:['HP%','Healing']},
    shielder:{sands:['HP%','DEF%','ER'],goblet:['HP%','DEF%'],circlet:['HP%','DEF%']},
    emTrigger:{sands:['EM'],goblet:['EM'],circlet:['EM']},
    hpScaler:{sands:['HP%'],goblet:['HP%','Elem%'],circlet:['CR','CD','HP%']},
    defScaler:{sands:['DEF%'],goblet:['DEF%','Elem%'],circlet:['CR','CD','DEF%']},
    stellarDps:{sands:['ATK%','ER'],goblet:['Elem%','ATK%'],circlet:['CR','CD']},
    stellarSupport:{sands:['ER','ATK%'],goblet:['ATK%','Elem%'],circlet:['ER','ATK%']},
    atkBuffer:{sands:['ATK%','ER'],goblet:['ATK%'],circlet:['ATK%','ER']},
    unknown:{sands:['ATK%','EM'],goblet:['Elem%','ATK%'],circlet:['CR','CD']}
  };
  const normSub = (pid, val) => {
    const k = APPKEY[pid];
    if (!k) return { key:null, val:0 };
    let v = Number(val || 0);
    if (PCT_STATS.has(k) && v > 0 && v <= 1.0) v *= 100;
    if (PCT_STATS.has(k) && v > 0 && v < 0.7 && k !== 'energyRecharge') v *= 100;
    return { key:k, val:v };
  };
  const toGrade = (score, DB) => {
    const th = (DB.grading && DB.grading.gradeThresholds && DB.grading.gradeThresholds.thresholds) || {"SS+":95,"SS":90,"S":80,"A":70,"B":55,"C":40,"D":0};
    if (score >= th['SS+']) return 'SS+';
    if (score >= th['SS']) return 'SS';
    if (score >= th['S']) return 'S';
    if (score >= th['A']) return 'A';
    if (score >= th['B']) return 'B';
    if (score >= th['C']) return 'C';
    return 'D';
  };
  function gradeRelic(relic, role, DB) {
    const g = DB.grading;
    if (!g) return { score:0, grade:'D', rvSum:0, details:[] };
    const maxRolls = g.substatMaxRollValues.values;
    const effRole = (role && role !== 'unknown') ? role : 'mainDps';
    const weights = (g.roleWeights.roles[effRole] && g.roleWeights.roles[effRole].weights) || g.roleWeights.roles.mainDps.weights;
    let wRV = 0, tRV = 0;
    const details = [];
    (relic.substats || []).forEach(s => {
      const { key, val } = normSub(s.propId, s.value);
      if (!key) return;
      const mr = maxRolls[key] || 1;
      const rv = val / mr;
      const w = weights[key] || 0;
      wRV += rv * w; tRV += rv;
      details.push({ key, val, rv, weight: w });
    });
    const pieceScore = clamp((wRV / 6.5) * 100, 0, 100);
    const grade = toGrade(pieceScore, DB);
    return { score: pieceScore, grade, rvSum: tRV, weightedRV: wRV, details };
  }

  global.PaimonCore = {
    TALENT_LEVEL_RATIO, getMeta, estimateCharDps, scoreTeam, findOptimalTeams,
    simulateRotation, gradeRelic, toGrade, fieldPenalties, lvlMult, defMult, resMult
  };
})(window);
