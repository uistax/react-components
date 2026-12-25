"use client";
/* eslint-disable */ // The moving state lives in refs on purpose, so a frame never renders React.
/**
 * Zip. Pick a date range with a two way zip over the days.
 * Open days are the ones you take. Taken days are sewn shut, so the zip cannot run over them.
 */
import * as React from "react";
import {
  HIDDEN, TOKENS, WHITE, clamp, cx, luma, mix, pull, resting, rgba, rnd, shade, smooth, spring, steps, useIsoEffect, useReset, useStage,
  useValue, type RGB, type Stage, hold,
} from "./parts-core";

export interface ZipRange {
  /** First and last day, both included, as "2026-12-24". */
  from: string;
  to: string;
}
export interface ZipProps {
  /** First day on the zip, "2026-12-20". */
  start: string;
  /** How many days it shows. */
  days?: number;
  /** Days that are taken. */
  busy?: string[];
  value?: ZipRange | null;
  defaultValue?: ZipRange | null;
  onChange?: (value: ZipRange | null) => void;
  /** Hidden fields `name[from]` and `name[to]`. */
  name?: string;
  label?: string;
  /** Language of numbers and dates. Give the same one on server and client. */
  locale?: string;
  /** The words inside the opening. Default: "3 days". */
  summary?: (days: number, range: ZipRange) => React.ReactNode;
  words?: { from?: string; to?: string; none?: string; busy?: string };
  minDays?: number;
  maxDays?: number;
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
  className?: string;
  style?: React.CSSProperties;
}

/* ---------- rules ---------- */

const DAY = 86400000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const dayIndex = (start: string, iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY);

/** The free stretch around a day: how far the zip can open from here. `[lo, hi)` in days. */
export function free(busy: boolean[], at: number): [number, number] {
  const n = busy.length;
  const i = clamp(Math.floor(at), 0, n - 1);
  if (busy[i]) return [i, i];
  let lo = i;
  let hi = i + 1;
  while (lo > 0 && !busy[lo - 1]) lo--;
  while (hi < n && !busy[hi]) hi++;
  return [lo, hi];
}

/** One key press on one of the two pulls. Never runs over a taken day, jumps to the next free one instead. */
export function nudge(busy: boolean[], r: [number, number], which: 0 | 1, by: number, minDays = 1, maxDays = Infinity): [number, number] {
  let [a, b] = r; // first and last day
  const dir = Math.sign(by);
  for (let k = 0; k < Math.abs(by); k++) {
    let na = a;
    let nb = b;
    if (which === 0) na += dir;
    else nb += dir;
    if (nb - na + 1 < minDays) which === 0 ? (nb = na + minDays - 1) : (na = nb - minDays + 1);
    if (nb - na + 1 > maxDays) which === 0 ? (nb = na + maxDays - 1) : (na = nb - maxDays + 1);
    if (na < 0 || nb >= busy.length) break;
    if (busy.slice(na, nb + 1).some(Boolean)) {
      if (b - a + 1 > minDays) break;
      let p = which === 0 ? na : nb;
      const fits = (q: number) => q >= 0 && q + minDays <= busy.length && !busy.slice(q, q + minDays).some(Boolean);
      p = dir > 0 ? p - minDays + 1 : p;
      while (p >= 0 && p + minDays <= busy.length && !fits(p)) p += dir;
      if (!fits(p)) break;
      na = p;
      nb = p + minDays - 1;
    }
    a = na;
    b = nb;
  }
  return [a, b];
}

const SIZES = { sm: 0.82, md: 1, lg: 1.18 };
const NODES = 48;

