import { SLIDE_TYPES, THEMES, ANIMATIONS, EFFECTS, h } from "./slides.js";
import { newMasterKey, importKeys, encryptJSON, encryptBytes, decryptJSON, decryptBytes, b64urlDecode } from "./crypto.js";
import { makeZip, readZip } from "./zip.js";
import { kvGet, kvSet, mediaGet, mediaSet, mediaClear } from "./idb.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// Project = what the editor saves locally. Only `config` is published (encrypted).
// { key, siteUrl, config }
let P = null;
let sel = null;           // selected slide id
const urls = {};          // media id -> object URL
let previewReady = false;
let previewPlaying = false;

const uid = () => Math.random().toString(36).slice(2, 10);
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
function newCode() {
  const taken = new Set((P.config.recipients || []).map((r) => r.code));
  let c;
  do {
    c = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  } while (taken.has(c));
  return c;
}

// ---------- project lifecycle ----------

function starterProject() {
  const mk = (type, extra = {}) => ({ id: uid(), type, ...SLIDE_TYPES[type].defaults(), ...extra });
  return {
    key: newMasterKey(),
    siteUrl: "",
    config: {
      version: 1,
      title: "{from}: {year} Wrapped",
      from: "Scotty & Martha",
      year: new Date().getFullYear(),
      fallbackName: "friend",
      groups: [
        { id: "family", label: "Family" },
        { id: "college", label: "College friends" },
        { id: "dose", label: "Dose friends" },
      ],
      recipients: [],
      reply: { phone: "", email: "", message: "Merry Christmas, Scotty & Martha!" },
      defaults: { duration: 6, theme: "evergreen", animation: "rise", effect: "shapes" },
      media: {},
      slides: [
        mk("intro", { effect: "snow" }),
        mk("stat", { theme: "ocean" }),
        mk("guess", { theme: "gold", animation: "pop", effect: "none" }),
        mk("photo", { theme: "cranberry", animation: "drop" }),
        mk("list", { theme: "snow", animation: "slide" }),
        mk("recap", { theme: "snow", duration: 9 }),
        mk("outro", { effect: "confetti", duration: 12 }),
      ],
    },
  };
}

async function boot() {
  P = await kvGet("project");
  if (!P) {
    P = starterProject();
    await kvSet("project", P);
    setTimeout(() => toast("New card started. Already published one? Open ▾ → Load the published card."), 600);
  }
  await hydrateMedia();
  sel = P.config.slides[0]?.id;
  renderAll();
}

async function hydrateMedia() {
  for (const u of Object.values(urls)) URL.revokeObjectURL(u);
  for (const k of Object.keys(urls)) delete urls[k];
  await Promise.all(Object.keys(P.config.media || {}).map(async (id) => {
    const b = await mediaGet(id);
    if (b) urls[id] = URL.createObjectURL(b);
  }));
}

let saveTimer = 0;
function changed({ list = true, preview = true } = {}) {
  $("#saved").textContent = "Saving…";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await kvSet("project", P);
    $("#saved").textContent = "Saved";
  }, 350);
  if (list) renderList();
  if (preview) sendPreview();
}

function renderAll() {
  renderAddTypes();
  renderList();
  renderForm();
  renderPreviewAs();
  renderPeople();
  renderSettings();
  sendPreview();
}

// ---------- tabs + menus ----------

$$(".tabs button").forEach((b) => b.addEventListener("click", () => {
  $$(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
  $$(".tab").forEach((t) => t.classList.toggle("on", t.id === "tab-" + b.dataset.tab));
  if (b.dataset.tab === "slides") { renderPreviewAs(); sendPreview(); }
}));

$("#open-btn").addEventListener("click", (e) => { e.stopPropagation(); $("#open-menu").hidden = !$("#open-menu").hidden; });
document.addEventListener("click", () => ($("#open-menu").hidden = true));
$("#open-menu").addEventListener("click", async (e) => {
  const act = e.target.dataset.act;
  if (act === "load-site") loadFromSite();
  if (act === "import-zip") $("#zip-input").click();
  if (act === "new") {
    const ok = await ask({ title: "Start over?", body: "This clears the card in this browser (it doesn't touch the published site). It also makes a NEW secret key, so only do this before any tags are written.", buttons: [{ label: "Cancel", value: "" }, { label: "Start over", value: "yes", danger: true }] });
    if (ok !== "yes") return;
    await mediaClear();
    P = starterProject();
    await kvSet("project", P);
    await hydrateMedia();
    sel = P.config.slides[0].id;
    renderAll();
  }
});
$("#export-btn").addEventListener("click", exportZip);
$("#zip-input").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (f) importZip(f);
});

// ---------- slide list ----------

function slideTitle(s) {
  const t = s.heading || s.question || s.kicker || s.caption || SLIDE_TYPES[s.type]?.label || s.type;
  return String(t).replace(/\{name\}/g, "Name").replace(/\{from\}/g, P.config.from).replace(/\{year\}/g, P.config.year);
}

function renderAddTypes() {
  $("#add-types").replaceChildren(...Object.entries(SLIDE_TYPES).map(([type, def]) =>
    h("button", { class: "add-type", onclick: () => addSlide(type) }, h("span", {}, def.icon), def.label)));
}

