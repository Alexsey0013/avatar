"""Подключить реакции аватара к Claude Code (Windows).

python install.py            - скопировать скрипты и добавить хуки
python install.py --remove   - убрать хуки (скрипты и словарь остаются)

Чужие хуки и настройки не меняются, прежний settings.json сохраняется рядом как settings.json.bak-avatar.
Свой словарь reactions.json, если он уже есть, не перезаписывается.
"""
import json, os, shutil, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CLAUDE = Path.home() / ".claude"
MARKS = ("avatar-say.py", "avatar-wait.py", "avatar-react.py", "avatar-voice-react.py")


def hook(script, arg="", background=True):
    path = (CLAUDE / "scripts" / script).as_posix()
    h = {"type": "command", "command": f'python -I "{path}" {arg}'.strip(), "timeout": 10}
    return {**h, "async": True} if background else h


def wanted():
    return {
        "SessionStart": [{"hooks": [hook("avatar-voice-react.py", "--start", False)]},
                         {"matcher": "startup", "hooks": [hook("avatar-say.py", "hello")]}],
        "Stop": [{"hooks": [hook("avatar-react.py"), hook("avatar-wait.py", "stop")]}],
        "PermissionRequest": [{"hooks": [hook("avatar-wait.py", "permission")]}],
        "PreToolUse": [{"matcher": "AskUserQuestion|ExitPlanMode", "hooks": [hook("avatar-wait.py", "ask")]}],
    }


def without_ours(hooks):
    out = {}
    for event, groups in hooks.items():
        kept = []
        for g in groups:
            rest = [h for h in g.get("hooks", []) if not any(m in h.get("command", "") for m in MARKS)]
            if rest:
                kept.append({**g, "hooks": rest})
        if kept:
            out[event] = kept
    return out


def main():
    remove = "--remove" in sys.argv
    file = CLAUDE / "settings.json"
    settings = json.loads(file.read_text(encoding="utf-8-sig")) if file.exists() else {}
    hooks = without_ours(settings.get("hooks", {}))
    if not remove:
        (CLAUDE / "scripts").mkdir(parents=True, exist_ok=True)
        (CLAUDE / "avatar").mkdir(exist_ok=True)
        for f in (HERE / "scripts").iterdir():
            if f.is_file():
                shutil.copy2(f, CLAUDE / "scripts" / f.name)
        if not (CLAUDE / "avatar" / "reactions.json").exists():
            shutil.copy2(HERE / "reactions.json", CLAUDE / "avatar" / "reactions.json")
        for event, groups in wanted().items():
            hooks.setdefault(event, []).extend(groups)
    if hooks:
        settings["hooks"] = hooks
    else:
        settings.pop("hooks", None)
    if file.exists():
        shutil.copy2(file, file.with_name("settings.json.bak-avatar"))
    tmp = file.with_name("settings.json.tmp-avatar")
    tmp.write_text(json.dumps(settings, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, file)
    print("Хуки убраны." if remove else "Готово. Откройте новую сессию Claude Code.")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
