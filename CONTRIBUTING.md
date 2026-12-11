# Contributing

1. `npm ci`
2. Make your change; add or update tests (simulator: `packages/*/test`, content: `apps/web/src/content/content.test.ts`, UI: `tests/e2e`).
3. `npm run typecheck && npm run lint && npm test && npm run build && npx playwright test`
4. If presets/generators changed: `npm run gen:examples`.
5. Keep IMPLEMENTATION_STATUS.md honest — only mark something implemented with evidence.

New lessons: copy an existing `labs/NN-slug/README.md`, keep all 12 required sections, at least 3 quiz questions and 2 references. LIVE manifests must carry the CloudLab labels and resource limits.

New third-party components: record the license in `docs/third-party-licenses.md`, install them on demand (never by default) and pin the version in `infrastructure/versions.env`.