function addSlide(type) {
  const s = { id: uid(), type, ...SLIDE_TYPES[type].defaults() };
  const slides = P.config.slides;
  const i = slides.findIndex((x) => x.id === sel);
  slides.splice(i < 0 ? slides.length : i + 1, 0, s);
  select(s.id);
  changed();
}

let dragId = null;
function renderList() {
  const groups = Object.fromEntries((P.config.groups || []).map((g) => [g.id, g.label]));
  $("#slide-list").replaceChildren(...P.config.slides.map((s, i) => {
    const def = SLIDE_TYPES[s.type] || { icon: "?", label: s.type };
    const theme = THEMES[s.theme || P.config.defaults.theme] || THEMES.evergreen;
    const li = h("li", {
      class: "slide-item" + (s.id === sel ? " on" : "") + (s.hidden ? " is-hidden" : ""),
      draggable: "true",
      onclick: () => select(s.id),
      ondragstart: (e) => { dragId = s.id; e.dataTransfer.effectAllowed = "move"; li.classList.add("dragging"); },
      ondragend: () => { dragId = null; li.classList.remove("dragging"); },
      ondragover: (e) => {
        e.preventDefault();
        const r = li.getBoundingClientRect();
        li.classList.toggle("drop-before", e.clientY < r.top + r.height / 2);
        li.classList.toggle("drop-after", e.clientY >= r.top + r.height / 2);
      },
      ondragleave: () => li.classList.remove("drop-before", "drop-after"),
      ondrop: (e) => {
        e.preventDefault();
        const after = li.classList.contains("drop-after");
        li.classList.remove("drop-before", "drop-after");
        if (!dragId || dragId === s.id) return;
        const arr = P.config.slides;
        const from = arr.findIndex((x) => x.id === dragId);
        const [m] = arr.splice(from, 1);
        let to = arr.findIndex((x) => x.id === s.id) + (after ? 1 : 0);
        arr.splice(to, 0, m);
        changed();
      },
    },
      h("span", { class: "num" }, i + 1),
      h("span", { class: "swatch", style: { background: theme.bg, borderColor: theme.accent } }, def.icon),
      h("span", { class: "si-text" },
        h("span", { class: "si-title" }, slideTitle(s)),
        h("span", { class: "si-meta" }, def.label,
          ...(s.groups || []).map((g) => h("span", { class: "badge" }, groups[g] || g)),
          s.hidden ? h("span", { class: "badge muted" }, "skipped") : null,
          s.audio?.mode === "play" ? h("span", { class: "badge" }, "♪") : null)),
      h("span", { class: "si-actions" },
        h("button", { title: "Move up", onclick: (e) => { e.stopPropagation(); move(s.id, -1); } }, "↑"),
        h("button", { title: "Move down", onclick: (e) => { e.stopPropagation(); move(s.id, 1); } }, "↓"),
        h("button", { title: "Duplicate", onclick: (e) => { e.stopPropagation(); duplicate(s.id); } }, "⧉"),
        h("button", { title: "Delete", class: "danger", onclick: (e) => { e.stopPropagation(); remove(s.id); } }, "✕")));
    return li;
  }));
}

function move(id, d) {
  const arr = P.config.slides;
  const i = arr.findIndex((x) => x.id === id), j = i + d;
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  changed();
}
function duplicate(id) {
  const arr = P.config.slides;
  const i = arr.findIndex((x) => x.id === id);
  const copy = { ...structuredClone(arr[i]), id: uid() };
  arr.splice(i + 1, 0, copy);
  select(copy.id);
  changed();
}
async function remove(id) {
  const s = P.config.slides.find((x) => x.id === id);
  const ok = await ask({ title: "Delete this slide?", body: `"${slideTitle(s)}"`, buttons: [{ label: "Cancel", value: "" }, { label: "Delete", value: "yes", danger: true }] });
  if (ok !== "yes") return;
  const arr = P.config.slides;
  const i = arr.findIndex((x) => x.id === id);
  arr.splice(i, 1);
  if (sel === id) sel = arr[Math.min(i, arr.length - 1)]?.id;
  renderForm();
  changed();
}
function select(id) {
  sel = id;
  previewPlaying = false;
  updatePlayBtn();
  renderList();
  renderForm();
  sendPreview();
}

// ---------- form fields ----------

function fieldEl(def, obj, onChange) {
  const { key, label, kind } = def;
  const set = (v, rerender) => { obj[key] = v; onChange(rerender); };
  let control;
  switch (kind) {
    case "text":
      control = h("input", { type: "text", value: obj[key] ?? "", placeholder: def.placeholder || "", oninput: (e) => set(e.target.value) });
      break;
    case "textarea":
      control = h("textarea", { rows: 3, placeholder: def.placeholder || "", oninput: (e) => set(e.target.value) });
      control.value = obj[key] ?? "";
      break;
    case "number":
      control = h("input", { type: "number", step: "any", value: obj[key] ?? "", oninput: (e) => set(e.target.value === "" ? "" : Number(e.target.value)) });
      break;
    case "select": {
      control = h("select", { onchange: (e) => set(e.target.value, true) },
        ...Object.entries(def.options).map(([v, l]) => h("option", { value: v, selected: (obj[key] ?? "") === v }, l)));
      break;
    }
    case "checkbox":
      return h("label", { class: "field check" },
        h("input", { type: "checkbox", checked: !!obj[key], onchange: (e) => set(e.target.checked, true) }), label);
    case "note":
      return h("p", { class: "field note" }, def.text);
    case "photo":
      control = photoControl(obj[key], (id) => set(id, true));
      break;
    case "photos":
      control = photosControl(obj[key] || [], def.max || 6, (ids) => set(ids, true));
      break;
    case "items":
      control = itemsControl(obj, key, def.max || 5, onChange);
      break;
    default:
      control = h("span", {}, "?");
  }
  return h("label", { class: "field" + (def.half ? " half" : "") },
    h("span", { class: "flabel" }, label), control,
    def.hint && h("span", { class: "fhint" }, def.hint));
}

