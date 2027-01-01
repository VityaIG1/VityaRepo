# VityaRepo

Источник твиков для [jinsb](https://github.com/34306/jinsb) на iOS 27.0–27.2.1.

Адрес источника для приложения: `https://vityaig1.github.io/VityaRepo/repo/repo.json`

## Твики

| твик | что делает |
|---|---|
| AppResolution | сохраняет и копирует размер из меню иконки: `1080x1080` или `1080:1080` |
| AppResolution for Telegram | экспериментально уменьшает область интерфейса внутри Telegram, не меняя разрешение рендера |

Чтобы проверить второй пакет, установи его из источника, открой JinSB → Apps → Telegram → AppResolution for Telegram, укажи `Viewport` и нажми Inject. Для полного экрана очисти `Viewport`. Пакет нацелен на `ph.telegra.Telegraph`; для другого приложения нужен отдельный пакет с его bundle ID.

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
tools/make_icons.py              рисует иконки
```

## Сборка

```
python3 tools/build_repo.py
```

`repo.json` собирается по формату jinsb: папка источника с `repo.json` в корне и одним json на твик в `packages/`. То же самое делают `.github/workflows/build.yml` после пуша в `main` — руками собирать нужно только локально, чтобы проверить.

## Правка твика

Версия AppResolution всегда `1.0`; сборщик отклоняет другое значение. JinSB предлагает автообновление только при повышении номера версии. Чтобы перейти с `1.1` на `1.0` или поставить новую сборку с тем же номером, выключи и удали установленный пакет, обнови источник и установи пакет заново. Если старый скрипт оставался в SpringBoard, перед новой инъекцией перезапусти SpringBoard один раз.
