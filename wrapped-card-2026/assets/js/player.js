import { importKeys, decryptJSON, decryptBytes } from "./crypto.js";
import { buildSlide, runCountUps, THEMES, fmtNum } from "./slides.js";
import { Effects } from "./effects.js";

const $ = (s) => document.querySelector(s);
const stage = $("#stage");
const slidesEl = $("#slides");
const barsEl = $("#bars");
const giftEl = $("#gift");
const muteBtn = $("#mute");
const fx = new Effects($("#fx"));

const params = new URLSearchParams(location.search);
const IS_PREVIEW = params.has("preview");

const S = {
  config: null,
  recipient: null,
  slides: [],
  idx: -1,
  media: {},          // id -> object URL
  cur: null,          // current built slide
  elapsed: 0,
  duration: 6000,
  playing: false,
  held: false,
  waiting: false,     // guess slide waiting for input
  muted: false,
  track: null,        // { id, audio }
  started: false,
};

// ---------- boot ----------

if (IS_PREVIEW) {
  document.body.classList.add("preview");
  addEventListener("message", (e) => {
    if (e.origin !== location.origin) return;
    const m = e.data || {};
    if (m.type === "load") loadPreview(m);
    if (m.type === "play") { S.playing = !!m.on; }
    if (m.type === "ping") parent.postMessage({ type: "player-ready" }, location.origin);
  });
  parent.postMessage({ type: "player-ready" }, location.origin);
} else {
  boot().catch((err) => {
    console.error(err);
    showLocked("Hmm, this card couldn't be opened. Try tapping the tag again.");
  });
}

async function boot() {
  const code = (params.get("c") || "").trim().toLowerCase();
  const key = location.hash.replace(/^#(k=)?/, "");
  if (!key) return showLocked();

  setGiftStatus("Unwrapping…");
  const keys = await importKeys(key);
  const res = await fetch("content/card.enc", { cache: "no-cache" });
  if (!res.ok) throw new Error("card.enc missing");
  const config = await decryptJSON(keys, await res.arrayBuffer());

  setup(config, code);
  $("#gift-name").textContent = S.recipient.name;
  document.title = fill(config.title || "Wrapped");

  // Decrypt only the media this recipient will see.
  const ids = neededMedia();
  let done = 0;
  await Promise.all(ids.map(async (id) => {
    const meta = config.media[id] || {};
    try {
      const r = await fetch(`content/media/${id}.enc`);
      const bytes = await decryptBytes(keys, await r.arrayBuffer());
      S.media[id] = URL.createObjectURL(new Blob([bytes], { type: meta.type || "application/octet-stream" }));
    } catch (e) { console.warn("media failed", id, e); }
    done++;
    setGiftStatus(`Unwrapping… ${Math.round((done / ids.length) * 100)}%`);
  }));
  await preloadImages();
  setGiftStatus("Tap to unwrap");
  giftEl.classList.add("ready");
}

function setup(config, code) {
  S.config = config;
  const rec = (config.recipients || []).find((r) => r.code?.toLowerCase() === code);
  S.recipient = rec || { name: config.fallbackName || "friend", group: null };
  S.slides = (config.slides || []).filter((s) => !s.hidden && visibleTo(s, S.recipient));
  buildBars();
  muteBtn.hidden = !S.slides.some((s) => s.audio?.mode === "play" && s.audio.media);
}

function visibleTo(slide, rec) {
  const g = slide.groups || [];
  return g.length === 0 || (rec.group && g.includes(rec.group));
}

function neededMedia() {
  const ids = new Set();
  const walk = (v) => {
    if (!v) return;
    if (typeof v === "string" && S.config.media?.[v]) ids.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object") Object.values(v).forEach(walk);
  };
  S.slides.forEach(walk);
  return [...ids];
}

function preloadImages() {
  const imgs = Object.entries(S.media)
    .filter(([id]) => (S.config.media[id]?.type || "").startsWith("image/"))
    .map(([, url]) => new Promise((ok) => { const i = new Image(); i.onload = i.onerror = ok; i.src = url; }));
  return Promise.all(imgs);
}

function showLocked(msg) {
  giftEl.hidden = true;
  $("#locked").hidden = false;
  if (msg) $("#locked p").textContent = msg;
}

function setGiftStatus(t) { $("#gift-status").textContent = t; }

// ---------- preview mode (editor iframe) ----------

function loadPreview(m) {
  stopAudio(true);
  S.media = m.media || {};
  setup(m.config, m.code || "");
  giftEl.hidden = true;
  S.started = true;
  S.playing = !!m.autoplay;
  let i = S.slides.findIndex((s) => s.id === m.startId);
  if (i < 0 && m.startId) {
    // Slide is hidden for this audience: show it anyway so the editor can see it.
    const s = (m.config.slides || []).find((x) => x.id === m.startId);
    if (s) { S.slides = [s]; buildBars(); i = 0; }
  }
  go(Math.max(0, i), true);
}

// ---------- template ----------

function fill(t) {
  const c = S.config || {};
  return String(t ?? "")
    .replace(/\{name\}/g, S.recipient?.name || "friend")
    .replace(/\{from\}/g, c.from || "")
    .replace(/\{year\}/g, c.year || new Date().getFullYear());
}

const ctx = {
  get config() { return S.config; },
  get visibleSlides() { return S.slides; },
  fill,
  mediaUrl: (id) => S.media[id],
  resume: (ms) => {
    S.waiting = false;
    S.duration = S.elapsed + ms;
  },
  replay: () => { go(0, true); S.playing = !IS_PREVIEW || S.playing; },
  saveRecap,
};

// ---------- navigation ----------

function buildBars() {
  barsEl.replaceChildren(...S.slides.map(() => {
    const b = document.createElement("div");
    b.className = "bar";
    b.innerHTML = "<i></i>";
    return b;
  }));
}

function go(i, force) {
  if (!S.slides.length) return;
  i = Math.max(0, Math.min(S.slides.length - 1, i));
  if (i === S.idx && !force) return;
  const prev = S.cur;
  S.idx = i;
  const s = S.slides[i];
  const built = buildSlide(s, ctx);
  S.cur = built;

  if (prev) {
    prev.root.classList.add("leaving");
    setTimeout(() => prev.root.remove(), 450);
  }
  slidesEl.append(built.root);
  stage.style.setProperty("--bg", built.theme.bg);
  stage.style.setProperty("--fg", built.theme.fg);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    built.root.classList.add("play");
    runCountUps(built.root);
  }));
  fx.set(built.effect, built.theme);

  const d = S.config.defaults || {};
  S.duration = (Number(s.duration) || Number(d.duration) || 6) * 1000;
  S.elapsed = 0;
  S.waiting = !!built.waitsForInput;
  updateBars();
  applyAudio();
}