function thumb(id) {
  return urls[id] ? h("img", { src: urls[id], alt: "" }) : h("span", { class: "nothumb" }, "?");
}

function photoControl(id, onPick) {
  return h("div", { class: "photo-ctl" },
    id ? h("span", { class: "thumb" }, thumb(id)) : h("span", { class: "thumb empty" }, "No photo"),
    h("button", { type: "button", class: "btn small", onclick: async (e) => { e.preventDefault(); const ids = await openPicker({ kind: "image" }); if (ids?.length) onPick(ids[0]); } }, id ? "Change" : "Choose"),
    id && h("button", { type: "button", class: "btn small ghost", onclick: (e) => { e.preventDefault(); onPick(""); } }, "Remove"));
}

function photosControl(ids, max, onSet) {
  return h("div", { class: "photos-ctl" },
    ...ids.map((id, i) => h("span", { class: "thumb" }, thumb(id),
      h("button", { type: "button", class: "x", title: "Remove", onclick: (e) => { e.preventDefault(); onSet(ids.filter((_, k) => k !== i)); } }, "✕"),
      i > 0 && h("button", { type: "button", class: "l", title: "Move left", onclick: (e) => { e.preventDefault(); const a = [...ids]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; onSet(a); } }, "←"))),
    ids.length < max && h("button", { type: "button", class: "thumb add", onclick: async (e) => {
      e.preventDefault();
      const picked = await openPicker({ kind: "image", multi: true });
      if (picked?.length) onSet([...ids, ...picked].slice(0, max));
    } }, "+ Add"));
}

function itemsControl(obj, key, max, onChange) {
  const items = (obj[key] ||= []);
  const wrap = h("div", { class: "items-ctl" });
  items.forEach((it, i) => {
    wrap.append(h("div", { class: "item-row" },
      h("span", { class: "item-n" }, i + 1),
      h("input", { type: "text", value: it.title || "", placeholder: "Title", oninput: (e) => { it.title = e.target.value; onChange(); } }),
      h("input", { type: "text", value: it.sub || "", placeholder: "Subtitle (optional)", oninput: (e) => { it.sub = e.target.value; onChange(); } }),
      photoControl(it.photo, (id) => { it.photo = id; onChange(true); }),
      h("span", { class: "item-btns" },
        h("button", { type: "button", title: "Up", onclick: (e) => { e.preventDefault(); if (i) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; onChange(true); } } }, "↑"),
        h("button", { type: "button", title: "Remove", onclick: (e) => { e.preventDefault(); items.splice(i, 1); onChange(true); } }, "✕"))));
  });
  if (items.length < max) wrap.append(h("button", { type: "button", class: "btn small", onclick: (e) => { e.preventDefault(); items.push({ title: "", sub: "", photo: "" }); onChange(true); } }, "+ Add item"));
  return wrap;
}

// ---------- slide form ----------

