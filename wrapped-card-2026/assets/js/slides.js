// Slide types, themes, animations and effects.
// Shared by the player (index.html) and the editor (edit/), so adding a new slide
// type here makes it show up in both. Each type has:
//   label, icon     shown in the editor
//   defaults()      starting fields for a new slide
//   fields          editor form schema (see edit/ for the field kinds)
//   render(s, ctx)  returns { el, onEnter?, waitsForInput? }

export const THEMES = {
  evergreen: { label: "Evergreen", bg: "#0d3b2e", fg: "#f6ecd9", accent: "#e8423f", accent2: "#f2c14e" },
  cranberry: { label: "Cranberry", bg: "#9b1b30", fg: "#fff3e2", accent: "#f2c14e", accent2: "#ffb3a7" },
  gold:      { label: "Gold",      bg: "#f2c14e", fg: "#10261d", accent: "#c3202f", accent2: "#0d3b2e" },
  snow:      { label: "Snow",      bg: "#f6efe3", fg: "#12352a", accent: "#d62f3a", accent2: "#6fae8f" },
  midnight:  { label: "Midnight",  bg: "#0f1b33", fg: "#f6ecd9", accent: "#f2c14e", accent2: "#e8423f" },
  mint:      { label: "Mint",      bg: "#b8e0c2", fg: "#12352a", accent: "#c3202f", accent2: "#f2c14e" },
  ocean:     { label: "Ocean",     bg: "#0e4d64", fg: "#f2f7f2", accent: "#ffb347", accent2: "#7fd1c7" },
};

export const ANIMATIONS = {
  rise:  "Rise up",
  pop:   "Pop",
  slide: "Slide in",
  blur:  "Blur in",
  drop:  "Drop",
  none:  "None",
};

export const EFFECTS = {
  shapes:   "Wrapped shapes",
  snow:     "Snow",
  confetti: "Confetti burst",
  twinkle:  "Twinkle lights",
  none:     "None",
};

// ---------- helpers ----------

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style" && typeof v === "object") {
      for (const [p, val] of Object.entries(v)) {
        if (p.startsWith("--")) el.style.setProperty(p, val);
        else el.style[p] = val;
      }
    }
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

// Animated element: --i controls the stagger order.
let animIndex = 0;
function a(tag, attrs, ...kids) {
  const el = h(tag, attrs, ...kids);
  el.classList.add("a");
  el.style.setProperty("--i", animIndex++);
  return el;
}

