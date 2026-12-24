"""Аватар машет, пока Claude ждёт человека: ответа на вопрос или разрешения. Перестаёт сразу, как ответили.

Хуки (settings.json):  avatar-wait.py ask         - PreToolUse AskUserQuestion / ExitPlanMode
                       avatar-wait.py permission  - PermissionRequest
                       avatar-wait.py stop        - Stop: ответ Claude кончается вопросом
Хук только кладёт файл в ~/.claude/avatar/waiting и запускает один общий фоновый процесс (--run).
Процесс повторяет взмах и следит, не ответили ли: новая запись в переписке сессии, запуск разрешённой
команды или закрытие самой сессии. Ждать некого - процесс выходит. Ничего не решает за человека и ничего
не печатает: на запрос разрешения не влияет. Настройки: reactions.json, раздел waiting.
Проверка: avatar-wait.py --status
"""
import ctypes, importlib.util, json, os, socket, subprocess, sys, time
from ctypes import wintypes
from pathlib import Path

DIR = Path.home() / ".claude" / "avatar"
WAIT = DIR / "waiting"
LOCK_PORT = 47912
SHELLS = {"bash.exe", "sh.exe", "pwsh.exe", "powershell.exe"}
DEFAULTS = {"enabled": True, "gesture": "Greeting", "expression": "happy", "every_seconds": 7,
            "delay_seconds": 2, "max_minutes": 180}


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), Path(__file__).with_name(name + ".py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def settings():
    try:
        return {**DEFAULTS, **json.load(open(DIR / "reactions.json", encoding="utf-8")).get("waiting", {})}
    except Exception:
        return dict(DEFAULTS)


# --- процессы Windows ---
class Entry(ctypes.Structure):
    _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("pid", wintypes.DWORD),
                ("heap", ctypes.c_size_t), ("module", wintypes.DWORD), ("threads", wintypes.DWORD),
                ("parent", wintypes.DWORD), ("pri", ctypes.c_long), ("flags", wintypes.DWORD),
                ("exe", ctypes.c_wchar * 260)]


def processes():
    """pid -> (имя, pid родителя)"""
    k = ctypes.WinDLL("kernel32")
    k.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    for f in (k.Process32FirstW, k.Process32NextW):
        f.argtypes = [wintypes.HANDLE, ctypes.POINTER(Entry)]
    k.CloseHandle.argtypes = [wintypes.HANDLE]
    snap, out, e = k.CreateToolhelp32Snapshot(2, 0), {}, Entry()
    e.dwSize = ctypes.sizeof(Entry)
    ok = k.Process32FirstW(snap, ctypes.byref(e))
    while ok:
        out[e.pid] = (e.exe.lower(), e.parent)
        ok = k.Process32NextW(snap, ctypes.byref(e))
    k.CloseHandle(snap)
    return out


def claude_pid(procs):
    pid, seen = os.getpid(), set()
    while pid in procs and pid not in seen:
        seen.add(pid)
        if procs[pid][0] == "claude.exe":
            return pid
        pid = procs[pid][1]
    return None


def shells_of(pid, procs):
    return {p for p, (name, parent) in procs.items() if parent == pid and name in SHELLS}


# --- переписка ---
def records(path, start, end=None):
    with open(path, "rb") as f:
        f.seek(start)
        for raw in f.read(None if end is None else end - start).split(b"\n"):
            if b'"type"' not in raw:
                continue
            try:
                yield json.loads(raw)
            except Exception:
                continue


def content(rec):
    c = (rec.get("message") or {}).get("content")
    return [x for x in c if isinstance(x, dict)] if isinstance(c, list) else []


def pending_id(path, size, name, args):
    """id вызова инструмента, на который просят разрешение: другие, параллельные, ответом не считаются."""
    found, done = None, set()
    for rec in records(path, max(0, size - 3_000_000), size):
        for x in content(rec):
            if x.get("type") == "tool_result":
                done.add(x.get("tool_use_id"))
            elif x.get("type") == "tool_use" and x.get("name") == name and x.get("input") == args:
                found = x.get("id")
    return found if found not in done else None


def answered(w):
    path = w.get("transcript")
    if not path or not os.path.exists(path):
        return False
    size = os.path.getsize(path)
    if size <= w["offset"]:
        return False
    with open(path, "rb") as f:   # только дописанные до конца строки
        f.seek(w["offset"])
        data = f.read(size - w["offset"])
    end = w["offset"] + data.rfind(b"\n") + 1
    hit = False
    for rec in records(path, w["offset"], end):
        if rec.get("type") != "user" or rec.get("isMeta") or rec.get("isSidechain"):
            continue
        results = [x.get("tool_use_id") for x in content(rec) if x.get("type") == "tool_result"]
        if not results or not w.get("tool_id") or w["tool_id"] in results:
            hit = True
    w["offset"] = end
    return hit


