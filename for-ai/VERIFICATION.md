# Verification and readiness gates

Evidence must match the claim. Missing dependencies, credentials, hardware, or
runtime access produce `BLOCKED` or `NOT RUN`, never `VERIFIED`.

## Result vocabulary

- `VERIFIED`: the named check directly observed the claimed surface and passed.
- `PARTIAL`: some required evidence passed and the missing scope is named.
- `BLOCKED`: a concrete external or authority blocker prevented the check.
- `NOT RUN`: the check was intentionally not applicable or not attempted, with
  the reason stated.

## Gate 0: bootstrap readiness

From the repository root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File for-ai/scripts/check-context.ps1 -ProjectRoot . -RequireRemote
git status --short
git rev-parse HEAD
git ls-remote origin refs/heads/main
```

Pass when the context checker succeeds, the intended tree is clean, and local
`HEAD` equals `origin/main`.

## Gate 1: task contract

Before implementation, name:

- the observable user outcome;
- affected product surface and owner;
- acceptance criteria;
- focused check that can fail for the requested behavior;
- broader checks required by affected boundaries;
- explicitly deferred work.

## Gate 2: focused change

Run `npm ci`, `npm test`, and `npm run build` on Node.js 24.
The crypto tests cover key separation by context, random nonces, wrong
passphrases, and modified ciphertext. A Pages build may only contain the app
shell and the optional encrypted vault, with no plaintext audio fixtures.

Run the narrowest real check for the change. Add the exact commands here when
the project selects its stack. A syntax check proves syntax; a unit test proves
its tested logic; neither proves UI, deployment, hardware, performance, safety,
or scientific validity unless it directly observes that surface.

## Gate 3: integrated readiness

On 2026-12-07 Edge Chromium mobile emulation passed hosted and device flows
with synthetic audio, including encrypted offline playback after a reload and
byte-exact file export. Reflow was checked at 320, 390, 568, 720, and 840 CSS px
and at 320 CSS px with 200% root text size. Preserve the accordion stretch
spacing, keyboard focus, and full text when changing this UI. Physical Android
and iOS behavior still needs verification.
Native keyboard accordion activation, focus restoration after saving, and
equal horizontal transport gaps at mobile and desktop sizes also passed.
Retain a classic service-worker bundle so cached installs can upgrade to
streaming. Verify an old controlled client can activate the current worker and
play protected media after a reload.

Run proportionate build, test, lint, type, runtime, visual, device, security,
and compatibility checks for every affected boundary. Do not run an expensive
or irrelevant full matrix for a documentation-only edit.

## Gate 4: publication

The Pages workflow runs on `main`. Check its conclusion and the live HTTPS
response from the production URL on every deployment.

1. Review status and diff; preserve unrelated changes.
2. Confirm only intended paths are staged.
3. Confirm all required gates passed or are honestly reported.
4. Create one coherent commit under normal repository policy.
5. Push without force and without bypassing protection or secret scanning.
6. Verify the remote commit and required CI/deployment for that exact SHA.

## Handoff evidence

Report exact commands or observed surfaces, results, untested scope, commit SHA,
remote synchronization, CI/deployment state, and whether `for-ai/` changed.
