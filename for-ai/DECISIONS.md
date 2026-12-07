# Decision log

Record only durable choices whose rationale future agents would otherwise have
to rediscover. Source and tests remain the authority for implementation facts.

## D-0001 — Minimal control plane before product scaffolding

- Date: 2026-12-07
- Status: Accepted
- Context: The project needs a predictable AI entrypoint without choosing an
  application stack or inventing product structure prematurely.
- Decision: Use a short root `AGENTS.md` that routes to a lowercase `for-ai/`
  control plane. Keep product output outside that folder and add project files,
  skills, and protocols only for current requirements.
- Consequences: New agents get a reliable map and readiness gates. The first
  product task must still choose the smallest suitable output structure.
- Supersedes: None

## D-0002 — A static, password-unlocked library

- Date: 2026-12-07
- Status: Accepted
- Decision: Use a public GitHub Pages app shell, local password-derived
  authenticated encryption, and origin-scoped storage. Use p-cast for the
  web player reference, Audiobookshelf for chapter organization, and the
  project-local Uncodixfy Pretext skill for the stretch panel geometry.
- Consequences: The public site can deliver encrypted collections without
  a backend. Hosted readers share a vault passphrase, and external RSS hosts
  control whether their feeds and audio are readable across origins.

## Record format

For later decisions, add one compact entry with:

- identifier and title;
- date and status (`Proposed`, `Accepted`, `Superseded`, or `Rejected`);
- context;
- decision;
- consequences;
- supersession link when applicable.

Do not rewrite accepted history to hide a changed direction. Add a superseding
decision and link both entries.
