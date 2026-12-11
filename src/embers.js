// Burns a case file into embers: particles rise from a rectangle that chars from bottom to top.

export class Embers {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext("2d");
    this.p = [];
    this.running = false;
    const fit = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    addEventListener("resize", fit);
  }

  burn(rect) {
    const n = Math.min(260, Math.round((rect.width * rect.height) / 450));
    for (let i = 0; i < n; i++) {
      const delay = Math.random() * 700;
      // the burn line sweeps upward, so lower particles start earlier
      const y = rect.top + rect.height * (1 - delay / 700) + (Math.random() - 0.5) * 20;
      this.p.push({
        x: rect.left + Math.random() * rect.width, y,
        vx: (Math.random() - 0.5) * 0.9, vy: -(0.6 + Math.random() * 2.2),
        life: 0, max: 50 + Math.random() * 70, r: 0.8 + Math.random() * 2.6,
        delay, hue: 18 + Math.random() * 30,
      });
    }
    if (!this.running) { this.running = true; this.t0 = performance.now(); requestAnimationFrame((t) => this.tick(t)); }
  }

  tick(t) {
    const { ctx } = this;
    const dt = Math.min(32, t - (this.last || t));
    this.last = t;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalCompositeOperation = "lighter";
    for (const p of this.p) {
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.life += dt / 16;
      p.vy -= 0.015; p.vx += (Math.random() - 0.5) * 0.08;
      p.x += p.vx * (dt / 16); p.y += p.vy * (dt / 16);
      const k = 1 - p.life / p.max;
      if (k <= 0) continue;
      const light = 50 + 30 * k;
      ctx.fillStyle = `hsla(${p.hue}, 100%, ${light}%, ${k})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.4 + k), 0, Math.PI * 2); ctx.fill();
      if (p.r > 2.2) { ctx.fillStyle = `hsla(${p.hue}, 100%, 60%, ${k * 0.15})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 4, 0, Math.PI * 2); ctx.fill(); }
    }
    this.p = this.p.filter((p) => p.delay > 0 || p.life < p.max);
    ctx.globalCompositeOperation = "source-over";
    if (this.p.length) requestAnimationFrame((tt) => this.tick(tt));
    else { this.running = false; this.last = 0; ctx.clearRect(0, 0, innerWidth, innerHeight); }
  }
}