function renderForm() {
  const form = $("#slide-form");
  const s = P.config.slides.find((x) => x.id === sel);
  if (!s) { form.replaceChildren(h("p", { class: "hint" }, "Add a slide to get started.")); return; }
  const def = SLIDE_TYPES[s.type];
  const idx = P.config.slides.indexOf(s) + 1;
  const onChange = (rerender) => { changed(); if (rerender) renderForm(); };
  const d = P.config.defaults;

  const content = h("div", { class: "fields" },
    ...def.fields.filter((f) => !f.showIf || f.showIf(s)).map((f) => fieldEl(f, s, onChange)));

  // Look & feel
  const themeRow = h("div", { class: "swatches" },
    h("button", { type: "button", class: "sw default" + (!s.theme ? " on" : ""), title: "Use default", onclick: () => { delete s.theme; onChange(true); } }, "Default"),
    ...Object.entries(THEMES).map(([k, t]) => h("button", {
      type: "button", title: t.label, class: "sw" + (s.theme === k ? " on" : ""),
      style: { background: t.bg, color: t.fg, boxShadow: `inset 0 -8px 0 ${t.accent}` },
      onclick: () => { s.theme = k; onChange(true); },
    }, t.label)));
  const optSel = (key, options, dflt) => h("select", { onchange: (e) => { if (e.target.value) s[key] = e.target.value; else delete s[key]; onChange(); } },
    h("option", { value: "" }, `Default (${options[dflt] || dflt})`),
    ...Object.entries(options).map(([v, l]) => h("option", { value: v, selected: s[key] === v }, l)));

  const look = h("div", { class: "fields" },
    h("div", { class: "field" }, h("span", { class: "flabel" }, "Colors"), themeRow),
    h("label", { class: "field half" }, h("span", { class: "flabel" }, "Text animation"), optSel("animation", ANIMATIONS, d.animation)),
    h("label", { class: "field half" }, h("span", { class: "flabel" }, "Background effect"), optSel("effect", EFFECTS, d.effect)),
    h("label", { class: "field half" }, h("span", { class: "flabel" }, "Seconds on screen"),
      h("input", { type: "number", min: 2, max: 60, step: 0.5, placeholder: `Default (${d.duration})`, value: s.duration ?? "", oninput: (e) => { if (e.target.value) s.duration = Number(e.target.value); else delete s.duration; onChange(); } })),
    s.type === "guess" && h("p", { class: "field note" }, "Guess slides wait until the viewer answers, then move on after a few seconds."));

  // Who sees it
  const groups = P.config.groups || [];
  const sg = new Set(s.groups || []);
  const audience = h("div", { class: "fields" },
    h("div", { class: "chips" },
      h("button", { type: "button", class: "chip" + (!sg.size ? " on" : ""), onclick: () => { delete s.groups; onChange(true); } }, "Everyone"),
      ...groups.map((g) => h("button", { type: "button", class: "chip" + (sg.has(g.id) ? " on" : ""), onclick: () => {
        sg.has(g.id) ? sg.delete(g.id) : sg.add(g.id);
        if (sg.size) s.groups = [...sg]; else delete s.groups;
        onChange(true);
      } }, g.label))),
    h("p", { class: "fhint" }, sg.size ? `Only people in ${[...sg].map((id) => groups.find((g) => g.id === id)?.label || id).join(" or ")} see this slide.` : "Everybody sees this slide."),
    h("label", { class: "field check" }, h("input", { type: "checkbox", checked: !!s.hidden, onchange: (e) => { s.hidden = e.target.checked || undefined; onChange(true); } }), "Skip this slide for now (nobody sees it)"));

  // Music
  const au = s.audio || { mode: "continue" };
  const audioIds = Object.entries(P.config.media).filter(([, m]) => m.type?.startsWith("audio/")).map(([id]) => id);
  const setAu = (patch, rr) => { s.audio = { ...au, ...patch }; if (s.audio.mode === "continue") delete s.audio; onChange(rr); };
  const music = h("div", { class: "fields" },
    h("label", { class: "field" }, h("span", { class: "flabel" }, "When this slide starts"),
      h("select", { onchange: (e) => setAu({ mode: e.target.value }, true) },
        h("option", { value: "continue", selected: au.mode === "continue" }, "Keep whatever is playing"),
        h("option", { value: "play", selected: au.mode === "play" }, "Start a song"),
        h("option", { value: "stop", selected: au.mode === "stop" }, "Fade the music out"))),
    au.mode === "play" && h("div", { class: "field" }, h("span", { class: "flabel" }, "Song"),
      h("div", { class: "audio-ctl" },
        h("select", { onchange: (e) => setAu({ media: e.target.value }, true) },
          h("option", { value: "" }, audioIds.length ? "Choose…" : "No songs uploaded yet"),
          ...audioIds.map((id) => h("option", { value: id, selected: au.media === id }, P.config.media[id].name || id))),
        h("button", { type: "button", class: "btn small", onclick: async () => { const ids = await openPicker({ kind: "audio" }); if (ids?.length) setAu({ media: ids[0] }, true); } }, "Upload…"),
        au.media && urls[au.media] && h("audio", { controls: true, src: urls[au.media], preload: "none" }))),
    au.mode === "play" && h("label", { class: "field check" }, h("input", { type: "checkbox", checked: au.loop !== false, onchange: (e) => setAu({ loop: e.target.checked }) }), "Loop the song"),
    au.mode === "play" && h("label", { class: "field half" }, h("span", { class: "flabel" }, "Volume"),
      h("input", { type: "range", min: 0.1, max: 1, step: 0.05, value: au.volume ?? 0.8, onchange: (e) => setAu({ volume: Number(e.target.value) }) })),
    h("p", { class: "fhint" }, "Music carries over to the next slides until a slide starts a different song or fades it out."));

  const section = (title, body, open = true) => h("details", { class: "sec", open }, h("summary", {}, title), body);
  form.replaceChildren(
    h("div", { class: "form-head" },
      h("span", { class: "form-icon" }, def.icon),
      h("div", {}, h("h2", {}, def.label), h("p", { class: "hint" }, `Slide ${idx} of ${P.config.slides.length}. Use {name} anywhere for the person's name.`))),
    section("Content", content),
    section("Look", look),
    section("Who sees it", audience),
    section("Music", music, !!s.audio));
}

// ---------- media ----------

async function processImage(file) {
  if (file.type === "image/gif" && file.size < 3e6) return { blob: file, type: file.type };
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`Couldn't read "${file.name}". If it's an iPhone HEIC photo, export it as JPEG first (or AirDrop it to a Mac, which converts automatically).`);
  }
  const MAX = 1600;
  const sc = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * sc);
  c.height = Math.round(bmp.height * sc);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  return { blob, type: "image/jpeg" };
}

