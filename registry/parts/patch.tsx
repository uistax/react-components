"use client";
/* eslint-disable */ // The moving state lives in refs on purpose, so a frame never renders React.
/**
 * Patch. Match things on the left with things on the right by plugging in cables.
 * Made for CSV columns to fields, and for connecting two services.
 */
import * as React from "react";
import { HIDDEN, TOKENS, clamp, cx, hash, lerp, rgba, rnd, shade, useReset, useStage, useValue, type RGB, type Stage, hold } from "./parts-core";

export interface PatchEnd {
  id: string;
  label: string;
  note?: string;
}
export interface PatchTarget extends PatchEnd {
  required?: boolean;
}
/** Target id to source id. */
export type PatchValue = Record<string, string>;
export interface PatchProps {
  /** Left: what you have. The `note` is a sample, it shows up at the other end of the cable. */
  sources: PatchEnd[];
  /** Right: what is needed. */
  targets: PatchTarget[];
  value?: PatchValue;
  defaultValue?: PatchValue;
  onChange?: (value: PatchValue) => void;
  /** May this source go into this target? */
  allow?: (source: PatchEnd, target: PatchTarget) => boolean;
  /** Hidden fields `name[target]`. */
  name?: string;
  label?: string;
  sourcesLabel?: string;
  targetsLabel?: string;
  words?: { empty?: string; required?: string; hint?: string };
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
  className?: string;
  style?: React.CSSProperties;
}

/* ---------- rules ---------- */

/** Plug a source into a target. One cable per source and per target. `null` pulls it out. */
export function plug(v: PatchValue, source: string, target: string | null): PatchValue {
  const out: PatchValue = {};
  for (const [t, s] of Object.entries(v)) if (s !== source && t !== target) out[t] = s;
  if (target) out[target] = source;
  return out;
}

const ROW = 54;
const N = 22;
const COLORS = ["#d8432e", "#e3a92f", "#2f7f9c", "#4c8b57", "#8a4f9e", "#e07a3f", "#3a53a0", "#c5587f", "#5e6a72"];
interface Pt {
  x: number;
  y: number;
  px: number;
  py: number;
}
interface Cable {
  p: Pt[];
  /** The plug: position, and how far it is in, 0..1. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  in: number;
  spark: number;
  /** The sample on its way through the cable, 0..1, or -1. */
  run: number;
}

