"use client";
/**
 * The one shared file. Springs, a sleeping frame loop, a sharp canvas and the host's colours.
 * No packages besides React. Safe on the server: nothing here touches the DOM while rendering.
 */
import * as React from "react";

/* ---------- numbers ---------- */

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a || 1), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Repeatable noise in 0..1. The same seed always gives the same paper, wood or wool. */
export const rnd = (seed: number) => {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), 1 | t);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Smooth 1D noise, -1..1. */
export const wobble = (x: number, seed = 0) => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(rnd(i + seed * 911), rnd(i + 1 + seed * 911), u) * 2 - 1;
};

/* ---------- springs ---------- */

export interface Spring {
  x: number;
  v: number;
}
export const spring = (x = 0): Spring => ({ x, v: 0 });

/** One step of a damped spring. `k` is stiffness, `c` is friction, mass is 1. */
export const pull = (s: Spring, to: number, k: number, c: number, dt: number) => {
  s.v += (k * (to - s.x) - c * s.v) * dt;
  s.x += s.v * dt;
};

export const resting = (s: Spring, to: number, e = 0.01) =>
  Math.abs(s.x - to) < e && Math.abs(s.v) < e * 10;

/** Cut a frame into equal small steps, so that a slow frame never blows a spring up. */
export const steps = (dt: number, h: number, fn: (h: number) => void) => {
  const n = Math.max(1, Math.ceil(dt / h));
  for (let i = 0; i < n; i++) fn(dt / n);
};

/* ---------- one loop for every part on the page ---------- */

type Tick = (dt: number, now: number) => boolean;
const awake = new Set<Tick>();
let raf = 0;
let before = 0;
const run = (now: number) => {
  const dt = clamp((now - before) / 1000, 0.001, 1 / 24);
  before = now;
  for (const t of Array.from(awake)) if (!t(dt, now / 1000)) awake.delete(t);
  raf = awake.size ? requestAnimationFrame(run) : 0;
};
const wakeUp = (t: Tick) => {
  awake.add(t);
  if (!raf) {
    before = performance.now();
    raf = requestAnimationFrame(run);
  }
};

/* ---------- colour ---------- */

export type RGB = readonly [number, number, number];
export const rgba = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
export const mix = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
export const WHITE: RGB = [255, 255, 255];
export const BLACK: RGB = [0, 0, 0];
/** Light above 0, dark below 0. */
export const shade = (c: RGB, t: number): RGB => mix(c, t > 0 ? WHITE : BLACK, Math.abs(t));
export const luma = (c: RGB) => (c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114) / 255;

let pixel: CanvasRenderingContext2D | null = null;
const toRGB = (css: string): RGB => {
  pixel ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", {
    willReadFrequently: true,
  });
  if (!pixel) return [90, 90, 90];
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = "#888";
  pixel.fillStyle = css;
  pixel.fillRect(0, 0, 1, 1);
  const d = pixel.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
};

/* ---------- the stage: a canvas that sleeps ---------- */

export interface Stage<C extends string = string> {
  ctx: CanvasRenderingContext2D;
  /** Size of the root element in CSS pixels. 0,0 is its top left corner, the canvas bleeds past it. */
  w: number;
  h: number;
  dt: number;
  now: number;
  color: Record<C, RGB>;
  /** The host page is dark. */
  dark: boolean;
  /** The visitor asked for less movement. */
  calm: boolean;
  rtl: boolean;
}

export interface StageOptions<C extends string> {
  /** How far the drawing may reach past the element, in px. */
  bleed?: number | { x?: number; top?: number; bottom?: number };
  colors: Record<C, string>;
  /** Draw one frame. Return true while something still moves. */
  frame: (s: Stage<C>) => boolean;
  /** Called with the new size before the next frame. */
  resize?: (w: number, h: number) => void;
}

/**
 * Gives a root element and a canvas. `wake()` starts the frames, they stop by themselves
 * when `frame` returns false, when the part is off screen or when the tab is hidden.
 */