export function Zip({
  start, days = 14, busy = [], value, defaultValue = null, onChange, name, label = "Dates", locale = "en", summary, words, minDays = 1,
  maxDays = Infinity, size = "md", disabled, readOnly, error, className, style,
}: ZipProps) {
  const uid = React.useId();
  const [now, setNow, latest] = useValue<ZipRange | null>(value, defaultValue, onChange);
  const taken = React.useMemo(() => {
    const set = new Set(busy);
    return Array.from({ length: days }, (_, i) => set.has(addDays(start, i)));
  }, [busy.join(), start, days]);
  const locked = disabled || readOnly;
  const Z = SIZES[size];
  const grips = [React.useRef<HTMLDivElement>(null), React.useRef<HTMLDivElement>(null)] as const;
  const lining = React.useRef<HTMLDivElement>(null);
  const roll = React.useRef<HTMLDivElement>(null);
  const [held, setHeld] = React.useState(-1);

  const idx = (r: ZipRange | null): [number, number] | null => (r ? [dayIndex(start, r.from), dayIndex(start, r.to)] : null);
  const cur = idx(now);
  const curKey = now ? `${now.from}|${now.to}` : "";

  const sim = React.useRef({
    a: spring(-1), b: spring(-1), goalA: 0, goalB: 0, sent: "?",
    hand: null as null | { w: 0 | 1 | 2; x: number; oa: number; ob: number; moved: boolean; t0: number },
    tab: [spring(), spring()],
    edge: Array.from({ length: NODES + 1 }, () => spring()),
    jam: 0,
    unit: 20, pad: 30, w: 0,
    lo: 0, hi: days,
  });

  useIsoEffect(() => {
    const s = sim.current;
    if (s.sent !== curKey && !s.hand) {
      if (cur) (s.goalA = cur[0]), (s.goalB = cur[1] + 1);
      else {
        const p = s.sent === "?" ? firstFree(taken) : (s.goalA + s.goalB) / 2;
        s.goalA = s.goalB = Math.round(p);
      }
      if (s.sent === "?") (s.a.x = s.goalA), (s.b.x = s.goalB);
      s.sent = curKey;
    }
    stage.wake();
  });

  const publish = (a: number, b: number) => {
    const s = sim.current;
    const f = Math.round(a);
    const t = Math.round(b) - 1;
    const v = b - a > 0.5 && t >= f ? { from: addDays(start, f), to: addDays(start, t) } : null;
    const k = v ? `${v.from}|${v.to}` : "";
    if (k === s.sent) return;
    s.sent = k;
    setNow(v);
  };

  const stage = useStage({
    bleed: { x: 6, top: 6, bottom: 12 },
    colors: {
      cloth: "var(--zip-cloth, color-mix(in oklab, #1f1b1a 80%, var(--part-rich)))",
      inside: "var(--zip-lining, var(--part-rich))",
      metal: "var(--zip-metal, #c9a45c)",
      bad: "var(--part-bad)",
    },
    frame,
  });
  useReset(stage.root, value !== undefined, defaultValue, setNow);
  React.useEffect(() => {
    const r = roll.current;
    const s = sim.current;
    // Start where the range is.
    if (r && r.scrollWidth > r.clientWidth) r.scrollLeft = ((s.goalA + s.goalB) / 2 / days) * r.scrollWidth - r.clientWidth / 2;
  }, [days, start]);
  const sprites = React.useRef<{ key: string; tooth: HTMLCanvasElement } | null>(null);
  const weave = React.useRef<{ key: string; img: HTMLCanvasElement } | null>(null);

  function frame(st: Stage<"cloth" | "inside" | "metal" | "bad">) {
    const { ctx, w, h, dt, calm } = st;
    const s = sim.current;
    const pad = 34 * Z;
    const unit = (w - pad * 2) / days;
    s.pad = pad;
    s.unit = unit;
    s.w = w;
    const X = (d: number) => pad + d * unit;
    const mid = h * 0.6;

    steps(dt, 1 / 200, (d) => {
      const H = s.hand;
      const was = [s.a.v, s.b.v];
      if (H && H.moved) {
        const x = (H.x - pad) / unit;
        let ta = s.a.x;
        let tb = s.b.x;
        const lim = (v: number) => {
          const c = clamp(v, s.lo, s.hi);
          if (Math.abs(c - v) > 0.12) s.jam = Math.min(1, s.jam + d * 9);
          return c;
        };
        if (H.w === 0) {
          ta = lim(x + H.oa);
          tb = Math.max(s.goalB, ta);
          if (tb - ta > maxDays) ta = tb - maxDays;
          s.goalB = tb;
        } else if (H.w === 1) {
          tb = lim(x + H.ob);
          ta = Math.min(s.goalA, tb);
          if (tb - ta > maxDays) tb = ta + maxDays;
          s.goalA = ta;
        } else {
          const len = s.goalB - s.goalA;
          ta = clamp(x + H.oa, s.lo, s.hi - len);
          tb = ta + len;
          s.goalA = ta;
          s.goalB = tb;
        }
        // Teeth are felt one by one.
        const k = 1500;
        pull(s.a, ta, k, 74, d);
        pull(s.b, tb, k, 74, d);
      } else {
        pull(s.a, s.goalA, calm ? 500 : 210, calm ? 45 : 24, d);
        pull(s.b, s.goalB, calm ? 500 : 210, calm ? 45 : 24, d);
      }
      if (s.b.x < s.a.x) s.b.x = s.a.x = (s.a.x + s.b.x) / 2;
      [s.a, s.b].forEach((q, i) => {
        const acc = ((q.v - was[i]) / d) * unit;
        const t = s.tab[i];
        const hold = H && H.w === i && H.moved ? clamp(((H.x - X(q.x)) / unit) * 0.35 + q.v * unit * -0.0009, -0.9, 0.9) : 0;
        t.v += (-120 * Math.sin(t.x) * 1 - (calm ? 22 : 3.4) * t.v - acc * 0.0052 * Math.cos(t.x)) * d;
        if (hold) t.v += (hold - t.x) * 70 * d;
        t.x = clamp(t.x + t.v * d, -1.35, 1.35);
        if (Math.abs(t.x) >= 1.35) t.v *= -0.4;
      });
      // Cloth between the pulls falls open and flutters a little.
      const wd = (s.b.x - s.a.x) * unit;
      const G = Math.min(h * 0.225, wd * 0.32);
      for (let i = 1; i < NODES; i++) {
        const u = i / NODES;
        const to = G * Math.pow(Math.sin(Math.PI * u), 0.62);
        const e = s.edge[i];
        const n = (s.edge[i - 1].x + s.edge[i + 1].x) / 2 - e.x;
        e.v += n * 900 * d;
        pull(e, to, calm ? 600 : 260, calm ? 48 : 13, d);
        e.x = Math.max(0, e.x);
      }
    });
    s.jam = Math.max(0, s.jam - dt * 4);
    if (s.hand?.moved) publish(s.a.x, s.b.x);

    const xa = X(s.a.x) + (s.jam ? Math.sin(st.now * 90) * s.jam * 1.2 : 0);
    const xb = X(s.b.x) + (s.jam ? Math.sin(st.now * 90) * s.jam * 1.2 : 0);
    const span = xb - xa;
    const gap = (x: number) => {
      if (x <= xa || x >= xb) return 0;
      const u = ((x - xa) / span) * NODES;
      const i = Math.floor(u);
      return s.edge[i].x + (s.edge[Math.min(NODES, i + 1)].x - s.edge[i].x) * (u - i);
    };

    const cloth = st.color.cloth;
    const inside = st.color.inside;
    const metal = st.color.metal;
    const light = luma(cloth) > 0.6;
    stage.root.current?.style.setProperty("--zip-auto", light ? "#2b2320" : "#f4ece1");

    /* ----- the lining behind ----- */
    const R = Math.min(12, h * 0.1);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.28)";
    ctx.shadowBlur = 9;
    ctx.shadowOffsetY = 4;
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, R);
    ctx.fillStyle = rgba(shade(cloth, -0.35));
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, R);
    ctx.clip();
    if (span > 1) {
      const g = ctx.createLinearGradient(0, mid - h * 0.22, 0, mid + h * 0.22);
      g.addColorStop(0, rgba(shade(inside, -0.42)));
      g.addColorStop(0.4, rgba(shade(inside, -0.04)));
      g.addColorStop(0.7, rgba(shade(inside, 0.1)));
      g.addColorStop(1, rgba(shade(inside, -0.12)));
      ctx.fillStyle = g;
      ctx.fillRect(xa, mid - h * 0.3, span, h * 0.6);
      // Quilted: soft diagonal pillows.
      ctx.save();
      ctx.beginPath();
      ctx.rect(xa, mid - h * 0.3, span, h * 0.6);
      ctx.clip();
      const q = 15 * Z;
      for (let k = Math.floor((xa - h) / q); k * q < xb + h; k++) {
        for (const sg of [-1, 1]) {
          const x = k * q;
          ctx.strokeStyle = rgba(shade(inside, -0.5), 0.3);
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(x - sg * h * 0.3, mid - h * 0.3);
          ctx.lineTo(x + sg * h * 0.3, mid + h * 0.3);
          ctx.stroke();
          ctx.strokeStyle = rgba(shade(inside, 0.45), 0.22);
          ctx.beginPath();
          ctx.moveTo(x - sg * h * 0.3 + 1.6, mid - h * 0.3);
          ctx.lineTo(x + sg * h * 0.3 + 1.6, mid + h * 0.3);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    /* ----- two pieces of cloth ----- */
    const wk = `${w}|${h}|${cloth.join()}`;
    if (weave.current?.key !== wk) weave.current = { key: wk, img: canvasCloth(w, h, cloth) };
    const pts: [number, number][] = [];
    const STEP = 3;
    for (let x = xa; x < xb; x += STEP) pts.push([x, gap(x)]);
    pts.push([xb, 0]);
    for (const sg of [-1, 1]) {
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(-2, sg < 0 ? -2 : h + 2);
        ctx.lineTo(-2, mid);
        ctx.lineTo(xa, mid);
        for (const [x, g] of pts) ctx.lineTo(x, mid + sg * g);
        ctx.lineTo(w + 2, mid);
        ctx.lineTo(w + 2, sg < 0 ? -2 : h + 2);
        ctx.closePath();
      };
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.55)";
      ctx.shadowBlur = sg < 0 ? 13 : 7;
      ctx.shadowOffsetY = sg < 0 ? 7 : -1;
      path();
      ctx.fillStyle = rgba(cloth);
      ctx.fill();
      ctx.restore();
      ctx.save();
      path();
      ctx.clip();
      ctx.drawImage(weave.current.img, 0, 0, w, h);
      // The tape beside the teeth, and the folds the opening pushes into the cloth.
      const band = 13 * Z;
      ctx.beginPath();
      ctx.moveTo(-2, mid);
      ctx.lineTo(xa, mid);
      for (const [x, g] of pts) ctx.lineTo(x, mid + sg * g);
      ctx.lineTo(w + 2, mid);
      ctx.strokeStyle = rgba(shade(cloth, light ? -0.2 : -0.35), 0.75);
      ctx.lineWidth = band * 2;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.strokeStyle = rgba(shade(cloth, light ? -0.35 : 0.3), 0.7);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4.5, 3]);
      ctx.beginPath();
      const off = band + 4;
      ctx.moveTo(-2, mid + sg * off);
      ctx.lineTo(xa, mid + sg * off);
      for (const [x, g] of pts) ctx.lineTo(x, mid + sg * (g + off));
      ctx.lineTo(w + 2, mid + sg * off);
      ctx.stroke();
      ctx.setLineDash([]);
      if (span > 6) {
        const G = s.edge[NODES / 2].x;
        for (const [x0, dir] of [[xa, 1], [xb, -1]] as const) {
          // A crease: dark in its valley, light on its back, thin at both ends.
          const deep = smooth(9, 22, G);
          for (let k = 0; k < 2; k++) {
            const [ax, ay] = [x0 - dir * 6, mid + sg * (15 + k * 3) * Z];
            const [bx, by] = [x0 + dir * (10 + k * 22) * Z, mid + sg * (30 + G * 0.55 - k * 3) * Z];
            for (const [o, col, a] of [[0, "0,0,0", 0.3], [2.4, "255,255,255", light ? 0.35 : 0.1]] as const) {
              ctx.fillStyle = `rgba(${col},${a * deep})`;
              ctx.beginPath();
              ctx.moveTo(ax + dir * o, ay);
              ctx.quadraticCurveTo((ax + bx) / 2 - dir * 3 + dir * o, (ay + by) / 2 + sg * 4, bx + dir * o, by);
              ctx.quadraticCurveTo((ax + bx) / 2 + dir * 2 + dir * o, (ay + by) / 2 + sg, ax + dir * o, ay);
              ctx.fill();
            }
          }
        }
      }
      ctx.restore();
    }

    /* ----- teeth ----- */
    const pitch = 4.9 * Z;
    const tk = `${metal.join()}|${Z}`;
    if (sprites.current?.key !== tk) sprites.current = { key: tk, tooth: toothSprite(metal, Z) };
    const tooth = sprites.current.tooth;
    const tw = tooth.width / 3;
    const th = tooth.height / 3;
    const x0 = pad - 14 * Z;
    const x1 = w - pad + 14 * Z;
    ctx.fillStyle = "rgba(0,0,0,.42)";
    ctx.fillRect(x0, mid - 6.4 * Z, Math.max(0, xa - x0), 13 * Z);
    ctx.fillRect(xb, mid - 6.4 * Z, Math.max(0, x1 - xb), 13 * Z);
    const n = Math.floor((x1 - x0) / pitch);
    for (let k = 0; k <= n; k++) {
      const x = x0 + k * pitch;
      const sg = k % 2 ? 1 : -1;
      const g = gap(x);
      const slope = g > 0.2 ? (gap(x + 2) - gap(x - 2)) / 4 : 0;
      const sit = g > 0.2 ? smooth(0, 7, g) * 2.4 : 0;
      ctx.save();
      ctx.translate(x, mid + sg * (g - sit + 1.3 * Z));
      ctx.rotate(sg * Math.atan(slope));
      if (sg < 0) ctx.scale(1, -1);
      ctx.drawImage(tooth, -tw / 2, -th * 0.4, tw, th);
      ctx.restore();
    }
    // End stops.
    for (const x of [x0 - 5 * Z, x1 + 3 * Z]) {
      ctx.fillStyle = metalFill(ctx, metal, mid - 7 * Z, mid + 7 * Z);
      ctx.beginPath();
      ctx.roundRect(x - 1.5, mid - 7 * Z, 5 * Z, 14 * Z, 1.6);
      ctx.fill();
    }

    /* ----- sewn shut ----- */
    for (let i = 0; i < days; i++) {
      if (!taken[i]) continue;
      const cxx = X(i + 0.5);
      const thread = light ? shade(cloth, -0.6) : shade(cloth, 0.72);
      const m = Math.max(2, Math.round(unit / 9));
      for (let k = 0; k < m; k++) {
        const x = X(i) + ((k + 0.5) / m) * unit;
        const r = rnd(i * 31 + k);
        const L = (11 + r * 3) * Z;
        for (const dg of [-1, 1]) {
          for (const pass of [0, 1]) {
            ctx.strokeStyle = pass ? rgba(thread) : "rgba(0,0,0,.5)";
            ctx.lineWidth = pass ? 1.9 * Z : 2.8 * Z;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(x - dg * 3.4, mid - L + (pass ? 0 : 1.6));
            ctx.quadraticCurveTo(x + (r - 0.5) * 2, mid - 2 + (pass ? 0 : 1.6), x + dg * 3.4, mid + L + (pass ? 0 : 1.6));
            ctx.stroke();
          }
        }
      }
      void cxx;
    }

    /* ----- pulls ----- */
    const slide = (x: number, dir: -1 | 1, tab: number, hot: boolean) => {
      const L = 27 * Z;
      const B = 14.5 * Z;
      ctx.save();
      ctx.translate(x + dir * L * 0.42, mid);
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.6)";
      ctx.shadowBlur = hot ? 11 : 6;
      ctx.shadowOffsetY = hot ? 5 : 3;
      // Wide at the opening side, where the two rows come together.
      ctx.beginPath();
      ctx.moveTo(-dir * L * 0.52, -B);
      ctx.quadraticCurveTo(-dir * L * 0.3, -B * 1.04, dir * L * 0.4, -B * 0.62);
      ctx.quadraticCurveTo(dir * L * 0.56, 0, dir * L * 0.4, B * 0.62);
      ctx.quadraticCurveTo(-dir * L * 0.3, B * 1.04, -dir * L * 0.52, B);
      ctx.quadraticCurveTo(-dir * L * 0.4, B * 0.45, -dir * L * 0.12, 0);
      ctx.quadraticCurveTo(-dir * L * 0.4, -B * 0.45, -dir * L * 0.52, -B);
      ctx.closePath();
      ctx.fillStyle = metalFill(ctx, metal, -B, B);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = rgba(shade(metal, 0.7), 0.7);
      ctx.lineWidth = 0.9;
      ctx.stroke();
      // The tab hangs from the bridge and swings.
      const ay = -1 * Z;
      ctx.translate(dir * L * 0.05, ay);
      ctx.rotate(tab);
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.5)";
      ctx.shadowBlur = 7;
      ctx.shadowOffsetX = 2 - tab * 4;
      ctx.shadowOffsetY = 4;
      const T = h - mid - 9 * Z;
      const W = 6.6 * Z;
      ctx.beginPath();
      ctx.moveTo(-W * 0.55, 2);
      ctx.bezierCurveTo(-W * 0.7, T * 0.4, -W * 1.15, T * 0.45, -W * 1.1, T * 0.8);
      ctx.bezierCurveTo(-W * 1.05, T, W * 1.05, T, W * 1.1, T * 0.8);
      ctx.bezierCurveTo(W * 1.15, T * 0.45, W * 0.7, T * 0.4, W * 0.55, 2);
      ctx.closePath();
      const g = ctx.createLinearGradient(-W, 0, W, 0);
      const t = clamp(0.35 + tab * 0.35, 0.1, 0.7);
      g.addColorStop(0, rgba(shade(metal, -0.36)));
      g.addColorStop(t, rgba(shade(metal, 0.62)));
      g.addColorStop(t + 0.22, rgba(metal));
      g.addColorStop(1, rgba(shade(metal, -0.48)));
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = rgba(shade(metal, 0.75), 0.55);
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, T * 0.74, W * 0.42, W * 0.62, 0, 0, 7);
      ctx.fillStyle = rgba(shade(cloth, -0.3), 0.9);
      ctx.fill();
      ctx.strokeStyle = rgba(shade(metal, -0.5), 0.8);
      ctx.stroke();
      ctx.rotate(-tab);
      // Bridge.
      ctx.beginPath();
      ctx.roundRect(-7 * Z, -4 * Z, 14 * Z, 6.6 * Z, 3.2 * Z);
      ctx.fillStyle = metalFill(ctx, shade(metal, 0.12), -4 * Z, 3 * Z);
      ctx.fill();
      ctx.strokeStyle = rgba(shade(metal, -0.55), 0.55);
      ctx.stroke();
      ctx.restore();
    };
    slide(xa, -1, s.tab[0].x, s.hand?.w === 0);
    slide(xb, 1, s.tab[1].x, s.hand?.w === 1);
    if (error) {
      ctx.strokeStyle = rgba(st.color.bad);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(1, 1, w - 2, h - 2, R);
      ctx.stroke();
    }
    ctx.restore();

    /* the real controls follow */
    if (grips[0].current) grips[0].current.style.transform = `translateX(${xa - 44}px)`;
    if (grips[1].current) grips[1].current.style.transform = `translateX(${xb}px)`;
    if (lining.current) {
      lining.current.style.transform = `translateX(${xa}px)`;
      lining.current.style.width = `${span}px`;
      lining.current.style.opacity = String(smooth(h * 0.1, h * 0.17, s.edge[NODES / 2].x) * (span > (lining.current.firstElementChild as HTMLElement).offsetWidth + 26 ? 1 : 0));
    }

    if (s.hand) return true;
    return (
      s.jam > 0 || !resting(s.a, s.goalA, 0.002) || !resting(s.b, s.goalB, 0.002) || s.tab.some((t) => Math.abs(t.x) > 0.004 || Math.abs(t.v) > 0.05) ||
      s.edge.some((e) => Math.abs(e.v) > 0.4)
    );
  }

  /* ---------- hands ---------- */
  const px = (e: React.PointerEvent) => e.clientX - stage.root.current!.getBoundingClientRect().left;
  const down = (which: 0 | 1 | 2) => (e: React.PointerEvent<HTMLElement>) => {
    if (locked || e.button) return;
    e.stopPropagation();
    hold(e);
    const s = sim.current;
    const x = px(e);
    const at = (x - s.pad) / s.unit;
    const [lo, hi] = free(taken, which === 1 && s.b.x - s.a.x > 0.5 ? s.b.x - 0.5 : which === 1 && taken[Math.floor(s.b.x)] ? s.b.x - 0.5 : s.a.x + 0.01);
    s.lo = lo;
    s.hi = hi;
    s.goalA = s.a.x;
    s.goalB = s.b.x;
    s.hand = { w: which, x, oa: s.a.x - at, ob: s.b.x - at, moved: false, t0: x };
    setHeld(which);
    stage.wake();
  };
  const move = (e: React.PointerEvent) => {
    const H = sim.current.hand;
    if (!H) return;
    H.x = px(e);
    if (Math.abs(H.x - H.t0) > 3) H.moved = true;
  };
  const up = () => {
    const s = sim.current;
    const H = s.hand;
    if (!H) return;
    s.hand = null;
    setHeld(-1);
    if (H.w === 2 && !H.moved) return pick(clamp(Math.floor((H.x - s.pad) / s.unit), 0, days - 1));
    let a = Math.round(s.goalA = s.a.x);
    let b = Math.round(s.goalB = s.b.x);
    if (s.b.x - s.a.x <= 0.5) b = a;
    else if (b - a < minDays) {
      b = Math.min(s.hi, a + minDays);
      a = Math.max(s.lo, b - minDays);
      if (b - a < minDays) b = a;
    }
    s.goalA = a;
    s.goalB = b;
    publish(a, b);
    stage.wake();
  };
  /** A tap on a day: run there, or stretch to it when it is in the same free stretch. */
  const pick = (i: number) => {
    if (locked) return;
    const s = sim.current;
    if (taken[i]) {
      s.jam = 1;
      stage.wake();
      return;
    }
    const c = idx(latest.current);
    const [lo, hi] = free(taken, i);
    let a = i;
    let b = i;
    if (c && c[0] === c[1] && c[0] !== i && c[0] >= lo && c[0] < hi) (a = Math.min(i, c[0])), (b = Math.max(i, c[0]));
    while (b - a + 1 < minDays && b + 1 < hi) b++;
    while (b - a + 1 < minDays && a > lo) a--;
    if (b - a + 1 < minDays) return;
    if (b - a + 1 > maxDays) a === i ? (b = a + maxDays - 1) : (a = b - maxDays + 1);
    setNow({ from: addDays(start, a), to: addDays(start, b) });
  };
  const hand = { onPointerMove: move, onPointerUp: up, onPointerCancel: up, onLostPointerCapture: up };

  const keys = (which: 0 | 1) => (e: React.KeyboardEvent) => {
    if (locked) return;
    if (e.key === "Delete" || e.key === "Backspace" || e.key === "Escape") {
      if (latest.current) e.preventDefault(), setNow(null);
      return;
    }
    const go: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 7, PageDown: -7, Home: -days, End: days };
    const by = go[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const c = idx(latest.current);
    if (!c) return pick(clamp(Math.round(sim.current.goalA), 0, days - 1) + (taken[clamp(Math.round(sim.current.goalA), 0, days - 1)] ? 1 : 0));
    const [a, b] = nudge(taken, c, which, by, minDays, maxDays);
    setNow({ from: addDays(start, a), to: addDays(start, b) });
  };

  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...o });
  const long = fmt({ weekday: "long", day: "numeric", month: "long" });
  const wd = fmt({ weekday: "narrow" });
  const dd = fmt({ day: "numeric" });
  const date = (i: number) => new Date(`${addDays(start, i)}T00:00:00Z`);
  const count = cur ? cur[1] - cur[0] + 1 : 0;
  const inWords = summary && now ? summary(count, now) : new Intl.NumberFormat(locale, { style: "unit", unit: "day", unitDisplay: "long" }).format(count);
  const H = 140 * Z;
  // A long time gets a long zip that scrolls sideways.
  const many = days > 21;

  return (
    <div role="group" aria-label={label} aria-disabled={disabled || undefined} className={cx("part-zip", className)}
      style={{ ...TOKENS, opacity: disabled ? 0.5 : undefined, ...style }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div ref={roll} className={many ? "part-zip-many" : undefined}><div style={many ? { width: days * 30 + 68 * Z } : undefined}>
      {/* A zip is a thing, so time runs left to right in every language. */}
      <div ref={stage.root} dir="ltr" className="part-zip-box" style={{ height: H }}
        onPointerDown={(e) => {
          if (locked || e.button) return;
          const s = sim.current;
          const i = Math.floor((px(e) - s.pad) / s.unit);
          if (i >= 0 && i < days) down(2)(e);
        }} {...hand}>
        <canvas ref={stage.canvas} aria-hidden="true" />
        <div aria-hidden="true" className="part-zip-days" style={{ insetInline: 34 * Z, top: 11 * Z, gridTemplateColumns: `repeat(${days}, 1fr)` }}>
          {taken.map((t, i) => (
            <span key={i} data-busy={t || undefined} data-in={(cur && i >= cur[0] && i <= cur[1]) || undefined}>
              <small>{wd.format(date(i))}</small>
              {dd.format(date(i))}
            </span>
          ))}
        </div>
        <div ref={lining} className="part-zip-lining" aria-hidden="true" style={{ top: H * 0.6, opacity: 0 }}>
          <span>{count > 0 && inWords}</span>
        </div>
        {([0, 1] as const).map((k) => (
          <div key={k} ref={grips[k]} role="slider" tabIndex={disabled ? -1 : 0} className="part-zip-grip"
            aria-label={k ? (words?.to ?? "To") : (words?.from ?? "From")}
            aria-valuemin={0} aria-valuemax={days - 1} aria-valuenow={cur ? cur[k] : 0}
            aria-valuetext={cur ? long.format(date(cur[k])) : (words?.none ?? "Not set")}
            aria-disabled={disabled || undefined} aria-readonly={readOnly || undefined} aria-invalid={!!error || undefined}
            aria-describedby={`${uid}b${error ? ` ${uid}e` : ""}`}
            style={{ cursor: locked ? "default" : held === k ? "grabbing" : "grab" }}
            onPointerDown={down(k)} {...hand} onKeyDown={keys(k)} />
        ))}
      </div>
      </div></div>
      <span id={`${uid}b`} style={HIDDEN}>
        {taken.some(Boolean) && `${words?.busy ?? "Taken"}: ${taken.map((t, i) => t && long.format(date(i))).filter(Boolean).join(", ")}`}
      </span>
      {error && <p id={`${uid}e`} role="alert" style={{ margin: "10px 0 0", fontSize: "0.8125rem", color: "var(--part-bad)" }}>{error}</p>}
      {name && !disabled && now && (
        <>
          <input type="hidden" name={`${name}[from]`} value={now.from} />
          <input type="hidden" name={`${name}[to]`} value={now.to} />
        </>
      )}
    </div>
  );
}