export function Patch({
  sources, targets, value, defaultValue = {}, onChange, allow, name, label = "Match", sourcesLabel, targetsLabel, words, disabled, readOnly, error,
  className, style,
}: PatchProps) {
  const uid = React.useId();
  const [now, setNow, latest] = useValue<PatchValue>(value, defaultValue, onChange);
  const locked = disabled || readOnly;
  const [held, setHeld] = React.useState<string | null>(null);
  const [tapped, setTapped] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState<string | null>(null);
  const plugs = React.useRef<Record<string, HTMLButtonElement | null>>({});
  const jacks = React.useRef<Record<string, HTMLElement | null>>({});
  const outs = React.useRef<Record<string, HTMLElement | null>>({});
  const sim = React.useRef({
    c: {} as Record<string, Cable>, hand: null as null | { id: string; x: number; y: number; ox: number; oy: number; near: string | null; moved: boolean }, w: 0,
    jx: {} as Record<string, [number, number]>, ox: {} as Record<string, [number, number]>,
  });
  const color = (id: string) => COLORS[Math.max(0, sources.findIndex((s) => s.id === id)) % COLORS.length];

  const measure = () => {
    const s = sim.current;
    const at = (el: HTMLElement | null | undefined): [number, number] => {
      let x = 0;
      let y = 0;
      let n: HTMLElement | null = el ?? null;
      while (n && n !== stage.root.current) (x += n.offsetLeft), (y += n.offsetTop), (n = n.offsetParent as HTMLElement | null);
      return [x + (el?.offsetWidth ?? 0) / 2, y + (el?.offsetHeight ?? 0) / 2];
    };
    for (const t of targets) s.jx[t.id] = at(jacks.current[t.id]);
    for (const o of sources) s.ox[o.id] = at(outs.current[o.id]);
  };
  const stage = useStage({
    bleed: { x: 24, top: 20, bottom: 40 },
    colors: { main: "var(--part-main)", ink: "var(--part-ink)", bad: "var(--part-bad)", good: "var(--patch-on, #45c46b)" },
    resize: () => measure(),
    frame,
  });
  useReset(stage.root, value !== undefined, defaultValue, setNow);
  React.useEffect(() => {
    measure();
    stage.wake();
  });

  function frame(st: Stage<"main" | "ink" | "bad" | "good">) {
    const { ctx, w, dt, calm, dark } = st;
    const s = sim.current;
    if (s.w !== w) (s.w = w), measure();
    const v = latest.current;
    const of = Object.fromEntries(Object.entries(v).map(([t, q]) => [q, t]));
    let busy = !!s.hand;
    const rtl = st.rtl;
    const face = rtl ? -1 : 1;

    const sub = 4;
    for (let k = 0; k < sub; k++) {
      const d = dt / sub;
      sources.forEach((src, si) => {
        const o = s.ox[src.id];
        if (!o) return;
        const target = of[src.id];
        const jack = target ? s.jx[target] : null;
        const parkX = o[0] + face * Math.min(40, Math.abs((s.jx[targets[0]?.id]?.[0] ?? o[0] + 200) - o[0]) * 0.42);
        const parkY = o[1] + 3;
        let c = s.c[src.id];
        if (!c) {
          const e = jack ?? [parkX, parkY];
          c = s.c[src.id] = {
            p: Array.from({ length: N }, (_, i) => {
              const t = i / (N - 1);
              const x = o[0] + (e[0] - o[0]) * t;
              const y = o[1] + (e[1] - o[1]) * t + Math.sin(t * 3.14) * 20;
              return { x, y, px: x, py: y };
            }),
            x: e[0], y: e[1], vx: 0, vy: 0, a: 0, in: jack ? 1 : 0, spark: 0, run: -1,
          };
        }
        const H = s.hand?.id === src.id ? s.hand : null;
        // The plug.
        let tx = parkX;
        let ty = parkY;
        let kk = 170;
        let cc = 17;
        let goIn = 0;
        if (H && H.moved) {
          tx = H.x + H.ox;
          ty = H.y + H.oy;
          kk = 700;
          cc = 44;
          H.near = null;
          for (const t of targets) {
            const j = s.jx[t.id];
            if (!j || (allow && !allow(src, t))) continue;
            const q = Math.hypot(tx - (j[0] - face * 8), ty - j[1]);
            // Let go anywhere on the field, not only on the socket.
            if (face * (tx - j[0]) > -6 && Math.abs(ty - j[1]) < ROW / 2) H.near = t.id;
            if (q < 30) {
              // The jack catches the tip.
              const g = 1 - q / 30;
              tx += (j[0] - face * 12 - tx) * g * 0.85;
              ty += (j[1] - ty) * g * 0.95;
              H.near = t.id;
              goIn = 0.35 * g;
              break;
            }
          }
        } else if (jack) {
          tx = jack[0];
          ty = jack[1];
          kk = 420;
          cc = 27;
          goIn = Math.hypot(c.x - tx, c.y - ty) < 10 ? 1 : 0;
        }
        if (calm) (kk = 700), (cc = 52);
        c.vx += (kk * (tx - c.x) - cc * c.vx) * d;
        c.vy += (kk * (ty - c.y) - cc * c.vy) * d;
        c.x += c.vx * d;
        c.y += c.vy * d;
        const was = c.in;
        c.in += (goIn - c.in) * (1 - Math.exp(-d * (goIn > c.in ? 26 : 16)));
        if (was < 0.6 && c.in >= 0.6 && !calm) c.run = 0;
        if (c.run >= 0 && (c.run += d * 2.6) >= 1) (c.run = -1), (c.spark = 1);
        c.spark = Math.max(0, c.spark - d * 2.4);
        const free = !jack && !(H && H.moved);
        // The cable hangs from both ends.
        const back = 15;
        const lean = (H && H.moved && !H.near ? clamp(c.vx * 0.0016 * face, -0.7, 0.7) + clamp(c.vy * 0.0012, -0.6, 0.6) : 0) * face + (free ? 0.9 * face : 0);
        c.a += (lean - c.a) * (1 - Math.exp(-d * 14));
        const ex = c.x - face * Math.cos(c.a) * back * (1 - c.in * 0.35);
        const ey = c.y - face * Math.sin(c.a) * back;
        const span = Math.hypot(ex - o[0], ey - o[1]);
        const slack = free ? 26 : 30 + (si % 4) * 9 + rnd(hash(src.id)) * 10;
        const len = (span + slack * clamp(span / 150, 0.45, 1.25)) / (N - 1);
        const p = c.p;
        const drag = Math.pow(calm ? 0.0002 : 0.03, d);
        for (let i = 1; i < N - 1; i++) {
          const q = p[i];
          const nx = q.x + (q.x - q.px) * drag;
          const ny = q.y + (q.y - q.py) * drag + 1500 * d * d;
          q.px = q.x;
          q.py = q.y;
          q.x = nx;
          q.y = ny;
          if (Math.abs(q.x - q.px) + Math.abs(q.y - q.py) > 0.03) busy = true;
        }
        for (let it = 0; it < 9; it++) {
          p[0].x = o[0] + face * 5;
          p[0].y = o[1];
          p[1].x += (o[0] + face * (5 + len) - p[1].x) * 0.6;
          p[1].y += (o[1] + 1 - p[1].y) * 0.6;
          p[N - 1].x = ex;
          p[N - 1].y = ey;
          const bx = ex - face * Math.cos(c.a) * len;
          const by = ey - face * Math.sin(c.a) * len;
          p[N - 2].x += (bx - p[N - 2].x) * 0.7;
          p[N - 2].y += (by - p[N - 2].y) * 0.7;
          for (let i = 0; i < N - 1; i++) {
            const a = p[i];
            const b = p[i + 1];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dd = Math.hypot(dx, dy) || 1e-3;
            const f = (dd - len) / dd / 2;
            if (i) (a.x += dx * f), (a.y += dy * f);
            if (i < N - 2) (b.x -= dx * f), (b.y -= dy * f);
          }
        }
        if (Math.abs(c.vx) + Math.abs(c.vy) > 1 || c.spark > 0 || c.run >= 0 || Math.abs(goIn - c.in) > 0.01) busy = true;
      });
    }

    /* ----- sockets and lamps. The panel itself is CSS, below the canvas. ----- */
    const jackAt = (x: number, y: number, R: number, near: boolean) => {
      // A nut, a ring and a dark hole.
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.45)";
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        const q = [x + Math.cos(a) * R, y + Math.sin(a) * R] as const;
        if (i) ctx.lineTo(...q);
        else ctx.moveTo(...q);
      }
      ctx.closePath();
      const g = ctx.createLinearGradient(x - R, y - R, x + R, y + R);
      g.addColorStop(0, "#f6f6f4");
      g.addColorStop(0.45, "#a9adb0");
      g.addColorStop(0.6, "#e3e5e5");
      g.addColorStop(1, "#6c7175");
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();
      const r = R * 0.7;
      const g2 = ctx.createLinearGradient(x, y - r, x, y + r);
      g2.addColorStop(0, "#6f7477");
      g2.addColorStop(1, "#f3f4f3");
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fill();
      const g3 = ctx.createRadialGradient(x, y + 1, 0, x, y, r * 0.74);
      g3.addColorStop(0, "#000");
      g3.addColorStop(1, "#2a2624");
      ctx.fillStyle = g3;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.74, 0, 7);
      ctx.fill();
      if (near) {
        ctx.strokeStyle = rgba(st.color.main);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, R + 4, 0, 7);
        ctx.stroke();
      }
    };
    const lamp = (x: number, y: number, on: number, need: boolean) => {
      const c: RGB = on > 0.5 ? st.color.good : need ? st.color.bad : [120, 120, 116];
      const lit = on > 0.5 || need;
      if (lit) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, 12);
        g.addColorStop(0, rgba(c, dark ? 0.6 : 0.42));
        g.addColorStop(1, rgba(c, 0));
        ctx.fillStyle = g;
        ctx.fillRect(x - 12, y - 12, 24, 24);
      }
      const g = ctx.createRadialGradient(x - 1.2, y - 1.5, 0, x, y, 4.2);
      g.addColorStop(0, rgba(shade(c, 0.75)));
      g.addColorStop(0.5, rgba(shade(c, lit ? 0.1 : -0.1)));
      g.addColorStop(1, rgba(shade(c, -0.5)));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 7);
      ctx.fill();
    };
    for (const t of targets) {
      const j = s.jx[t.id];
      if (!j) continue;
      const src = v[t.id];
      const inn = src && !(s.c[src]?.run >= 0) ? (s.c[src]?.in ?? 0) : 0;
      jackAt(j[0], j[1], 14, s.hand?.near === t.id);
      lamp(j[0] + face * 30, j[1], inn, !!t.required);
    }

    /* ----- cables, the held one on top ----- */
    const order = [...sources].sort((a, b) => (s.hand?.id === a.id ? 1 : 0) - (s.hand?.id === b.id ? 1 : 0));
    const path = (p: Pt[], ox: number, oy: number) => {
      ctx.beginPath();
      ctx.moveTo(p[0].x + ox, p[0].y + oy);
      for (let i = 1; i < N - 1; i++) ctx.quadraticCurveTo(p[i].x + ox, p[i].y + oy, (p[i].x + p[i + 1].x) / 2 + ox, (p[i].y + p[i + 1].y) / 2 + oy);
      ctx.lineTo(p[N - 1].x + ox, p[N - 1].y + oy);
    };
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const src of order) {
      const c = s.c[src.id];
      if (!c) continue;
      const col = toRgb(color(src.id));
      const up = s.hand?.id === src.id ? 1 : 0;
      ctx.lineWidth = 7;
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = `rgba(0,0,0,${0.17 * (1 - k * 0.2)})`;
        ctx.lineWidth = 5 + k * 3;
        path(c.p, 3 + up * 5, 7 + up * 9);
        ctx.stroke();
      }
      for (const [ox, oy, lw, cc, a] of [
        [0, 0, 8.8, shade(col, -0.6), 1], [-0.2, -0.4, 7.2, shade(col, -0.14), 1], [-0.7, -1.1, 4.4, shade(col, 0.16), 1], [-1.3, -2, 1.5, shade(col, 0.8), 0.9],
      ] as const) {
        path(c.p, ox, oy);
        ctx.strokeStyle = rgba(cc, a);
        ctx.lineWidth = lw;
        ctx.stroke();
      }
      if (c.run >= 0) {
        // The sample runs through the cable to its field.
        const f = c.run * c.run * (3 - 2 * c.run) * (N - 1);
        const i = Math.min(N - 2, f | 0);
        const gx = lerp(c.p[i].x, c.p[i + 1].x, f - i);
        const gy = lerp(c.p[i].y, c.p[i + 1].y, f - i) - 1;
        ctx.globalCompositeOperation = "lighter";
        const gg = ctx.createRadialGradient(gx, gy, 0, gx, gy, 26);
        gg.addColorStop(0, "rgba(255,255,255,1)");
        gg.addColorStop(0.16, rgba(shade(col, 0.55), 0.9));
        gg.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = gg;
        ctx.fillRect(gx - 26, gy - 26, 52, 52);
        ctx.globalCompositeOperation = "source-over";
      }
      // Where it leaves the wall.
      const o = s.ox[src.id];
      ctx.fillStyle = rgba(shade(col, -0.4));
      ctx.beginPath();
      ctx.arc(o[0], o[1], 9.5, 0, 7);
      ctx.fill();
      const rg = ctx.createRadialGradient(o[0] - 3, o[1] - 3, 0, o[0], o[1], 9);
      rg.addColorStop(0, rgba(shade(col, 0.55)));
      rg.addColorStop(0.6, rgba(col));
      rg.addColorStop(1, rgba(shade(col, -0.35)));
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(o[0], o[1], 8, 0, 7);
      ctx.fill();
      // The plug.
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.a);
      ctx.scale(face, 1);
      ctx.save();
      const show = 1 - c.in;
      const tip = 15 * show;
      if (tip > 0.5) {
        const mg = ctx.createLinearGradient(0, -3.4, 0, 3.4);
        mg.addColorStop(0, "#8d7434");
        mg.addColorStop(0.3, "#fff3c4");
        mg.addColorStop(0.6, "#d3ab4a");
        mg.addColorStop(1, "#6d5520");
        ctx.fillStyle = mg;
        ctx.fillRect(0, -3.2, tip * 0.66, 6.4);
        ctx.fillStyle = "#1d1b19";
        ctx.fillRect(tip * 0.44, -3.2, 1.6, 6.4);
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.moveTo(tip * 0.66, -2.2);
        ctx.quadraticCurveTo(tip * 0.86, -3.8, tip, 0);
        ctx.quadraticCurveTo(tip * 0.86, 3.8, tip * 0.66, 2.2);
        ctx.fill();
      }
      ctx.shadowColor = "rgba(0,0,0,.5)";
      ctx.shadowBlur = up ? 10 : 4;
      ctx.shadowOffsetY = up ? 7 : 2.5;
      const bg = ctx.createLinearGradient(0, -7.5, 0, 7.5);
      bg.addColorStop(0, rgba(shade(col, -0.25)));
      bg.addColorStop(0.26, rgba(shade(col, 0.52)));
      bg.addColorStop(0.5, rgba(col));
      bg.addColorStop(1, rgba(shade(col, -0.55)));
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(1, -7);
      ctx.lineTo(-13, -6.4);
      ctx.quadraticCurveTo(-20, -4.6, -24, -3.6);
      ctx.lineTo(-24, 3.6);
      ctx.quadraticCurveTo(-20, 4.6, -13, 6.4);
      ctx.lineTo(1, 7);
      ctx.quadraticCurveTo(3, 0, 1, -7);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "rgba(0,0,0,.28)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-3 - i * 3, -6.4 + i * 0.2);
        ctx.lineTo(-3 - i * 3, 6.4 - i * 0.2);
        ctx.stroke();
      }
      ctx.restore();
      if (c.spark > 0) {
        ctx.strokeStyle = rgba(st.color.good, c.spark);
        ctx.lineWidth = 2 * c.spark;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 13 + (1 - c.spark) * 17, 0, 7);
        ctx.stroke();
      }
      const el = plugs.current[src.id];
      if (el) el.style.transform = `translate(${c.x - 28 - face * 6}px,${c.y - 22}px)`;
    }
    return busy;
  }

  const point = (e: React.PointerEvent) => {
    const b = stage.root.current!.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top] as const;
  };
  const down = (id: string) => (e: React.PointerEvent<HTMLButtonElement>) => {
    if (locked || e.button) return;
    hold(e);
    const [x, y] = point(e);
    const c = sim.current.c[id];
    if (!c) return;
    sim.current.hand = { id, x, y, ox: c.x - x, oy: c.y - y, near: null, moved: false };
    setHeld(id);
    stage.wake();
  };
  const move = (e: React.PointerEvent) => {
    const H = sim.current.hand;
    if (!H) return;
    const [x, y] = point(e);
    if (Math.hypot(x - H.x, y - H.y) > 3) H.moved = true;
    if (H.moved) (H.x = x), (H.y = y);
  };
  const up = () => {
    const s = sim.current;
    const H = s.hand;
    if (!H) return;
    s.hand = null;
    setHeld(null);
    stage.wake();
    if (!H.moved) return setTapped((t) => (t === H.id ? null : H.id));
    setTapped(null);
    const was = Object.entries(latest.current).find(([, q]) => q === H.id)?.[0] ?? null;
    if (H.near !== was) setNow(plug(latest.current, H.id, H.near));
  };
  /** Without dragging: tap a plug, then tap a field. */
  const tap = (e: React.MouseEvent) => {
    const src = sources.find((s) => s.id === tapped);
    const row = (e.target as Element).closest("[data-to]");
    const t = targets.find((q) => q.id === row?.getAttribute("data-to"));
    if (!src || !t || locked || (allow && !allow(src, t))) return;
    setTapped(null);
    setPicked(src.id);
    setNow(plug(latest.current, src.id, latest.current[t.id] === src.id ? null : t.id));
  };
  /** Keyboard: arrows go through the free places, one after the other. */
  const keys = (src: PatchEnd) => (e: React.KeyboardEvent) => {
    if (locked) return;
    if (e.key === "Delete" || e.key === "Backspace") return e.preventDefault(), setNow(plug(latest.current, src.id, null));
    const dir = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    setPicked(src.id);
    const v = latest.current;
    const open = [null, ...targets.filter((t) => (!v[t.id] || v[t.id] === src.id) && (!allow || allow(src, t))).map((t) => t.id)];
    const at = open.findIndex((t) => t && v[t] === src.id);
    setNow(plug(v, src.id, open[(Math.max(0, at) + dir + open.length) % open.length]));
  };
  const rows = Math.max(sources.length, targets.length);
  const free = words?.empty ?? "not connected";
  const spoken = picked && sources.find((s) => s.id === picked);
  const from = (id: string) => sources.find((s) => s.id === now[id]);
  const goal = (id: string) => targets.find((t) => now[t.id] === id)?.label ?? free;
  return (
    <div role="group" aria-label={label} aria-disabled={disabled || undefined} aria-describedby={`${uid}h${error ? ` ${uid}e` : ""}`} className={cx("part-patch", className)}
      style={{ ...TOKENS, opacity: disabled ? 0.5 : undefined, ...style }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <span id={`${uid}h`} style={HIDDEN}>{words?.hint ?? "Arrow keys plug a cable into the next free place. Delete pulls it out."}</span>
      <div ref={stage.root} className="part-patch-panel" data-bad={error ? "" : undefined} onClick={tap} style={{ minHeight: rows * ROW + (sourcesLabel || targetsLabel ? 24 : 0) + 24 }}>
        <div className="part-patch-col">
          {sourcesLabel && <small className="part-patch-head">{sourcesLabel}</small>}
          {sources.map((s) => (
            <div key={s.id} className="part-patch-row" style={{ ["--c" as string]: color(s.id) }}>
              <span><b>{s.label}</b>{s.note && <small>{s.note}</small>}</span>
              <i ref={(el) => void (outs.current[s.id] = el)} />
            </div>
          ))}
        </div>
        <div className="part-patch-well" data-head={sourcesLabel || targetsLabel ? "" : undefined} />
        <div className="part-patch-col" data-side="to">
          {targetsLabel && <small className="part-patch-head">{targetsLabel}</small>}
          {targets.map((t) => (
            <div key={t.id} className="part-patch-row" data-to={t.id} data-on={from(t.id) ? "" : undefined} style={{ ["--c" as string]: from(t.id) ? color(now[t.id]) : undefined }}>
              <i ref={(el) => void (jacks.current[t.id] = el)} />
              <span><b>{t.label}</b>{t.required && !now[t.id] ? <small data-need="">{words?.required ?? "Needed"}</small> : from(t.id)?.note ? <small key={now[t.id]} data-got="">{from(t.id)!.note}</small> : t.note && <small>{t.note}</small>}</span>
            </div>
          ))}
        </div>
        <canvas ref={stage.canvas} aria-hidden="true" />
        {sources.map((s) => (
          <button key={s.id} ref={(el) => void (plugs.current[s.id] = el)} type="button" className="part-patch-plug" data-tap={tapped === s.id || undefined} disabled={disabled} aria-label={`${s.label}: ${goal(s.id)}`}
            style={{ cursor: locked ? "default" : held === s.id ? "grabbing" : "grab", zIndex: held === s.id ? 3 : 2 }}
            onPointerDown={down(s.id)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onKeyDown={keys(s)} />
        ))}
      </div>
      <span role="status" style={HIDDEN}>{spoken ? `${spoken.label}: ${goal(spoken.id)}` : ""}</span>
      {error && <p id={`${uid}e`} role="alert" style={{ margin: "10px 0 0", fontSize: "0.8125rem", color: "var(--part-bad)" }}>{error}</p>}
      {name && !disabled && targets.map((t) => now[t.id] && <input key={t.id} type="hidden" name={`${name}[${t.id}]`} value={now[t.id]} />)}
    </div>
  );
}

const toRgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

const CSS = `
.part-patch-panel{position:relative;isolation:isolate;display:flex;padding:8px 26px;border-radius:12px;-webkit-user-select:none;user-select:none;--p:var(--patch-panel,color-mix(in oklab,var(--part-ink) 11%,var(--part-paper)));background:linear-gradient(rgba(255,255,255,.22),rgba(255,255,255,0) 22%,rgba(0,0,0,.07)),repeating-linear-gradient(rgba(255,255,255,.07) 0 1px,rgba(0,0,0,.025) 1px 2px,transparent 2px 3px,rgba(0,0,0,.02) 3px 5px),var(--p);box-shadow:0 0 0 1px rgba(0,0,0,.16),inset 0 1px 0 rgba(255,255,255,.35),0 8px 18px rgba(0,0,0,.22)}
.part-patch-panel[data-bad]{box-shadow:0 0 0 2px var(--part-bad)}
.part-patch-panel::before,.part-patch-panel::after{content:"";position:absolute;top:6px;bottom:6px;width:9px;background:radial-gradient(circle at 4.5px 4.5px,rgba(0,0,0,.55) 0 1px,#fff 1.4px,#7d8387 4.2px,transparent 4.6px) top/9px 9px no-repeat,radial-gradient(circle at 4.5px 4.5px,rgba(0,0,0,.55) 0 1px,#fff 1.4px,#7d8387 4.2px,transparent 4.6px) bottom/9px 9px no-repeat}
.part-patch-panel::before{left:7px}.part-patch-panel::after{right:7px}
.part-patch-well{position:relative;z-index:-1;flex:0 0 clamp(150px,34%,260px);margin:4px -37px;border-radius:17px;background:linear-gradient(#20262a,#363e43);box-shadow:inset 0 5px 14px rgba(0,0,0,.8),0 1px 0 rgba(255,255,255,.4)}
.part-patch-well[data-head]{margin-top:28px}
.part-patch-col{position:relative;min-width:0;flex:1 1 0}
.part-patch-head{display:block;height:24px;line-height:24px;padding:0 26px 0 0;font-size:.8rem;color:var(--part-soft);text-align:end;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.part-patch-col[data-side=to] .part-patch-head{text-align:start;padding:0 0 0 26px}
.part-patch-row{height:${ROW}px;display:flex;align-items:center;gap:20px}
.part-patch-row span{flex:1;min-width:0;box-sizing:border-box;min-height:42px;display:grid;align-content:center;padding:3px 10px;border-radius:3px;background:var(--part-paper);box-shadow:0 1px 2px rgba(0,0,0,.28);text-align:end;border-inline-end:5px solid var(--c,var(--part-line))}
.part-patch-col[data-side=to] .part-patch-row{gap:44px}
.part-patch-col[data-side=to] .part-patch-row span{text-align:start;border-inline-end:0;border-inline-start:5px solid var(--c,var(--part-line))}
.part-patch-row i{flex:none;width:20px;height:20px}
.part-patch-row b{display:block;min-width:0;font-size:.9rem;font-weight:600;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.part-patch-row small{display:block;min-width:0;font-size:.78rem;line-height:1.25;color:var(--part-soft);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.part-patch-row small[data-need]{color:var(--part-bad)}
.part-patch-row small[data-got]{animation:part-patch-got .45s .36s backwards ease-out}
@keyframes part-patch-got{from{opacity:0;transform:translateX(-10px)}}
.part-patch-panel:dir(rtl) small[data-got]{animation-name:part-patch-got-rtl}
@keyframes part-patch-got-rtl{from{opacity:0;transform:translateX(10px)}}
.part-patch-plug{position:absolute;left:0;top:0;width:56px;height:44px;border:0;background:none;padding:0;border-radius:22px;outline:none;touch-action:none;-webkit-tap-highlight-color:transparent}
.part-patch-plug:focus-visible,.part-patch-plug[data-tap]{box-shadow:0 0 0 2px var(--part-paper),0 0 0 4px var(--part-main)}
@media (max-width:480px){.part-patch-panel{padding:8px 8px}.part-patch-well{flex-basis:112px;margin-inline:-28px}.part-patch-row{gap:12px}.part-patch-col[data-side=to] .part-patch-row{gap:26px}.part-patch-row span{padding:3px 6px}.part-patch-head{padding-inline:0}}
@media (prefers-reduced-motion:reduce){.part-patch-row small[data-got]{animation:none}}
`;