export function fmtNum(n) {
  const x = Number(n);
  if (!isFinite(x)) return String(n ?? "");
  return x.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// Seeded RNG so a slide's background shapes are the same every time.
function rng(seedStr) {
  let s = 0;
  for (const c of String(seedStr)) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SHAPES = [
  (c) => `<circle cx="50" cy="50" r="48" fill="${c}"/>`,
  (c) => `<path d="M2 50a48 48 0 0 1 96 0z" fill="${c}"/>`,
  (c) => `<circle cx="50" cy="50" r="38" fill="none" stroke="${c}" stroke-width="16"/>`,
  (c) => `<path d="M50 2l12 34 36 2-28 22 10 36-30-20-30 20 10-36L2 38l36-2z" fill="${c}"/>`,
  (c) => `<path d="M4 60c16-40 30 40 46 0s30 40 46 0" fill="none" stroke="${c}" stroke-width="12" stroke-linecap="round"/>`,
  (c) => `<rect x="10" y="10" width="80" height="80" rx="22" fill="${c}"/>`,
];

function shapesLayer(seed, theme) {
  const r = rng(seed);
  const layer = h("div", { class: "shapes", "aria-hidden": "true" });
  const colors = [theme.accent, theme.accent2];
  const n = 3 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const size = 90 + r() * 170;
    const shape = SHAPES[Math.floor(r() * SHAPES.length)];
    const wrap = h("div", {
      class: "shape",
      style: {
        width: size + "px",
        height: size + "px",
        // Keep shapes in the top and bottom bands so they don't sit behind text.
        left: (r() * 110 - 30).toFixed(1) + "%",
        top: (i % 2 ? 78 + r() * 18 : -22 + r() * 22).toFixed(1) + "%",
        animationDuration: (14 + r() * 16).toFixed(1) + "s",
        animationDelay: (-r() * 10).toFixed(1) + "s",
        opacity: 0.85,
      },
    });
    wrap.innerHTML = `<svg viewBox="0 0 100 100">${shape(colors[i % 2])}</svg>`;
    layer.append(wrap);
  }
  return layer;
}

function img(ctx, id, cls = "") {
  const url = id && ctx.mediaUrl(id);
  if (!url) return h("div", { class: "ph " + cls }, h("span", {}, "photo"));
  return h("img", { src: url, class: cls, alt: "", draggable: "false" });
}

function textBlock(ctx, s) {
  return [
    s.kicker && a("p", { class: "kicker" }, ctx.fill(s.kicker)),
    s.heading && a("h1", { class: "heading" }, ctx.fill(s.heading)),
    s.body && a("p", { class: "body" }, ctx.fill(s.body)),
  ];
}

// Count-up numbers: any element with data-count animates when the slide enters.
export function runCountUps(root, ms = 1400) {
  for (const el of root.querySelectorAll("[data-count]")) {
    const target = Number(el.dataset.count);
    if (!isFinite(target)) continue;
    const decimals = (String(el.dataset.count).split(".")[1] || "").length;
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = (target * e).toLocaleString("en-US", {
        minimumFractionDigits: p < 1 ? 0 : decimals,
        maximumFractionDigits: decimals,
      });
      if (p < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    el.textContent = "0";
    requestAnimationFrame(tick);
  }
}

// ---------- slide types ----------

const recapFields = [
  { key: "recap", label: "Show on recap card", kind: "checkbox" },
  { key: "recapLabel", label: "Recap label (short)", kind: "text", placeholder: "ocean swims" },
];

export const SLIDE_TYPES = {
  intro: {
    label: "Intro",
    icon: "👋",
    defaults: () => ({ kicker: "{year} Wrapped", heading: "Hey {name}.", body: "Here's what our year looked like.", photo: "" }),
    fields: [
      { key: "kicker", label: "Small top line", kind: "text" },
      { key: "heading", label: "Heading", kind: "text", hint: "{name} becomes the recipient's name" },
      { key: "body", label: "Body", kind: "textarea" },
      { key: "photo", label: "Photo (optional)", kind: "photo" },
    ],
    render(s, ctx) {
      const el = h("div", { class: "layout layout-intro" },
        s.photo && a("div", { class: "intro-photo" }, img(ctx, s.photo)),
        ...textBlock(ctx, s));
      return { el };
    },
  },

  text: {
    label: "Big statement",
    icon: "💬",
    defaults: () => ({ kicker: "", heading: "2026 was the year we finally learned to surf.", body: "Sort of." }),
    fields: [
      { key: "kicker", label: "Small top line", kind: "text" },
      { key: "heading", label: "Statement", kind: "textarea" },
      { key: "body", label: "Follow-up line", kind: "text" },
    ],
    render(s, ctx) {
      return { el: h("div", { class: "layout layout-text" }, ...textBlock(ctx, s)) };
    },
  },

  stat: {
    label: "Big stat",
    icon: "🔢",
    defaults: () => ({ kicker: "This year we got in the ocean", value: 47, prefix: "", suffix: "", label: "times", caption: "Mostly at Swami's. Mostly cold.", photo: "", recap: true, recapLabel: "ocean swims" }),
    fields: [
      { key: "kicker", label: "Lead-in", kind: "text" },
      { key: "value", label: "Number", kind: "number" },
      { key: "prefix", label: "Before number", kind: "text", placeholder: "$", half: true },
      { key: "suffix", label: "After number", kind: "text", placeholder: "%", half: true },
      { key: "label", label: "Label under number", kind: "text" },
      { key: "caption", label: "Caption", kind: "textarea" },
      { key: "photo", label: "Background photo (optional)", kind: "photo" },
      ...recapFields,
    ],
    render(s, ctx) {
      const el = h("div", { class: "layout layout-stat" + (s.photo ? " has-photo" : "") },
        s.photo && h("div", { class: "stat-photo" }, img(ctx, s.photo)),
        s.kicker && a("p", { class: "kicker" }, ctx.fill(s.kicker)),
        a("div", { class: "big-number" },
          s.prefix && h("span", { class: "affix" }, s.prefix),
          h("span", { "data-count": s.value }, fmtNum(s.value)),
          s.suffix && h("span", { class: "affix" }, s.suffix)),
        s.label && a("p", { class: "stat-label" }, ctx.fill(s.label)),
        s.caption && a("p", { class: "body" }, ctx.fill(s.caption)));
      return { el };
    },
  },

  photo: {
    label: "Photos",
    icon: "📸",
    defaults: () => ({ kicker: "", layout: "polaroids", photos: [], caption: "Our favorite day of the year." }),
    fields: [
      { key: "kicker", label: "Small top line", kind: "text" },
      { key: "layout", label: "Layout", kind: "select", options: { single: "Single (full bleed)", polaroids: "Polaroid stack", grid: "Grid", duo: "Side by side" } },
      { key: "photos", label: "Photos", kind: "photos", max: 6 },
      { key: "caption", label: "Caption", kind: "textarea" },
    ],
    render(s, ctx) {
      const photos = (s.photos || []).filter(Boolean);
      const layout = s.layout || "polaroids";
      let gallery;
      if (layout === "single") {
        gallery = a("div", { class: "g-single" }, img(ctx, photos[0]));
      } else if (layout === "polaroids") {
        const r = rng(s.id || "p");
        const list = (photos.length ? photos : [""]).slice(0, 4);
        const mid = (list.length - 1) / 2;
        gallery = h("div", { class: "g-polaroids" },
          ...list.map((p, i) =>
            a("figure", { class: "polaroid", style: {
              "--rot": ((i - mid) * 7 + (r() - 0.5) * 6).toFixed(1) + "deg",
              "--dx": ((i - mid) * 52 + (r() - 0.5) * 14).toFixed(0) + "px",
              "--dy": (Math.abs(i - mid) * 14).toFixed(0) + "px",
              zIndex: i } }, img(ctx, p))));
      } else {
        gallery = h("div", { class: layout === "duo" ? "g-duo" : "g-grid", "data-n": Math.min(photos.length || 1, 6) },
          ...(photos.length ? photos : [""]).slice(0, layout === "duo" ? 2 : 6).map((p) => a("div", { class: "tile" }, img(ctx, p))));
      }
      const el = h("div", { class: "layout layout-photo layout-photo-" + layout },
        s.kicker && a("p", { class: "kicker" }, ctx.fill(s.kicker)),
        gallery,
        s.caption && a("p", { class: "caption" }, ctx.fill(s.caption)));
      return { el };
    },
  },

  list: {
    label: "Top 5 list",
    icon: "🏆",
    defaults: () => ({
      kicker: "Martha's top books",
      heading: "She read 31 of them.",
      items: [
        { title: "Book one", sub: "Author", photo: "" },
        { title: "Book two", sub: "Author", photo: "" },
        { title: "Book three", sub: "Author", photo: "" },
        { title: "Book four", sub: "Author", photo: "" },
        { title: "Book five", sub: "Author", photo: "" },
      ],
    }),
    fields: [
      { key: "kicker", label: "Small top line", kind: "text" },
      { key: "heading", label: "Heading", kind: "text" },
      { key: "items", label: "Items (top to bottom)", kind: "items", max: 5 },
    ],
    render(s, ctx) {
      const items = (s.items || []).slice(0, 5);
      const el = h("div", { class: "layout layout-list" },
        s.kicker && a("p", { class: "kicker" }, ctx.fill(s.kicker)),
        s.heading && a("h1", { class: "heading small" }, ctx.fill(s.heading)),
        h("ol", { class: "rank" }, ...items.map((it, i) =>
          a("li", {},
            h("span", { class: "rank-n" }, i + 1),
            it.photo ? h("span", { class: "rank-img" }, img(ctx, it.photo)) : null,
            h("span", { class: "rank-text" },
              h("span", { class: "rank-title" }, ctx.fill(it.title || "")),
              it.sub && h("span", { class: "rank-sub" }, ctx.fill(it.sub)))))));
      return { el };
    },
  },

  guess: {
    label: "Guess the number",
    icon: "🤔",
    defaults: () => ({ question: "How many jobs did we apply to this year?", answer: 63, mode: "choices", choices: "", min: 0, max: 150, unit: "applications", right: "Nailed it.", wrong: "Not quite!", after: "And it worked out.", recap: true, recapLabel: "job applications" }),
    fields: [
      { key: "question", label: "Question", kind: "textarea" },
      { key: "answer", label: "Answer", kind: "number" },
      { key: "unit", label: "Unit shown after reveal", kind: "text" },
      { key: "mode", label: "How they guess", kind: "select", options: { choices: "Multiple choice", slider: "Slider" } },
      { key: "choices", label: "Choices (comma separated, blank = auto)", kind: "text", showIf: (s) => s.mode !== "slider" },
      { key: "min", label: "Slider min", kind: "number", half: true, showIf: (s) => s.mode === "slider" },
      { key: "max", label: "Slider max", kind: "number", half: true, showIf: (s) => s.mode === "slider" },
      { key: "right", label: "If they get it", kind: "text", half: true },
      { key: "wrong", label: "If they miss", kind: "text", half: true },
      { key: "after", label: "Line after the reveal", kind: "text" },
      ...recapFields,
    ],
    render(s, ctx) {
      const answer = Number(s.answer) || 0;
      const reveal = h("div", { class: "reveal" });
      const showReveal = (guess) => {
        const close = s.mode === "slider"
          ? Math.abs(guess - answer) <= Math.max(1, Math.abs(answer) * 0.1)
          : guess === answer;
        reveal.replaceChildren(
          h("p", { class: "verdict " + (close ? "yes" : "no") }, close ? (s.right || "Yes!") : (s.wrong || "Nope!")),
          h("div", { class: "big-number" }, h("span", { "data-count": answer }, fmtNum(answer))),
          s.unit && h("p", { class: "stat-label" }, ctx.fill(s.unit)),
          s.after && h("p", { class: "body" }, ctx.fill(s.after)));
        el.classList.add("answered");
        runCountUps(reveal, 1100);
        ctx.resume(4500);
      };

      let input;
      if (s.mode === "slider") {
        const min = Number(s.min ?? 0), max = Number(s.max ?? (answer * 3 || 10));
        const out = h("output", { class: "slider-val" }, fmtNum(Math.round((min + max) / 2)));
        const range = h("input", { type: "range", min, max, value: Math.round((min + max) / 2), class: "interactive",
          oninput: () => (out.textContent = fmtNum(range.value)) });
        input = a("div", { class: "guess-slider" }, out, range,
          h("button", { class: "btn interactive", onclick: () => showReveal(Number(range.value)) }, "Lock it in"));
      } else {
        let choices = String(s.choices || "").split(",").map((x) => x.trim()).filter((x) => x !== "" && isFinite(Number(x))).map(Number);
        if (!choices.length) choices = autoChoices(answer, s.id);
        if (!choices.includes(answer)) choices[choices.length - 1] = answer, choices.sort((x, y) => x - y);
        input = a("div", { class: "choices" }, ...choices.map((c) =>
          h("button", { class: "btn choice interactive", onclick: () => showReveal(c) }, fmtNum(c))));
      }

      const el = h("div", { class: "layout layout-guess" },
        a("p", { class: "kicker" }, "Guess"),
        a("h1", { class: "heading small" }, ctx.fill(s.question)),
        h("div", { class: "guess-input" }, input),
        reveal);
      return { el, waitsForInput: true };
    },
  },

  recap: {
    label: "Recap card",
    icon: "🧾",
    defaults: () => ({ heading: "Our 2026 Wrapped", photo: "" }),
    fields: [
      { key: "heading", label: "Heading", kind: "text" },
      { key: "photo", label: "Photo", kind: "photo" },
      { key: "_note", kind: "note", text: "Pulls in every Big stat and Guess slide marked \"Show on recap card\" (up to 6)." },
    ],
    render(s, ctx) {
      const stats = recapStats(ctx.visibleSlides).slice(0, 6);
      const el = h("div", { class: "layout layout-recap" },
        a("div", { class: "recap-card" },
          h("div", { class: "recap-top" },
            s.photo ? h("div", { class: "recap-photo" }, img(ctx, s.photo)) : null,
            h("h2", {}, ctx.fill(s.heading || "Our Wrapped"))),
          h("div", { class: "recap-grid" }, ...stats.map((st) =>
            h("div", { class: "recap-stat" },
              h("span", { class: "v" }, (st.prefix || "") + fmtNum(st.value) + (st.suffix || "")),
              h("span", { class: "l" }, ctx.fill(st.label))))),
          h("p", { class: "recap-from" }, ctx.fill("Love, {from}"))),
        a("button", { class: "btn interactive", onclick: () => ctx.saveRecap(s, stats) }, "Save image"));
      return { el };
    },
  },

  outro: {
    label: "Merry Christmas",
    icon: "🎄",
    defaults: () => ({ heading: "Merry Christmas, {name}.", note: "Thanks for being part of our year. We can't wait to see you in 2027.", signature: "Love, {from}", showReply: true, showReplay: true }),
    fields: [
      { key: "heading", label: "Heading", kind: "text" },
      { key: "note", label: "Personal note", kind: "textarea" },
      { key: "signature", label: "Sign-off", kind: "text" },
      { key: "showReply", label: "Show reply buttons", kind: "checkbox" },
      { key: "showReplay", label: "Show replay button", kind: "checkbox" },
    ],
    render(s, ctx) {
      const r = ctx.config.reply || {};
      const msg = encodeURIComponent(ctx.fill(r.message || "Merry Christmas!"));
      const el = h("div", { class: "layout layout-outro" },
        a("h1", { class: "heading" }, ctx.fill(s.heading)),
        s.note && a("p", { class: "body" }, ctx.fill(s.note)),
        s.signature && a("p", { class: "signature" }, ctx.fill(s.signature)),
        a("div", { class: "actions" },
          s.showReply && r.phone && h("a", { class: "btn interactive", href: `sms:${r.phone}${/iPhone|iPad/.test(navigator.userAgent) ? "&" : "?"}body=${msg}` }, "Text us"),
          s.showReply && r.email && h("a", { class: "btn interactive", href: `mailto:${r.email}?subject=${encodeURIComponent("Merry Christmas!")}&body=${msg}` }, "Email us"),
          s.showReplay && h("button", { class: "btn ghost interactive", onclick: () => ctx.replay() }, "Watch again")));
      return { el };
    },
  },
};

function autoChoices(answer, seed) {
  const r = rng(seed || "g");
  const nice = (x) => {
    if (Math.abs(x) < 20) return Math.round(x);
    const mag = Math.pow(10, Math.floor(Math.log10(Math.abs(x))) - 1);
    return Math.round(x / mag) * mag;
  };
  const set = new Set([answer]);
  const factors = [0.4, 0.6, 1.5, 2.2, 3];
  while (set.size < 4) {
    const f = factors.splice(Math.floor(r() * factors.length), 1)[0] ?? (1 + set.size);
    const v = nice(answer * f) || set.size;
    if (v !== answer) set.add(v);
  }
  return [...set].sort((x, y) => x - y);
}

export function recapStats(slides) {
  return slides
    .filter((s) => s.recap && (s.type === "stat" || s.type === "guess"))
    .map((s) => ({
      value: s.type === "stat" ? s.value : s.answer,
      prefix: s.type === "stat" ? s.prefix : "",
      suffix: s.type === "stat" ? s.suffix : "",
      label: s.recapLabel || s.label || s.unit || "",
    }));
}

// Build the full slide element (background, shapes, content).
export function buildSlide(s, ctx) {
  animIndex = 0;
  const def = SLIDE_TYPES[s.type];
  const d = ctx.config.defaults || {};
  const theme = THEMES[s.theme || d.theme] || THEMES.evergreen;
  const anim = s.animation || d.animation || "rise";
  const effect = s.effect || d.effect || "shapes";
  const root = h("section", {
    class: `slide type-${s.type}`,
    "data-anim": anim,
    style: { "--bg": theme.bg, "--fg": theme.fg, "--accent": theme.accent, "--accent2": theme.accent2 },
  });
  if (effect === "shapes") root.append(shapesLayer(s.id || s.type, theme));
  let out;
  try {
    out = def ? def.render(s, ctx) : { el: h("div", { class: "layout" }, "Unknown slide type: " + s.type) };
  } catch (err) {
    console.error(err);
    out = { el: h("div", { class: "layout" }, h("p", { class: "body" }, "This slide has an error: " + err.message)) };
  }
  root.append(out.el);
  return { root, effect, theme, ...out };
}
