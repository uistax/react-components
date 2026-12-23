"use client";
/* eslint-disable */ // The moving state lives in refs on purpose, so a frame never renders React.
/**
 * Pour. Split a total between things by pouring one glass into another.
 * What leaves one glass lands in the next, so the total is always right.
 */
import * as React from "react";
import {
  HIDDEN, TOKENS, clamp, cx, lerp, mix, pull, rgba, rnd, shade, smooth, spring, steps, useIsoEffect, useReset, useStage, useValue, wobble,
  type RGB, type Spring, type Stage, hold,
} from "./parts-core";

export interface PourItem {
  id: string;
  label: string;
  /** This glass never goes under / over these amounts. */
  min?: number;
  max?: number;
}
export type PourValue = Record<string, number>;

export interface PourProps {
  items: PourItem[];
  /** What all glasses hold together. */
  total?: number;
  /** Amounts settle on this step. */
  step?: number;
  value?: PourValue;
  defaultValue?: PourValue;
  onChange?: (value: PourValue) => void;
  /** Adds one hidden field per item: `name[id]`. */
  name?: string;
  label?: string;
  /** Language of numbers and dates. Give the same one on server and client. */
  locale?: string;
  /** How a value is written, for example `{ style: "currency", currency: "EUR" }`. Default: percent of the total. */
  format?: Intl.NumberFormatOptions;
  /** A second line under each value. */
  detail?: (value: number, item: PourItem) => React.ReactNode;
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
  className?: string;
  style?: React.CSSProperties;
}

/* ---------- rules ---------- */

/** Round every amount to the step and keep the sum exact. The biggest leftovers get the odd steps. */
export function settle(raw: number[], total: number, step = 1): number[] {
  if (!raw.length) return [];
  const units = Math.round(total / step);
  const sum = raw.reduce((a, b) => a + Math.max(0, b), 0) || 1;
  const want = raw.map((v) => (Math.max(0, v) / sum) * units);
  const out = want.map((v) => Math.floor(v + 1e-9));
  let left = units - out.reduce((a, b) => a + b, 0);
  const order = want.map((v, i) => [v - Math.floor(v + 1e-9), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let i = 0; left > 0; i = (i + 1) % order.length, left--) out[order[i][1]]++;
  return out.map((v) => +(v * step).toFixed(6));
}

/** Move up to `amount` from one to the other, inside both limits. */
export function transfer(v: number[], from: number, to: number, amount: number, min: number[], max: number[]): number {
  if (from === to) return 0;
  const n = clamp(amount, 0, Math.max(0, Math.min(v[from] - min[from], max[to] - v[to])));
  v[from] -= n;
  v[to] += n;
  return n;
}

type P = [number, number];
const areaOf = (p: P[]) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return Math.abs(a / 2);
};
/** The part of a convex shape under a line. `n` points up, `s` is the height of the line. */
const under = (poly: P[], n: P, s: number) => {
  const out: P[] = [];
  const cut: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = a[0] * n[0] + a[1] * n[1] - s;
    const db = b[0] * n[0] + b[1] * n[1] - s;
    if (da <= 0) out.push(a);
    if (da < 0 !== db < 0) {
      const t = da / (da - db);
      const c: P = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      out.push(c);
      cut.push(c);
    }
  }
  return { out, cut };
};
/** Where the surface lies when this much liquid is in a tilted glass. */
export const surface = (poly: P[], n: P, area: number) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of poly) {
    const d = p[0] * n[0] + p[1] * n[1];
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  for (let i = 0; i < 20; i++) {
    const m = (lo + hi) / 2;
    if (areaOf(under(poly, n, m).out) < area) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
};

/* ---------- the glasses ---------- */

interface Glass {
  x: Spring;
  y: Spring;
  tilt: Spring;
  lean: Spring; // the surface against the glass
  wave: number;
  vol: number;
  held: boolean;
  ax: number;
  /** Air stirred in, 0..1. */
  foam: number;
}
interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  to: number;
  amount: number;
  /** Joined to the slice before it. */
  join: boolean;
}
const SIZES = { sm: 62, md: 96, lg: 150 };

