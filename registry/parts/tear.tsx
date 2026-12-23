"use client";
/* eslint-disable */ // The moving state lives in refs on purpose, so a frame never renders React.
/**
 * Tear. Delete a row by ripping it out of the sheet. It rolls up under your hand.
 * Let go early and the paper heals. Afterwards the roll waits at the edge, so it can be put back.
 */
import * as React from "react";
import {
  HIDDEN, TOKENS, clamp, cx, hash, mix, pull, rgba, rnd, shade, smooth, steps, useStage, useCalm, wobble,
  type RGB, type Stage, hold, inert,
} from "./parts-core";

export interface TearProps {
  /** The row. Any content. */
  children: React.ReactNode;
  /** What is torn off, for example "Invoice 104". Used in the words for screen readers and in the gap. */
  label: string;
  /** Called when the time to put it back is over. Remove the row from your data here. */
  onDelete?: () => void;
  /** Called at the moment the paper comes off. */
  onTear?: () => void;
  /** Called when it is put back. */
  onRestore?: () => void;
  /** Milliseconds the roll waits. `Infinity` waits for ever. */
  grace?: number;
  /** How far you must pull, as a part of the width. */
  threshold?: number;
  disabled?: boolean;
  /** Words, for other languages. */
  words?: { tear?: (label: string) => string; torn?: (label: string) => string; back?: string };
  className?: string;
  style?: React.CSSProperties;
}

/* ---------- rules ---------- */

export type TearPhase = "whole" | "tearing" | "off" | "gone";
/** What happens when the hand lets go. `front` is where the tear is, 1 = whole, 0 = all the way. */
export function release(phase: TearPhase, front: number, speed: number, threshold = 0.5): "off" | "whole" {
  // A fast pull carries on by itself. Speed is in widths per second, negative is towards tearing.
  const end = front + clamp(speed, -4, 4) * 0.12;
  if (phase === "off") return end > 0.3 ? "whole" : "off";
  return 1 - end >= threshold ? "off" : "whole";
}

interface Sim {
  phase: TearPhase;
  goal: "off" | "whole";
  hand: null | { x: number; o: number };
  f: { x: number; v: number };
  fall: { y: number; v: number; a: number };
  h: { x: number; v: number };
  scar: number;
  asked: boolean;
  /** It was off already and is on its way back. */
  back: boolean;
}

