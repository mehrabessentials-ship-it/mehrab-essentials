@echo off
setlocal
cd /d "%~dp0" || exit /b 1
node tests/recovery.mjs || exit /b 1
node tests/traffic.mjs || exit /b 1
node tests/order-edit.mjs || exit /b 1
set "CFG=cloudflare/wrangler.production.jsonc"
call npx.cmd --yes wrangler@4.174.0 d1 execute mehrab-production --remote --config "%CFG%" --file=cloudflare/recovery.sql || exit /b 1
call npx.cmd --yes wrangler@4.174.0 d1 execute mehrab-production --remote --config "%CFG%" --file=cloudflare/signup.sql || exit /b 1
call npx.cmd --yes wrangler@4.174.0 d1 execute mehrab-production --remote --config "%CFG%" --file=cloudflare/locations.sql || exit /b 1
call npx.cmd --yes wrangler@4.174.0 d1 execute mehrab-production --remote --config "%CFG%" --file=cloudflare/order-mail.sql || exit /b 1
call npx.cmd --yes wrangler@4.174.0 deploy --config "%CFG%" || exit /b 1