async function addMediaFiles(files, kind) {
  const ids = [];
  for (const f of files) {
    try {
      let blob = f, type = f.type;
      if (kind === "image") {
        if (!f.type.startsWith("image/") && !/\.(heic|heif)$/i.test(f.name)) continue;
        ({ blob, type } = await processImage(f));
      } else {
        if (!f.type.startsWith("audio/")) continue;
        if (f.size > 4e6) toast(`"${f.name}" is ${(f.size / 1e6).toFixed(1)} MB. Short clips (under 2 MB) load faster on phones.`);
      }
      const id = uid();
      await mediaSet(id, blob);
      P.config.media[id] = { type, name: f.name };
      urls[id] = URL.createObjectURL(blob);
      ids.push(id);
    } catch (err) {
      toast(err.message, 7000);
    }
  }
  changed({ list: false });
  return ids;
}

function openPicker({ kind = "image", multi = false }) {
  const dlg = $("#picker");
  const chosen = new Set();
  $("#picker-title").textContent = kind === "image" ? (multi ? "Choose photos" : "Choose a photo") : "Choose a song";
  $("#picker-kind").textContent = kind === "image" ? "photos" : "audio";
  const input = $("#picker-file");
  input.accept = kind === "image" ? "image/*,.heic,.heif" : "audio/*";
  $("#picker-foot").hidden = !multi;

  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; dlg.close(); resolve(v); };
    const draw = () => {
      const ids = Object.entries(P.config.media).filter(([, m]) => m.type?.startsWith(kind)).map(([id]) => id).reverse();
      $("#picker-grid").replaceChildren(...(ids.length ? ids.map((id) => {
        const m = P.config.media[id];
        const tile = h("button", { type: "button", class: "pick" + (chosen.has(id) ? " on" : "") + (kind === "audio" ? " audio" : ""),
          onclick: () => {
            if (!multi) return finish([id]);
            chosen.has(id) ? chosen.delete(id) : chosen.add(id);
            draw();
          } },
          kind === "image" ? thumb(id) : h("span", {}, "♪ " + (m.name || id)),
          multi && chosen.has(id) && h("span", { class: "pick-n" }, [...chosen].indexOf(id) + 1));
        return tile;
      }) : [h("p", { class: "hint" }, kind === "image" ? "No photos yet. Upload some!" : "No songs yet. Upload an mp3 or m4a.")]));
      $("#picker-done").textContent = chosen.size ? `Add ${chosen.size} selected` : "Add selected";
    };
    const onFiles = async (files) => {
      const ids = await addMediaFiles([...files], kind);
      if (!multi && ids.length) return finish([ids[0]]);
      ids.forEach((id) => chosen.add(id));
      draw();
    };
    input.onchange = () => { onFiles(input.files); input.value = ""; };
    const drop = $("#picker-drop");
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); onFiles(e.dataTransfer.files); };
    $("#picker-done").onclick = () => finish([...chosen]);
    dlg.onclose = () => finish(null);
    draw();
    dlg.showModal();
  });
}

// ---------- preview ----------

addEventListener("message", (e) => {
  if (e.origin !== location.origin) return;
  if (e.data?.type === "player-ready") { previewReady = true; sendPreview(); }
});

// The preview iframe and this editor load in parallel, so either may be ready
// first. Ping the player until it answers, so the handshake never gets missed.
function pingPreview() {
  if (previewReady) return;
  $("#preview").contentWindow?.postMessage({ type: "ping" }, location.origin);
  setTimeout(pingPreview, 300);
}
$("#preview").addEventListener("load", pingPreview);
pingPreview();

let pvTimer = 0;
function sendPreview() {
  clearTimeout(pvTimer);
  pvTimer = setTimeout(() => {
    if (!previewReady) return;
    $("#preview").contentWindow.postMessage({
      type: "load",
      config: structuredClone(P.config),
      media: { ...urls },
      code: $("#preview-as").value,
      startId: sel,
      autoplay: previewPlaying,
    }, location.origin);
  }, 180);
}

function renderPreviewAs() {
  const cur = $("#preview-as").value;
  const groups = Object.fromEntries((P.config.groups || []).map((g) => [g.id, g.label]));
  $("#preview-as").replaceChildren(
    h("option", { value: "" }, "Someone without a group"),
    ...(P.config.recipients || []).map((r) => h("option", { value: r.code, selected: r.code === cur }, `${r.name || "(no name)"} · ${groups[r.group] || "no group"}`)));
}
$("#preview-as").addEventListener("change", sendPreview);

function updatePlayBtn() { $("#pv-play").textContent = previewPlaying ? "❚❚ Pause" : "▶ Play from here"; }
$("#pv-play").addEventListener("click", () => { previewPlaying = !previewPlaying; updatePlayBtn(); sendPreview(); });
const step = (d) => {
  const arr = P.config.slides;
  const i = arr.findIndex((x) => x.id === sel) + d;
  if (arr[i]) select(arr[i].id);
};
$("#pv-prev").addEventListener("click", () => step(-1));
$("#pv-next").addEventListener("click", () => step(1));

// ---------- people ----------

function siteBase() {
  let b = (P.siteUrl || "").trim() || new URL("../", location.href).href;
  if (!b.endsWith("/")) b += "/";
  return b;
}
const linkFor = (r) => `${siteBase()}?c=${r.code}#${P.key}`;

