@echo off
setlocal
cd /d "%~dp0"
if not exist cloudflare\migrations\0006_collection16.sql exit /b 1
findstr /C:"460de66c-862a-4e21-b08a-121092d12cdb" cloudflare\wrangler.jsonc >nul || exit /b 1
findstr /C:"mehrab-d1-preview" cloudflare\wrangler.jsonc >nul || exit /b 1
echo Deploying to mehrab-d1-preview only. Existing listings will be hidden by migration 0006.
call npx.cmd --yes wrangler@latest deploy --config cloudflare/wrangler.jsonc --name mehrab-d1-preview || exit /b 1
call npx.cmd --yes wrangler@latest d1 migrations apply mehrab-d1-preview --remote --config cloudflare/wrangler.jsonc || exit /b 1
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $url='https://mehrab-d1-preview.mehrabessentials.workers.dev'; $data=(Invoke-WebRequest -UseBasicParsing ($url+'/catalog.js')).Content; $items=ConvertFrom-Json -InputObject (($data -split '; const adminCollections')[0] -replace '^const catalog = ',''); $new=@($items | Where-Object { $_.slug -like 'mehrab-c16-*' }); if ($new.Count -ne 64 -or $items.Count -ne 64) { throw 'Check preview catalogue count' }; $img=Invoke-WebRequest -UseBasicParsing ($url+'/'+$new[0].images[0]); if ($img.Headers['Content-Type'] -notmatch 'image/webp') { throw 'Preview image check failed' }; Write-Host '64 listings verified'; Start-Process $url" || exit /b 1
endlocal
