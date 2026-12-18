# Mehrab SmartFit — Phase 1 private prototype

## Run locally
From the repository root, use the existing local Cloudflare development workflow. For example:
```powershell
npx wrangler dev --config cloudflare/wrangler.jsonc --local --port 8787
```
Use your initialized local D1 database; do not run remote migrations or deploy. If your local DB is not populated, initialize a local test database only.

Open a stitched product page on localhost; the test button appears automatically, even if stock is unavailable, without changing purchase eligibility. The button remains hidden for unstitched items. On non-local test URLs add `?smartfit=1` (or `&smartfit=1` if it already has a query); re-add it if navigation loses the flag. Camera access on a physical phone requires HTTPS (localhost on a desktop works). Do not deploy this branch to the public production worker; use a separate test environment/tunnel with local data only.

## Scan test
Enter your measured height, accept camera consent, choose front or rear camera and voice language. Stand on a stable spot in fitted clothes without shoes. Capture progresses after the detected pose is sufficiently stable for about two seconds. Turn to your own right and then left. Voice depends on device speech support, especially Urdu. The camera stops after completion, cancellation, or when the active scan page is hidden. Front/side landmarks remain in memory until closing or restarting; no photos, body data or diagnostics are uploaded by this feature. A diagnostics copy action includes only normalized pose metrics and entered height. The browser downloads the pinned MediaPipe SDK and pose model from external CDN/storage endpoints; network access is required.

## Limitations
Phase 1 is pose/framing validation, not a measurement engine or custom order feature. The angle/stability thresholds are heuristic and require testing across camera aspect ratios, clothing, heights and phones. No tailoring measurements are generated, no bag or checkout changes are made, and no production database migration is included. Actual body measurements, fit allowances and tailor validation are a later phase.

## Automated tests
```powershell
node --test tests/smartfit-core.test.mjs
```
These synthetic landmark tests do not verify camera hardware or actual fit accuracy.