const firstFree = (t: boolean[]) => {
  const i = t.indexOf(false);
  return i < 0 ? 0 : i;
};

const metalFill = (ctx: CanvasRenderingContext2D, m: RGB, y0: number, y1: number) => {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, rgba(shade(m, 0.55)));
  g.addColorStop(0.2, rgba(shade(m, 0.18)));
  g.addColorStop(0.42, rgba(shade(m, 0.68)));
  g.addColorStop(0.56, rgba(shade(m, -0.08)));
  g.addColorStop(1, rgba(shade(m, -0.5)));
  return g;
};

function toothSprite(m: RGB, z: number) {
  const c = document.createElement("canvas");
  const S = 3;
  const w = 9 * z;
  const h = 14.5 * z;
  c.width = Math.ceil(w * S);
  c.height = Math.ceil(h * S);
  const ctx = c.getContext("2d")!;
  ctx.scale(S, S);
  ctx.translate(w / 2, 0);
  z *= 1.32;
  // The head sits at the middle of the zip, the legs hold the cloth.
  ctx.beginPath();
  ctx.moveTo(-1.5 * z, 0.8 * z);
  ctx.quadraticCurveTo(0, -0.2 * z, 1.5 * z, 0.8 * z);
  ctx.lineTo(1.9 * z, 4 * z);
  ctx.lineTo(1.5 * z, 5.4 * z);
  ctx.lineTo(2.3 * z, 10 * z);
  ctx.lineTo(-2.3 * z, 10 * z);
  ctx.lineTo(-1.5 * z, 5.4 * z);
  ctx.lineTo(-1.9 * z, 4 * z);
  ctx.closePath();
  const g = ctx.createLinearGradient(-2.4 * z, 0, 2.4 * z, 0);
  g.addColorStop(0, rgba(shade(m, -0.3)));
  g.addColorStop(0.34, rgba(shade(m, 0.72)));
  g.addColorStop(0.6, rgba(m));
  g.addColorStop(1, rgba(shade(m, -0.58)));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,.55)";
  ctx.lineWidth = 0.6;
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,.65)";
  ctx.fillRect(-1 * z, 1.2 * z, 0.9 * z, 1.9 * z);
  return c;
}

