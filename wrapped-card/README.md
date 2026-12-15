# Wrapped Christmas card

A Spotify Wrapped-style Christmas card. Each recipient taps an NFC tag on their card and gets their own copy: their name on it, plus any slides meant just for their group.

- **`/`** is the card: a gift box to "unwrap", then tap-through story slides.
- **`/edit/`** is the editor: slides, photos, music, people, and export.
- **`content/`** holds the encrypted card. Only someone with a tag link can read it.

Plain HTML, CSS, and JS. No build step and no dependencies.

---

## Try the demo locally

```bash
python3 -m http.server 8000
```

Then open:

| Who | Link |
|---|---|
| Grandma (family) | http://localhost:8000/?c=fam1#ZGVtby1rZXktbm90LXJlYWw |
| Jess (college) | http://localhost:8000/?c=col1#ZGVtby1rZXktbm90LXJlYWw |
| Alex (dose) | http://localhost:8000/?c=dos1#ZGVtby1rZXktbm90LXJlYWw |
| Unknown tag | http://localhost:8000/?c=zzzz#ZGVtby1rZXktbm90LXJlYWw |
| No key | http://localhost:8000/ |

The editor is at http://localhost:8000/edit/. To edit the demo, use **Open ▾ → Load the published card** and paste the demo key `ZGVtby1rZXktbm90LXJlYWw`.

> The demo key is public because it's in this README. The editor makes a new random key when it starts a fresh card. Use that one for the real thing.

Opening `index.html` directly from disk won't work, because browsers block `fetch` on `file://`. Use a local server.

---

## The workflow

### One-time setup (Scotty)
1. Push this repo to GitHub. Go to **Settings → Pages → Deploy from a branch → `main` / root**.
2. Open `https://<you>.github.io/<repo>/edit/`. It starts a fresh card with a **new secret key**.
3. In the editor, go to **Settings** and fill in the site address and the reply phone and email.
4. Copy the key from **Settings → Show** and send it to Martha.

### Making the card (Martha)
1. Open the same `/edit/` link. Then either:
   - go to **Settings → Use existing…** and paste the key, or
   - after the first publish, use **Open ▾ → Load the published card**.
2. Edit slides. Click a slide on the left and the phone preview on the right updates live. Add people on the **People** tab.
3. Click **Export**. That downloads `card-content-<date>.zip`. Send it to Scotty.

Work autosaves in the browser (IndexedDB), so closing the tab is safe. It only lives in that one browser, so the published card (or the latest zip) is the shared copy. **Open ▾ → Open an exported zip** loads a zip someone sent you.

### Publishing (Scotty)
```bash
rm -rf content && unzip -o ~/Downloads/card-content-*.zip 'content/*' -d .
git add -A content && git commit -m "Update card" && git push
```

Because the encryption is deterministic, an unchanged photo produces a byte-identical `.enc` file, so re-exports don't bloat git history. Don't commit `nfc-links.csv` (it has the key in it). It's in `.gitignore`.

### Writing the NFC tags
- **People → Download links (.csv)** gives one link per person. Write each one as a **URL record**, using NFC Tools (iOS/Android) or similar.
- The People tab shows the link length. Under about 130 characters fits on an NTAG213.
- Tap each tag with a phone to test it. **After that, tick "Tag written"**, which locks that person's code. Lock tags as read-only only once you're sure.
- Names, groups, slides, and photos can all change after tags are written. Just export and publish again. **The key and the codes can't change.**

---

## How the privacy works

- `content/card.enc` and `content/media/*.enc` are AES-GCM encrypted. The key is derived (HKDF) from a 16-byte secret that only exists in the NFC links, after the `#`. Browsers never send the `#` part to a server, so GitHub never sees it.
- The repo can be public. Someone browsing it sees encrypted blobs and no names.
- `?c=code` picks the person. Names and groups live inside the encrypted config.
- **Caveat:** everyone with a tag has the same key. Group-only slides are hidden in the player, but a technical person with *any* tag could decrypt everything. That's fine for a Christmas card, but don't put anything in a "family only" slide you'd mind a college friend seeing. (Per-group keys would fix this if it ever matters.)
- `noindex` and `no-referrer` are set, and `robots.txt` disallows everything.

---

## Code map

```
index.html              player shell
edit/index.html         editor shell
assets/js/slides.js     slide types, themes, animations, effects (shared by player + editor)
assets/js/player.js     story engine: tap/hold nav, timing, audio, group filtering, recap image
assets/js/effects.js    canvas snow / confetti / twinkle
assets/js/editor.js     editor UI, media upload + resize, preview, export/import
assets/js/crypto.js     encryption (browser + Node)
assets/js/zip.js        tiny zip writer/reader
assets/js/idb.js        IndexedDB autosave
assets/css/player.css   card styles (entrance animations are at the top)
assets/css/editor.css   editor styles
tools/make-demo.mjs     rebuilds the demo content from plain files (Node 18+)
```

### Adding a slide type
Add an entry to `SLIDE_TYPES` in `slides.js` with `label`, `icon`, `defaults()`, `fields` (the editor form), and `render(slide, ctx)`. It shows up in the editor's **Add a slide** list automatically. Elements made with `a(...)` get the staggered entrance animation. Any element with `data-count="123"` counts up.

Editor field kinds: `text`, `textarea`, `number`, `select`, `checkbox`, `photo`, `photos`, `items`, `note`. Add `half: true` for half width and `showIf: (s) => …` to make a field conditional.

### Adding a theme, animation, or effect
- Themes: add to `THEMES` in `slides.js`.
- Animations: add to `ANIMATIONS`, then add `.slide.play[data-anim="x"] .a { animation-name: … }` plus keyframes in `player.css`.
- Effects: add to `EFFECTS`, then handle the new mode in `effects.js`.

### Slide audio rules
Each slide can **keep whatever is playing** (the default), **start a song**, or **fade out**. The song for a slide is the last "start" or "fade" rule at or before it, so skipping backward and forward always lands on the right music. Audio starts on the "unwrap" tap, since phones block autoplay before that.

---

## Rough edges / ideas
- iPhone HEIC photos only decode in Safari. In other browsers, export them as JPEG first. The editor says so.
- Recap "Save image" uses the share sheet on phones and downloads on desktop.
- Possible extras: a his-vs-hers comparison slide, a map of places, a short video slide, and per-group keys.
