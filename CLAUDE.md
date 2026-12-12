# CLAUDE.md — working notes for AI assistants

- Monorepo (npm workspaces): `apps/web`, `packages/network-simulator`, `packages/terraform-generator`; plus the Go LIVE LAB API in `services/api` (not a workspace).
- Before finishing a change run: `npm run typecheck && npm run lint && npm test && npm run build`; for UI flows also `npx playwright test`; for `services/api` run `gofmt -l . && go vet ./... && go test ./...` there.
- After changing presets or generators run `npm run gen:examples` and commit the regenerated files (CI checks they are current).
- Honesty rules (from the project brief): never mark unimplemented features as done; never present static data as live infrastructure state (show N/A); every simulated resource is labelled SIMULATION and real ones LIVE LAB; never fake test results. Update IMPLEMENTATION_STATUS.md with evidence.
- A lesson's `verify.yaml` (API checks) must say `coverage: partial` and list `notCovered` when `verify.sh` checks anything the API cannot (host, pod-internal state); `labverify_test.go` enforces part of this.
- LIVE faults (`labs/NN-slug/faults/*.yaml`) must be complete copies of the lesson's own objects with one mistake, and each must be proven on the cluster (check fails during the fault, passes after rollback) before it is recorded as done.
- Lessons live in `labs/NN-slug/README.md`; the 12 section headings in `REQUIRED_SECTIONS` are mandatory and tested.
- The LIVE LAB API kind allowlist lives in `services/api/internal/guard`; keep it in step with the RBAC and the ValidatingAdmissionPolicy in `infrastructure/cloudlab-system/api-rbac.yaml`.
- Real-resource code must: target only kube contexts starting with `cloudlab`, label objects `cloudlab.io/managed=true` + `cloudlab.io/lab=...`, delete by label only, set resource limits, write the audit log, ask before destructive actions, never expose a shell-execution API, never store secrets in the repo or browser storage.
- Windows scripts must stay ASCII-only (Windows PowerShell 5.1 reads BOM-less files as ANSI) and must not modify existing Kubernetes, Docker, WSL or other VMs.
- Pinned versions: `infrastructure/versions.env` only.
