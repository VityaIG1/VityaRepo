# VityaRepo

Источник твиков для [jinsb](https://github.com/34306/jinsb) на iOS 27.0–27.2.1.

Адрес источника для приложения: `https://vityaig1.github.io/VityaRepo/repo/repo.json`

## Твики

| твик | что делает |
|---|---|
| AppResolution | своё разрешение приложения из меню иконки на домашнем экране: `WIDTHxHEIGHT`, Apply / Reset |

## Структура

```
source/                          исходники источника
  source.json                    имя, описание и иконка источника
  tweaks/<Name>/package.json     то, что видно в jinsb, и настройки твика
  tweaks/<Name>/tweak.js         сам твик
  tweaks/<Name>/icon.png         необязательная иконка
repo/                            собранный источник, его и раздаёт GitHub Pages
  repo.json
  packages/<id>-<version>.json
  icons/
tools/build_repo.py              source/ -> repo/
tools/make_icon.py               рисует иконки
```

## Сборка

```
python3 tools/make_icon.py
python3 tools/build_repo.py
```

`repo.json` собирается по формату jinsb: папка источника с `repo.json` в корне и одним json на твик в `packages/`. То же самое делают `.github/workflows/build.yml` после пуша в `main` — руками собирать нужно только локально, чтобы проверить.

## Правка твика

`source/tweaks/AppResolution/tweak.js` — рабочая копия. После правок подними `version` в `package.json`, прогони сборку и запушь: версия входит в имя файла пакета, поэтому старая останется на месте и обновление в jinsb будет чистым.
