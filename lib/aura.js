'use strict';
// Модель аур врага: несколько стихий одновременно (pyro, hydro, cryo, electro, dendro) + аура Quicken,
// линейный распад, ICD 3 удара / 2.5 с на (персонаж, стихия), расход единиц при реакциях.
// hit() -> { applied, reaction, transformative: [{ reaction, element }] }:
//   reaction — реакция самого удара (vaporize, melt, aggravate, spread): множитель/надбавка к урону удара;
//   transformative — отдельные удары реакции (overloaded, superconduct, electroCharged, bloom, burning, swirl).
// Упрощения: Frozen/Shatter, Hyperbloom/Burgeon, тики Electro-Charged и Burning (один удар при применении),
// распространение Swirl и Crystallize-щиты не считаются; расход единиц для переходных реакций = 1 × единицы применения.
const FPS = 60;
const ELEMENTS = ['pyro', 'hydro', 'cryo', 'electro', 'dendro'];
const decayPerSecond = (u0) => u0 / (7 + 2.5 * u0);

// применяемый элемент -> [аура, реакция, коэффициент расхода ауры, тип]
const RULES = {
  pyro: [['hydro', 'vaporize', 2, 'amp'], ['cryo', 'melt', 0.5, 'amp'], ['electro', 'overloaded', 1, 'tr'], ['dendro', 'burning', 0.5, 'tr']],
  hydro: [['pyro', 'vaporize', 0.5, 'amp'], ['dendro', 'bloom', 0.5, 'tr'], ['electro', 'electroCharged', 0.4, 'tr', 'coexist']],
  cryo: [['pyro', 'melt', 2, 'amp'], ['electro', 'superconduct', 1, 'tr']],
  electro: [['pyro', 'overloaded', 1, 'tr'], ['cryo', 'superconduct', 1, 'tr'], ['hydro', 'electroCharged', 0.4, 'tr', 'coexist'], ['dendro', 'quicken', 1, 'quicken']],
  dendro: [['electro', 'quicken', 1, 'quicken'], ['hydro', 'bloom', 0.5, 'tr'], ['pyro', 'burning', 0.5, 'tr']]
};

class AuraTracker {
  constructor() { this.auras = {}; this.quicken = null; this.icd = new Map(); }

  _left(a, frame) { return a ? Math.max(a.gauge - decayPerSecond(a.u0) * ((frame - a.frame) / FPS), 0) : 0; }

  // остаток ауры стихии (или Quicken)
  gauge(frame, element) { return element === 'quicken' ? this._left(this.quicken, frame) : this._left(this.auras[element], frame); }

  _set(element, gauge, frame) {
    if (gauge > 1e-9) this.auras[element] = { gauge, u0: gauge, frame }; else delete this.auras[element];
  }

  hit({ frame, element, gauge = 1, source = '' }) {
    const out = { applied: false, reaction: null, transformative: [] };
    const key = `${source}|${element}`;
    const st = this.icd.get(key);
    let applied = true;
    if (st) { st.n += 1; applied = st.n > 3 || frame - st.t >= 2.5 * FPS; }
    if (!applied) return out;
    this.icd.set(key, { t: frame, n: 1 });
    out.applied = true;

    if (element === 'anemo' || element === 'geo') {
      const target = ELEMENTS.filter((e) => e !== 'dendro').find((e) => this.gauge(frame, e) > 1e-9);
      if (target) {
        out.transformative.push(element === 'anemo' ? { reaction: 'swirl', element: target } : { reaction: 'crystallize', element: target });
        this._set(target, this.gauge(frame, target) - 0.5 * gauge, frame);
      }
      return out;
    }
    if (!ELEMENTS.includes(element)) return out;

    // Quicken: удар получает aggravate/spread, пока аура Quicken жива
    if (this.quicken && this._left(this.quicken, frame) <= 1e-9) this.quicken = null;
    if (this.quicken && element === 'electro') out.reaction = 'aggravate';
    if (this.quicken && element === 'dendro') out.reaction = 'spread';

    let reacted = false;
    for (const [aura, reaction, cost, type, mode] of RULES[element] || []) {
      const cur = this.gauge(frame, aura);
      if (cur <= 1e-9) continue;
      reacted = true;
      if (type === 'amp') out.reaction = reaction;
      else if (type === 'tr') out.transformative.push({ reaction, element: reaction === 'bloom' ? 'dendro' : undefined });
      else if (type === 'quicken') {
        const g = Math.min(cur, gauge) * 1.0;
        this.quicken = { gauge: g, u0: g, frame };
      }
      if (mode !== 'coexist') this._set(aura, cur - cost * gauge, frame);
      if (type !== 'tr' || mode === 'coexist') { /* продолжаем: у coexist стихия тоже ложится в ауру */ }
      if (mode !== 'coexist') break;
    }
    // применённый элемент ложится в ауру, если не был полностью потрачен реакцией
    const cur = this.gauge(frame, element);
    if (!reacted || (RULES[element] || []).some((r) => r[4] === 'coexist' && this.gauge(frame, r[0]) > 1e-9)) {
      this._set(element, Math.max(cur, gauge * 0.8), frame);
    }
    return out;
  }
}

module.exports = { AuraTracker, decayPerSecond, RULES };
