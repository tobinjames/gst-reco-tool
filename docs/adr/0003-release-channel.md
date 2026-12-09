# 3. Releases are tags; main does not deploy

**Status:** accepted (WP0, Nov 2026)

**Decision.** A push to `main` runs checks only. A version tag `v*` publishes the GitHub release (`GST_Reco_Loader_<tag>.html`) and deploys GitHub Pages.
Each release bumps `LOADER_VERSION` and adds `test/workpapers/v<version>/` with the workpapers that version wrote (compat test).

**Why.** The live URL is what clients' work depends on; a merge should not change it unannounced. The page header and every workbook show the version
(`lib/version.ts`), which is how to tell what is live.

**Consequence.** If a Cloudflare Pages project builds `main`, it is a preview of main, not the release.
