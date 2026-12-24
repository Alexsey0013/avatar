"""Аватар говорит готовой фразой. Звук и губы - дело приложения, отсюда идёт только команда voice.say.

Хук:       avatar-say.py hello            - SessionStart, поздороваться (не чаще hello_hours)
Проверка:  avatar-say.py test ready [папка проекта]   - сказать сейчас, без проверки тихих часов
           avatar-say.py why              - можно ли сейчас говорить
Настройки: ~/.claude/avatar/reactions.json, раздел voice. Общий выключатель и громкость - в меню аватара.
Молчит: ночью (quiet_hours), во время голосового звонка с Claude, если аватар закрыт или звук в нём выключен.
"""
import json, os, sys, time, urllib.error, urllib.request
from datetime import datetime
from pathlib import Path

HOME = Path.home()
DIR = HOME / ".claude" / "avatar"
PROJECTS = HOME / ".claude" / "projects"
URL = "http://127.0.0.1:47903/v1/command"
DEFAULTS = {"enabled": True, "quiet_hours": [23, 8], "min_work_seconds": 60, "waiting_delay_seconds": 5,
            "hello_hours": 6, "call_silence_seconds": 180, "projects": []}


def settings():
    try:
        return {**DEFAULTS, **json.load(open(DIR / "reactions.json", encoding="utf-8")).get("voice", {})}
    except Exception:
        return dict(DEFAULTS)


def tail(path, size):
    with open(path, "rb") as f:
        f.seek(0, 2)
        f.seek(max(0, f.tell() - size))
        return f.read().split(b"\n")


def stamp(rec):
    return datetime.fromisoformat(rec["timestamp"].replace("Z", "+00:00")).timestamp()


def in_call(cfg):
    """Идёт голосовой звонок: Claude недавно говорил вслух."""
    now, window = time.time(), cfg["call_silence_seconds"]
    for p in PROJECTS.glob("*/*.jsonl"):
        if now - p.stat().st_mtime > window:
            continue
        for raw in reversed(tail(p, 300_000)):
            if b'"queue-operation"' not in raw or b"(voice)" not in raw:
                continue
            try:
                rec = json.loads(raw)
                if str(rec.get("content", "")).startswith("Claude (voice):") and now - stamp(rec) < window:
                    return True
            except Exception:
                continue
    return False


def silent_reason(cfg):
    if not cfg["enabled"]:
        return "выключено в reactions.json"
    start, end = cfg["quiet_hours"]
    hour = datetime.now().hour
    if (start <= hour < end) if start <= end else (hour >= start or hour < end):
        return "тихие часы"
    return "идёт звонок" if in_call(cfg) else None


def work_seconds(path):
    """Сколько прошло с последнего сообщения человека. Не нашли - считаем, что долго."""
    try:
        for raw in reversed(tail(path, 20_000_000)):
            if b'"human"' in raw and b'"user"' in raw:
                rec = json.loads(raw)
                if rec.get("type") == "user" and (rec.get("origin") or {}).get("kind") == "human":
                    return time.time() - stamp(rec)
    except Exception:
        pass
    return float("inf")


def project(cwd, cfg):
    """Короткое имя проекта для фразы: первая строка списка projects, чья папка подошла."""
    low = str(cwd or "").replace("\\", "/").lower()
    return next((p["name"] for p in cfg["projects"] if p["folder"].lower() in low), None)


def command(phrase):
    token = json.load(open(HOME / ".claude.json", encoding="utf-8"))["mcpServers"]["avatar"]["headers"]["Authorization"]
    body = json.dumps({"command": "voice.say", "payload": {"id": phrase}}).encode()
    req = urllib.request.Request(URL, body, {"Authorization": token, "Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=3).read()


def say(event, cwd=None, force=False):
    """Фраза события, лучше с именем проекта; нет такой записи - общая. True, если аватар согласился."""
    cfg = settings()
    if not force and silent_reason(cfg):
        return False
    name = project(cwd, cfg)
    for phrase in ([f"{event}-{name}"] if name else []) + [event]:
        try:
            command(phrase)
            return True
        except urllib.error.HTTPError as e:
            if e.code != 404:
                return False
        except Exception:
            return False
    return False


def hello():
    json.loads(sys.stdin.buffer.read().decode("utf-8", "replace") or "{}")
    mark, cfg = DIR / "last_hello.txt", settings()
    try:
        last = float(mark.read_text())
    except Exception:
        last = 0
    if time.time() - last > cfg["hello_hours"] * 3600 and say("hello"):
        mark.write_text(str(time.time()))


if __name__ == "__main__":
    arg = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        if arg == "hello":
            hello()
        elif arg in ("test", "why"):
            sys.stdout.reconfigure(encoding="utf-8")
            if arg == "why":
                print(silent_reason(settings()) or "говорить можно")
            else:
                print("сказано" if say(sys.argv[2], (sys.argv[3:] or [None])[0], True) else "аватар не ответил или выключен звук")
    except Exception:
        pass  # хук никогда не мешает работе Claude
