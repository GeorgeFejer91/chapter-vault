# Project contract

Deliver a phone-first, installable audiobook and RSS player. The owner can pack
an encrypted library offline and publish the resulting catalog and audio
through GitHub Pages. Listeners can unlock, listen, export ordinary audio, or
keep encrypted offline copies. They can also add RSS/Atom feeds and import their
own audio. Chapters preserve playback position on the same device.

## Architecture

- `site/` owns the static PWA. Browser Web Crypto unlocks a hosted or device
  vault. IndexedDB holds encrypted state, audio, and the last opened hosted
  catalog. The service worker caches the app shell and serves authenticated
  media byte ranges to the unlocked browser player.
- `scripts/pack.mjs` produces opaque audio objects and an encrypted envelope.
  It runs outside the deployment pipeline with source paths and a passphrase
  supplied locally. `scripts/build.mjs` only publishes the app and validated
  encrypted-vault paths.
- `site/style.css` owns the phone layout, including the stretch accordion and
  flexible action groups. `site/measure.js` uses pinned Pretext for buttons.
  Accordion panels stay in page flow so long chapter lists remain reachable.
- `.github/workflows/pages.yml` builds and publishes the generated site from
  `main`. See [README](../README.md) for the operator workflow.

## Acceptance

- [x] Public repository authorized and GitHub Pages configured with HTTPS.
- [x] Wrong passphrase and tampered ciphertext rejected by crypto checks.
- [x] In Edge mobile emulation, real synthetic media played and exported
  byte-for-byte, locked, reloaded offline, and played from encrypted storage.
- [x] Device enrollment, local import, RSS playback, and encrypted podcast
  downloads exercised in a browser using a synthetic feed.
- [x] Mobile reflow and enlarged text checked with the stretch layout.
- [x] GitHub Actions deployed the initial build. The live HTTPS page served the
  app, manifest, and service worker.
- [x] A local mobile browser test streamed MP3 and AAC, matched exact ranges
  across a block boundary, and checked a locked playback URL.

Physical-phone installation, background playback and storage behavior still
need device verification. Hosted media is packed and inspected locally before
publication.

## Boundaries

GitHub Pages hosts a public application shell and may host public ciphertext.
The password unlocks content in the browser. Random block names and padding
hide filenames, metadata, chapter boundaries, and exact original lengths.
The public site exposes the total padded upload size. Shared passphrases give
holders the ability to keep their exported and previously downloaded copies.
Third-party feed hosts can block browser fetches. Imported XML supports those
subscriptions when the audio enclosures can play directly.
