# Next Train Ops

Standalone operator PWA for Next Train. This repository tracks the admin build in [`enock-elk/next-train-astro`](https://github.com/enock-elk/next-train-astro) `main`.

The April 2026 static Command Center is replaced by the current Dev Hub: Google operator sign-in, authenticator check, alerts, feedback, accounts, telemetry, schedule tools, and system controls.

## Use

```bash
npm install
npm run dev
```

Operators sign in with an allowlisted Google account. Password sign-in is not accepted.

## Refresh from the Astro app

```bash
node scripts/sync-from-astro.mjs /path/to/next-train-astro
npm run publish:pages
```

`SYNCED_FROM.json` records the Astro commit this console was built from.

## GitHub Pages

This repository publishes from `main` `/`. `npm run publish:pages` builds with base `/next-train-admin/` and copies that build to the repository root.

The live address is `https://enock-elk.github.io/next-train-admin/`. That host must stay on the Firebase authorized domains list, and Google sign-in must allow the same origin.

## Source of truth

Day-to-day admin changes still land in `next-train-astro`. Sync this repo when the operator console needs to match that build.
