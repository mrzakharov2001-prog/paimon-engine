# paimon-engine

Веб-калькулятор-оптимизатор отрядов Genshin Impact.

## Структура

| Путь | Что внутри |
|---|---|
| `data/` | все базы JSON и локали |
| `data/engine.json`, `data/rules.json`, `data/grading.json` | ведутся вручную |
| остальные файлы в `data/` | создаёт генератор, вручную не править |
| `generate-data.js` | генератор баз |
| `sim.js`, `index.html` | расчёты и сайт |
| `.github/workflows/update-data.yml` | обновление баз: раз в сутки, вручную и при изменении генератора |

Ручные поправки генератор читает из `overrides/combat.json` (файл пока не создан).