function next() {
  if (S.idx < S.slides.length - 1) go(S.idx + 1);
  else { S.elapsed = S.duration; updateBars(); }
}
function prev() {
  if (S.elapsed > 1500 || S.idx === 0) go(S.idx, true);
  else go(S.idx - 1);
}

function updateBars() {
  const bars = barsEl.children;
  for (let k = 0; k < bars.length; k++) {
    const p = k < S.idx ? 1 : k > S.idx ? 0 : Math.min(1, S.elapsed / S.duration);
    bars[k].firstChild.style.transform = `scaleX(${p})`;
  }
}

let last = performance.now();
function loop(now) {
  const dt = now - last;
  last = now;
  if (S.started && S.playing && !S.held && !S.waiting && !document.hidden) {
    S.elapsed += dt;
    if (S.elapsed >= S.duration) next();
    updateBars();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Tap left third = back, elsewhere = forward, hold = pause.
let downAt = 0, holdTimer = 0;
stage.addEventListener("pointerdown", (e) => {
  if (!S.started || e.target.closest(".interactive, #mute, a, button, input")) return;
  downAt = performance.now();
  holdTimer = setTimeout(() => { S.held = true; stage.classList.add("held"); }, 220);
});
stage.addEventListener("pointerup", (e) => {
  if (!S.started || !downAt) return;
  clearTimeout(holdTimer);
  const wasHeld = S.held;
  S.held = false;
  stage.classList.remove("held");
  downAt = 0;
  if (wasHeld) return;
  const r = stage.getBoundingClientRect();
  if (e.clientX - r.left < r.width * 0.33) prev(); else next();
  $("#hint").classList.add("gone");
});
stage.addEventListener("pointercancel", () => { clearTimeout(holdTimer); S.held = false; downAt = 0; stage.classList.remove("held"); });
addEventListener("keydown", (e) => {
  if (!S.started) return;
  if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); next(); }
  if (e.key === "ArrowLeft") prev();
});

giftEl.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") giftEl.click(); });
giftEl.addEventListener("click", () => {
  if (!giftEl.classList.contains("ready") || S.started) return;
  giftEl.classList.add("open");
  S.started = true;
  S.playing = true;
  unlockAudio();
  setTimeout(() => { giftEl.hidden = true; }, 900);
  setTimeout(() => go(0, true), 350);
});