function renderPeople() {
  const groups = P.config.groups || [];
  const used = (id) => (P.config.recipients || []).filter((r) => r.group === id).length + P.config.slides.filter((s) => s.groups?.includes(id)).length;
  $("#groups").replaceChildren(...groups.map((g) => h("span", { class: "group-chip" },
    h("input", { value: g.label, oninput: (e) => { g.label = e.target.value; changed({ list: true }); renderPreviewAs(); } }),
    h("button", { title: "Delete group", onclick: async () => {
      if (used(g.id)) {
        const ok = await ask({ title: `Delete "${g.label}"?`, body: "Some people or slides use this group. They'll be switched to no group / everyone.", buttons: [{ label: "Cancel", value: "" }, { label: "Delete", value: "yes", danger: true }] });
        if (ok !== "yes") return;
      }
      P.config.groups = groups.filter((x) => x !== g);
      P.config.recipients.forEach((r) => { if (r.group === g.id) r.group = ""; });
      P.config.slides.forEach((s) => { if (s.groups) { s.groups = s.groups.filter((x) => x !== g.id); if (!s.groups.length) delete s.groups; } });
      changed(); renderPeople(); renderForm();
    } }, "✕"))));

  const rows = (P.config.recipients || []).map((r, i) => h("tr", {},
    h("td", {}, h("input", { value: r.name, placeholder: "Name as it should appear", oninput: (e) => { r.name = e.target.value; changed({ list: false }); } })),
    h("td", {}, h("select", { onchange: (e) => { r.group = e.target.value; changed({ list: false }); } },
      h("option", { value: "" }, "No group"),
      ...groups.map((g) => h("option", { value: g.id, selected: r.group === g.id }, g.label)))),
    h("td", {}, r.written
      ? h("code", { title: "Locked because the tag is written" }, r.code + " 🔒")
      : h("input", { class: "code", value: r.code, maxlength: 8, oninput: (e) => {
          const v = e.target.value.toLowerCase().replace(/[^a-z0-9]/g, "");
          e.target.value = v;
          if (v && !P.config.recipients.some((x) => x !== r && x.code === v)) { r.code = v; changed({ list: false }); }
        } })),
    h("td", {}, h("button", { class: "btn small", onclick: async () => { await navigator.clipboard.writeText(linkFor(r)); toast(`Copied ${r.name || "their"} link`); } }, "Copy link")),
    h("td", { class: "center" }, h("input", { type: "checkbox", checked: !!r.written, onchange: (e) => { r.written = e.target.checked || undefined; changed({ list: false }); renderPeople(); } })),
    h("td", {}, h("button", { class: "icon danger", title: "Remove", onclick: async () => {
      if (r.written) {
        const ok = await ask({ title: `Remove ${r.name}?`, body: "Their tag is already written. If you remove them, their tag will open as a generic card (\"Hi friend\").", buttons: [{ label: "Cancel", value: "" }, { label: "Remove", value: "yes", danger: true }] });
        if (ok !== "yes") return;
      }
      P.config.recipients.splice(i, 1); changed({ list: false }); renderPeople();
    } }, "✕"))));
  $("#people-rows").replaceChildren(...(rows.length ? rows : [h("tr", {}, h("td", { colspan: 6, class: "hint" }, "No one yet. Add people one at a time or paste a list."))]));
  $("#people-count").textContent = P.config.recipients.length ? `(${P.config.recipients.length})` : "";

  const sample = linkFor({ code: "xxxx" });
  const len = sample.length;
  $("#link-length").innerHTML = `Links look like <code>${sample.replace(P.key, "…key…")}</code> (${len} characters). ` +
    (len <= 130 ? "That fits on any NFC tag, including the small NTAG213." : "That's long for an NTAG213 tag (about 130 characters max). Use NTAG215/216 tags or a shorter site address.");
  renderPreviewAs();
}

$("#add-group").addEventListener("submit", (e) => {
  e.preventDefault();
  const label = e.target.label.value.trim();
  if (!label) return;
  let id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "group";
  while (P.config.groups.some((g) => g.id === id)) id += "-2";
  P.config.groups.push({ id, label });
  e.target.reset();
  changed(); renderPeople(); renderForm();
});
$("#add-person").addEventListener("click", () => {
  P.config.recipients.push({ code: newCode(), name: "", group: "" });
  changed({ list: false }); renderPeople();
  $("#people-rows tr:last-child input")?.focus();
});
$("#bulk-person").addEventListener("click", async () => {
  const ta = h("textarea", { rows: 8, placeholder: "Grandma, Family\nJess, College friends\nAlex" });
  const ok = await ask({ title: "Paste a list", body: h("div", {}, h("p", { class: "hint" }, "One person per line: Name, Group (group optional)."), ta), buttons: [{ label: "Cancel", value: "" }, { label: "Add", value: "yes", primary: true }] });
  if (ok !== "yes") return;
  const find = (g) => P.config.groups.find((x) => x.label.toLowerCase() === g.toLowerCase() || x.id === g.toLowerCase())?.id || "";
  for (const line of ta.value.split("\n")) {
    const [name, group = ""] = line.split(",").map((x) => x.trim());
    if (name) P.config.recipients.push({ code: newCode(), name, group: find(group) });
  }
  changed({ list: false }); renderPeople();
});
$("#dl-links").addEventListener("click", () => download(new Blob([linksCsv()], { type: "text/csv" }), "nfc-links.csv"));

function linksCsv() {
  const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const groups = Object.fromEntries((P.config.groups || []).map((g) => [g.id, g.label]));
  return ["name,group,code,link", ...P.config.recipients.map((r) => [q(r.name), q(groups[r.group] || ""), q(r.code), q(linkFor(r))].join(","))].join("\n");
}