# --- хук ---
def begin(kind):
    try:
        data = json.loads(sys.stdin.buffer.read().decode("utf-8", "replace") or "{}")
    except Exception:
        return
    sid = "".join(c for c in str(data.get("session_id", "")) if c.isalnum() or c == "-")
    if not sid:
        return
    file = WAIT / f"{sid}.json"
    if kind == "stop":
        react = load("avatar-react")
        if data.get("stop_hook_active") or not react.ends_with_question(react.last_text(data)):
            file.unlink(missing_ok=True)
            return
    if not settings()["enabled"]:
        return
    path = data.get("transcript_path") or ""
    size = os.path.getsize(path) if os.path.exists(path) else 0
    tool = data.get("tool_use_id")
    if kind == "permission" and not tool and size and not data.get("agent_id"):
        tool = pending_id(path, size, data.get("tool_name"), data.get("tool_input"))
    # Короткий ответ с вопросом человек читает сам; вслух зовём, если он успел отвлечься.
    speak = kind != "stop"
    if not speak:
        voice = load("avatar-say")
        speak = voice.work_seconds(path) >= voice.settings()["min_work_seconds"]
    procs = processes()
    pid = claude_pid(procs)
    w = {"kind": kind, "since": time.time(), "transcript": path, "offset": size, "tool_id": tool,
         "pid": pid, "shells": sorted(shells_of(pid, procs)), "tool": data.get("tool_name"),
         "speak": speak, "cwd": data.get("cwd")}
    WAIT.mkdir(parents=True, exist_ok=True)
    tmp = file.with_suffix(".tmp")
    tmp.write_text(json.dumps(w), encoding="utf-8")
    os.replace(tmp, file)
    pyw = Path(sys.executable).with_name("pythonw.exe")
    flags = 0x00000008 | 0x00000200 | 0x08000000  # DETACHED | NEW_GROUP | NO_WINDOW
    args = [str(pyw if pyw.exists() else sys.executable), "-I", __file__, "--run"]
    kw = dict(close_fds=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        subprocess.Popen(args, creationflags=flags | 0x01000000, **kw)  # вне группы Claude, если разрешено
    except OSError:
        subprocess.Popen(args, creationflags=flags, **kw)


# --- фоновый процесс ---
def run():
    lock = socket.socket()
    for _ in range(6):      # прежний мог как раз выходить
        try:
            lock.bind(("127.0.0.1", LOCK_PORT))
            break
        except OSError:
            time.sleep(0.5)
    else:
        return
    avatar, voice = load("avatar-react"), load("avatar-say")
    live, next_wave, waving = {}, 0, False
    while True:
        cfg, now, procs = settings(), time.time(), processes()
        for file in list(WAIT.glob("*.json")):
            try:
                fresh = json.loads(file.read_text(encoding="utf-8"))
            except Exception:
                continue
            w = live.get(file)
            if not w or w["since"] != fresh["since"]:
                w = live[file] = fresh
            over = now - w["since"] > cfg["max_minutes"] * 60 or not cfg["enabled"]
            closed = w["pid"] and w["pid"] not in procs
            # Разрешённая команда уже запущена: её итог придёт в переписку только в конце.
            started = (w["kind"] == "permission" and w["tool"] in ("Bash", "PowerShell") and w["pid"]
                       and shells_of(w["pid"], procs) - set(w["shells"]))
            if over or closed or started or answered(w):
                try:
                    if json.loads(file.read_text(encoding="utf-8"))["since"] == w["since"]:
                        file.unlink(missing_ok=True)
                except Exception:
                    pass
                live.pop(file, None)
        live = {f: w for f, w in live.items() if f.exists()}
        due = [w for w in live.values() if now - w["since"] >= cfg["delay_seconds"]]
        try:
            if due and now >= next_wave:
                next_wave = now + cfg["every_seconds"]
                avatar.react({"gesture": cfg["gesture"], "expression": cfg["expression"],
                              "seconds": cfg["every_seconds"], "intensity": 0.8})
                waving = True
            elif waving and not due:
                waving, next_wave = False, 0
                avatar.call("stop_animation", {})
        except Exception:
            pass  # аватар выключен: попробуем при следующем взмахе
        for w in live.values():     # вслух один раз за ожидание
            if w.get("speak") and now - w["since"] >= voice.settings()["waiting_delay_seconds"]:
                w["speak"] = False
                voice.say("permission" if w["kind"] == "permission" else "waiting", w.get("cwd"))
        if not live and not list(WAIT.glob("*.json")):
            return
        time.sleep(0.5)


def main():
    arg = sys.argv[1] if len(sys.argv) > 1 else ""
    if arg == "--run":
        run()
    elif arg == "--status":
        for f in WAIT.glob("*.json"):
            w = json.loads(f.read_text(encoding="utf-8"))
            print(f.stem[:8], w["kind"], w.get("tool"), f"{time.time() - w['since']:.0f} s")
    elif arg in ("ask", "permission", "stop"):
        begin(arg)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        pass  # хук никогда не мешает работе Claude