export function Pour({
  items, total = 100, step = 1, value, defaultValue, onChange, name, label = "Split the total", locale = "en", format, detail,
  size = "md", disabled, readOnly, error, className, style,
}: PourProps) {
  const uid = React.useId();
  const n = items.length;
  const even = React.useMemo(() => {
    const v = settle(items.map(() => 1), total, step);
    return Object.fromEntries(items.map((it, i) => [it.id, v[i]]));
  }, []);
  const [now, setNow, latest] = useValue<PourValue>(value, defaultValue ?? even, onChange);
  const [partner, setPartner] = React.useState(1 % (n || 1));
  const [carry, setCarry] = React.useState<number | null>(null);
  const last = React.useRef(0);
  const locked = disabled || readOnly;

  const sim = React.useRef({
    amt: [] as number[],
    sent: "",
    g: [] as Glass[],
    drops: [] as Drop[],
    hand: null as null | { i: number; x: number; y: number; ox: number; oy: number; moved: boolean },
    flow: 0,
    over: -1,
    target: -1,
    time: 0,
    gw: 60,
    gh: 90,
  });
  const min = items.map((i) => i.min ?? 0);
  const max = items.map((i) => i.max ?? total);
  const key = (v: PourValue) => items.map((i) => v[i.id] ?? 0).join("|");

  const layout = (w: number) => {
    const pitch = w / n;
    const gw = Math.min(pitch * 0.6, SIZES[size]);
    return { pitch, gw, gh: gw * 1.42 };
  };
  const slot = (i: number, w: number, rtl: boolean) => ((rtl ? n - 1 - i : i) + 0.5) * (w / n);

  const stage = useStage({
    bleed: { x: 40, top: size === "lg" ? 130 : 84, bottom: 26 },
    colors: { liquid: "var(--pour-liquid, var(--part-rich))", paper: "var(--part-paper)", ink: "var(--part-ink)", bad: "var(--part-bad)" },
    frame,
  });

  useReset(stage.root, value !== undefined, defaultValue ?? even, setNow);
  // A value from outside: refill the glasses.
  useIsoEffect(() => {
    const s = sim.current;
    const k = key(now);
    if (k !== s.sent) {
      s.amt = items.map((i) => now[i.id] ?? 0);
      s.sent = k;
      s.drops = [];
    }
    stage.wake();
  });

  const publish = (exact: boolean) => {
    const s = sim.current;
    const v = settle(s.amt, total, step).map((x, i) => (x < min[i] ? min[i] : x));
    if (Math.abs(v.reduce((a, b) => a + b, 0) - total) > 1e-6) return;
    if (exact) s.amt = v.slice();
    const next = Object.fromEntries(items.map((it, i) => [it.id, v[i]]));
    const k = key(next);
    if (k === s.sent) return;
    s.sent = k;
    setNow(next);
  };

  function frame(st: Stage<"liquid" | "paper" | "ink" | "bad">) {
    if (!n) return false;
    const { ctx, w, h, dt, calm, rtl } = st;
    const s = sim.current;
    const { gw, gh } = layout(w);
    s.gw = gw;
    s.gh = gh;
    const table = h - 6;
    const home = table - gh / 2;
    const rim = table - gh;
    const a = gw / 2 - 3;
    const b = a * 0.8;
    const floor = gh / 2 - gh * 0.1;
    const shape: P[] = [[-a, -gh / 2], [a, -gh / 2], [b, floor], [-b, floor]];
    const full = areaOf(shape) * 0.93;
    const cap = Math.max(...max) || 1;
    s.time += dt;

    while (s.g.length < n) {
      const i = s.g.length;
      s.g.push({ x: spring(slot(i, w, rtl)), y: spring(home), tilt: spring(), lean: spring(), wave: 0, vol: s.amt[i] ?? 0, held: false, ax: 0, foam: 0 });
    }
    s.g.length = n;

    const poly = (g: Glass): P[] => {
      const c = Math.cos(g.tilt.x);
      const q = Math.sin(g.tilt.x);
      return shape.map(([x, y]) => [g.x.x + x * c - y * q, g.y.x + x * q + y * c]);
    };

    s.flow = 0;
    s.target = -1;
    steps(dt, 1 / 180, (d) => {
      s.g.forEach((g, i) => {
        const hand = s.hand?.i === i ? s.hand : null;
        const sx = slot(i, w, rtl);
        let tx = hand ? clamp(hand.x + hand.ox, gw * 0.3, w - gw * 0.3) : sx;
        let tilt = 0;
        let ty = hand && hand.moved ? Math.min(home - 7, Math.max(hand.y + hand.oy, rim - gh * 0.86)) : home;
        // The glass leans over the nearest neighbour, the further you push the more.
        if (hand && hand.moved) {
          let near = -1;
          let gap = Infinity;
          s.g.forEach((_, j) => {
            const q = Math.abs(g.x.x - slot(j, w, rtl));
            if (j !== i && q < gap) (gap = q), (near = j);
          });
          // Held right above a neighbour it moves aside, back towards its own place, so that it can lean.
          if (near >= 0) {
            const side = sx < slot(near, w, rtl) ? -1 : 1;
            const off = (tx - slot(near, w, rtl)) * side;
            if (off < gw * 0.52 && off > gw * -0.45) tx = slot(near, w, rtl) + side * gw * 0.52;
          }
          if (near >= 0 && gap < gw * 1.25) {
            const dir = slot(near, w, rtl) > g.x.x ? 1 : -1;
            const reach = smooth(gw * 1.22, gw * 0.62, gap) * smooth(gw * 0.12, gw * 0.42, gap);
            const slow = 1 - smooth(260, 900, Math.abs(g.x.v));
            const allowed = Math.min(s.amt[i] - min[i], max[near] - s.amt[near]) > 1e-4 ? 1 : 0.32;
            tilt = dir * reach * 1.85 * slow * allowed;
            s.target = near;
          }
        }
        // Never touch another glass: rise until every corner is clear of the rims below.
        const c = Math.cos(g.tilt.x);
        const q = Math.sin(g.tilt.x);
        if (Math.abs(g.x.x - sx) > 2 || hand?.moved) {
          for (const [px, py] of [...shape, [0, floor + gh * 0.1] as P, [a, 0] as P, [-a, 0] as P, [a * 0.9, gh * 0.25] as P, [-a * 0.9, gh * 0.25] as P, [a, -gh * 0.25] as P, [-a, -gh * 0.25] as P]) {
            const wx = g.x.x + px * c - py * q;
            const wy = px * q + py * c;
            s.g.forEach((_, j) => {
              if (j === i) return;
              const over = smooth(gw * 1.0, gw * 0.6, Math.abs(wx - slot(j, w, rtl)));
              if (over > 0) ty = Math.min(ty, home + (rim - gh * 0.1 - wy - home) * over);
            });
          }
        }
        const vx = g.x.v;
        pull(g.x, tx, calm ? 700 : 420, calm ? 52 : 34, d);
        pull(g.y, ty, calm ? 700 : 340, calm ? 52 : 30, d);
        pull(g.tilt, tilt, 130, 21, d);
        g.ax = (g.x.v - vx) / d;
        pull(g.lean, clamp(-g.ax / 5200, -0.5, 0.5) - g.tilt.v * 0.05, 190, calm ? 26 : 3.6, d);
        g.wave *= Math.exp(-d * 2.1);
        g.wave = Math.min(g.wave + Math.abs(g.ax) * d * 0.0007, gw * 0.055);
      });

      // Over the lip and down.
      const i = s.hand?.i ?? -1;
      if (i >= 0 && s.target >= 0 && !locked) {
        const g = s.g[i];
        const p = poly(g);
        const dir = g.tilt.x > 0 ? 1 : -1;
        const lip = dir > 0 ? p[1] : p[0];
        const top = surface(p, [0, -1], (s.amt[i] / cap) * full);
        const depth = top + lip[1];
        const near = slot(s.target, w, rtl);
        if (depth > 0 && Math.abs(g.tilt.x) > 0.25 && Math.abs(lip[0] - near) < gw * 0.46) {
          const want = Math.min(Math.pow(depth, 1.25) * 0.012, 0.55) * cap * d;
          const got = transfer(s.amt, i, s.target, want, min, max);
          if (got > 0) {
            s.flow = got / d / cap;
            const prev = s.drops[s.drops.length - 1];
            s.drops.push({
              x: lip[0] + dir * 1.5, y: lip[1] + 1, vx: dir * (22 + depth * 2.2) * clamp((near + dir * gw * 0.1 - lip[0]) * dir / (gw * 0.4), 0.05, 1),
              vy: 40, r: clamp(Math.sqrt(s.flow) * gw * 0.135, 1.1, gw * 0.12), to: s.target, amount: got,
              join: !!prev && prev.to === s.target && prev.y - lip[1] < 26,
            });
          }
        }
      }

      // What is in the air.
      const air = new Array(n).fill(0);
      s.drops = s.drops.filter((o) => {
        o.vy += 1500 * d;
        o.x += o.vx * d;
        o.y += o.vy * d;
        const g = s.g[o.to];
        const level = floor - (clamp(g.vol / cap, 0, 1) * full) / (a + b);
        if (o.y >= g.y.x + level) {
          g.wave = Math.min(g.wave + o.r * 0.028, gw * 0.05);
          g.foam = Math.min(1, g.foam + 0.02);
          g.lean.v += (o.x > g.x.x ? -1 : 1) * o.r * 0.004;
          return false;
        }
        air[o.to] += o.amount;
        return true;
      });
      s.g.forEach((g, j) => {
        const goal = (s.amt[j] ?? 0) - air[j];
        const k = j === i ? 1 : 1 - Math.exp(-d * (calm ? 30 : 11));
        const was = g.vol;
        g.vol += (goal - g.vol) * k;
        if (j !== i && !s.drops.length) g.wave = Math.min(g.wave + (Math.abs(g.vol - was) / cap) * 14, gw * 0.05);
      });
    });
    if (s.flow > 0) publish(false);

    /* ----- drawing ----- */
    const liquid = st.color.liquid;
    const lit = shade(liquid, st.dark ? 0.18 : 0.26);
    const deep = shade(liquid, -0.34);
    const edge: RGB = st.dark ? [255, 255, 255] : mix(mix(st.color.ink, [70, 96, 110], 0.55), liquid, 0.08);
    const E = st.dark ? 0.62 : 0.5;

    const order = s.g.map((_, i) => i).sort((p, q) => (s.hand?.i === p ? 1 : 0) - (s.hand?.i === q ? 1 : 0));

    // Shadows, with the light the liquid lets through.
    s.g.forEach((g) => {
      const up = clamp((home - g.y.x) / gh, 0, 1.4);
      const f = clamp(g.vol / cap, 0, 1);
      ctx.save();
      ctx.translate(g.x.x + gw * 0.12 + up * 10, table - 1);
      ctx.scale(1, 0.15);
      const R = gw * (0.62 + up * 0.35);
      let gr = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
      gr.addColorStop(0, `rgba(0,0,0,${(st.dark ? 0.55 : 0.3) * (1 - up * 0.55)})`);
      gr.addColorStop(0.55, `rgba(0,0,0,${(st.dark ? 0.3 : 0.12) * (1 - up * 0.55)})`);
      gr.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gr;
      ctx.fillRect(-R, -R, R * 2, R * 2);
      if (f > 0.01) {
        const c = gw * 0.52;
        ctx.translate(gw * 0.2, 0);
        gr = ctx.createRadialGradient(0, 0, 0, 0, 0, c);
        gr.addColorStop(0, rgba(lit, 0.75 * Math.sqrt(f) * (1 - up * 0.6)));
        gr.addColorStop(1, rgba(lit, 0));
        ctx.fillStyle = gr;
        ctx.fillRect(-c, -c, c * 2, c * 2);
      }
      ctx.restore();
    });

    const stream = () => {
      if (!s.drops.length) return;
      ctx.lineCap = "round";
      for (const pass of [0, 1]) {
        for (let i = 0; i < s.drops.length; i++) {
          const o = s.drops[i];
          const p = s.drops[i - 1];
          const thin = o.r / Math.pow(1 + Math.max(0, o.vy - 40) / 260, 0.42);
          const jig = wobble(o.y * 0.09 + s.time * 9, 4) * thin * 0.18;
          ctx.strokeStyle = pass ? rgba(shade(liquid, 0.62), 0.6) : rgba(mix(liquid, deep, 0.12), 0.96);
          ctx.lineWidth = pass ? thin * 0.42 : thin * 2;
          ctx.beginPath();
          const ox = pass ? -thin * 0.42 : 0;
          if (o.join && p && p.to === o.to) ctx.moveTo(p.x + jig + ox, p.y);
          else ctx.moveTo(o.x + jig + ox, o.y - thin * 0.6);
          ctx.lineTo(o.x + jig + ox, o.y);
          ctx.stroke();
        }
      }
    };

    const drawGlass = (i: number) => {
      const g = s.g[i];
      const p = poly(g);
      const th = g.lean.x;
      const nrm: P = [Math.sin(th), -Math.cos(th)];
      const f = clamp(g.vol / cap, 0, 1);
      const inside = () => {
        ctx.beginPath();
        ctx.moveTo(...p[0]);
        ctx.lineTo(...p[1]);
        const r = gw * 0.1;
        ctx.arcTo(p[2][0], p[2][1], p[3][0], p[3][1], r);
        ctx.arcTo(p[3][0], p[3][1], p[0][0], p[0][1], r);
        ctx.closePath();
      };
      const c = Math.cos(g.tilt.x);
      const q = Math.sin(g.tilt.x);
      const at = (x: number, y: number): P => [g.x.x + x * c - y * q, g.y.x + x * q + y * c];

      // The back wall and the far half of the rim.
      inside();
      ctx.fillStyle = rgba(edge, st.dark ? 0.05 : 0.035);
      ctx.fill();
      const ring = (y: number, r: number, from: number, to: number) => {
        const [ex, ey] = at(0, y);
        ctx.beginPath();
        ctx.ellipse(ex, ey, r, r * 0.17, g.tilt.x, from, to);
      };
      ring(-gh / 2, a + 1.5, Math.PI, Math.PI * 2);
      ctx.strokeStyle = rgba(edge, E * 0.55);
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // The liquid.
      if (f > 0.0015) {
        const top = surface(p, nrm, f * full);
        const { cut } = under(p, nrm, top);
        if (cut.length === 2) {
          const [l, r] = cut[0][0] < cut[1][0] ? cut : [cut[1], cut[0]];
          const half = Math.hypot(r[0] - l[0], r[1] - l[1]) / 2;
          const mx = (l[0] + r[0]) / 2;
          const my = (l[1] + r[1]) / 2;
          const slope = Math.atan2(r[1] - l[1], r[0] - l[0]);
          const ry = Math.min(half * 0.17, 9);
          const amp = Math.min(g.wave, half * 0.2);
          const surf = (side: number) => {
            const pts: P[] = [];
            for (let k = 0; k <= 22; k++) {
              const u = (k / 22) * 2 - 1;
              const lift =
                Math.sin(u * 5.2 + s.time * 13 + i) * amp * 0.55 + Math.sin(u * 8.7 - s.time * 17) * amp * 0.35 +
                Math.cos(u * Math.PI) * Math.sin(s.time * 10.4) * amp * 0.5;
              const e = Math.sqrt(1 - u * u) * ry * side;
              const lx = u * half;
              const ly = lift + e;
              pts.push([mx + lx * Math.cos(slope) - ly * Math.sin(slope), my + lx * Math.sin(slope) + ly * Math.cos(slope)]);
            }
            return pts;
          };
          const front = surf(1);
          const back = surf(-1);
          ctx.save();
          inside();
          ctx.clip();
          // Body: thick at the edges, light in the middle, like coloured glass.
          const [x0, y0] = at(-a, 0);
          const [x1, y1] = at(a, 0);
          const body = ctx.createLinearGradient(x0, y0, x1, y1);
          body.addColorStop(0, rgba(deep, 0.97));
          body.addColorStop(0.16, rgba(mix(liquid, deep, 0.28), 0.95));
          body.addColorStop(0.42, rgba(lit, 0.93));
          body.addColorStop(0.72, rgba(liquid, 0.95));
          body.addColorStop(1, rgba(deep, 0.98));
          ctx.beginPath();
          front.forEach((pt, k) => (k ? ctx.lineTo(...pt) : ctx.moveTo(...pt)));
          const far = gh * 1.6;
          ctx.lineTo(r[0] - Math.sin(slope) * far + 40, r[1] + far);
          ctx.lineTo(l[0] - Math.sin(slope) * far - 40, l[1] + far);
          ctx.closePath();
          ctx.fillStyle = body;
          ctx.fill();
          const [bx, by] = at(0, floor);
          const glow = ctx.createLinearGradient(mx, my, bx, by + 1);
          glow.addColorStop(0, rgba(deep, 0.22));
          glow.addColorStop(0.35, rgba(deep, 0));
          glow.addColorStop(1, rgba(shade(liquid, 0.45), 0.42));
          ctx.fillStyle = glow;
          ctx.fill();
          // Light gathers at the far side near the foot, as in a real drink.
          const [cx0, cy0] = at(a * 0.34, floor - Math.min(gh * 0.16, half * 0.5 * f + 6));
          const hot = ctx.createRadialGradient(cx0, cy0, 0, cx0, cy0, gw * 0.42);
          hot.addColorStop(0, rgba(shade(liquid, 0.7), 0.62));
          hot.addColorStop(0.5, rgba(shade(liquid, 0.45), 0.2));
          hot.addColorStop(1, rgba(liquid, 0));
          ctx.fillStyle = hot;
          ctx.fill();
          g.foam = Math.max(0, g.foam - dt * (g.foam > 0.6 ? 0.25 : 0.5));
          for (let k = 0; k < 26 * g.foam; k++) {
            const life = (s.time * (0.35 + rnd(k + i * 40) * 0.6) + rnd(k * 3 + i)) % 1;
            const bx2 = mx + (rnd(k * 7 + i * 3) * 2 - 1) * half * 0.86;
            const by2 = lerp(Math.min(g.y.x + floor - 4, my + gh * 0.5), my + ry * 0.7, life);
            const br = 0.7 + rnd(k * 5) * 1.9;
            ctx.beginPath();
            ctx.arc(bx2 + Math.sin(life * 9 + k) * 1.5, by2, br, 0, 7);
            ctx.strokeStyle = rgba(shade(liquid, 0.8), 0.75);
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
          // The surface seen from a little above.
          ctx.beginPath();
          back.forEach((pt, k) => (k ? ctx.lineTo(...pt) : ctx.moveTo(...pt)));
          for (let k = front.length - 1; k >= 0; k--) ctx.lineTo(...front[k]);
          ctx.closePath();
          const sheen = ctx.createLinearGradient(l[0], my, r[0], my);
          sheen.addColorStop(0, rgba(shade(liquid, 0.12)));
          sheen.addColorStop(0.35, rgba(shade(liquid, 0.55)));
          sheen.addColorStop(1, rgba(shade(liquid, 0.16)));
          ctx.fillStyle = sheen;
          ctx.fill();
          ctx.strokeStyle = rgba(shade(liquid, 0.72), 0.7);
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          front.forEach((pt, k) => (k ? ctx.lineTo(...pt) : ctx.moveTo(...pt)));
          ctx.stroke();
          ctx.restore();
        }
      }

      // The glass itself.
      ctx.save();
      ctx.translate(g.x.x, g.y.x);
      ctx.rotate(g.tilt.x);
      const A = gw / 2;
      const B = b + 3.4;
      const H = gh / 2;
      // Thick foot, tinted by what is above it.
      const foot = ctx.createLinearGradient(-B, 0, B, 0);
      const tint = f > 0.004 ? mix(edge, liquid, 0.72) : edge;
      foot.addColorStop(0, rgba(tint, 0.55));
      foot.addColorStop(0.2, rgba(shade(tint, 0.5), 0.35));
      foot.addColorStop(0.5, rgba(shade(tint, 0.75), 0.62));
      foot.addColorStop(0.82, rgba(tint, 0.24));
      foot.addColorStop(1, rgba(tint, 0.6));
      ctx.beginPath();
      ctx.moveTo(-b - 0.4, floor - 3);
      ctx.quadraticCurveTo(0, floor + gh * 0.045, b + 0.4, floor - 3);
      ctx.lineTo(B, H - 4);
      ctx.quadraticCurveTo(B - 1, H, B - 6, H);
      ctx.lineTo(-B + 6, H);
      ctx.quadraticCurveTo(-B + 1, H, -B, H - 4);
      ctx.closePath();
      ctx.fillStyle = foot;
      ctx.fill();
      ctx.strokeStyle = rgba(edge, 0.22);
      ctx.lineWidth = 1;
      ctx.stroke();
      // Walls.
      const wall = ctx.createLinearGradient(0, -H, 0, H);
      wall.addColorStop(0, rgba(edge, E));
      wall.addColorStop(0.6, rgba(edge, E * 0.6));
      wall.addColorStop(1, rgba(edge, E * 0.9));
      ctx.strokeStyle = wall;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(-A, -H);
      ctx.lineTo(-B, H - 4);
      ctx.moveTo(A, -H);
      ctx.lineTo(B, H - 4);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${st.dark ? 0.22 : 0.75})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-A + 1.6, -H + 3);
      ctx.lineTo(-B + 1.6, H - 9);
      ctx.moveTo(A - 1.6, -H + 3);
      ctx.lineTo(B - 1.6, H - 9);
      ctx.stroke();
      // Two long reflections, a wide soft one and a thin bright one.
      const strip = (x: number, wd: number, al: number, from: number, to: number) => {
        const gr = ctx.createLinearGradient(0, from, 0, to);
        gr.addColorStop(0, `rgba(255,255,255,0)`);
        gr.addColorStop(0.15, `rgba(255,255,255,${al})`);
        gr.addColorStop(0.75, `rgba(255,255,255,${al * 0.55})`);
        gr.addColorStop(1, `rgba(255,255,255,0)`);
        const k = (y: number) => 1 - ((y + H) / (2 * H)) * 0.2;
        ctx.beginPath();
        ctx.moveTo(x * k(from), from);
        ctx.lineTo((x + wd) * k(from), from);
        ctx.lineTo((x + wd) * k(to), to);
        ctx.lineTo(x * k(to), to);
        ctx.closePath();
        ctx.fillStyle = gr;
        ctx.fill();
      };
      strip(-a * 0.82, a * 0.26, st.dark ? 0.34 : 0.72, -H + 5, floor - 3);
      strip(a * 0.7, a * 0.08, st.dark ? 0.4 : 0.8, -H + 8, floor - 8);
      ctx.restore();
      // Near half of the rim, brighter where the light falls.
      ring(-gh / 2, a + 2.2, 0, Math.PI);
      ctx.strokeStyle = rgba(edge, E * 0.85);
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ring(-gh / 2 - 0.5, a + 1.8, Math.PI * 0.1, Math.PI * 0.92);
      ctx.strokeStyle = `rgba(255,255,255,${st.dark ? 0.5 : 0.8})`;
      ctx.lineWidth = 1;
      ctx.stroke();
      ring(-gh / 2 - 0.4, a + 2, Math.PI * 0.6, Math.PI * 0.8);
      ctx.strokeStyle = "rgba(255,255,255,.95)";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Limits are etched into the glass.
      for (const lim of [items[i].min, items[i].max]) {
        if (!lim || lim >= cap) continue;
        const ly = floor - surfaceUp(shape, (lim / cap) * full, floor);
        const wd = a - ((ly + gh / 2) / gh) * (a - b) * 1.1;
        const [m0, m1] = [at(wd * 0.45, ly), at(wd - 2, ly)];
        ctx.strokeStyle = rgba(edge, 0.7);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(...m0);
        ctx.lineTo(...m1);
        ctx.stroke();
      }
    };

    const from = s.hand?.i ?? -1;
    for (const i of order) if (i !== from) drawGlass(i);
    // The stream falls inside the glass it lands in: behind its front wall reads best on top of it.
    stream();
    if (from >= 0) drawGlass(from);

    if (s.hand) return true;
    return (
      s.drops.length > 0 ||
      s.g.some((g, i) =>
        Math.abs(g.x.x - slot(i, w, rtl)) > 0.1 || Math.abs(g.x.v) > 1 || Math.abs(g.y.x - home) > 0.1 || Math.abs(g.y.v) > 1 ||
        Math.abs(g.lean.x) > 0.002 || Math.abs(g.lean.v) > 0.02 || g.wave > 0.05 || g.foam > 0 || Math.abs(g.tilt.x) > 0.002 ||
        Math.abs(g.vol - (s.amt[i] ?? 0)) > cap * 0.0005)
    );
  }

  const text = new Intl.NumberFormat(locale, format ?? { style: "percent", maximumFractionDigits: 1 });
  const say = (v: number) => text.format(format ? v : v / (total || 1));

  const down = (i: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (locked || e.button) return;
    const box = stage.root.current!.getBoundingClientRect();
    const s = sim.current;
    const g = s.g[i];
    if (!g) return;
    hold(e);
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    s.hand = { i, x, y, ox: g.x.x - x, oy: g.y.x - y, moved: false };
    setCarry(i);
    stage.wake();
  };
  const move = (e: React.PointerEvent) => {
    const s = sim.current;
    if (!s.hand) return;
    const box = stage.root.current!.getBoundingClientRect();
    s.hand.x = e.clientX - box.left;
    s.hand.y = e.clientY - box.top;
    const g = s.g[s.hand.i];
    if (Math.abs(s.hand.x + s.hand.ox - g.x.x) + Math.abs(s.hand.y + s.hand.oy - g.y.x) > 5) s.hand.moved = true;
  };
  const up = () => {
    const s = sim.current;
    if (!s.hand) return;
    s.hand = null;
    setCarry(null);
    publish(true);
    stage.wake();
  };
  const focus = (i: number) => {
    if (last.current !== i) setPartner(last.current);
    else if (partner === i) setPartner((i + 1) % n);
    last.current = i;
  };
  const keys = (i: number) => (e: React.KeyboardEvent) => {
    if (locked) return;
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const big = Math.max(step, settle([1, 9], total, step)[0]);
    const go: Record<string, number> = {
      ArrowUp: step, ArrowDown: -step, ArrowRight: rtl ? -step : step, ArrowLeft: rtl ? step : -step,
      PageUp: big, PageDown: -big, Home: -total, End: total,
    };
    const d = go[e.key];
    if (d === undefined) return;
    e.preventDefault();
    const v = items.map((it) => latest.current[it.id] ?? 0);
    const p = partner === i ? (i + 1) % n : partner;
    transfer(v, d > 0 ? p : i, d > 0 ? i : p, Math.abs(d), min, max);
    setNow(Object.fromEntries(items.map((it, j) => [it.id, +v[j].toFixed(6)])));
  };

  const ratio = 2.42;
  // More than eight glasses need room: the row scrolls sideways, with space for a lifted glass.
  const many = n > 8;
  const air = size === "lg" ? 130 : 84;
  return (
    <div role="group" aria-label={label} aria-disabled={disabled || undefined} aria-describedby={error ? `${uid}e` : undefined}
      className={cx("part-pour", className)} style={{ ...TOKENS, opacity: disabled ? 0.5 : undefined, ...style }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className={many ? "part-pour-many" : undefined} style={many ? { paddingTop: air, marginTop: -air } : undefined}><div style={many ? { width: n * 66 } : undefined}>
      <div ref={stage.root} style={{ position: "relative", height: `min(${SIZES[size] * ratio}px, ${(60 * 1.42 * ratio) / 1.42 / n}cqw)`, minHeight: 104 }}>
        <canvas ref={stage.canvas} aria-hidden="true" />
        <div style={{ position: "absolute", insetInline: 0, bottom: 0, height: "62%", display: "grid", gridTemplateColumns: `repeat(${n}, 1fr)` }}>
          {items.map((it, i) => {
            const p = items[partner === i ? (i + 1) % n : partner];
            return (
              <div key={it.id} role="slider" tabIndex={disabled ? -1 : 0} aria-label={it.label} aria-orientation="vertical"
                aria-valuemin={it.min ?? 0} aria-valuemax={it.max ?? total} aria-valuenow={now[it.id] ?? 0}
                aria-valuetext={say(now[it.id] ?? 0)} aria-disabled={disabled || undefined} aria-readonly={readOnly || undefined}
                aria-invalid={!!error || undefined} aria-describedby={locked ? undefined : `${uid}h${i}`}
                className="part-pour-grip" data-held={carry === i || undefined}
                style={{ cursor: locked ? "default" : carry === i ? "grabbing" : "grab" }}
                onPointerDown={down(i)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
                onFocus={() => focus(i)} onKeyDown={keys(i)}>
                <span id={`${uid}h${i}`} style={HIDDEN}>Arrow keys pour between {it.label} and {p?.label}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: `repeat(${n}, 1fr)`, textAlign: "center", marginTop: 14 }}>
        {items.map((it) => (
          <div key={it.id} style={{ minWidth: 0, padding: "0 2px" }}>
            <div style={{ fontSize: size === "sm" ? "1rem" : "1.25rem", fontWeight: 600, lineHeight: 1.2, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.01em" }}>{say(now[it.id] ?? 0)}</div>
            <div style={{ fontSize: "0.8125rem", lineHeight: 1.35, color: "var(--part-soft)", overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflowWrap: "anywhere" }}>{it.label}</div>
            {detail && <div style={{ fontSize: "0.8125rem", lineHeight: 1.35, fontVariantNumeric: "tabular-nums" }}>{detail(now[it.id] ?? 0, it)}</div>}
          </div>
        ))}
      </div>
      </div></div>
      {error && <p id={`${uid}e`} role="alert" style={{ margin: "10px 0 0", fontSize: "0.8125rem", color: "var(--part-bad)", textAlign: "center" }}>{error}</p>}
      {name && !disabled && items.map((it) => <input key={it.id} type="hidden" name={`${name}[${it.id}]`} value={now[it.id] ?? 0} />)}
    </div>
  );
}

const surfaceUp = (shape: P[], area: number, floor: number) => surface(shape, [0, -1], area) + floor;

const CSS = `
.part-pour{container-type:inline-size;width:100%}
.part-pour-many{overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin}
.part-pour-grip{outline:none;min-width:44px;touch-action:pan-y;border-radius:var(--part-round);-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.part-pour-grip:focus-visible{box-shadow:0 0 0 2px var(--part-main);background:color-mix(in oklab,var(--part-main) 7%,transparent)}
`;