export function Tear(props: TearProps) {
  const { children, label, disabled, className, style, words, grace = 6000, threshold = 0.5 } = props;
  const [phase, setPhase] = React.useState<TearPhase>("whole");
  const [live, setLive] = React.useState(false);
  const outer = React.useRef<HTMLDivElement>(null);
  const front = React.useRef<HTMLDivElement>(null);
  const grip = React.useRef<HTMLButtonElement>(null);
  const back = React.useRef<HTMLButtonElement>(null);
  const cb = React.useRef(props);
  cb.current = props;
  const refocus = React.useRef(false);
  const sim = React.useRef<Sim>({
    phase: "whole", goal: "whole", hand: null, f: { x: -1, v: 0 }, fall: { y: 0, v: 0, a: 0 }, h: { x: -1, v: 0 }, scar: 0, asked: false, back: false,
  });
  const wake = React.useRef(() => {});
  const calm = useCalm();
  const paused = React.useRef(false);

  const enter = React.useCallback((p: TearPhase) => {
    const s = sim.current;
    if (s.phase === p) return;
    const was = s.phase;
    s.phase = p;
    setPhase(p);
    paused.current = false;
    if (p === "off" && !s.back) cb.current.onTear?.();
    if (was === "off" && p === "tearing") s.back = true;
    if (p === "whole") {
      if (s.back) cb.current.onRestore?.();
      s.back = false;
    }
  }, []);

  // The roll waits, but not while somebody is on it.
  React.useEffect(() => {
    if (phase !== "off" || !Number.isFinite(grace)) return;
    let left = grace;
    const t = window.setInterval(() => {
      if (paused.current || sim.current.hand || document.hidden) return;
      left -= 100;
      if (left <= 0) {
        window.clearInterval(t);
        sim.current.phase = "gone";
        setPhase("gone");
        wake.current();
      }
    }, 100);
    return () => window.clearInterval(t);
  }, [phase, grace]);

  React.useEffect(() => {
    if (phase === "tearing") return; // still on its way
    if (phase === "off" && refocus.current) back.current?.focus();
    if (phase === "whole" && refocus.current) grip.current?.focus();
    refocus.current = false;
  }, [phase]);

  const go = (goal: "off" | "whole") => {
    const s = sim.current;
    s.goal = goal;
    s.asked = true;
    enter("tearing");
    setLive(true);
    wake.current();
  };

  const dragged = React.useRef(false);
  const from = React.useRef(0);
  const isRtl = () => getComputedStyle(outer.current!).direction === "rtl";
  const local = (e: React.PointerEvent) => {
    const b = outer.current!.getBoundingClientRect();
    return isRtl() ? b.right - e.clientX : e.clientX - b.left;
  };
  const down = (e: React.PointerEvent<HTMLElement>) => {
    if (disabled || e.button) return;
    hold(e);
    const s = sim.current;
    const x = local(e);
    const w = outer.current!.offsetWidth;
    s.hand = { x, o: (s.f.x < 0 ? w : s.f.x) - x };
    s.asked = false;
    dragged.current = false;
    from.current = x;
    setLive(true);
    wake.current();
  };
  const move = (e: React.PointerEvent) => {
    const s = sim.current;
    if (!s.hand) return;
    s.hand.x = local(e);
    if (Math.abs(s.hand.x - from.current) > 5) dragged.current = true;
    if (s.phase === "whole" && Math.abs(s.hand.x + s.hand.o - outer.current!.offsetWidth) > 6) enter("tearing");
    if (s.phase === "off" && s.hand.x + s.hand.o > outer.current!.offsetWidth * 0.16) enter("tearing");
    wake.current();
  };
  const up = () => {
    const s = sim.current;
    if (!s.hand) return;
    s.hand = null;
    const w = outer.current!.offsetWidth;
    if (s.phase !== "whole") s.goal = release(s.back ? "off" : s.phase, s.f.x / w, s.f.v / w, threshold);
    else s.goal = "whole";
    wake.current();
  };
  const hand = { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onLostPointerCapture: up };

  const w = {
    tear: words?.tear ?? ((l: string) => `Tear off ${l}`),
    torn: words?.torn ?? ((l: string) => `${l} torn off`),
    back: words?.back ?? "Put back",
  };
  const off = phase === "off";
  const settled = React.useCallback(() => setLive(false), []);

  return (
    <div ref={outer} className={cx("part-tear", className)} data-phase={phase} style={{ ...TOKENS, zIndex: live ? 2 : undefined, ...style }}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div ref={front} className="part-tear-front" {...inert(off || phase === "gone")}>
        {children}
        {!disabled && (
          <button ref={grip} type="button" className="part-tear-grip" aria-label={w.tear(label)} title={w.tear(label)}
            {...hand}
            onClick={(e) => {
              // A plain click tears it off too, for everybody who can not drag.
              if (!dragged.current) (refocus.current = e.detail === 0), go("off");
              dragged.current = false;
            }}
            onKeyDown={(e) => {
              if (e.key === "Delete" || e.key === "Backspace") e.preventDefault(), (refocus.current = true), go("off");
            }}>
            <i aria-hidden="true" />
          </button>
        )}
      </div>
      {live && (
        <Paper seed={hash(label)} sim={sim} outer={outer} front={front} wake={wake} calm={calm}
          enter={enter} settled={settled} gone={() => cb.current.onDelete?.()} />
      )}
      {live && phase !== "whole" && phase !== "gone" && <span className="part-tear-roll" aria-hidden="true" style={off ? undefined : { visibility: "hidden" }} {...hand} />}
      {off && (
        <div className="part-tear-gap" onPointerEnter={() => (paused.current = true)} onPointerLeave={() => (paused.current = false)}
          onFocus={() => (paused.current = true)} onBlur={() => (paused.current = false)}>
          <span className="part-tear-word" role="status">{w.torn(label)}</span>
          <button ref={back} type="button" onClick={(e) => ((refocus.current = e.detail === 0), go("whole"))}>
            {w.back}<span style={HIDDEN}> {label}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function Paper({ sim, outer, front, wake, enter, settled, gone, seed }: {
  seed: number;
  sim: { current: Sim };
  outer: React.RefObject<HTMLDivElement | null>;
  front: React.RefObject<HTMLDivElement | null>;
  wake: { current: () => void };
  calm: React.RefObject<boolean>;
  enter: (p: TearPhase) => void;
  settled: () => void;
  gone: () => void;
}) {
  const stage = useStage({
    bleed: { x: 46, top: 22, bottom: 210 },
    colors: { paper: "var(--part-paper)", ink: "var(--part-ink)", desk: "var(--tear-desk, color-mix(in oklab, var(--part-ink) 24%, var(--part-paper)))" },
    frame,
  });
  const done = React.useRef(false);
  React.useEffect(() => {
    wake.current = stage.wake;
    const el = front.current;
    const box = outer.current;
    return () => {
      wake.current = () => {};
      if (el) el.style.clipPath = "";
      if (box && sim.current.phase !== "gone") box.style.height = "";
    };
  }, [stage.wake, wake, front, outer, sim]);

  function frame(st: Stage<"paper" | "ink" | "desk">) {
    const { ctx, w, h, dt, calm, dark } = st;
    const s = sim.current;
    if (s.f.x < 0) s.f.x = w;
    const H = s.h.x < 0 ? h : s.h.x;
    const fullH = h;
    const nib = 9;

    steps(dt, 1 / 240, (d) => {
      if (s.phase === "gone") {
        s.fall.v += 1700 * d;
        s.fall.y += s.fall.v * d;
        s.fall.a += d * 1.5;
        if (s.h.x < 0) s.h.x = h;
        if (s.fall.y > 70 || calm) pull(s.h, 0, 260, 32, d);
        return;
      }
      if (s.hand) {
        // Paper gives in small jerks: a stick, then a slip.
        const to = clamp(s.hand.x + s.hand.o, nib, w);
        const grain = 1 + wobble(s.f.x / 7, seed & 255) * 0.42;
        pull(s.f, to, 900 * grain, 52, d);
      } else if (s.goal === "off") {
        pull(s.f, nib, calm ? 420 : s.asked ? 34 : 60, calm ? 41 : s.asked ? 11.5 : 14, d);
      } else {
        pull(s.f, w, calm ? 420 : 120, calm ? 41 : 19, d);
      }
      s.f.x = clamp(s.f.x, nib * 0.6, w + 3);
    });

    if (!s.hand && s.phase !== "gone") {
      if (s.goal === "off" && s.f.x < w * 0.12) enter("off");
      if (s.goal === "whole" && s.f.x > w * 0.94) enter("whole");
    }
    const torn = w - s.f.x;
    if (torn > 24) s.scar = 1;
    else if (!s.hand) s.scar = Math.max(0, s.scar - dt * 1.1);

    /* the live content is cut where the paper lifts */
    const el = front.current;
    if (el) el.style.clipPath = torn < 0.5 ? "" : st.rtl ? `inset(-1px 0 -1px ${torn}px)` : `inset(-1px ${torn}px -1px 0)`;
    if (s.phase === "gone") {
      const box = outer.current;
      if (box) box.style.height = `${Math.max(0, s.h.x)}px`;
      if (s.h.x < 0.6 && (s.fall.y > 190 || calm) && !done.current) {
        done.current = true;
        if (box) box.style.height = "0px";
        gone();
        return false;
      }
    }

    ctx.save();
    if (st.rtl) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    const f = s.f.x;
    const paper = st.color.paper;
    const desk: RGB = st.color.desk;
    const core: RGB = dark ? shade(paper, 0.42) : mix(shade(paper, 1), paper, 0.15);
    const len = Math.max(0, w - f);
    const R = Math.sqrt(16 + (len * 2.5) / Math.PI);

    /* the hole, and the torn edges of the sheet above and below */
    if (torn > 0.5 && H > 1) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(f, 0, len, H);
      ctx.clip();
      ctx.fillStyle = rgba(desk);
      ctx.fillRect(f, 0, len, H);
      let g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, `rgba(0,0,0,${dark ? 0.55 : 0.3})`);
      g.addColorStop(Math.min(0.45, 16 / H), "rgba(0,0,0,0.05)");
      g.addColorStop(1, `rgba(0,0,0,0)`);
      ctx.fillStyle = g;
      ctx.fillRect(f, 0, len, H);
      for (const side of [0, 1]) {
        const y0 = side ? H : 0;
        const sg = side ? -1 : 1;
        const edge = (x: number, k: number, amp: number, base: number) =>
          y0 + sg * Math.max(0.6, base + wobble(x / 19, seed % 97 + k + side * 7) * amp + wobble(x / 4.6, k + side * 3 + 11) * amp * 0.5 + wobble(x / 1.7, k + 5) * amp * 0.24);
        const layer = (color: string, k: number, amp: number, base: number) => {
          ctx.beginPath();
          ctx.moveTo(f - 2, y0);
          for (let x = f - 2; x <= w + 3; x += 1.5) ctx.lineTo(x, edge(x, k, amp, base));
          ctx.lineTo(w + 3, y0);
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
        };
        ctx.save();
        ctx.shadowColor = `rgba(0,0,0,${dark ? 0.6 : 0.34})`;
        ctx.shadowBlur = 7;
        ctx.shadowOffsetY = 4;
        layer(rgba(core), 21, 2.3, 4.6);
        ctx.restore();
        // Single fibres stand out of the core.
        ctx.strokeStyle = rgba(core, 0.85);
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        for (let x = Math.ceil(f / 3) * 3; x < w; x += 3) {
          const r = rnd(x * 13 + seed + side);
          if (r < 0.42) continue;
          const y = edge(x, 21, 2.3, 4.6);
          ctx.moveTo(x, y - sg);
          ctx.quadraticCurveTo(x + (r - 0.7) * 6, y + sg * r * 2, x + (r - 0.6) * 12, y + sg * (1 + r * 3.6));
        }
        ctx.stroke();
        layer(rgba(paper), 2, 1.5, 1.9);
      }
      g = ctx.createLinearGradient(f, 0, f + R * 3.2, 0);
      g.addColorStop(0, `rgba(0,0,0,${dark ? 0.6 : 0.42})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(f, 0, R * 3.2, H);
      ctx.restore();
    }

    /* the seam that closes when the paper heals */
    if (s.scar > 0 && torn < w * 0.98 && s.phase !== "gone") {
      ctx.strokeStyle = rgba(st.color.ink, 0.26 * s.scar);
      ctx.lineWidth = 1;
      for (const y0 of [0, H]) {
        ctx.beginPath();
        for (let x = Math.max(0, f - 90); x <= f; x += 2.5) {
          const y = y0 + wobble(x / 5, 3 + y0) * 1.4;
          if (x === Math.max(0, f - 90)) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        if (!s.hand && s.goal === "whole") ctx.stroke();
      }
    }

    /* the roll */
    if (torn > 0.5 || s.hand) {
      ctx.save();
      const bob = s.phase === "off" && !s.hand ? 0 : 0;
      ctx.translate(f + bob, 0);
      if (s.phase === "gone") {
        ctx.globalAlpha = clamp(1 - (s.fall.y - 110) / 80, 0, 1);
        ctx.translate(s.fall.a * 14, s.fall.y + fullH / 2);
        ctx.rotate(s.fall.a * 0.9);
        ctx.translate(0, -fullH / 2);
      }
      const top = -3 - Math.min(5, R * 0.16);
      const bot = fullH + 2;
      const ry = R * 0.3;
      if (s.phase !== "gone") {
        // Its shadow on the paper that still lies flat.
        const g = ctx.createLinearGradient(-R * 2.7, 0, 0, 0);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(1, `rgba(0,0,0,${dark ? 0.5 : 0.26})`);
        ctx.fillStyle = g;
        ctx.fillRect(Math.max(-R * 2.7, -f), 0, Math.min(R * 2.7, f), fullH);
      }
      const rag = (x: number, k: number) => wobble((x + (len % 400)) / 5, k + (seed % 31)) * 1.5 + wobble(x / 1.6, k) * 0.7;
      const body = () => {
        ctx.beginPath();
        for (let x = -R; x <= R; x += 1.5) {
          const y = top + rag(x, 5) - Math.sqrt(Math.max(0, 1 - (x / R) ** 2)) * ry * 0.35;
          if (x === -R) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let x = R; x >= -R; x -= 1.5) ctx.lineTo(x, bot + rag(x, 9) + Math.sqrt(Math.max(0, 1 - (x / R) ** 2)) * ry);
        ctx.closePath();
      };
      ctx.save();
      ctx.shadowColor = `rgba(0,0,0,${dark ? 0.7 : 0.4})`;
      ctx.shadowBlur = 14 + R * 0.4;
      ctx.shadowOffsetX = 3;
      ctx.shadowOffsetY = 7;
      body();
      const under: RGB = dark ? shade(paper, 0.13) : mix(paper, [226, 214, 192], 0.5);
      ctx.fillStyle = rgba(under);
      ctx.fill();
      ctx.restore();
      ctx.save();
      body();
      ctx.clip();
      // Print shines through the back and travels round with the paper.
      ctx.fillStyle = rgba(st.color.ink, 0.075);
      for (let k = 0; k < 40; k++) {
        const u = 26 + k * 21 + rnd(k + seed) * 9;
        const a0 = (len - u) / R;
        const a1 = (len - u - 13) / R;
        if (a0 < 1.5 || a1 > 4.8) continue;
        const x0 = Math.sin(clamp(a0, 1.57, 4.71)) * R;
        const x1 = Math.sin(clamp(a1, 1.57, 4.71)) * R;
        const y = fullH * (rnd(k + seed + 40) > 0.5 ? 0.34 : 0.58);
        ctx.fillRect(Math.min(x0, x1), y, Math.abs(x1 - x0), Math.max(3, fullH * 0.1));
      }
      const c = ctx.createLinearGradient(-R, 0, R, 0);
      const dusk = dark ? "0,0,0" : "74,58,38";
      c.addColorStop(0, `rgba(${dusk},${dark ? 0.42 : 0.2})`);
      c.addColorStop(0.16, `rgba(${dusk},${dark ? 0.12 : 0.05})`);
      c.addColorStop(0.34, `rgba(255,255,255,${dark ? 0.14 : 0.5})`);
      c.addColorStop(0.56, `rgba(${dusk},0.02)`);
      c.addColorStop(0.82, `rgba(${dusk},${dark ? 0.3 : 0.14})`);
      c.addColorStop(1, `rgba(${dusk},${dark ? 0.55 : 0.34})`);
      ctx.fillStyle = c;
      ctx.fillRect(-R - 2, top - 14, R * 2 + 4, bot - top + 40);
      // The outer edge of the strip runs down the roll.
      const lip = (len / R) % (Math.PI * 2);
      const lx = Math.sin(lip) * R;
      if (lip > 1.57 && lip < 4.71) {
        ctx.strokeStyle = rgba(st.color.ink, 0.28);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(lx, top - 8);
        ctx.lineTo(lx, bot + ry);
        ctx.stroke();
        ctx.fillStyle = "rgba(0,0,0,.09)";
        ctx.fillRect(lx, top - 8, 5, bot - top + 20);
      }
      ctx.restore();
      // The end of the roll, layer in layer.
      if (R > 6.5) {
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(0, bot, R - 0.4, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = rgba(shade(under, dark ? -0.3 : -0.16));
        ctx.fill();
        ctx.clip();
        ctx.strokeStyle = rgba(core, 0.95);
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        const turns = clamp((R - 3) / 3.3, 1, 7);
        for (let a = 0; a <= turns * Math.PI * 2; a += 0.22) {
          const r = 2.5 + ((R - 3) * a) / (turns * Math.PI * 2);
          const x = Math.cos(a - len / R) * r;
          const y = bot + Math.sin(a - len / R) * r * 0.3;
          if (a) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, bot, 3, 1.1, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,.5)";
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = rgba(core, 0.9);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(0, bot, R - 0.4, ry, 0, 0, Math.PI);
        ctx.stroke();
      }
      ctx.restore();

      // Fibres still holding on both sides of the tear.
      if (s.phase !== "gone" && torn > 8) {
        const tight = smooth(20, 500, Math.abs(s.f.v));
        ctx.strokeStyle = rgba(core, 0.9);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let k = 0; k < 9; k++) {
          const cell = Math.floor(f / 6) + k;
          const r = rnd(cell * 7 + seed);
          const x = f + R * 0.75 + k * 2.6;
          for (const y0 of [0, H]) {
            const sg = y0 ? -1 : 1;
            const reach = (3 + r * 9) * (0.6 + tight);
            ctx.moveTo(x + reach, y0 + sg * 3);
            ctx.quadraticCurveTo(x + reach * 0.5, y0 + sg * (5 + r * 5), x - 3, y0 + sg * (1 + r * 6));
          }
        }
        ctx.stroke();
      }
    }
    ctx.restore();

    if (s.phase === "gone") return true;
    const end = s.goal === "off" ? nib : w;
    const still = !s.hand && Math.abs(s.f.x - end) < 0.4 && Math.abs(s.f.v) < 4;
    if (still && s.goal === "whole" && s.scar <= 0) {
      s.f.x = w;
      s.f.v = 0;
      settled();
      return false;
    }
    return !still || s.scar > 0 && s.goal === "whole";
  }

  return (
    <div ref={stage.root} aria-hidden="true" style={{ position: "absolute", insetInline: 0, top: 0, height: "100%", pointerEvents: "none" }}>
      <canvas ref={stage.canvas} />
    </div>
  );
}

const CSS = `
.part-tear{position:relative;background:var(--part-paper)}
.part-tear[data-phase=off],.part-tear[data-phase=gone]{background:none}
.part-tear[data-phase=gone] .part-tear-front{visibility:hidden}
.part-tear-front{position:relative;background:var(--part-paper);padding-inline-end:48px}
.part-tear-grip{position:absolute;inset-block:0;inset-inline-end:0;width:48px;min-height:44px;padding:0;border:0;background:none;cursor:grab;touch-action:pan-y;outline:none;overflow:hidden;-webkit-tap-highlight-color:transparent}
.part-tear-grip:active{cursor:grabbing}
.part-tear-grip i{--s:15px;position:absolute;bottom:0;inset-inline-end:0;width:var(--s);height:var(--s);transition:width .3s cubic-bezier(.3,1.8,.5,1),height .3s cubic-bezier(.3,1.8,.5,1);filter:drop-shadow(-1.5px -1px 2px rgba(0,0,0,.3))}
.part-tear-grip i::before,.part-tear-grip i::after{content:"";position:absolute;inset:0}
.part-tear-grip i::before{background:var(--tear-desk,color-mix(in oklab,var(--part-ink) 24%,var(--part-paper)));clip-path:polygon(100% 0,100% 100%,0 100%)}
.part-tear-grip i::after{background:linear-gradient(135deg,color-mix(in oklab,var(--part-paper) 90%,#6b5636) 12%,color-mix(in oklab,var(--part-paper) 98%,#fff) 34%,color-mix(in oklab,var(--part-paper) 76%,#4a3a26) 50%);clip-path:polygon(8% 4%,100% 0,0 100%,2% 12%)}
[dir=rtl] .part-tear-grip i{transform:scaleX(-1)}
.part-tear-grip:hover i,.part-tear-grip:focus-visible i{--s:27px}
.part-tear[data-phase=tearing] .part-tear-grip i{opacity:0}
.part-tear-grip:focus-visible{box-shadow:inset 0 0 0 2px var(--part-main);border-radius:4px}
.part-tear-gap{position:absolute;inset:0;z-index:1;display:flex;align-items:center;gap:12px;padding-inline:52px 10px;font-size:.875rem}
.part-tear-word{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--part-ink);opacity:.82}
.part-tear-gap button{font:inherit;font-weight:600;color:var(--part-ink);background:var(--part-paper);border:0;min-height:36px;padding:0 14px;border-radius:calc(var(--part-round)*.7);cursor:pointer;position:relative}
.part-tear-gap button::after{content:"";position:absolute;inset:-4px}
.part-tear-gap button:focus-visible{outline:2px solid var(--part-main);outline-offset:2px}
.part-tear-roll{position:absolute;z-index:2;inset-block:0;inset-inline-start:-14px;width:58px;cursor:grab;touch-action:pan-y}
@media (prefers-reduced-motion:reduce){.part-tear-grip i{transition:none}}
`;
