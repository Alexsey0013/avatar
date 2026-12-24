# Подключает 3D-аватар к Claude Code (MCP "avatar" для всех сессий).
# Перед запуском: в аватаре Settings -> Agents -> Enable local bus -> Copy token.
# Токен берётся из буфера обмена и пишется только в ~/.claude.json, на экран не выводится.
$token = (Get-Clipboard -Raw)
if ($token) { $token = $token.Trim() }
if ($token -notmatch '^[A-Za-z0-9._~+/=-]{16,}$') {
    Write-Host 'В буфере нет токена. Нажмите Copy token в аватаре и запустите ещё раз.'
    exit 1
}
$cfg = Join-Path $HOME '.claude.json'
Copy-Item $cfg "$cfg.bak-avatar" -Force
$py = Join-Path $env:TEMP 'avatar-mcp-add.py'
$code = @"
import json, os
p = os.path.expanduser('~/.claude.json')
d = json.load(open(p, encoding='utf-8'))
d.setdefault('mcpServers', {})['avatar'] = {
    'type': 'http',
    'url': 'http://127.0.0.1:47903/mcp',
    'headers': {'Authorization': 'Bearer ' + os.environ['AVATAR_TOKEN']},
}
json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
"@
[IO.File]::WriteAllText($py, $code)
$env:AVATAR_TOKEN = $token
python -I $py
$ok = ($LASTEXITCODE -eq 0)
Remove-Item Env:AVATAR_TOKEN
Remove-Item $py -ErrorAction SilentlyContinue
if (-not $ok) {
    Write-Host 'Не получилось записать настройки. Старые настройки не тронуты (копия: .claude.json.bak-avatar).'
    exit 1
}
Set-Clipboard -Value ' '
Write-Host 'Готово: аватар подключён. Откройте новую сессию Claude Code. Копия старых настроек: .claude.json.bak-avatar'