export function useStage<C extends string>(options: StageOptions<C>) {
  const root = React.useRef<HTMLDivElement>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const opt = React.useRef(options);
  const wake = React.useRef<() => void>(() => {});
  const calm = useCalm();

  useIsoEffect(() => {
    opt.current = options;
    wake.current();
  });

  React.useEffect(() => {
    const el = root.current;
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!el || !cv || !ctx) return;

    // A hidden swatch per colour. Its tiny transition tells us when the host changes a theme.
    const names = Object.keys(opt.current.colors) as C[];
    const all = [...names, "__ink" as C];
    const swatches = all.map((n) => {
      const i = document.createElement("i");
      i.setAttribute("aria-hidden", "true");
      i.style.cssText = `position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;color:var(--part-ink);transition:color 10ms linear`;
      if (n !== ("__ink" as C)) i.style.color = opt.current.colors[n];
      el.appendChild(i);
      return i;
    });
    const color = {} as Record<C, RGB>;
    let dark = false;
    let stale = true;
    const read = () => {
      stale = false;
      all.forEach((n, i) => (color[n] = toRGB(getComputedStyle(swatches[i]).color)));
      dark = luma(color["__ink" as C]) > 0.55;
    };
    const repaint = () => {
      stale = true;
      wake.current();
    };

    let w = 0;
    let h = 0;
    let dpr = 0;
    let seen = true;
    let left = 0;
    let right = 0;
    const pad = () => {
      const b = opt.current.bleed ?? 0;
      return typeof b === "number"
        ? { x: b, top: b, bottom: b }
        : { x: b.x ?? 0, top: b.top ?? 0, bottom: b.bottom ?? 0 };
    };
    const fit = () => {
      const nw = el.offsetWidth;
      const nh = el.offsetHeight;
      const nd = Math.min(window.devicePixelRatio || 1, 2);
      // Never wider than the window, or the page would scroll sideways.
      const at = el.getBoundingClientRect();
      const { x } = pad();
      const nl = Math.floor(clamp(at.left, 0, x));
      const nr = Math.floor(clamp(document.documentElement.clientWidth - at.right, 0, x));
      if (nw === w && nh === h && nd === dpr && nl === left && nr === right) return;
      left = nl;
      right = nr;
      w = nw;
      h = nh;
      dpr = nd;
      const p = pad();
      cv.style.cssText = `position:absolute;pointer-events:none;left:${-left}px;top:${-p.top}px;width:${w + left + right}px;height:${h + p.top + p.bottom}px;max-width:none`;
      cv.width = Math.round((w + left + right) * dpr);
      cv.height = Math.round((h + p.top + p.bottom) * dpr);
      opt.current.resize?.(w, h);
      wake.current();
    };

    const tick: Tick = (dt, now) => {
      if (!w || !seen || document.hidden) return false;
      if (stale) read();
      const p = pad();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.setTransform(dpr, 0, 0, dpr, left * dpr, p.top * dpr);
      ctx.globalAlpha = 1;
      return opt.current.frame({
        ctx,
        w,
        h,
        dt,
        now,
        color,
        dark,
        calm: calm.current,
        rtl: getComputedStyle(el).direction === "rtl",
      });
    };
    wake.current = () => {
      if (seen) wakeUp(tick);
    };

    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener("resize", fit);
    const io = new IntersectionObserver(
      ([e]) => {
        seen = e.isIntersecting;
        if (seen) wake.current();
      },
      { rootMargin: "80px" },
    );
    io.observe(el);
    swatches.forEach((s) => s.addEventListener("transitionend", repaint));
    const mo = new MutationObserver(repaint);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme", "dir"] });
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", repaint);
    document.addEventListener("visibilitychange", repaint);
    fit();
    wake.current();

    return () => {
      awake.delete(tick);
      wake.current = () => {};
      ro.disconnect();
      window.removeEventListener("resize", fit);
      io.disconnect();
      mo.disconnect();
      mq.removeEventListener("change", repaint);
      document.removeEventListener("visibilitychange", repaint);
      swatches.forEach((s) => s.remove());
    };
  }, [calm]);

  return { root, canvas, calm, wake: React.useCallback(() => wake.current(), []) };
}

/* ---------- React helpers ---------- */

export const useIsoEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect;

/** A ref that says whether the visitor wants less movement. */
export function useCalm() {
  const calm = React.useRef(false);
  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const set = () => void (calm.current = mq.matches);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);
  return calm;
}

/** Controlled when `value` is given, otherwise it keeps its own. */
export function useValue<T>(value: T | undefined, initial: T, onChange?: (v: T) => void) {
  const [own, setOwn] = React.useState(initial);
  const now = value === undefined ? own : value;
  const latest = React.useRef(now);
  const call = React.useRef(onChange);
  const controlled = value !== undefined;
  useIsoEffect(() => {
    latest.current = now;
    call.current = onChange;
  });
  const set = React.useCallback(
    (v: T) => {
      if (Object.is(v, latest.current)) return;
      latest.current = v;
      if (!controlled) setOwn(v);
      call.current?.(v);
    },
    [controlled],
  );
  return [now, set, latest] as const;
}

/** A reset of the form around it puts the part back to its first value, as with a normal input. */
export function useReset<T>(root: React.RefObject<HTMLElement | null>, controlled: boolean, initial: T, set: (v: T) => void) {
  const now = React.useRef({ controlled, initial, set });
  useIsoEffect(() => {
    // The first value counts, not a later one.
    now.current = { controlled, initial: now.current.initial, set };
  });
  React.useEffect(() => {
    const on = (e: Event) => {
      const el = root.current;
      if (el && !e.defaultPrevented && !now.current.controlled && (e.target as Element).contains(el)) now.current.set(now.current.initial);
    };
    document.addEventListener("reset", on);
    return () => document.removeEventListener("reset", on);
  }, [root]);
}

/**
 * Colours, font and corners. Every line falls back from your own `--part-*`
 * to shadcn's variables, then to something that fits any page.
 */
export const TOKENS: React.CSSProperties = {
  ["--part-ink" as string]: "var(--part-text, var(--foreground, currentColor))",
  ["--part-paper" as string]: "var(--part-surface, var(--card, var(--background, Canvas)))",
  ["--part-main" as string]: "var(--part-accent, var(--primary, #d9480f))",
  // Materials take your accent, but not a black or white `--primary`: that makes grey water.
  ["--part-rich" as string]: "var(--part-accent, #c2410c)",
  ["--part-bad" as string]: "var(--part-danger, var(--destructive, #c92a2a))",
  ["--part-round" as string]: "var(--part-radius, var(--radius, 10px))",
  ["--part-soft" as string]: "color-mix(in oklab, var(--part-ink) 70%, transparent)",
  ["--part-line" as string]: "color-mix(in oklab, var(--part-ink) 16%, transparent)",
  fontFamily: "var(--part-font, inherit)",
  color: "var(--part-ink)",
};

/** Keep the pointer while it is down, also when it leaves the part. */
export const hold = (e: React.PointerEvent) => {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    /* the pointer is already gone */
  }
};

/** Out of reach for keys and screen readers. React 18 and 19 want this attribute in a different way. */
export const inert = (on: boolean) => ({ inert: on ? (parseInt(React.version, 10) < 19 ? "" : true) : undefined }) as object;

/** Visually hidden, still read aloud. */
export const HIDDEN: React.CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  border: 0,
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
};

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ") || undefined;
