"use client";
/* eslint-disable */ // The moving state lives in refs on purpose, so a frame never renders React.
/**
 * Knit. A history you can unravel. Every change is a band of knitting.
 * Pull the yarn to undo, bring it back to knit the changes in again.
 */
import * as React from "react";
import {
  TOKENS, clamp, cx, lerp, mix, rgba, rnd, shade, useIsoEffect, useReset, useStage, useValue, wobble, type RGB, type Stage, hold,
} from "./parts-core";

export interface KnitStep {
  id: string;
  label: string;
  /** Small print, for example the time. */
  note?: string;
  /** A small picture of this version. */
  preview?: React.ReactNode;
  /** Which of the five wools, 1 to 5. By default they take turns. */
  wool?: 1 | 2 | 3 | 4 | 5;
}
export interface KnitProps {
  /** Oldest first. */
  steps: KnitStep[];
  /** How many changes are in. `steps.length` is the newest version, 0 is the start. */
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  name?: string;
  label?: string;
  /** Read aloud for the state before the first change. */
  startLabel?: string;
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/* ---------- rules ---------- */

/** Length of loose yarn when `u` changes are undone. */
export const yarn = (u: number, each: number, tail: number) => tail + u * each;
/**
 * How much is undone when the hand holds the end `dist` away.
 * A tight yarn unravels, a very slack one is knitted back in. In between nothing changes.
 */
export function unravel(u: number, dist: number, n: number, each: number, tail: number): number {
  const L = yarn(u, each, tail);
  if (dist > L * 0.97) return clamp((dist / 0.97 - tail) / each, 0, n);
  if (dist < L * 0.5) return clamp((dist / 0.5 - tail) / each, 0, n);
  return u;
}

const ROWS = 4;
const SEG = 7;
const TAIL = 58;
const SIZES = { sm: { cw: 9, rh: 8 }, md: { cw: 12, rh: 11 }, lg: { cw: 14, rh: 12.5 } };
type Wool = "w1" | "w2" | "w3" | "w4" | "w5";
interface Node {
  x: number;
  y: number;
  px: number;
  py: number;
}

export function Knit({
  steps, value, defaultValue, onChange, name, label = "History", startLabel = "Start", size = "md", disabled, readOnly, className, style,
}: KnitProps) {
  const n = steps.length;
  const [raw, setNow] = useValue<number>(value, defaultValue ?? n, onChange);
  const now = clamp(raw, 0, n);
  const locked = disabled || readOnly;
  const { cw, rh } = SIZES[size];
  const band = ROWS * rh;
  const grip = React.useRef<HTMLDivElement>(null);
  const list = React.useRef<HTMLOListElement>(null);
  const [held, setHeld] = React.useState(false);
  const sim = React.useRef({
    u: n - now, goal: n - now, sent: now, rope: [] as Node[], hand: null as null | { x: number; y: number; ox: number; oy: number },
    ex: 0, ey: 0, tug: 0, w: 0, x0: 0, cols: 12, each: 60, spin: 0, lastU: -1,
  });

  useIsoEffect(() => {
    const s = sim.current;
    if (now !== s.sent) {
      s.sent = now;
      s.goal = n - now;
    }
    s.goal = clamp(s.goal, 0, n);
    stage.wake();
  });

  const stage = useStage<Wool | "ink" | "paper">({
    bleed: { x: 30, top: 24, bottom: 24 },
    colors: {
      w1: "var(--knit-1, #c4472f)", w2: "var(--knit-2, #e6a93a)", w3: "var(--knit-3, #2f7a6b)", w4: "var(--knit-4, #34558b)", w5: "var(--knit-5, #e8dcc6)",
      ink: "var(--part-ink)", paper: "var(--part-paper)",
    },
    frame,
  });
  useReset(stage.root, value !== undefined, defaultValue ?? n, setNow);
  const cache = React.useRef<Map<string, HTMLCanvasElement>>(new Map());

  const H = n * band + 30;
  const pad = 14;

  function frame(st: Stage<Wool | "ink" | "paper">) {
    if (!n) return false;
    const { ctx, w, h, dt, calm } = st;
    const s = sim.current;
    const left = list.current ? list.current.offsetWidth + 18 : w * 0.36;
    const room = Math.max(74, Math.min(w * 0.34, 210));
    s.cols = Math.max(6, Math.floor((w - left - room) / cw));
    s.x0 = left;
    s.each = clamp((w * 0.78 - TAIL) / n, 24, 84);
    const { cols, each } = s;
    const base = h - pad;
    const total = cols * ROWS * n;

    /* ----- how much is undone ----- */
    const wool = (b: number) => st.color[`w${steps[b]?.wool ?? ((b % 5) + 1)}` as Wool];
    // Where the yarn leaves the cloth when `u` bands are open. Rows run back and forth.
    const at = (u: number) => {
      const left = clamp(total - u * cols * ROWS, 0, total);
      const row = Math.min(n * ROWS - 1, Math.floor(left / cols));
      const k = left - row * cols;
      const dir = row % 2 === 1 ? 1 : -1; // a band always ends at the right
      const col = dir > 0 ? k : cols - k;
      return { row, k, dir, x: s.x0 + col * cw, y: base - (row + 0.5) * rh };
    };
    if (s.w !== w) {
      s.w = w;
      s.rope = [];
    }
    const before = s.u;
    if (s.hand) {
      const p = at(s.u);
      const hx = s.hand.x + s.hand.ox;
      const hy = s.hand.y + s.hand.oy;
      const want = unravel(s.u, Math.hypot(hx - p.x, hy - p.y), n, each, TAIL);
      // Stitch after stitch slips: the yarn never jumps.
      const top = (each > 40 ? 9 : 14) * dt;
      s.u += clamp((want - s.u) * (1 - Math.exp(-dt * 16)), -top, top);
      const v = n - Math.round(s.u);
      if (v !== s.sent) {
        s.sent = v;
        s.goal = n - v;
        setNow(v);
      }
    } else if (Math.abs(s.goal - s.u) > 0.0005) {
      const go = (s.goal - s.u) * (1 - Math.exp(-dt * (calm ? 30 : 7)));
      const top = (calm ? 60 : 5) * dt;
      s.u += clamp(go, -top, top);
      if (Math.abs(s.goal - s.u) < 0.004) s.u = s.goal;
    }
    const slip = (s.u - before) * cols * ROWS;
    const P = at(s.u);

    /* ----- the loose yarn: a rope on a table ----- */
    const L = yarn(s.u, each, TAIL);
    const want = Math.max(3, Math.round(L / SEG) + 1);
    if (!s.rope.length) {
      s.ex = P.x + (P.dir > 0 ? 1 : 1) * TAIL * 0.8;
      s.ey = P.y + 12;
      for (let i = 0; i < want; i++) {
        const t = i / (want - 1);
        const x = lerp(P.x, Math.min(w - 24, P.x + TAIL * 0.8 + s.u * 14), t);
        const y = lerp(P.y, P.y + 12 + s.u * 18, t) + Math.sin(t * Math.PI * (1 + s.u * 1.4)) * (8 + s.u * 14);
        s.rope.push({ x, y, px: x, py: y });
      }
    }
    while (s.rope.length < want) {
      const q = s.rope[1];
      const r = rnd(s.rope.length * 13);
      const x = lerp(P.x, q.x, 0.5) + (r - 0.5) * 3;
      const y = lerp(P.y, q.y, 0.5) + (rnd(s.rope.length * 7) - 0.5) * 3;
      s.rope.splice(1, 0, { x, y, px: x - (r - 0.5) * 1.6, py: y });
    }
    while (s.rope.length > want && s.rope.length > 3) s.rope.splice(1, 1);
    const rope = s.rope;
    const end = rope.length - 1;
    const subs = 3;
    let motion = 0;
    for (let k = 0; k < subs; k++) {
      const drag = Math.pow(calm ? 0.0001 : 0.004, dt / subs);
      for (let i = 1; i <= end; i++) {
        const o = rope[i];
        const vx = (o.x - o.px) * drag;
        const vy = (o.y - o.py) * drag;
        o.px = o.x;
        o.py = o.y;
        o.x += vx;
        o.y += vy;
        motion = Math.max(motion, Math.abs(vx) + Math.abs(vy));
        // Yarn that was knitted remembers its loops, and it stays on the table.
        if (i > 1 && i < end) {
          const a = rope[i - 1];
          const b = rope[i + 1];
          const mx = (a.x + b.x) / 2 - o.x;
          const my = (a.y + b.y) / 2 - o.y;
          o.x += mx * 0.1;
          o.y += my * 0.1;
        }
        if (!s.hand) {
          const e = i === end ? 22 : 6;
          if (o.x > w - e) o.x += (w - e - o.x) * 0.2;
          if (o.y > h - e) o.y += (h - e - o.y) * 0.2;
          if (o.y < e) o.y += (e - o.y) * 0.2;
        }
        // Not through the cloth.
        const right = s.x0 + cols * cw + 5;
        if (i > 2 && o.x < right && o.y > base - (P.row + 1) * rh - 2) o.x += (right - o.x) * 0.12;
      }
      if (s.hand) {
        rope[end].x = s.hand.x + s.hand.ox;
        rope[end].y = s.hand.y + s.hand.oy;
      }
      for (let it = 0; it < 14; it++) {
        rope[0].x = P.x;
        rope[0].y = P.y;
        const seg = L / end;
        for (let i = 0; i < end; i++) {
          const a = rope[i];
          const b = rope[i + 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1e-3;
          // It can bunch up, but not stretch.
          const gap = d > seg ? d - seg : d < seg * 0.72 ? (d - seg * 0.72) * 0.35 : 0;
          if (!gap) continue;
          const wa = i === 0 ? 0 : 1;
          const wb = i + 1 === end && s.hand ? 0 : 1;
          const t = gap / d / (wa + wb || 1);
          a.x += dx * t * wa;
          a.y += dy * t * wa;
          b.x -= dx * t * wb;
          b.y -= dy * t * wb;
        }
      }
    }
    s.ex = rope[end].x;
    s.ey = rope[end].y;
    const straight = Math.hypot(s.ex - P.x, s.ey - P.y) / L;
    const tight = s.hand ? clamp((straight - 0.7) / 0.27, 0, 1) : 0;
    s.tug += (tight - s.tug) * (1 - Math.exp(-dt * 14));

    /* ----- the cloth ----- */
    const sprite = (c: RGB, kind: "v" | "u") => {
      const k = `${kind}${c.join()}${cw}`;
      let img = cache.current.get(k);
      if (!img) {
        if (cache.current.size > 40) cache.current.clear();
        cache.current.set(k, (img = stitch(c, cw, rh, kind)));
      }
      return img;
    };
    const pullX = Math.sign(s.ex - P.x || 1) * s.tug * 5;
    const pullY = clamp((s.ey - P.y) / 80, -1, 1) * s.tug * 4;
    const topY = base - (P.row + 1) * rh;
    if (P.row > 0 || P.k > 0) {
      ctx.save();
      ctx.shadowColor = `rgba(0,0,0,${st.dark ? 0.7 : 0.38})`;
      ctx.shadowBlur = 13;
      ctx.shadowOffsetY = 6;
      ctx.shadowOffsetX = 2;
      ctx.fillStyle = rgba(shade(wool(0), -0.5));
      ctx.beginPath();
      ctx.roundRect(s.x0 + 2, topY + rh, cols * cw - 4, base - topY - rh, 4);
      ctx.fill();
      ctx.restore();
    }
    const sw = cw * 1.36;
    const sh = rh * 2.02;
    for (let r = 0; r <= P.row; r++) {
      const c = wool(Math.floor(r / ROWS));
      const img = sprite(c, "v");
      const open = sprite(c, "u");
      const last = r === P.row;
      if (!last) {
        ctx.fillStyle = rgba(shade(c, -0.52));
        ctx.fillRect(s.x0 + 2.5, base - (r + 1) * rh - (r === P.row - 1 ? 0 : 2), cols * cw - 5, rh + 2);
      }
      const dir = r % 2 === 1 ? 1 : -1;
      for (let q = 0; q < cols; q++) {
        const seq = dir > 0 ? q : cols - 1 - q;
        const part = last ? clamp(P.k - seq, 0, 1) : 1;
        if (part <= 0) continue;
        const cxp = s.x0 + (q + 0.5) * cw;
        const cyp = base - (r + 0.5) * rh;
        const d2 = ((cxp - P.x) ** 2 + (cyp - P.y) ** 2) / 1500;
        const f = Math.exp(-d2);
        const jx = wobble(r * 0.7 + q * 0.31, 5) * 0.7 + pullX * f;
        const jy = wobble(q * 0.5 + r * 0.9, 8) * 0.6 + pullY * f;
        const above = r === n * ROWS - 1 ? false : last ? false : r === P.row - 1 ? (P.row % 2 === 1 ? q : cols - 1 - q) >= P.k : false;
        const live = above || (last && P.row < n * ROWS - 1) || (r === n * ROWS - 1);
        const s2 = part < 1 ? 0.8 + part * 0.2 : 1;
        ctx.drawImage(live ? open : img, cxp - (sw * s2) / 2 + jx, cyp - sh * 0.54 + jy - (live ? rh * 0.16 : 0), sw * s2, sh);
      }
    }
    // The edge it was started on.
    if (P.row > 0 || P.k > 0) {
      for (let q = 0; q < cols; q++) {
        const c = wool(0);
        ctx.fillStyle = rgba(shade(c, -0.4));
        ctx.beginPath();
        ctx.ellipse(s.x0 + (q + 0.5) * cw, base + 2.5, cw * 0.56, rh * 0.34, -0.25, 0, 7);
        ctx.fill();
        ctx.fillStyle = rgba(shade(c, 0.12));
        ctx.beginPath();
        ctx.ellipse(s.x0 + (q + 0.5) * cw, base + 1.4, cw * 0.48, rh * 0.24, -0.25, 0, 7);
        ctx.fill();
      }
    }

    /* ----- draw the yarn ----- */
    const thick = cw * 0.42;
    const pts: [number, number][] = [];
    const seg = L / end;
    // Fine points along a smooth line, waved like wool that was a stitch a moment ago.
    for (let i = 0; i < end; i++) {
      const a = rope[Math.max(0, i - 1)];
      const b = rope[i];
      const c = rope[i + 1];
      const d = rope[Math.min(end, i + 2)];
      for (let k = 0; k < 3; k++) {
        const t = k / 3;
        const t2 = t * t;
        const t3 = t2 * t;
        const fx = (p: number, q: number, r: number, z: number) => 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - z) * t2 + (3 * q - p - 3 * r + z) * t3);
        const x = fx(a.x, b.x, c.x, d.x);
        const y = fx(a.y, b.y, c.y, d.y);
        const len = Math.hypot(c.x - a.x, c.y - a.y) || 1;
        const fromEnd = L - (i + t) * seg;
        const local = clamp(Math.hypot(c.x - b.x, c.y - b.y) / seg, 0, 1);
        const amp = thick * 0.95 * (1 - s.tug * 0.75) * (0.55 + 0.45 * local) * clamp((i + t) / 2, 0, 1) * clamp((fromEnd - 14) / 24, 0, 1);
        const wv = Math.sin(fromEnd * 0.62) * amp;
        pts.push([x - ((c.y - a.y) / len) * wv, y + ((c.x - a.x) / len) * wv]);
      }
    }
    pts.push([rope[end].x, rope[end].y]);
    const colorAt = (k: number) => {
      const fromEnd = L - (k / 3) * seg;
      const b = clamp(n - 1 - Math.floor((fromEnd - TAIL) / each), 0, n - 1);
      return fromEnd < TAIL ? n - 1 : b;
    };
    const runs: { b: number; from: number; to: number }[] = [];
    for (let k = 0; k < pts.length; k++) {
      const b = colorAt(k);
      const r = runs[runs.length - 1];
      if (r && r.b === b) r.to = k;
      else runs.push({ b, from: Math.max(0, k - 1), to: k });
    }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const trace = (from: number, to: number, ox = 0, oy = 0) => {
      ctx.beginPath();
      ctx.moveTo(pts[from][0] + ox, pts[from][1] + oy);
      for (let k = from + 1; k <= to; k++) ctx.lineTo(pts[k][0] + ox, pts[k][1] + oy);
    };
    const lift = s.hand ? 6 : 3;
    ctx.strokeStyle = `rgba(0,0,0,${st.dark ? 0.45 : 0.2})`;
    ctx.lineWidth = thick * 1.3;
    ctx.filter = "blur(2px)";
    trace(0, pts.length - 1, 2, lift);
    ctx.stroke();
    ctx.filter = "none";
    for (const r of runs) {
      const c = wool(r.b);
      trace(r.from, r.to);
      ctx.strokeStyle = rgba(shade(c, -0.48));
      ctx.lineWidth = thick * 1.22;
      ctx.stroke();
      ctx.strokeStyle = rgba(c);
      ctx.lineWidth = thick * 0.94;
      ctx.stroke();
      trace(r.from, r.to, -thick * 0.13, -thick * 0.16);
      ctx.strokeStyle = rgba(shade(c, 0.36), 0.95);
      ctx.lineWidth = thick * 0.42;
      ctx.setLineDash([2.6, 2.4]);
      ctx.stroke();
      ctx.setLineDash([]);
      trace(r.from, r.to, thick * 0.2, thick * 0.2);
      ctx.strokeStyle = rgba(shade(c, -0.36), 0.7);
      ctx.lineWidth = thick * 0.26;
      ctx.setLineDash([1.8, 3.2]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // Fluff.
    ctx.lineWidth = 0.5;
    for (let k = 2; k < pts.length; k += 2) {
      const c = wool(colorAt(k));
      const a = rnd(k * 9) * 6.28;
      ctx.strokeStyle = rgba(shade(c, 0.3), 0.4);
      ctx.beginPath();
      ctx.moveTo(pts[k][0], pts[k][1]);
      ctx.quadraticCurveTo(pts[k][0] + Math.cos(a) * 4, pts[k][1] + Math.sin(a) * 4, pts[k][0] + Math.cos(a + 0.6) * (4 + rnd(k) * 4), pts[k][1] + Math.sin(a + 0.6) * (4 + rnd(k) * 4));
      ctx.stroke();
    }

    /* ----- the end is tied to a wooden toggle ----- */
    const q = rope[Math.max(0, end - 2)];
    const ang = Math.atan2(s.ey - q.y, s.ex - q.x);
    s.spin += Math.atan2(Math.sin(ang - s.spin), Math.cos(ang - s.spin)) * (1 - Math.exp(-dt * 16));
    ctx.save();
    ctx.translate(s.ex, s.ey);
    ctx.rotate(s.spin + Math.PI / 2);
    const tl = 15 + (size === "lg" ? 3 : 0);
    const tr = 5.6;
    ctx.save();
    ctx.shadowColor = `rgba(0,0,0,${st.dark ? 0.7 : 0.42})`;
    ctx.shadowBlur = s.hand ? 12 : 6;
    ctx.shadowOffsetY = s.hand ? 8 : 3;
    const g = ctx.createLinearGradient(0, -tr, 0, tr);
    g.addColorStop(0, "#d9a566");
    g.addColorStop(0.3, "#f2cf9b");
    g.addColorStop(0.55, "#c58a4a");
    g.addColorStop(1, "#7c4d22");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-tl, 0);
    ctx.bezierCurveTo(-tl, -tr * 0.8, -tl * 0.6, -tr, 0, -tr);
    ctx.bezierCurveTo(tl * 0.6, -tr, tl, -tr * 0.8, tl, 0);
    ctx.bezierCurveTo(tl, tr * 0.8, tl * 0.6, tr, 0, tr);
    ctx.bezierCurveTo(-tl * 0.6, tr, -tl, tr * 0.8, -tl, 0);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(90,50,16,.3)";
    ctx.lineWidth = 0.6;
    for (let k = -2; k < 3; k++) {
      ctx.beginPath();
      ctx.moveTo(-tl * 0.86, k * 1.7);
      ctx.bezierCurveTo(-4, k * 2.2 - 1, 4, k * 1.8 + 1, tl * 0.86, k * 1.6);
      ctx.stroke();
    }
    const tc = wool(n - 1);
    for (let k = -1; k <= 1; k++) {
      ctx.strokeStyle = rgba(shade(tc, -0.45));
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(k * 2.8 - 0.8, -tr - 0.6);
      ctx.lineTo(k * 2.8 + 0.8, tr + 0.6);
      ctx.stroke();
      ctx.strokeStyle = rgba(shade(tc, 0.12));
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.restore();

    if (grip.current) grip.current.style.transform = `translate(${s.ex - 24}px, ${s.ey - 24}px)`;
    return !!s.hand || motion > 0.03 || Math.abs(s.goal - s.u) > 0.0005 || s.tug > 0.004 || Math.abs(slip) > 0.01;
  }

  const pos = (e: React.PointerEvent) => {
    const b = stage.root.current!.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top] as const;
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (locked || e.button) return;
    hold(e);
    const [x, y] = pos(e);
    const s = sim.current;
    s.hand = { x, y, ox: s.ex - x, oy: s.ey - y };
    setHeld(true);
    stage.wake();
  };
  const move = (e: React.PointerEvent) => {
    const s = sim.current;
    if (s.hand) [s.hand.x, s.hand.y] = pos(e);
  };
  const up = () => {
    const s = sim.current;
    if (!s.hand) return;
    s.hand = null;
    s.goal = n - s.sent;
    setHeld(false);
    stage.wake();
  };
  const keys = (e: React.KeyboardEvent) => {
    if (locked) return;
    const go: Record<string, number> = { ArrowUp: now + 1, ArrowRight: now + 1, ArrowDown: now - 1, ArrowLeft: now - 1, Home: 0, End: n, PageUp: now + 3, PageDown: now - 3 };
    if (go[e.key] === undefined) return;
    e.preventDefault();
    setNow(clamp(go[e.key], 0, n));
  };

  return (
    <div role="group" aria-label={label} aria-disabled={disabled || undefined} className={cx("part-knit", className)}
      style={{ ...TOKENS, opacity: disabled ? 0.5 : undefined, ...style }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div ref={stage.root} dir="ltr" style={{ position: "relative", height: H }}>
        <canvas ref={stage.canvas} aria-hidden="true" />
        <ol ref={list} className="part-knit-list" style={{ bottom: pad }}>
          {steps.map((x, i) => (
            <li key={x.id} style={{ height: band }}>
              <button type="button" tabIndex={-1} disabled={locked} data-out={i >= now || undefined} data-top={i === now - 1 || undefined} aria-current={i === now - 1 ? "step" : undefined}
                onClick={() => setNow(i + 1)}>
                {x.preview && <span className="part-knit-pic">{x.preview}</span>}
                <span className="part-knit-text"><b>{x.label}</b>{x.note && <small>{x.note}</small>}</span>
              </button>
            </li>
          )).reverse()}
        </ol>
        <div ref={grip} role="slider" tabIndex={disabled ? -1 : 0} className="part-knit-grip" aria-label={label} aria-orientation="vertical"
          aria-valuemin={0} aria-valuemax={n} aria-valuenow={now} aria-valuetext={now ? `${now} / ${n}: ${steps[now - 1].label}` : startLabel}
          aria-disabled={disabled || undefined} aria-readonly={readOnly || undefined}
          style={{ cursor: locked ? "default" : held ? "grabbing" : "grab" }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onKeyDown={keys} />
      </div>
      {name && !disabled && <input type="hidden" name={name} value={now} />}
    </div>
  );
}

/** One stitch in wool: two leaning drops, or an open loop when nothing holds it from above. */
function stitch(c: RGB, cw: number, rh: number, kind: "v" | "u") {
  const S = 3;
  const w = cw * 1.36;
  const h = rh * 2.02;
  const el = document.createElement("canvas");
  el.width = Math.ceil(w * S);
  el.height = Math.ceil(h * S);
  const ctx = el.getContext("2d")!;
  ctx.scale(S, S);
  ctx.translate(w / 2, h * 0.54);
  const strand = (sg: number) => {
    ctx.save();
    ctx.scale(sg, 1);
    ctx.beginPath();
    ctx.moveTo(cw * 0.03, rh * 0.86);
    ctx.bezierCurveTo(cw * 0.02, rh * 0.3, cw * 0.2, -rh * 0.62, cw * 0.44, -rh * 0.82);
    ctx.bezierCurveTo(cw * 0.66, -rh * 0.86, cw * 0.62, -rh * 0.2, cw * 0.42, rh * 0.2);
    ctx.bezierCurveTo(cw * 0.28, rh * 0.52, cw * 0.16, rh * 0.8, cw * 0.03, rh * 0.86);
    ctx.closePath();
    const g = ctx.createLinearGradient(sg > 0 ? cw * 0.05 : cw * 0.55, rh * 0.2, sg > 0 ? cw * 0.55 : cw * 0.05, -rh * 0.1);
    g.addColorStop(0, rgba(shade(c, -0.34)));
    g.addColorStop(0.4, rgba(shade(c, 0.12)));
    g.addColorStop(0.62, rgba(shade(c, 0.22)));
    g.addColorStop(1, rgba(shade(c, -0.36)));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = rgba(shade(c, -0.62), 0.55);
    ctx.lineWidth = 0.55;
    ctx.stroke();
    ctx.clip();
    // Two plies, twisted.
    for (let k = -3; k < 5; k++) {
      ctx.strokeStyle = k % 2 ? rgba(shade(c, 0.45), 0.5) : rgba(shade(c, -0.5), 0.42);
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(-cw * 0.05, rh * (0.22 * k + 0.12));
      ctx.quadraticCurveTo(cw * 0.3, rh * (0.22 * k - 0.1), cw * 0.7, rh * (0.22 * k + 0.16));
      ctx.stroke();
    }
    ctx.restore();
  };
  if (kind === "u") {
    for (const [col, lw] of [[shade(c, -0.55), cw * 0.42], [shade(c, 0.04), cw * 0.32], [shade(c, 0.4), cw * 0.11]] as const) {
      ctx.strokeStyle = rgba(col);
      ctx.lineWidth = lw;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-cw * 0.14, rh * 0.75);
      ctx.bezierCurveTo(-cw * 0.62, -rh * 0.3, -cw * 0.36, -rh * 0.88, 0, -rh * 0.88);
      ctx.bezierCurveTo(cw * 0.36, -rh * 0.88, cw * 0.62, -rh * 0.3, cw * 0.14, rh * 0.75);
      ctx.stroke();
    }
  } else {
    strand(1);
    strand(-1);
  }
  ctx.lineWidth = 0.35;
  for (let k = 0; k < 9; k++) {
    const a = rnd(k + 3) * 6.28;
    const x = (rnd(k * 3) - 0.5) * cw;
    const y = (rnd(k * 5) - 0.5) * rh * 1.5;
    ctx.strokeStyle = rgba(mix(c, [255, 255, 255], 0.4), 0.35);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 2.4, y + Math.sin(a) * 2.4);
    ctx.stroke();
  }
  return el;
}

const CSS = `
.part-knit{width:100%}
.part-knit-list{position:absolute;left:0;margin:0;padding:0;list-style:none;max-width:42%}
.part-knit-list li,.part-knit-list button{max-width:100%}
.part-knit-list li{display:flex;align-items:center}
.part-knit-list button{display:flex;align-items:center;gap:10px;height:100%;border:0;background:none;padding:0;margin:0;font:inherit;color:var(--part-ink);text-align:left;cursor:pointer;min-width:0;opacity:.78;transition:opacity .2s}
.part-knit-list button:disabled{cursor:default}
.part-knit-list button[data-top]{opacity:1}
.part-knit-list button[data-top] b{font-weight:700}
.part-knit-list button[data-out]{opacity:.38}
.part-knit-list button[data-out] b{text-decoration:line-through;text-decoration-thickness:1px}
.part-knit-list button:hover{opacity:1}
.part-knit-text{min-width:0;display:block}
.part-knit-list b{display:block;font-size:.9rem;line-height:1.15;font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.part-knit-list small{display:block;font-size:.75rem;line-height:1.2;color:var(--part-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.part-knit-pic{flex:none;width:34px;height:28px;overflow:hidden;border-radius:3px;display:grid}
.part-knit-grip{position:absolute;left:0;top:0;width:48px;height:48px;border-radius:50%;outline:none;touch-action:none;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}
.part-knit-grip:focus-visible{box-shadow:0 0 0 2px var(--part-main)}
`;
