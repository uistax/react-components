"use client";
/* eslint-disable */ // The moving state lives in refs on purpose, so a frame never renders React.
/**
 * Seal. Sign, approve or lock something by pressing a brass seal into hot wax.
 * Lift too early and the wax closes again. Break the wax to open it.
 */
import * as React from "react";
import {
  TOKENS, clamp, cx, lerp, pull, rgba, rnd, shade, smooth, spring, steps, useIsoEffect, useReset, useStage, useValue, wobble, type Stage, hold,
} from "./parts-core";

export interface SealProps {
  value?: boolean;
  defaultValue?: boolean;
  onChange?: (sealed: boolean) => void;
  /** One to three letters pressed into the wax. */
  mark?: string;
  /** What it does, for example "Seal the contract". */
  label?: string;
  /** What it does once sealed. */
  openLabel?: string;
  /** The line under the wax: who and when. */
  note?: React.ReactNode;
  /** A sealed one can not be broken. */
  final?: boolean;
  name?: string;
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  readOnly?: boolean;
  error?: string;
  className?: string;
  style?: React.CSSProperties;
}

/* ---------- rules ---------- */

/** How deep the seal is after `dt` seconds. Wax is thick: it gives way slowly and closes slowly. */
export const sink = (depth: number, force: number, dt: number) =>
  clamp(force > 0 ? depth + (1.02 - depth) * (1 - Math.exp(-dt * (1.5 + force * 4.5))) : depth * Math.exp(-dt * 3.2), 0, 1);
/** Deep enough to hold. */
export const HOLDS = 0.86;
/** How far the two halves must be pulled apart before the wax gives, in widths. */
export const BREAKS = 0.2;

const SIZES = { sm: 92, md: 124, lg: 160 };
const N = 200;