// ---------- settings ----------

function renderSettings() {
  const C = P.config;
  const on = () => { changed(); };
  $("#settings-card").replaceChildren(h("h2", {}, "The card"), h("div", { class: "fields" },
    fieldEl({ key: "from", label: "From (used for {from})", kind: "text" }, C, on),
    fieldEl({ key: "year", label: "Year (used for {year})", kind: "number", half: true }, C, on),
    fieldEl({ key: "fallbackName", label: "Name if a tag isn't recognized", kind: "text", half: true }, C, on),
    fieldEl({ key: "title", label: "Browser tab title", kind: "text" }, C, on)));
  $("#settings-reply").replaceChildren(h("h2", {}, "Reply buttons"), h("p", { class: "hint" }, "Shown on the Merry Christmas slide. Leave one blank to hide that button."), h("div", { class: "fields" },
    fieldEl({ key: "phone", label: "Text messages go to", kind: "text", placeholder: "+1 760 555 0123", half: true }, C.reply, on),
    fieldEl({ key: "email", label: "Emails go to", kind: "text", placeholder: "us@example.com", half: true }, C.reply, on),
    fieldEl({ key: "message", label: "Prefilled message", kind: "textarea" }, C.reply, on)));
  $("#settings-defaults").replaceChildren(h("h2", {}, "Slide defaults"), h("p", { class: "hint" }, "Any slide set to \"Default\" uses these."), h("div", { class: "fields" },
    fieldEl({ key: "theme", label: "Colors", kind: "select", half: true, options: Object.fromEntries(Object.entries(THEMES).map(([k, t]) => [k, t.label])) }, C.defaults, () => { on(); renderList(); }),
    fieldEl({ key: "duration", label: "Seconds per slide", kind: "number", half: true }, C.defaults, on),
    fieldEl({ key: "animation", label: "Text animation", kind: "select", half: true, options: ANIMATIONS }, C.defaults, on),
    fieldEl({ key: "effect", label: "Background effect", kind: "select", half: true, options: EFFECTS }, C.defaults, on)));

  const keyBox = h("code", { class: "key" }, "•".repeat(22));
  let shown = false;
  $("#settings-key").replaceChildren(h("h2", {}, "Site address & secret key"),
    h("div", { class: "fields" },
      fieldEl({ key: "siteUrl", label: "Published site address", kind: "text", placeholder: new URL("../", location.href).href, hint: "Where the card lives, e.g. https://yourname.github.io/xmas/. Blank = the folder above this editor." }, P, () => { changed({ list: false }); renderPeople(); })),
    h("p", { class: "hint" }, "Everything you publish is encrypted with this key. It's part of every NFC link (after the #), so anyone with a tag can open the card, and nobody else can. ",
      h("b", {}, "Never change it after tags are written.")),
    P.key === "ZGVtby1rZXktbm90LXJlYWw" && h("p", { class: "warn" }, "You're using the public demo key from the README. Make a new key before writing any tags."),
    h("div", { class: "row-actions" }, keyBox,
      h("button", { class: "btn small", onclick: () => { shown = !shown; keyBox.textContent = shown ? P.key : "•".repeat(22); } }, "Show"),
      h("button", { class: "btn small", onclick: async () => { await navigator.clipboard.writeText(P.key); toast("Key copied"); } }, "Copy"),
      h("button", { class: "btn small", onclick: async () => {
        const inp = h("input", { placeholder: "Paste key" });
        const ok = await ask({ title: "Use an existing key", body: h("div", {}, h("p", { class: "hint" }, "Paste the key from your other computer or from an existing NFC link (the part after #)."), inp), buttons: [{ label: "Cancel", value: "" }, { label: "Use key", value: "yes", primary: true }] });
        if (ok !== "yes") return;
        const k = inp.value.trim().replace(/^.*#(k=)?/, "");
        try { if (b64urlDecode(k).length < 16) throw 0; } catch { return toast("That doesn't look like a key."); }
        P.key = k; changed({ list: false }); renderSettings(); renderPeople();
      } }, "Use existing…"),
      h("button", { class: "btn small danger", onclick: async () => {
        const ok = await ask({ title: "Make a new key?", body: "Every NFC tag written with the old key will stop working once you publish with the new one. Only do this before writing tags.", buttons: [{ label: "Cancel", value: "" }, { label: "Make new key", value: "yes", danger: true }] });
        if (ok !== "yes") return;
        P.key = newMasterKey(); changed({ list: false }); renderSettings(); renderPeople();
      } }, "New key")));
}

// ---------- export / import ----------

function referencedMedia(config) {
  const ids = new Set();
  const walk = (v) => {
    if (!v) return;
    if (typeof v === "string") { if (config.media[v]) ids.add(v); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object") Object.values(v).forEach(walk);
  };
  config.slides.forEach(walk);
  return [...ids];
}

async function exportZip() {
  const btn = $("#export-btn");
  btn.disabled = true;
  btn.textContent = "Encrypting…";
  try {
    const keys = await importKeys(P.key);
    const config = structuredClone(P.config);
    const ids = referencedMedia(config);
    config.media = Object.fromEntries(ids.map((id) => [id, config.media[id]]));
    const files = [{ name: "content/card.enc", data: await encryptJSON(keys, config) }];
    let bytes = 0;
    for (const id of ids) {
      const blob = await mediaGet(id);
      if (!blob) continue;
      const data = await encryptBytes(keys, new Uint8Array(await blob.arrayBuffer()));
      bytes += data.length;
      files.push({ name: `content/media/${id}.enc`, data });
    }
    files.push({ name: "nfc-links.csv", data: linksCsv() });
    files.push({ name: "HOW-TO-PUBLISH.txt", data: publishHowTo(ids.length, bytes) });
    const t = new Date(), pad = (n) => String(n).padStart(2, "0");
    const stamp = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}`;
    download(makeZip(files), `card-content-${stamp}.zip`);
    toast(`Exported ${config.slides.length} slides and ${ids.length} files (${(bytes / 1e6).toFixed(1)} MB).`);
  } catch (err) {
    console.error(err);
    toast("Export failed: " + err.message, 7000);
  } finally {
    btn.disabled = false;
    btn.textContent = "Export";
  }
}

function publishHowTo(n, bytes) {
  return `Card content export (${new Date().toLocaleString()})
${P.config.slides.length} slides, ${n} media files, ${(bytes / 1e6).toFixed(1)} MB.

To publish:
  1. In the site repo, delete the old content/ folder.
  2. Copy the content/ folder from this zip into the repo root.
  3. git add -A content && git commit -m "Update card" && git push
  4. Wait a minute for GitHub Pages, then tap a tag to check.

nfc-links.csv has every person's link. Don't commit it (it contains the key);
it's in .gitignore.
`;
}

async function withKey(tryFn) {
  try { return await tryFn(P.key); } catch (e) { console.warn(e); }
  const inp = h("input", { placeholder: "Key or full NFC link" });
  const ok = await ask({ title: "Key needed", body: h("div", {}, h("p", { class: "hint" }, "This card was made with a different secret key. Paste the key (or any NFC link for it)."), inp), buttons: [{ label: "Cancel", value: "" }, { label: "Unlock", value: "yes", primary: true }] });
  if (ok !== "yes") return null;
  const k = inp.value.trim().replace(/^.*#(k=)?/, "");
  try {
    const r = await tryFn(k);
    P.key = k;
    return r;
  } catch {
    toast("That key didn't work.", 5000);
    return null;
  }
}

async function replaceProject(config, getMedia) {
  await mediaClear();
  let ok = 0;
  for (const [id, meta] of Object.entries(config.media || {})) {
    try {
      const bytes = await getMedia(id);
      await mediaSet(id, new Blob([bytes], { type: meta.type }));
      ok++;
    } catch (e) { console.warn("missing media", id, e); }
  }
  P.config = config;
  await kvSet("project", P);
  await hydrateMedia();
  sel = config.slides[0]?.id;
  renderAll();
  toast(`Loaded ${config.slides.length} slides and ${ok} files.`);
}

async function confirmReplace(what) {
  const ok = await ask({ title: `Open ${what}?`, body: "This replaces the card you're editing in this browser. (Export first if you want to keep it.)", buttons: [{ label: "Cancel", value: "" }, { label: "Open", value: "yes", primary: true }] });
  return ok === "yes";
}

async function loadFromSite() {
  if (!(await confirmReplace("the published card"))) return;
  const base = siteBase();
  let res;
  try { res = await fetch(new URL("content/card.enc", base), { cache: "no-cache" }); } catch { res = null; }
  if (!res?.ok) return toast(`Couldn't find a published card at ${base}content/. Check the site address in Settings.`, 7000);
  const buf = await res.arrayBuffer();
  const got = await withKey(async (k) => ({ keys: await importKeys(k), config: await decryptJSON(await importKeys(k), buf) }));
  if (!got) return;
  await replaceProject(got.config, async (id) => {
    const r = await fetch(new URL(`content/media/${id}.enc`, base));
    return decryptBytes(got.keys, await r.arrayBuffer());
  });
}

async function importZip(file) {
  let entries;
  try { entries = readZip(await file.arrayBuffer()); } catch (e) { return toast(e.message, 6000); }
  const card = entries["content/card.enc"];
  if (!card) return toast("That zip doesn't have content/card.enc in it.", 6000);
  if (!(await confirmReplace(file.name))) return;
  const got = await withKey(async (k) => ({ keys: await importKeys(k), config: await decryptJSON(await importKeys(k), card) }));
  if (!got) return;
  await replaceProject(got.config, (id) => decryptBytes(got.keys, entries[`content/media/${id}.enc`]));
}

// ---------- little UI helpers ----------

function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

let toastTimer = 0;
function toast(msg, ms = 3500) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

function ask({ title, body, buttons }) {
  const dlg = $("#modal");
  $("#modal-title").textContent = title;
  $("#modal-body").replaceChildren(typeof body === "string" ? h("p", {}, body) : body);
  $("#modal-actions").replaceChildren(...buttons.map((b) =>
    h("button", { class: "btn" + (b.primary ? " primary" : "") + (b.danger ? " danger-solid" : ""), value: b.value }, b.label)));
  dlg.returnValue = "";
  return new Promise((ok) => {
    dlg.onclose = () => ok(dlg.returnValue);
    dlg.showModal();
    $("input, textarea", $("#modal-body"))?.focus();
  });
}

boot();
