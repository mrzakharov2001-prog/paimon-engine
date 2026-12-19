'use strict';
// Упрощённая модель аур: один элемент на враге (pyro/hydro/cryo/electro/dendro), распад по времени,
// ICD 3 удара / 2.5 с на (персонаж, стихия), реакции vaporize и melt с расходом единиц (engine.json mechanics.application).
// Не моделируются: Quicken/aggravate/spread, Overloaded, Frozen, Burning, swirl, две ауры одновременно.
const FPS = 60;
const REACT = { // применяемый элемент -> аура -> реакция
  pyro: { hydro: { reaction: 'vaporize', cost: 2 }, cryo: { reaction: 'melt', cost: 0.5 } },
  hydro: { pyro: { reaction: 'vaporize', cost: 0.5 } },
  cryo: { pyro: { reaction: 'melt', cost: 2 } }
};
const decayPerSecond = (u0) => u0 / (7 + 2.5 * u0);

class AuraTracker {
  constructor() { this.aura = null; this.icd = new Map(); }

  // состояние ауры на кадр
  gauge(frame) {
    if (!this.aura) return 0;
    const left = this.aura.gauge - decayPerSecond(this.aura.u0) * ((frame - this.aura.frame) / FPS);
    return Math.max(left, 0);
  }

  // применение элемента; applied=false, если удар съел ICD (3 удара или 2.5 с на персонажа и стихию)
  hit({ frame, element, gauge = 1, source = '' }) {
    if (!['pyro', 'hydro', 'cryo', 'electro', 'dendro'].includes(element)) return { applied: false, reaction: null };
    const key = `${source}|${element}`;
    const st = this.icd.get(key);
    let applied = true;
    if (st) {
      st.n += 1;
      applied = st.n > 3 || frame - st.t >= 2.5 * FPS;
    }
    if (applied) this.icd.set(key, { t: frame, n: 1 });
    else return { applied: false, reaction: null };

    const cur = this.gauge(frame);
    if (this.aura && cur <= 1e-9) this.aura = null;
    const r = this.aura && REACT[element] && REACT[element][this.aura.element];
    if (r) {
      const left = cur - r.cost * gauge;
      this.aura = left > 1e-9 ? { element: this.aura.element, gauge: left, u0: left, frame } : null;
      return { applied: true, reaction: r.reaction };
    }
    if (this.aura && this.aura.element === element) {
      const g = Math.max(cur, gauge * 0.8);
      this.aura = { element, gauge: g, u0: g, frame };
    } else if (!this.aura) this.aura = { element, gauge: gauge * 0.8, u0: gauge * 0.8, frame };
    return { applied: true, reaction: null };
  }
}

module.exports = { AuraTracker, decayPerSecond, REACT };