const cloths = new Map<string, HTMLCanvasElement>();
/** Heavy cotton: a diagonal weave, uneven threads, a stitched hem. */
function canvasCloth(w: number, h: number, base: RGB) {
  // Several of the same size share one piece, weaving it takes a moment.
  const id = [w, h, ...base].join();
  const had = cloths.get(id);
  if (had) return had;
  if (cloths.size > 5) cloths.delete(cloths.keys().next().value!);
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * 2);
  c.height = Math.ceil(h * 2);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = rgba(base);
  ctx.fillRect(0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let y = 0; y < c.height; y++) {
    const row = (rnd(y * 7) - 0.5) * 9;
    for (let x = 0; x < c.width; x++) {
      const t = (x + y * 2) % 6;
      const v = (t < 2 ? 15 : t < 4 ? 0 : -15) + row + (rnd(x * 3 + y * 1777) - 0.5) * 17 + (rnd(x * 5 + 9) - 0.5) * 8 + (0.45 - y / c.height) * 26;
      const i = (y * c.width + x) * 4;
      d[i] += v;
      d[i + 1] += v;
      d[i + 2] += v;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.scale(2, 2);
  const th = mix(base, WHITE, 0.5);
  ctx.strokeStyle = "rgba(0,0,0,.35)";
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 3.4]);
  ctx.beginPath();
  ctx.roundRect(5, 6, w - 10, h - 10, 7);
  ctx.stroke();
  ctx.strokeStyle = rgba(th, 0.75);
  ctx.beginPath();
  ctx.roundRect(5, 5, w - 10, h - 10, 7);
  ctx.stroke();
  cloths.set(id, c);
  return c;
}

