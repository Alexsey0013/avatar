"""Жесты и эмоции аватара в голосовом звонке.

Фразы звонка Claude пишет в файл переписки сессии строкой «Claude (voice): …» через 1–2 с.
Скрипт следит за свежими файлами переписки, ищет в фразе слова из ~/.claude/avatar/reactions.json
и запускает жест в момент, когда слово примерно прозвучит:
  начало фразы = max(когда строка появилась, конец прошлой фразы)
  момент слова = начало + (букв до слова) / voice_chars_per_second + voice_delay_seconds
Скорость и задержку можно подстроить в reactions.json.

Запуск:   python avatar-voice-react.py --start   (запускает себя в фоне, второй копии не будет)
Проверка: python avatar-voice-react.py --dry "Claude (voice): Готово, всё работает отлично."
Нагрузка: раз в полсекунды проверяет размер нескольких файлов. Сам выключается после 3 ч тишины.
"""
import json, os, re, socket, subprocess, sys, threading, time, urllib.request
from pathlib import Path

HOME = Path.home()
PROJECTS = HOME / ".claude" / "projects"
DICT = HOME / ".claude" / "avatar" / "reactions.json"
STATE = HOME / ".claude" / "avatar" / "last_reaction.txt"
URL = "http://127.0.0.1:47903/mcp"
LOCK_PORT = 47911          # занятый порт = копия уже работает
PREFIX = "Claude (voice):"
IDLE_EXIT = 3 * 3600


def load_cfg():
    return json.load(open(DICT, encoding="utf-8"))


def norm(s):
    return s.lower().replace("ё", "е")


def mask(low, cfg):
    """Закрыть пробелами фразы-исключения («без ошибок»), чтобы слова в них не срабатывали. Длина текста та же."""
    for w in cfg.get("ignore", []):
        w = w.lower().replace("ё", "е")
        low = re.sub(r"(?<!\w)" + re.escape(w), lambda m: " " * len(m.group()), low)
    return low


def find_word(text, cfg):
    """Самое раннее в фразе слово из словаря: (правило, слово, позиция)."""
    low = mask(norm(text), cfg)
    best = None
    for rule in cfg.get("rules", []):
        for w in rule.get("words", []):
            m = re.search(r"(?<!\w)" + re.escape(norm(w)), low)
            if m and (best is None or m.start() < best[2]):
                best = (rule, w, m.start())
    return best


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


def describe(rule):
    return f"жест {rule.get('gesture') or 'нет'}, лицо {rule.get('expression') or 'нет'}"


def play(rule, cfg):
    now = time.time()
    try:
        last = float(STATE.read_text())
    except Exception:
        last = 0
    if now - last < float(cfg.get("cooldown_seconds", 0)):
        return
    try:
        react(rule)
        STATE.write_text(str(now))
    except Exception:
        pass  # аватар выключен


class Speech:
    """Очередь речи: фразы Claude звучат одна за другой."""
    def __init__(self):
        self.end = 0.0

    def plan(self, text, seen_at, cfg):
        cps = float(cfg.get("voice_chars_per_second", 14))
        delay = float(cfg.get("voice_delay_seconds", 0.3))
        start = max(seen_at, self.end) + delay
        self.end = start + len(text) / cps
        hit = find_word(text, cfg)
        if not hit:
            return None
        rule, word, pos = hit
        return rule, word, start + pos / cps


def voice_text(line):
    try:
        rec = json.loads(line)
    except Exception:
        return None
    if rec.get("type") != "queue-operation" or rec.get("operation") != "enqueue":
        return None
    c = rec.get("content")
    if isinstance(c, str) and c.startswith(PREFIX):
        return c[len(PREFIX):].strip()
    return None


def watch():
    speech = Speech()
    offsets = {}   # файл -> позиция, с которой читать
    bufs = {}
    last_activity = time.time()
    while True:
        now = time.time()
        files = [p for p in PROJECTS.glob("*/*.jsonl") if now - p.stat().st_mtime < 600]
        for p in files:
            size = p.stat().st_size
            if p not in offsets:
                offsets[p] = size      # старое не читаем, только новое
                bufs[p] = b""
                continue
            if size <= offsets[p]:
                continue
            with open(p, "rb") as f:
                f.seek(offsets[p])
                data = f.read(size - offsets[p])
            offsets[p] = size
            last_activity = now
            chunk = bufs[p] + data
            lines = chunk.split(b"\n")
            bufs[p] = lines.pop()       # недописанная строка
            for raw in lines:
                text = voice_text(raw.decode("utf-8", "replace"))
                if not text:
                    continue
                cfg = load_cfg()
                plan = speech.plan(text, now, cfg)
                if plan:
                    rule, _, at = plan
                    threading.Timer(max(0.0, at - time.time()), play, (rule, cfg)).start()
        if now - last_activity > IDLE_EXIT:
            return
        time.sleep(0.5)


def start_background():
    py = Path(sys.executable)
    pyw = py.with_name("pythonw.exe")
    exe = str(pyw if pyw.exists() else py)
    flags = 0x00000008 | 0x00000200 | 0x08000000  # DETACHED | NEW_GROUP | NO_WINDOW
    subprocess.Popen([exe, "-I", __file__, "--run"], creationflags=flags, close_fds=True,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main():
    args = sys.argv[1:]
    if args[:1] == ["--dry"]:
        cfg = load_cfg()
        sp = Speech()
        t0 = time.time()
        for line in args[1:]:
            text = line[len(PREFIX):].strip() if line.startswith(PREFIX) else line
            plan = sp.plan(text, t0, cfg)
            print(f"«{text}» -> " + (f"{describe(plan[0])} (слово «{plan[1]}») через {plan[2] - t0:.1f} с" if plan else "нет реакции"))
        return
    if args[:1] == ["--start"]:
        s = socket.socket()
        try:
            s.bind(("127.0.0.1", LOCK_PORT))
        except OSError:
            return              # уже работает
        s.close()
        start_background()
        return
    if args[:1] == ["--run"]:
        lock = socket.socket()
        try:
            lock.bind(("127.0.0.1", LOCK_PORT))
        except OSError:
            return
        watch()


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    main()