export function Seal({
  value, defaultValue = false, onChange, mark = "S", label = "Press the seal", openLabel = "Break the seal", note, final, name,
  size = "md", disabled, readOnly, error, className, style,
}: SealProps) {
  const uid = React.useId();
  const [now, setNow, latest] = useValue<boolean>(value, defaultValue, onChange);
  const locked = disabled || readOnly || (now && final);
  const W = SIZES[size];
  const btn = React.useRef<HTMLButtonElement>(null);
  const seed = 7;

  const sim = React.useRef({
    depth: now ? 1 : 0, cold: now ? 1 : 0, sealed: now, lift: spring(1), sx: spring(0), away: spring(now ? 1 : 0),
    hand: null as null | { x: number; y: number; x0: number; y0: number; t: number; mode: "press" | "break" },
    key: false, force: 0, crack: 0, split: spring(0), fresh: spring(1), crumbs: [] as { x: number; y: number; vx: number; vy: number; r: number; a: number }[],
    img: null as null | HTMLCanvasElement, data: null as null | ImageData, text: null as null | Float32Array, textKey: "", drawn: "", said: now, wait: 0,
  });

  const seal = () => {
    const s = sim.current;
    s.sealed = true;
    s.said = true;
    setNow(true);
  };
  const crackIt = () => {
    const s = sim.current;
    if (!s.sealed) return;
    s.sealed = false;
    s.said = false;
    s.crack = 1;
    s.wait = 0;
    s.split.v = 5;
    for (let i = 0; i < 16; i++) {
      const y = (rnd(i * 3) - 0.5) * W * 0.6;
      s.crumbs.push({ x: (rnd(i) - 0.5) * 8, y, vx: (rnd(i * 7) - 0.5) * 190, vy: -40 - rnd(i * 5) * 120, r: 1.2 + rnd(i * 9) * 2.8, a: 1 });
    }
    setNow(false);
  };

  useIsoEffect(() => {
    const s = sim.current;
    if (now !== s.said) {
      s.said = now;
      s.sealed = now;
      s.depth = now ? 1 : 0;
      s.crack = 0;
      s.split = spring(0);
      s.away.v = 0;
      s.drawn = "";
    }
    stage.wake();
  });

  const stage = useStage({
    bleed: { x: W * 0.75, top: W, bottom: 40 },
    colors: { wax: "var(--seal-wax, color-mix(in oklab, #a3161c 82%, var(--part-rich)))", metal: "var(--seal-metal, #c79a4b)", wood: "var(--seal-wood, #5b2f1d)" },
    frame,
  });
  useReset(stage.root, value !== undefined, defaultValue, setNow);

  /** The height of the wax, then light on it, pixel for pixel. */
  function paint(s: typeof sim.current, wax: readonly [number, number, number]) {
    const d = s.depth;
    const key = [d.toFixed(3), s.cold.toFixed(2), wax.join(), mark, s.fresh.x.toFixed(2)].join();
    if (key === s.drawn && s.img) return;
    s.drawn = key;
    if (!s.img) {
      s.img = document.createElement("canvas");
      s.img.width = s.img.height = N;
      s.data = s.img.getContext("2d")!.createImageData(N, N);
    }
    if (s.textKey !== mark || !s.text) {
      const c = document.createElement("canvas");
      c.width = c.height = N;
      const x = c.getContext("2d", { willReadFrequently: true })!;
      x.fillStyle = "#fff";
      x.textAlign = "center";
      x.textBaseline = "alphabetic";
      const fs = N * (mark.length > 2 ? 0.2 : mark.length > 1 ? 0.27 : 0.4);
      x.font = `600 ${fs}px Georgia, "Times New Roman", serif`;
      x.filter = "blur(1.1px)";
      const m = x.measureText(mark);
      x.fillText(mark, N / 2, N / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      x.strokeStyle = "#fff";
      x.lineWidth = 2.2;
      x.beginPath();
      x.arc(N / 2, N / 2, N * 0.262, 0, 7);
      x.stroke();
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        x.beginPath();
        x.arc(N / 2 + Math.cos(a) * N * 0.287, N / 2 + Math.sin(a) * N * 0.287, 1.9, 0, 7);
        x.fill();
      }
      const src = x.getImageData(0, 0, N, N).data;
      s.text = new Float32Array(N * N);
      for (let i = 0; i < N * N; i++) s.text[i] = src[i * 4 + 3] / 255;
      s.textKey = mark;
    }
    const T = s.text;
    const grow = s.fresh.x;
    const H = new Float32Array(N * N);
    const A = new Float32Array(N * N);
    const base = 0.35 + d * 0.055;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const dx = (x + 0.5) / N - 0.5;
        const dy = (y + 0.5) / N - 0.5;
        const r = Math.hypot(dx, dy);
        if (r > 0.5) continue;
        const a = Math.atan2(dy, dx);
        // The puddle has slow lobes, squeezed further out as the seal goes in.
        const lobe = 1 + (Math.sin(a * 3 + 1.1) * 0.035 + Math.sin(a * 5 + 4) * 0.028 + Math.sin(a * 8 + 2.2) * 0.013) * (1 + d * 0.9);
        const R = base * lobe * grow;
        const e = R - r;
        if (e < -0.012) continue;
        const i = y * N + x;
        A[i] = clamp((e + 0.004) / 0.008, 0, 1);
        const edge = clamp(e / 0.055, 0, 1);
        let h = Math.sqrt(1 - (1 - edge) * (1 - edge)) * 0.5 + smooth(0, 0.3, e) * 0.13 * (1 - d);
        const rs = 0.31;
        const ring = r - rs;
        // Pushed out wax makes a fat lip around the seal.
        h += d * 0.26 * Math.exp(-((ring - 0.026) ** 2) / 0.0009) * edge;
        const inside = smooth(0.006, -0.012, ring);
        const floor = 0.2 + T[i] * 0.25 + wobble(x * 0.09 + y * 0.05, 3) * 0.006;
        h = lerp(h, floor, inside * d);
        H[i] = h;
      }
    }
    const px = s.data!.data;
    const cold = s.cold;
    const gloss = lerp(1, 0.55, cold);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const o = i * 4;
        if (!A[i]) {
          px[o + 3] = 0;
          continue;
        }
        const l = x ? H[i - 1] : 0;
        const r = x < N - 1 ? H[i + 1] : 0;
        const u = y ? H[i - N] : 0;
        const b = y < N - 1 ? H[i + N] : 0;
        const nx = (l - r) * 13;
        const ny = (u - b) * 13;
        const q = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        // Light from the top left, a soft window on the right.
        const dif = Math.max(0, (nx * -0.5 + ny * -0.62 + 0.62) * q);
        const h1 = Math.max(0, (nx * -0.27 + ny * -0.36 + 0.89) * q);
        const h2 = Math.max(0, (nx * 0.42 + ny * -0.12 + 0.9) * q);
        const s1 = Math.pow(h1, lerp(90, 34, cold)) * 0.95 * gloss;
        const s2 = Math.pow(h2, 26) * 0.16 * gloss;
        const occ = clamp(0.62 + H[i] * 0.62, 0, 1.08);
        const thin = 1 - clamp(H[i] / 0.45, 0, 1);
        const k = (0.3 + dif * 0.88) * occ;
        for (let c = 0; c < 3; c++) {
          const glow = c === 0 ? 26 : 5;
          px[o + c] = clamp(wax[c] * k + (s1 + s2) * 235 + thin * glow + (1 - cold) * (c === 0 ? 22 : 7), 0, 255);
        }
        px[o + 3] = A[i] * 255;
      }
    }
    s.img.getContext("2d")!.putImageData(s.data!, 0, 0);
  }

  function frame(st: Stage<"wax" | "metal" | "wood">) {
    const { ctx, w, h, dt, calm, now: time } = st;
    const s = sim.current;
    const S = W * 1.42;
    const flat = 0.72;
    const cxp = w / 2;
    const cy = h - W * 0.62;
    const pressing = !!s.key || s.hand?.mode === "press";
    let moved = false;

    steps(dt, 1 / 200, (d) => {
      const press = s.hand?.mode === "press" ? s.hand : null;
      const down = s.crack > 0 ? 0 : press ? clamp((press.y - press.y0) / (W * 0.42) + clamp((press.t += d) * 2.2 - 0.2, 0, 1.15), 0, 1.7) : s.key ? 1.5 : 0;
      const gone = (s.sealed || s.crack > 0) && !pressing;
      // The seal hangs above the wax, comes down with the hand and stands aside when it is done.
      const high = gone ? 1.25 : 1 - Math.min(1, down);
      pull(s.lift, high, press || s.key ? 520 : 150, press || s.key ? 42 : 17, d);
      pull(s.sx, press ? clamp((press.x - press.x0) * 0.22, -12, 12) : 0, 260, 25, d);
      pull(s.away, (gone && s.depth > HOLDS) || s.crack > 0 ? 1 : 0, 70, 15, d);
      s.force = !s.sealed && down > 0.92 && s.lift.x < 0.12 && s.crack === 0 ? clamp((down - 0.85) / 0.6, 0.15, 1) : 0;
      if (!s.sealed) {
        s.depth = sink(s.depth, s.force, d);
        if (s.force > 0) s.lift.x = Math.min(s.lift.x, 0.12);
      } else s.depth = Math.min(1, s.depth + (1 - s.depth) * d * 8);
      s.cold = clamp(s.cold + (s.sealed && !pressing ? d * 0.55 : -d * 1.6), 0, 1);
      if (s.crack) {
        const want = s.hand?.mode === "break" ? Math.abs(s.hand.x - s.hand.x0) / W : 0.5;
        pull(s.split, s.sealed ? want : 0.62, 70, 13, d);
        if (!s.sealed) {
          s.wait += d;
          if (s.wait > 0.65) {
            s.crack = Math.max(0, s.crack - d * 2.6);
            if (!s.crack) {
              s.split = spring(0);
              s.depth = 0;
              s.cold = 0;
              s.fresh = spring(0);
              s.crumbs = [];
            }
          }
        }
      } else pull(s.fresh, 1, calm ? 200 : 60, calm ? 28 : 12, d);
      s.crumbs.forEach((c) => {
        c.vy += 520 * d;
        c.vx *= 1 - d * 2;
        if (c.y > W * 0.34) (c.vy *= -0.25), (c.vx *= 0.6), (c.y = W * 0.34);
        c.x += c.vx * d;
        c.y += c.vy * d;
        c.a = Math.max(0, c.a - d * 0.9);
      });
    });
    if (s.hand?.mode === "break" && s.sealed) {
      const p = Math.abs(s.hand.x - s.hand.x0) / W;
      s.crack = p > 0.03 ? clamp(p / BREAKS, 0.05, 1) : 0;
      if (p > BREAKS) crackIt();
      moved = true;
    }
    if (s.force > 0 && s.depth > HOLDS && !s.sealed) seal();

    paint(s, st.color.wax);
    const img = s.img!;

    /* ----- wax ----- */
    const squash = 1 + s.depth * 0.02;
    const half = (side: -1 | 0 | 1) => {
      ctx.save();
      ctx.translate(cxp, cy);
      if (side) {
        const g = s.sealed ? s.split.x * 0.16 : s.split.x;
        ctx.translate(side * g * W * 0.36, Math.abs(g) * W * 0.05);
        ctx.rotate(side * g * 0.32);
        ctx.beginPath();
        const m = 15;
        for (let i = 0; i <= m; i++) {
          const y = (i / m - 0.5) * S * 1.1;
          const x = wobble(i * 1.35, seed) * S * 0.055 + Math.sin(i * 0.7) * S * 0.02;
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.lineTo(side * S, S * 0.6);
        ctx.lineTo(side * S, -S * 0.6);
        ctx.closePath();
        ctx.save();
        ctx.clip();
      }
      ctx.globalAlpha = s.crack && !s.sealed ? s.crack : 1;
      ctx.save();
      ctx.shadowColor = `rgba(0,0,0,${st.dark ? 0.75 : 0.42})`;
      ctx.shadowBlur = 12;
      ctx.shadowOffsetX = 4 * 2;
      ctx.shadowOffsetY = 7 * 2;
      ctx.drawImage(img, (-S / 2) * squash, (-S / 2) * flat, S * squash, S * flat);
      ctx.restore();
      if (side) {
        ctx.restore();
        ctx.strokeStyle = rgba(shade(st.color.wax, side < 0 ? -0.6 : 0.4), 0.7 * (s.sealed ? s.crack : s.crack));
        ctx.lineWidth = 1.4;
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(0, 0, S * 0.385, S * 0.385 * flat, 0, 0, 7);
        ctx.clip();
        ctx.beginPath();
        const m = 15;
        for (let i = 0; i <= m; i++) {
          const y = (i / m - 0.5) * S * 1.1;
          const x = wobble(i * 1.35, seed) * S * 0.055 + Math.sin(i * 0.7) * S * 0.02 - side * 0.8;
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    };
    if (s.crack) {
      half(-1);
      half(1);
    } else half(0);
    for (const c of s.crumbs) {
      if (!c.a) continue;
      ctx.fillStyle = rgba(shade(st.color.wax, -0.15), c.a);
      ctx.beginPath();
      ctx.ellipse(cxp + c.x, cy + c.y, c.r * 1.2, c.r * 0.9, c.x, 0, 7);
      ctx.fill();
    }
    // Hot wax breathes a little steam while nothing holds it.
    const hot = (1 - s.cold) * (s.crack ? 0 : 1) * s.fresh.x;

    /* ----- the seal ----- */
    const R = W * 0.44;
    const up = s.lift.x * W * 0.5 - s.depth * 3 * (s.lift.x < 0.2 ? 1 : 0);
    const alpha = 1 - smooth(0.35, 1, s.away.x);
    if (alpha > 0.01) {
      const x = cxp + s.sx.x + s.away.x * W * 0.9;
      const y = cy - up - s.away.x * W * 0.2;
      ctx.save();
      ctx.globalAlpha = alpha;
      // Shadow and the warm mirror of the wax in the brass.
      const far = clamp(up / (W * 0.5), 0, 1.3);
      ctx.save();
      ctx.translate(x + 8 + far * 14, cy + 6 + far * 8);
      ctx.scale(1, flat);
      const g0 = ctx.createRadialGradient(0, 0, R * 0.3, 0, 0, R * (1.05 + far * 0.4));
      g0.addColorStop(0, `rgba(0,0,0,${0.5 - far * 0.2})`);
      g0.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g0;
      ctx.fillRect(-R * 2, -R * 2, R * 4, R * 4);
      ctx.restore();
      ctx.translate(x, y);
      ctx.rotate((s.sx.x / 60) + s.away.x * 0.3);
      const M = st.color.metal;
      const side = ctx.createLinearGradient(-R, 0, R, 0);
      side.addColorStop(0, rgba(shade(M, -0.55)));
      side.addColorStop(0.18, rgba(shade(M, 0.1)));
      side.addColorStop(0.3, rgba(shade(M, 0.72)));
      side.addColorStop(0.42, rgba(shade(M, 0.12)));
      side.addColorStop(0.72, rgba(shade(M, -0.3)));
      side.addColorStop(0.88, rgba(shade(M, 0.24)));
      side.addColorStop(1, rgba(shade(M, -0.6)));
      const disc = (yy: number, r: number, t: number) => {
        ctx.beginPath();
        ctx.ellipse(0, yy, r, r * flat, 0, 0, Math.PI);
        ctx.lineTo(-r, yy - t);
        ctx.ellipse(0, yy - t, r, r * flat, 0, Math.PI, Math.PI * 2);
        ctx.lineTo(r, yy);
        ctx.closePath();
        ctx.fillStyle = side;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(0, yy - t, r, r * flat, 0, 0, 7);
        const top = ctx.createLinearGradient(-r, -r * 0.4 + yy, r, r * 0.4 + yy);
        top.addColorStop(0, rgba(shade(M, 0.62)));
        top.addColorStop(0.4, rgba(shade(M, 0.16)));
        top.addColorStop(0.6, rgba(shade(M, 0.42)));
        top.addColorStop(1, rgba(shade(M, -0.3)));
        ctx.fillStyle = top;
        ctx.fill();
        ctx.strokeStyle = rgba(shade(M, 0.75), 0.55);
        ctx.lineWidth = 0.8;
        ctx.stroke();
      };
      const lower = ctx.createLinearGradient(0, 0, 0, R * 0.55);
      disc(R * 0.1, R * 0.97, 11 * (W / 124));
      lower.addColorStop(0, rgba(st.color.wax, 0));
      lower.addColorStop(1, rgba(st.color.wax, 0.35 * (1 - far * 0.6)));
      ctx.fillStyle = lower;
      ctx.beginPath();
      ctx.ellipse(0, R * 0.1, R * 0.95, R * 0.95 * flat, 0, 0, Math.PI);
      ctx.fill();
      disc(-R * 0.1, R * 0.5, 6);
      // Turned wooden handle.
      const Hh = W * 0.86;
      const wd = st.color.wood;
      const y0 = -R * 0.2;
      ctx.beginPath();
      ctx.moveTo(-R * 0.25, y0);
      ctx.bezierCurveTo(-R * 0.2, y0 - Hh * 0.16, -R * 0.16, y0 - Hh * 0.22, -R * 0.22, y0 - Hh * 0.34);
      ctx.bezierCurveTo(-R * 0.62, y0 - Hh * 0.5, -R * 0.56, y0 - Hh * 0.98, 0, y0 - Hh);
      ctx.bezierCurveTo(R * 0.56, y0 - Hh * 0.98, R * 0.62, y0 - Hh * 0.5, R * 0.22, y0 - Hh * 0.34);
      ctx.bezierCurveTo(R * 0.16, y0 - Hh * 0.22, R * 0.2, y0 - Hh * 0.16, R * 0.25, y0);
      ctx.quadraticCurveTo(0, y0 + 7, -R * 0.25, y0);
      ctx.closePath();
      const wg = ctx.createLinearGradient(-R * 0.55, 0, R * 0.55, 0);
      wg.addColorStop(0, rgba(shade(wd, -0.62)));
      wg.addColorStop(0.24, rgba(shade(wd, 0.14)));
      wg.addColorStop(0.36, rgba(shade(wd, 0.42)));
      wg.addColorStop(0.5, rgba(shade(wd, 0.06)));
      wg.addColorStop(1, rgba(shade(wd, -0.68)));
      ctx.fillStyle = wg;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 13; i++) {
        ctx.strokeStyle = `rgba(20,6,0,${0.12 + rnd(i) * 0.16})`;
        ctx.beginPath();
        const gx = (i / 12 - 0.5) * R * 1.1;
        ctx.moveTo(gx * 0.4, y0);
        ctx.bezierCurveTo(gx * 0.5, y0 - Hh * 0.3, gx * 1.25 + wobble(i, 2) * 4, y0 - Hh * 0.6, gx * 0.5, y0 - Hh);
        ctx.stroke();
      }
      const shine = ctx.createRadialGradient(-R * 0.2, y0 - Hh * 0.76, 0, -R * 0.2, y0 - Hh * 0.76, R * 0.34);
      shine.addColorStop(0, "rgba(255,240,220,.75)");
      shine.addColorStop(0.35, "rgba(255,230,200,.22)");
      shine.addColorStop(1, "rgba(255,230,200,0)");
      ctx.fillStyle = shine;
      ctx.fillRect(-R, y0 - Hh, R * 2, Hh);
      ctx.restore();
      ctx.fillStyle = side;
      ctx.beginPath();
      ctx.roundRect(-R * 0.29, y0 - Hh * 0.05, R * 0.58, 6, 3);
      ctx.fill();
      ctx.restore();
    }
    void hot;
    void time;

    return (
      moved || pressing || !!s.hand || s.crack > 0 || (s.depth > 0.004 && s.depth < 0.996) || (s.sealed && s.cold < 1) || (!s.sealed && s.cold > 0) ||
      Math.abs(s.lift.v) > 0.01 || Math.abs(s.away.v) > 0.01 || Math.abs(s.fresh.v) > 0.01 || Math.abs(s.fresh.x - 1) > 0.01 && !s.crack || Math.abs(s.sx.v) > 0.5
    );
  }

  const down = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (locked || e.button) return;
    hold(e);
    const s = sim.current;
    s.hand = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: 0, mode: s.sealed ? "break" : "press" };
    if (s.sealed) s.split = spring(0);
    stage.wake();
  };
  const move = (e: React.PointerEvent) => {
    const H = sim.current.hand;
    if (H) (H.x = e.clientX), (H.y = e.clientY);
  };
  const up = () => {
    const s = sim.current;
    if (!s.hand) return;
    if (s.hand.mode === "break" && s.sealed) s.crack = 0;
    s.hand = null;
    stage.wake();
  };
  const key = (on: boolean) => (e: React.KeyboardEvent) => {
    if (locked || (e.key !== " " && e.key !== "Enter")) return;
    e.preventDefault();
    const s = sim.current;
    if (on && e.repeat) return;
    if (on && s.sealed) return crackIt();
    s.key = on;
    stage.wake();
  };

  return (
    <div className={cx("part-seal", className)} style={{ ...TOKENS, width: W * 1.7, paddingTop: W * 0.56, opacity: disabled ? 0.5 : undefined, ...style }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div ref={stage.root} style={{ position: "relative", height: W * 1.72 }}>
        <canvas ref={stage.canvas} aria-hidden="true" />
        <button ref={btn} type="button" aria-pressed={now} aria-label={now ? openLabel : label} disabled={disabled} aria-disabled={locked || undefined}
          aria-describedby={error ? `${uid}e` : undefined}
          style={{ cursor: locked ? "default" : "grab", top: now ? "42%" : W * -0.5 }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
          onKeyDown={key(true)} onKeyUp={key(false)} onBlur={() => ((sim.current.key = false), stage.wake())}
          onClick={(e) => {
            // Screen readers and voice control click without keys or a hand.
            const s = sim.current;
            if (locked || e.detail !== 0 || s.key) return;
            if (latest.current) crackIt();
            else seal();
          }} />
      </div>
      <div className="part-seal-note" role="status">{now ? note : null}</div>
      {error && <p id={`${uid}e`} role="alert" className="part-seal-error">{error}</p>}
      {name && !disabled && now && <input type="hidden" name={name} value="on" />}
    </div>
  );
}

const CSS = `
.part-seal{text-align:center}
.part-seal button{position:absolute;inset:0 16%;width:68%;border:0;background:none;padding:0;touch-action:none;outline:none;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}
.part-seal button:focus-visible{box-shadow:0 0 0 2px var(--part-main);border-radius:var(--part-round)}
.part-seal-note{min-height:1.4em;font-size:.875rem;line-height:1.4;color:var(--part-soft)}
.part-seal-error{margin:6px 0 0;font-size:.8125rem;color:var(--part-bad)}
`;
