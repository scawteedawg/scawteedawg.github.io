// Canvas background effects: snow, confetti, twinkle. ("shapes" is DOM, in slides.js.)

export class Effects {
  constructor(canvas) {
    this.c = canvas;
    this.g = canvas.getContext("2d");
    this.parts = [];
    this.mode = "none";
    this.colors = ["#fff"];
    this.running = false;
    this.resize();
    addEventListener("resize", () => this.resize());
  }

  resize() {
    const r = this.c.getBoundingClientRect();
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.w = r.width || 360;
    this.h = r.height || 640;
    this.c.width = this.w * this.dpr;
    this.c.height = this.h * this.dpr;
  }

  set(mode, theme) {
    this.resize();
    this.mode = mode;
    this.colors = [theme.fg, theme.accent, theme.accent2];
    this.parts = [];
    const { w, h } = this;
    if (mode === "snow") {
      for (let i = 0; i < 90; i++) this.parts.push({ x: Math.random() * w, y: Math.random() * h, r: 1 + Math.random() * 3, vy: 0.3 + Math.random() * 0.9, ph: Math.random() * 6 });
    } else if (mode === "confetti") {
      for (let i = 0; i < 140; i++) this.parts.push({
        x: w / 2 + (Math.random() - 0.5) * 40, y: h * 0.45,
        vx: (Math.random() - 0.5) * 11, vy: -4 - Math.random() * 9,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3,
        s: 5 + Math.random() * 6, col: this.colors[i % 3],
      });
    } else if (mode === "twinkle") {
      for (let i = 0; i < 45; i++) this.parts.push({ x: Math.random() * w, y: Math.random() * h, r: 1.5 + Math.random() * 2.5, ph: Math.random() * 6, sp: 0.02 + Math.random() * 0.05, col: this.colors[1 + (i % 2)] });
    }
    if (!this.running && mode !== "none" && mode !== "shapes") {
      this.running = true;
      requestAnimationFrame(() => this.frame());
    }
  }

  frame() {
    const { g, w, h, dpr } = this;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (this.mode === "snow") {
      g.fillStyle = this.colors[0];
      g.globalAlpha = 0.8;
      for (const p of this.parts) {
        p.y += p.vy; p.ph += 0.02; p.x += Math.sin(p.ph) * 0.4;
        if (p.y > h + 5) { p.y = -5; p.x = Math.random() * w; }
        g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill();
      }
    } else if (this.mode === "confetti") {
      g.globalAlpha = 1;
      for (const p of this.parts) {
        p.vy += 0.22; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
        g.fillStyle = p.col; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        g.restore();
      }
      this.parts = this.parts.filter((p) => p.y < h + 20);
    } else if (this.mode === "twinkle") {
      for (const p of this.parts) {
        p.ph += p.sp;
        g.globalAlpha = 0.25 + 0.75 * Math.abs(Math.sin(p.ph));
        g.fillStyle = p.col;
        g.shadowColor = p.col; g.shadowBlur = 8;
        g.beginPath(); g.arc(p.x, p.y, p.r, 0, 7); g.fill();
      }
      g.shadowBlur = 0;
    }
    g.globalAlpha = 1;
    if (this.mode === "none" || this.mode === "shapes" || (this.mode === "confetti" && !this.parts.length)) {
      g.clearRect(0, 0, w, h);
      this.running = false;
      return;
    }
    requestAnimationFrame(() => this.frame());
  }
}
