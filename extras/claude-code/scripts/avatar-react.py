"""Хук Stop: после ответа Claude аватар делает жест и меняет лицо по словам из ответа.

Словарь: ~/.claude/avatar/reactions.json. Токен шины берётся из ~/.claude.json (mcpServers.avatar),
на экран не выводится. Аватар выключен или шина недоступна — молча ничего не делает.
Проверка без Claude:  echo {"last_assistant_message":"Готово!"} | python avatar-react.py --dry
"""
import importlib.util, json, os, re, random, sys, time, urllib.request
from pathlib import Path

HOME = Path.home()
DICT = HOME / ".claude" / "avatar" / "reactions.json"
STATE = HOME / ".claude" / "avatar" / "last_reaction.txt"
URL = "http://127.0.0.1:47903/mcp"


def last_text(data):
    t = data.get("last_assistant_message")
    if isinstance(t, str) and t.strip():
        return t
    path = data.get("transcript_path")
    if not path or not os.path.exists(path):
        return ""
    with open(path, "rb") as f:  # хвост файла: последний ответ всегда в конце
        f.seek(0, 2)
        f.seek(max(0, f.tell() - 400_000))
        lines = f.read().decode("utf-8", "replace").splitlines()
    for line in reversed(lines):
        try:
            rec = json.loads(line)
        except Exception:
            continue
        msg = rec.get("message")
        if rec.get("type") == "assistant" and isinstance(msg, dict):
            parts = [c.get("text", "") for c in msg.get("content", []) if isinstance(c, dict) and c.get("type") == "text"]
            if any(p.strip() for p in parts):
                return "\n".join(parts)
    return ""


def mask(low, cfg):
    """Закрыть пробелами фразы-исключения («без ошибок»), чтобы слова в них не срабатывали. Длина текста та же."""
    for w in cfg.get("ignore", []):
        w = w.lower().replace("ё", "е")
        low = re.sub(r"(?<!\w)" + re.escape(w), lambda m: " " * len(m.group()), low)
    return low


def pick(text, cfg):
    low = mask(text.lower().replace("ё", "е"), cfg)
    best = None  # самое раннее слово в тексте: «не получилось» раньше, чем «получилось»
    for rule in cfg.get("rules", []):
        for w in rule.get("words", []):
            m = re.search(r"(?<!\w)" + re.escape(w.lower().replace("ё", "е")), low)
            if m and (best is None or m.start() < best[2]):
                best = (rule, w, m.start())
    if best:
        return best[0], best[1]
    if random.random() < float(cfg.get("chance_without_match", 0)):
        return random.choice(cfg["rules"]), "*случайно*"
    return None, None


def ends_with_question(text):
    """Последняя строка ответа — вопрос: Claude ждёт человека."""
    lines = [l.strip().strip("*_`»\"') ") for l in text.strip().splitlines() if l.strip()]
    return bool(lines) and lines[-1].endswith("?")


def token():
    d = json.load(open(HOME / ".claude.json", encoding="utf-8"))
    return d["mcpServers"]["avatar"]["headers"]["Authorization"]


def call(name, args):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                       "params": {"name": name, "arguments": args}}).encode()
    req = urllib.request.Request(URL, body, {"Authorization": token(), "Content-Type": "application/json",
                                             "Accept": "application/json, text/event-stream"})
    urllib.request.urlopen(req, timeout=3).read()


def react(rule):
    """Эмоция на лице и жест вместе; в правиле может быть что-то одно."""
    face = rule.get("expression")
    if face:
        call("set_expression", {"expression": face, "seconds": rule.get("seconds", 6), "intensity": rule.get("intensity", 1)})
    if rule.get("gesture"):
        call("play_animation", {"animation": rule["gesture"]})


def speak(data, rule):
    """Долгая работа закончена: сказать об этом. Ждём фоновую команду - ещё не конец, молчим."""
    if data.get("background_tasks"):
        return
    spec = importlib.util.spec_from_file_location("avatar_say", Path(__file__).with_name("avatar-say.py"))
    voice = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(voice)
    if voice.work_seconds(data.get("transcript_path")) >= voice.settings()["min_work_seconds"]:
        voice.say("error" if rule and rule.get("expression") == "sad" else "ready", data.get("cwd"))


def describe(rule):
    return f"жест {rule.get('gesture') or 'нет'}, лицо {rule.get('expression') or 'нет'}"


def main():
    dry = "--dry" in sys.argv
    try:
        data = json.loads(sys.stdin.buffer.read().decode("utf-8", "replace") or "{}")
    except Exception:
        data = {}
    if data.get("stop_hook_active"):
        return
    cfg = json.load(open(DICT, encoding="utf-8"))
    text = last_text(data)
    if cfg.get("waiting", {}).get("enabled") and ends_with_question(text):
        if dry:
            print("вопрос в конце — машет avatar-wait.py")
        return
    rule, word = pick(text, cfg)
    if not dry:
        try:
            speak(data, rule)
        except Exception:
            pass
    if not rule:
        if dry:
            print("нет совпадения — реакции нет")
        return
    now = time.time()
    try:
        last = float(STATE.read_text())
    except Exception:
        last = 0
    if not dry and now - last < float(cfg.get("cooldown_seconds", 0)):
        return
    if dry:
        print(f"{describe(rule)} (слово «{word}»)")
        return
    try:
        react(rule)
        STATE.write_text(str(now))
    except Exception:
        pass  # аватар выключен — не мешаем работе


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
