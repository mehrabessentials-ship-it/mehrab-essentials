# Mehrab AI Social Media Manager
## Phase 1 — safe-by-default photo publishing
Adds an owner-only section at /admin#social; inherits existing owner cookie and CSRF. Existing catalog data and positive stock are required. Product showcases use real existing catalog images and a rotating selection (least recently featured); the caption uses the name, brand and fixed relevant hashtags, without unverified prices or discounts.
- Paused: no scheduled operations. Owner can generate a free draft.
- Approval: daily scheduled draft; optionally ask OpenAI for a caption; edit caption/date in admin, then approve.
- Automatic: approved queue; optional AI selects a vetted caption angle rather than generating unrestricted marketing claims. Free factual fallback if AI is disabled, over budget, fails or returns invalid output. Only automatic catalog photo posts are in this release; carousel, video/reel creation, Stories, trend research and engagement-based optimization are future work.
- Production cron already runs every five minutes. Schedule is Pakistan time, Monday onward (set 1–7 posting days and hour); daily slot is issued at most once. Old jobs (>24h late) go to review. No bulk backlog blasts. Job state is tracked individually per platform. Ambiguous provider results are never automatically retried; check Meta directly before creating another post.
- JPEG images are served from public, immutable per-post URLs with no admin content or customer data. WebP/PNG source images use optional Cloudflare Images binding, converted once, stored in D1 under 1 MB. The owner preview uses original product photos. Images conversion is not configured by default. The current collection uses WebP so enable and test conversion before live posting.
- Daily account and recent-post analytics snapshots (Instagram followers/media count/reach/interactions and Facebook followers/likes/reactions/comments), with unavailable values shown honestly. Some metrics depend on account/permissions/API version.
- No customer data is sent to OpenAI or Meta. No ad campaigns, DM automation, follow/unfollow or paid social boost.
## Local-only verification
Use Node >=22.13 (Node 24 recommended).
```powershell
node --test tests/social-manager.test.mjs
npx.cmd wrangler d1 migrations apply mehrab-d1-preview --config cloudflare/wrangler.jsonc --local
npx.cmd wrangler dev --config cloudflare/wrangler.jsonc --local
```
Open /admin#social after owner sign-in. Leave mode paused. Create free draft; check correct current stock, picture, caption, time and cancellation. Do not use remote migrations or deploy until approved. Tests use in-memory SQLite and mocked fetch; no provider is contacted. Existing production migration files should be reconciled with D1 migration history before any remote migration.
## Configuration (all integrations disabled by default)
Only after owner authorizes each step. Keep credentials in Wrangler secrets or local ignored .dev.vars (not in Git, chat or browser).
- SOCIAL_SCHEDULER_ENABLED=1 — enables social cron; no provider calls unless the respective switch is set
- SOCIAL_PUBLISH_ENABLED=1 — explicit live publication gate; leave unset during dry runs
- META_GRAPH_VERSION=v27.0 (verify supported version for the app at setup)
- META_PAGE_ID, META_IG_ID, META_PAGE_TOKEN — official Meta app with Facebook Login, connected Facebook Page and Instagram professional account. Verify Page access token, Page tasks, permitted scopes (pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, instagram_manage_insights as applicable); App Review/Advanced Access may be needed. Never use password automation.
- SOCIAL_IMAGE_ENABLED=1 and Wrangler config `"images":{"binding":"IMAGES"}` — opt-in image conversion. Check Cloudflare pricing/limits first, then simulate WebP conversion in local dev and verify JPEG dimensions, crop, fidelity, and public access using staging URL; current code uses production SITE for live Meta image URL. Leave off until paid service terms are approved.
- SOCIAL_ANALYTICS_ENABLED=1 — enables daily read-only insights. Validate actual metrics against account API version.
- SOCIAL_AI_ENABLED=1, OPENAI_API_KEY, SOCIAL_OPENAI_MODEL — optional and separately gated. Use an inexpensive eligible text model. Set SOCIAL_AI_RESERVE_MICROUSD to a deliberately conservative worst-case per-call amount based on the chosen model's current input/output pricing and 160 output-token cap (1 USD = 1,000,000 microUSD). Include overhead and input cap (product name <=120 chars plus fixed instructions). Budget reservation is atomic and retained for failed/uncertain calls. This is an **estimated reservation limit**, not provider invoice data; set project budget alerts, usage restrictions and API key limits separately. External image/Cloudflare costs are outside the OpenAI reservation and require separate approval. No automatic AI calls by default.
- For an initial pilot use zero AI budget, publishing off, scheduler on, approval mode; verify generated drafts. After permission verification, authorize a single live test on the intended accounts, confirm Meta posts and metrics match, then enable automatic mode if desired. Keep a pause control available. Stopping requests already in flight cannot undo a Meta publication.
- Existing Worker deployment config intentionally unmodified: no secrets, cron change, image binding or production deployment included.
## API references
- https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/content-publishing/
- https://developers.facebook.com/docs/graph-api/reference/page/photos/
- https://developers.facebook.com/docs/insights/overview/
- https://developers.cloudflare.com/images/optimization/binding/
- https://developers.cloudflare.com/workers/configuration/cron-triggers/
- https://developers.openai.com/api/reference/resources/responses/methods/create
