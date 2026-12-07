# Chapter Vault

[Open Chapter Vault on your phone](https://georgefejer91.github.io/chapter-vault/)

A mobile audiobook and podcast player. Unlock a hosted collection or create a device vault, then listen, save an encrypted offline copy, or export an ordinary audio file to your phone. The app can remember playback position and move to the next chapter.

## On your phone

1. Open the link above. Use **Add to Home Screen** in Safari or **Install app** in your browser when available.
2. Unlock a hosted collection with its passphrase, or open a separate device vault.
3. Under **Audiobooks**, expand **Import audio files** to add files from your phone. Under **Podcasts**, use **Add RSS feed** with an HTTPS address or an RSS/Atom XML file.
4. **Save offline** stores encrypted audio in the app. **Export file** prepares an ordinary audio file. Select the resulting **Save** link to hand the file to your phone.

Podcast playback can stream from the original host. Some hosts restrict browser feed reads or downloads. Import the RSS XML when a feed URL is blocked. Offline podcast downloads also require the audio host to allow browser reads.

## Publish an encrypted audiobook collection

Keep source audio, the catalog input, and the passphrase outside the repository. Use media you have permission to publish. Install Node.js 24 and run `npm ci` in the checkout.

Place an input file named `vault-input.json` outside the checkout:

```json
{
  "books": [
    {
      "title": "My audiobook",
      "author": "The author",
      "directory": "./chapters"
    }
  ]
}
```

The packer sorts supported audio filenames naturally. You can also supply `"files": [{"file":"01.mp3","title":"Opening"}]` for explicit ordering and titles. Each audio file can be up to 48 MiB.

In PowerShell 7, generate a random passphrase and keep it in your password manager:

```powershell
npm run --silent password
Read-Host 'Vault passphrase' -MaskInput | node scripts/pack.mjs 'C:\path\to\vault-input.json'
npm test
npm run build
git add -- site/vault
git diff --cached --stat
git commit -m 'Publish encrypted audiobook catalog'
git push
```

For an update with the same passphrase, pack into a fresh output directory and pass the current `site/vault/catalog.json` as the third argument. Once the new pack is built, replace `site/vault` with that directory. Unchanged chapters retain their IDs and saved positions. Changing the passphrase requires a fresh pack and a new download for offline listeners.

Protected chapters stream in Chapter Vault. The browser requests and authenticates blocks as needed, including when you seek. The encrypted catalog is a Chapter Vault format. GitHub Pages has site-size and bandwidth limits. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

## What is encrypted

Titles and file names in a hosted catalog, its audio, and locally stored subscriptions, bookmarks, and offline media use AES-256-GCM. The browser derives the key using PBKDF2-HMAC-SHA-256 with 600,000 iterations and a random salt. Passwords and keys are never sent to the server. Offline media uses IndexedDB. Browser storage can be cleared or evicted. [Browser storage and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)

The public app shell and ciphertext are downloadable. Catalogs and blocks are padded, and block names are random. The total padded upload size remains visible. Anyone can test guesses against a downloaded copy, so a randomly generated passphrase offers stronger protection. Listeners can retain an exported or previously downloaded copy. Keep the GitHub account and deployed app code trusted because app changes can affect the unlock page.

## Design references

- [p-cast](https://github.com/hidai/p-cast) is the closest browser reference for subscriptions, local downloads, and a persistent audio player. It uses a server-side RSS proxy for feeds that restrict browsers.
- [Audiobookshelf](https://github.com/advplyr/audiobookshelf) informed book grouping, chapter navigation, and progress. Its full implementation needs an application server.
- [AntennaPod](https://antennapod.org/) informed compact subscription and offline controls. It is an Android app.

Chapter Vault uses its own HTML, CSS, and artwork. See [For-AI](for-ai/README.md) for the architecture, verification, and the project copy of the Uncodixfy Pretext skill.
