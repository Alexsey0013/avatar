# Полная настройка: аватар, который машет и говорит, пока работает Claude Code

*English: optional extras for this fork. `claude-code/` holds hooks that make the avatar wave and speak on Claude Code events, `voice-ru/` holds 20 Russian AI-generated phrases (CC BY-NC 4.0). Windows only.*

Что получится: аватар делает жест и меняет лицо по словам в ответе Claude, машет и зовёт вслух, когда нужен ваш ответ или разрешение, говорит «Готово!», когда закончилась долгая работа.

## Что нужно

- Windows. Аватар и голос работают без дополнительных программ.
- Для реакций на Claude Code: [Python 3.10+](https://www.python.org/) (команда `python` должна работать в терминале), [Claude Code](https://claude.com/claude-code).
- **Аватар из этого форка.** В установщике автора программы фраз голосом нет.
- Для запуска из исходников ещё [Node.js 20+](https://nodejs.org/).

## 1. Запустить аватара

**Установщиком (проще).** Скачайте `AVATAR-Fork-Setup-….exe` со страницы [Releases](https://github.com/Alexsey0013/avatar/releases). Подписи у программы нет, поэтому Windows может предупредить о неизвестном издателе: «Подробнее» → «Выполнить в любом случае». Если стоял аватар автора программы, эта версия его заменит, настройки останутся. Эта инструкция, голос и скрипты будут в папке `extras` рядом с программой, обычно `%LOCALAPPDATA%\Programs\avatar\extras`.

**Из исходников:**

```powershell
git clone https://github.com/Alexsey0013/avatar.git
cd avatar\avatar
npm install
npm run desktop
```

## 2. Подключить голос

Шестерёнка → **Settings** → **Directories** → **Voice phrases** → **Custom**, выбрать папку `extras\voice-ru`. Проверка: шестерёнка → **Voice** → **Say something**. Там же громкость и выключатель; быстро выключить звук можно кнопкой с динамиком в меню.

Свои фразы — любые `.mp3`, `.wav`, `.ogg`, `.m4a`. Имена событий: `hello`, `waiting`, `permission`, `ready`, `error`; номер в конце — вариант (`ready-1`, `ready-2`). После добавления файлов выберите папку ещё раз.

## 3. Подключить Claude Code

1. В аватаре: **Settings** → **Agents** → включить локальную шину (порт 47903) → **Copy token**.
2. В папке, где лежит `extras` (папка программы или скачанный форк):

```powershell
powershell -ExecutionPolicy Bypass -File extras\claude-code\scripts\avatar-mcp-add.ps1
```

```powershell
python extras\claude-code\install.py
```

3. Открыть новую сессию Claude Code.

Первая команда берёт токен из буфера обмена и хранит его только в вашем `~/.claude.json`: не выкладывайте этот файл. Вторая копирует скрипты в `~/.claude/scripts` и добавляет хуки в `~/.claude/settings.json`; ваши хуки остаются, прежний файл сохраняется как `settings.json.bak-avatar`. Убрать хуки: `python extras\claude-code\install.py --remove`.

Проверка голоса:

```powershell
python $HOME\.claude\scripts\avatar-say.py test ready
```

Не говорит — причину подскажет `avatar-say.py why`: ночью (с 23 до 8) и во время голосового звонка с Claude аватар молчит.

## 4. Под себя

Всё в `~/.claude/avatar/reactions.json`: слова и жесты, тихие часы, сколько ждать до фразы. Чтобы аватар называл проект, добавьте в `voice.projects` строку `{"folder": "my-site", "name": "site"}` и запишите `waiting-site-1.mp3` («Сайт ждёт вашего ответа»).

«Готово» или «не получилось» аватар выбирает по словам в ответе Claude, поэтому иногда ошибается.

## Модели

Встроенный Avatar 1 работает сразу. Модели из игр в репозиторий не входят: права на персонажей у игровых студий, раздавать их здесь нельзя.

Проще всего взять готовую `.vrm`: [VRoid Hub](https://hub.vroid.com/), [BOOTH](https://booth.pm/) или сделать свою в [VRoid Studio](https://vroid.com/en/studio). Файл положить в папку и выбрать её в **Settings** → **Directories** → **Avatars**.

Модели, с которыми пробовал владелец форка, — страницы автора подборок [NekoPixil](https://www.deviantart.com/nekopixil). Это файлы FBX из игр, а не готовые аватары: их ещё нужно переделать в `.vrm`. Условия смотрите на странице модели.

- [Eve Inner Suit](https://www.deviantart.com/nekopixil/art/1202854708), [Eve Cooling Suit](https://www.deviantart.com/nekopixil/art/1212449353), [Tachy](https://www.deviantart.com/nekopixil/art/1208994481) — Stellar Blade, © SHIFT UP
- [Ultimate Bunny](https://www.deviantart.com/nekopixil/art/1095701644), [Dia](https://www.deviantart.com/nekopixil/art/1295533736) — The First Descendant, © NEXON

## Условия

Скрипты — [MIT](../LICENSE), как и весь проект. Голос — отдельно, только для некоммерческого использования: [voice-ru/LICENSE.md](voice-ru/LICENSE.md).