// ---------- audio ----------
// Each slide's audio rule: continue (default), play <media>, or stop.
// The track for slide i is the last play/stop rule at or before i, so skipping
// backward and forward always lands on the right song.

function unlockAudio() {
  // iOS needs a play() inside the tap handler before later play() calls work.
  const a = new Audio();
  a.muted = true;
  a.play().catch(() => {});
}

function effectiveTrack(i) {
  for (let k = i; k >= 0; k--) {
    const au = S.slides[k].audio;
    if (au?.mode === "stop") return null;
    if (au?.mode === "play" && au.media) return { id: au.media, loop: au.loop !== false, vol: au.volume ?? 0.8 };
  }
  return null;
}

function applyAudio() {
  if (!S.started) return;
  const want = effectiveTrack(S.idx);
  if (want?.id === S.track?.id) return;
  stopAudio();
  if (!want || !S.media[want.id]) return;
  const audio = new Audio(S.media[want.id]);
  audio.loop = want.loop;
  audio.volume = 0;
  audio.muted = S.muted;
  audio.play().catch(() => {});
  fade(audio, want.vol, 600);
  S.track = { id: want.id, audio };
}

function stopAudio(now) {
  if (!S.track) return;
  const a = S.track.audio;
  S.track = null;
  if (now) { a.pause(); return; }
  fade(a, 0, 500, () => a.pause());
}

function fade(audio, to, ms, done) {
  const from = audio.volume, t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / ms);
    audio.volume = Math.min(1, Math.max(0, from + (to - from) * p));
    if (p < 1) requestAnimationFrame(step); else done?.();
  };
  requestAnimationFrame(step);
}

muteBtn.addEventListener("click", () => {
  S.muted = !S.muted;
  if (S.track) S.track.audio.muted = S.muted;
  muteBtn.classList.toggle("muted", S.muted);
  muteBtn.setAttribute("aria-label", S.muted ? "Unmute" : "Mute");
});

document.addEventListener("visibilitychange", () => {
  if (!S.track) return;
  if (document.hidden) S.track.audio.pause(); else S.track.audio.play().catch(() => {});
});

// ---------- recap image ----------

async function saveRecap(slide, stats) {
  const theme = THEMES[slide.theme || S.config.defaults?.theme] || THEMES.evergreen;
  const W = 1080, H = 1920;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  await document.fonts.ready;
  const font = (w, px) => `${w} ${px}px "Bricolage Grotesque", system-ui, sans-serif`;

  g.fillStyle = theme.bg; g.fillRect(0, 0, W, H);
  // A couple of big shapes, Wrapped style.
  g.fillStyle = theme.accent; g.beginPath(); g.arc(W * 0.95, H * 0.08, 260, 0, 7); g.fill();
  g.fillStyle = theme.accent2; g.beginPath(); g.arc(W * 0.02, H * 0.97, 300, 0, 7); g.fill();

  let y = 150;
  if (slide.photo && S.media[slide.photo]) {
    const img = await loadImg(S.media[slide.photo]);
    const bw = 720, bh = 720, bx = (W - bw) / 2;
    g.save();
    roundRect(g, bx, y, bw, bh, 48); g.clip();
    const sc = Math.max(bw / img.width, bh / img.height);
    g.drawImage(img, bx + (bw - img.width * sc) / 2, y + (bh - img.height * sc) / 2, img.width * sc, img.height * sc);
    g.restore();
    y += bh + 90;
  } else y += 120;

  g.fillStyle = theme.fg; g.textAlign = "center"; g.textBaseline = "alphabetic";
  g.font = font(800, 84);
  g.fillText(fill(slide.heading || "Our Wrapped"), W / 2, y);
  y += 90;

  const cols = 2, cw = 440, ch = 200, gx = (W - cols * cw - 40) / 2;
  stats.forEach((st, i) => {
    const cx = gx + (i % cols) * (cw + 40), cy = y + Math.floor(i / cols) * (ch + 30);
    g.textAlign = "left";
    g.fillStyle = theme.accent2 === theme.bg ? theme.accent : theme.accent2;
    g.font = font(800, 104);
    g.fillText((st.prefix || "") + fmtNum(st.value) + (st.suffix || ""), cx, cy + 100);
    g.fillStyle = theme.fg;
    g.font = font(500, 40);
    g.fillText(fill(st.label), cx, cy + 160);
  });

  g.textAlign = "center"; g.fillStyle = theme.fg; g.font = font(600, 46);
  g.fillText(fill("Love, {from}"), W / 2, H - 110);

  const blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
  const file = new File([blob], "our-wrapped.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch { /* cancelled */ }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
}

function loadImg(src) {
  return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
