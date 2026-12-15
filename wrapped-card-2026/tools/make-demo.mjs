// Builds the encrypted demo content in content/ from a folder of plain files.
// Usage: node tools/make-demo.mjs tools/demo-source
// Uses the exact same crypto module as the site, so it doubles as a sanity test.
// Your real card is made in the editor (edit/), not with this script.

import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { importKeys, encryptJSON, encryptBytes, decryptJSON } from "../assets/js/crypto.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = process.argv[2];
if (!src) { console.error("usage: node tools/make-demo.mjs <source-folder>"); process.exit(1); }

const DEMO_KEY = "ZGVtby1rZXktbm90LXJlYWw"; // public demo key. The editor makes a fresh one for the real card.

const media = {};
const files = {
  beach: ["beach.jpg", "image/jpeg"], surf: ["surf.jpg", "image/jpeg"], hike: ["hike.jpg", "image/jpeg"],
  tacos: ["tacos.jpg", "image/jpeg"], montana: ["montana.jpg", "image/jpeg"], us: ["us.jpg", "image/jpeg"],
  books: ["books.jpg", "image/jpeg"], sunset: ["sunset.jpg", "image/jpeg"],
  jingle: ["jingle.mp3", "audio/mpeg"], chimes: ["chimes.mp3", "audio/mpeg"],
};
const ids = {};
let n = 0;
for (const [k, [file, type]] of Object.entries(files)) {
  const id = "demo" + String(++n).padStart(4, "0");
  ids[k] = id;
  media[id] = { type, name: file };
}

const config = {
  version: 1,
  title: "{from}: {year} Wrapped",
  from: "Scotty & Martha",
  year: 2026,
  fallbackName: "friend",
  groups: [
    { id: "family", label: "Family" },
    { id: "college", label: "College friends" },
    { id: "dose", label: "Dose friends" },
  ],
  recipients: [
    { code: "fam1", name: "Grandma", group: "family" },
    { code: "col1", name: "Jess", group: "college" },
    { code: "dos1", name: "Alex", group: "dose" },
  ],
  reply: { phone: "+15555550123", email: "hello@example.com", message: "Merry Christmas, Scotty & Martha! Loved the card." },
  defaults: { duration: 6, theme: "evergreen", animation: "rise", effect: "shapes" },
  media,
  slides: [
    { id: "s1", type: "intro", kicker: "Your {year} Wrapped is here", heading: "Hey {name}.", body: "Here's our year, by the numbers.", photo: ids.us, theme: "evergreen", effect: "snow", audio: { mode: "play", media: ids.jingle } },
    { id: "s2", type: "stat", kicker: "This year we got in the ocean", value: 47, label: "times", caption: "Mostly at Swami's. Mostly cold.", photo: ids.surf, theme: "ocean", recap: true, recapLabel: "ocean swims" },
    { id: "s3", type: "guess", question: "How many jobs did we apply to this year?", answer: 63, mode: "choices", choices: "", unit: "applications", right: "Nailed it.", wrong: "Not quite!", after: "Between the two of us. Phew.", theme: "gold", animation: "pop", effect: "none", recap: true, recapLabel: "job applications" },
    { id: "s4", type: "stat", kicker: "And the number that mattered", value: 2, label: "new jobs", caption: "Two yeses. One very happy household.", theme: "cranberry", effect: "confetti", recap: true, recapLabel: "new jobs" },
    { id: "s5", type: "list", kicker: "Martha's top books", heading: "Her five favorites.", theme: "snow", animation: "slide", items: [
      { title: "Book title one", sub: "Author name", photo: ids.books },
      { title: "Book title two", sub: "Author name" },
      { title: "Book title three", sub: "Author name" },
      { title: "Book title four", sub: "Author name" },
      { title: "Book title five", sub: "Author name" },
    ] },
    { id: "s6", type: "guess", question: "So how many books did Martha read in total?", answer: 31, mode: "slider", min: 0, max: 80, unit: "books", right: "Close enough!", wrong: "Way off.", after: "Scotty read 4. We don't talk about it.", theme: "mint", effect: "none", recap: true, recapLabel: "books (Martha)" },
    { id: "s7", type: "photo", kicker: "Some highlights", layout: "polaroids", photos: [ids.beach, ids.hike, ids.tacos], caption: "Beach days, trail days, taco nights.", theme: "cranberry", animation: "drop" },
    { id: "s8", type: "photo", kicker: "Just for family", layout: "single", photos: [ids.montana], caption: "Summer in Montana. Thanks for having us.", groups: ["family"], duration: 7, audio: { mode: "play", media: ids.chimes } },
    { id: "s9", type: "text", kicker: "College crew only", heading: "Still the best group chat on the internet.", body: "Reunion in 2027. We're holding you to it.", groups: ["college"], theme: "midnight", effect: "twinkle", animation: "blur", audio: { mode: "play", media: ids.chimes } },
    { id: "s9b", type: "text", kicker: "Dose crew only", heading: "Thanks for all the mornings.", body: "Same time next week?", groups: ["dose"], theme: "gold", animation: "pop" },
    { id: "s10", type: "photo", kicker: "Our view most evenings", layout: "grid", photos: [ids.sunset, ids.beach, ids.surf, ids.hike], caption: "Not bad, San Diego.", theme: "ocean", audio: { mode: "play", media: ids.jingle } },
    { id: "s11", type: "recap", heading: "Our 2026 Wrapped", photo: ids.us, theme: "snow", duration: 9 },
    { id: "s12", type: "outro", heading: "Merry Christmas, {name}.", note: "Thanks for being part of our year. We can't wait to see you in 2027.", signature: "Love, {from}", showReply: true, showReplay: true, theme: "evergreen", effect: "confetti", duration: 12 },
  ],
};

const keys = await importKeys(DEMO_KEY);
await rm(join(root, "content"), { recursive: true, force: true });
await mkdir(join(root, "content/media"), { recursive: true });
await writeFile(join(root, "content/card.enc"), await encryptJSON(keys, config));
for (const [k, [file]] of Object.entries(files)) {
  const bytes = await readFile(join(src, file));
  await writeFile(join(root, `content/media/${ids[k]}.enc`), await encryptBytes(keys, bytes));
}
// Round-trip check.
const back = await decryptJSON(keys, await readFile(join(root, "content/card.enc")));
if (back.slides.length !== config.slides.length) throw new Error("round trip failed");
console.log("Demo written. Try:");
for (const r of config.recipients) console.log(`  /?c=${r.code}#${DEMO_KEY}   (${r.name}, ${r.group})`);
