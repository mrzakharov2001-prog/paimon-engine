# paimon-engine

Веб-калькулятор-оптимизатор отрядов Genshin Impact.

## Структура

| Путь | Что внутри |
|---|---|
| `data/` | все базы JSON и локали |
| `data/engine.json`, `data/rules.json`, `data/grading.json` | ведутся вручную |
| остальные файлы в `data/` | создаёт генератор, вручную не править |
| `data/combat_hits.json` | множители всех ударов; собирает `scripts/build-combat-hits.js` |
| `overrides/` | ручные данные: новинки и баффы; генератор их не перезаписывает |
| `tests/` | эталон и проверки после каждой сборки |
| `generate-data.js` | генератор баз |
| `sim.js`, `index.html` | расчёты и сайт |
| `.github/workflows/update-data.yml` | обновление баз: раз в сутки, вручную и при изменении генератора |

Поправки к боевым профилям генератор читает из `overrides/combat.json` (файл пока не создан).