const CSS = `
.part-zip{width:100%}
.part-zip-box{position:relative;touch-action:pan-y;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.part-zip-many{overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;margin:-6px -6px 0;padding:6px 6px 14px}
.part-zip-many .part-zip-box{touch-action:pan-x pan-y}
.part-zip-days{position:absolute;display:grid;text-align:center;pointer-events:none;color:var(--zip-print,var(--zip-auto,#f4ece1));font-size:clamp(.72rem,2.4vw,.95rem);font-weight:600;line-height:1.15;font-variant-numeric:tabular-nums}
.part-zip-days small{display:block;font-size:.72em;font-weight:500;opacity:.72}
.part-zip-days span{opacity:.8;transition:transform .25s cubic-bezier(.3,1.6,.5,1),opacity .2s}
.part-zip-days span[data-in]{opacity:1;transform:translateY(-2px) scale(1.12)}
.part-zip-days span[data-busy]{opacity:.42;text-decoration:line-through}
.part-zip-lining{position:absolute;left:0;height:0;display:grid;place-items:center;pointer-events:none;overflow:clip;overflow-clip-margin:40px;text-align:center}
.part-zip-lining span{grid-area:1/1;transform:translateY(-52%);position:absolute;left:50%;translate:-50% 0;white-space:nowrap;font-weight:650;font-size:.95rem;color:var(--zip-lining-text,var(--part-accent-text,#fff));text-shadow:0 1px 3px rgba(0,0,0,.4)}
.part-zip-grip{position:absolute;left:0;top:34%;width:44px;height:66%;outline:none;touch-action:pan-y;border-radius:10px}
.part-zip-grip:focus-visible{box-shadow:0 0 0 2px var(--part-paper),0 0 0 4px var(--part-main)}
@media (prefers-reduced-motion:reduce){.part-zip-days span{transition:none}}
`;
