"use client";
/**
 * The second shared file, for the working parts: calm surfaces, icons, popovers, dragging and dates.
 * No packages besides React. Every colour falls back from `--part-*` to shadcn's variables to a quiet default.
 */
import * as React from "react";
import { HIDDEN, TOKENS, clamp, useIsoEffect } from "./parts-core";

/* ---------- look ---------- */

/** Put it on the root of a part, together with `className="pk"`. */
export const KIT: React.CSSProperties = {
  ...TOKENS,
  // Not `currentColor` here: a child with a colour of its own would hand that on. It goes with the `Canvas` of the paper.
  ["--part-ink" as string]: "var(--part-text, var(--foreground, CanvasText))",
  ["--pk-main" as string]: "var(--part-accent, var(--primary, #1f5eff))",
  ["--pk-on" as string]: "var(--part-on-accent, var(--primary-foreground, #fff))",
  ["--pk-fill" as string]: "color-mix(in oklab, var(--part-ink) 5%, var(--part-paper))",
  ["--pk-fill-2" as string]: "color-mix(in oklab, var(--part-ink) 9%, var(--part-paper))",
  ["--pk-line" as string]: "color-mix(in oklab, var(--part-ink) 11%, var(--part-paper))",
  ["--pk-line-2" as string]: "color-mix(in oklab, var(--part-ink) 20%, var(--part-paper))",
  ["--pk-soft" as string]: "color-mix(in oklab, var(--part-ink) 66%, var(--part-paper))",
  ["--pk-wash" as string]: "color-mix(in oklab, var(--pk-main) 10%, var(--part-paper))",
  ["--pk-good" as string]: "var(--part-good, #1a7f4b)",
  ["--pk-warn" as string]: "var(--part-warn, #b26a00)",
  ["--pk-bad" as string]: "var(--part-danger, var(--destructive, #cf2f2f))",
  ["--pk-r" as string]: "min(var(--part-round), 14px)",
  ["--pk-r-s" as string]: "calc(min(var(--part-round), 14px) * .6)",
  ["--pk-lift" as string]: "0 1px 2px rgb(0 0 0/.08), 0 8px 24px -6px rgb(0 0 0/.2)",
  ["--pk-ease" as string]: "cubic-bezier(.2,.8,.2,1)",
};

/** Shared classes. Any part may render it, the browser keeps one copy per part. */
export const KIT_CSS = `
.pk,.pk *{box-sizing:border-box}
.pk{font-size:14px;line-height:1.4;color:var(--part-ink);-webkit-tap-highlight-color:transparent;font-variant-numeric:tabular-nums}
.pk :where(button,input,select,textarea){font:inherit;color:inherit;margin:0}
.pk button{cursor:pointer}.pk :disabled{cursor:not-allowed;opacity:.45}
.pk :focus{outline:none}.pk :focus-visible{outline:2px solid var(--pk-main);outline-offset:2px}
.pk-card{background:var(--part-paper);border:1px solid var(--pk-line);border-radius:var(--pk-r)}
.pk-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:0 13px;border:1px solid var(--pk-line-2);border-radius:var(--pk-r-s);background:var(--part-paper);font-weight:550;white-space:nowrap;transition:background .12s,border-color .12s}
.pk-btn:hover:not(:disabled){background:var(--pk-fill)}
.pk-btn[data-main]{background:var(--pk-main);border-color:var(--pk-main);color:var(--pk-on)}.pk-btn[data-main]:hover:not(:disabled){background:color-mix(in oklab,var(--pk-main),var(--part-ink) 14%)}
.pk-btn[data-bad]{color:var(--pk-bad)}
.pk-ico{display:inline-grid;place-items:center;width:32px;height:32px;padding:0;border:0;border-radius:var(--pk-r-s);background:none;color:var(--pk-soft);flex:none}
.pk-ico:hover:not(:disabled){background:var(--pk-fill-2);color:var(--part-ink)}
.pk-in{width:100%;min-height:36px;padding:0 11px;border:1px solid var(--pk-line-2);border-radius:var(--pk-r-s);background:var(--part-paper)}
.pk-in::placeholder{color:var(--pk-soft)}.pk-in:focus-visible{outline-offset:-1px}
.pk-pop{position:fixed;inset:auto;margin:0;padding:6px;border:1px solid var(--pk-line-2);border-radius:var(--pk-r);background:var(--part-paper);color:var(--part-ink);box-shadow:var(--pk-lift);max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);overflow:auto;overscroll-behavior:contain}
.pk-pop[data-in]{animation:pk-in .14s var(--pk-ease)}
@keyframes pk-in{from{opacity:0;transform:translateY(var(--pk-from,-4px)) scale(.985)}}
.pk-item{display:flex;align-items:center;gap:9px;width:100%;min-height:36px;padding:0 10px;border:0;border-radius:var(--pk-r-s);background:none;text-align:start}
.pk-item:hover,.pk-item[data-on]{background:var(--pk-fill-2)}
.pk-soft{color:var(--pk-soft)}.pk-num{font-variant-numeric:tabular-nums}
.pk-face{display:inline-grid;place-items:center;flex:none;border-radius:50%;font-weight:600;background:color-mix(in oklab,var(--tone) 18%,var(--part-paper));color:color-mix(in oklab,var(--tone) 72%,var(--part-ink))}
@media(pointer:coarse){.pk-btn,.pk-in,.pk-item{min-height:44px}.pk-ico{width:44px;height:44px}.pk-in{font-size:16px}}
@media(prefers-reduced-motion:reduce){.pk *,.pk-pop{animation-duration:.01ms!important;transition-duration:.01ms!important}}
@media(forced-colors:active){.pk [aria-selected=true],.pk [data-on]{outline:2px solid Highlight;outline-offset:-2px}}
`;

/** Eight tones that stay apart from each other, also for people who do not see all colours. Give a tone the same thing every time. */
export const TONES = ["#2f6fde", "#0f8a7e", "#c2570c", "#8a4fd0", "#b8860b", "#c23a6b", "#4b7f1f", "#5b6675"] as const;

/** `<style>` for one part. */
export const Css = ({ children }: { children: string }) => <style dangerouslySetInnerHTML={{ __html: KIT_CSS + children }} />;

/* ---------- icons, 16 px, drawn for this set ---------- */

const D = {
  plus: "M8 3v10M3 8h10", x: "M4 4l8 8M12 4l-8 8", check: "M3 8.5l3.2 3.2L13 5", left: "M10 3.5 5.5 8l4.5 4.5", right: "M6 3.5 10.5 8 6 12.5", down: "M3.5 6 8 10.5 12.5 6", up: "M3.5 10 8 5.5l4.5 4.5",
  search: "M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM10.5 10.5 14 14", trash: "M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.6 8.5h6.8l.6-8.5M6.8 7v3.5M9.2 7v3.5", copy: "M5.5 5.5h7v7h-7zM3.5 10.5v-7h7", more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  grip: "M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01", undo: "M5.5 3 2.5 6l3 3M2.5 6H10a3.5 3.5 0 0 1 0 7H6.5", redo: "M10.5 3l3 3-3 3M13.5 6H6a3.5 3.5 0 0 0 0 7h3.5", warn: "M8 2.5 14.2 13H1.8zM8 6.5v3M8 11.3h.01", clock: "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM8 4.8V8l2.2 1.6",
  calendar: "M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2.5V5M10.5 2.5V5", file: "M4 2h5l3 3v9H4zM9 2v3h3", upload: "M8 10.5V3M4.8 6 8 2.8 11.2 6M3 10.5V13h10v-2.5", filter: "M2.5 4h11M4.5 8h7M6.5 12h3", sort: "M5 3v10M2.8 10.8 5 13l2.2-2.2M11 13V3M8.8 5.2 11 3l2.2 2.2", pin: "M6 2.5h4l-.6 4 2.1 2.2h-7L6.6 6.5zM8 8.7V14", link: "M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8",
  user: "M8 7.5A2.5 2.5 0 1 0 8 2.5a2.5 2.5 0 0 0 0 5ZM3 13.5c.4-2.6 2.4-4 5-4s4.6 1.4 5 4", retry: "M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3", eye: "M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8ZM8 9.8a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z", image: "M2.5 3h11v10h-11zM2.8 11.5 6 8.3l2.3 2.2L10.5 8l2.8 3M10.2 5.7h.01", minus: "M3 8h10", folder: "M2 4h4l1.3 1.5H14V13H2z", send: "M2.5 8 13.5 3 10 13.5 7.6 8.9zM7.6 8.9 13.5 3", star: "M8 2.2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.4l-3.6 1.9.7-4L2.2 6.5l4-.6z",
} as const;
export type IconName = keyof typeof D;
export const Icon = ({ name, size = 16, weight }: { name: IconName; size?: number; weight?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={weight ?? (name === "more" || name === "grip" ? 1.9 : 1.4)} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", display: "block" }}>
    <path d={D[name]} />
  </svg>
);

/** A round face with letters, for people without a picture. */
export function Face({ name, tone = TONES[7], size = 28, src }: { name: string; tone?: string; size?: number; src?: string }) {
  const letters = name.trim().split(/\s+/).map((w) => Array.from(w)[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join("").toUpperCase();
  return (
    <span className="pk-face" aria-hidden="true" style={{ ["--tone" as string]: tone, width: size, height: size, fontSize: size * 0.38, overflow: "hidden" }}>
      {src ? <img src={src} alt="" width={size} height={size} style={{ objectFit: "cover", width: "100%", height: "100%" }} /> : letters}
    </span>
  );
}

/* ---------- popover ---------- */

export interface PopProps {
  open: boolean;
  /** Called by Escape, a press outside and a scroll that takes the anchor away. */
  onClose: () => void;
  /** An element, or a point on the screen. */
  anchor: React.RefObject<HTMLElement | null> | { x: number; y: number } | HTMLElement | null;
  side?: "bottom" | "top";
  align?: "start" | "end" | "center";
  /** At least as wide as the anchor. */
  match?: boolean;
  label?: string;
  role?: string;
  id?: string;
  /** Focus goes to the first field and comes back when it closes. Default true. Use false when the anchor is an input that keeps the focus. */
  focus?: boolean;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}
const FOCUS = 'input:not([type=hidden]):not(:disabled),button:not(:disabled):not([tabindex="-1"]),select,textarea,[tabindex="0"]';
/** In the top layer, so no parent can cut it off. Flips and slides to stay on the screen. */
export function Pop({ open, onClose, anchor, side = "bottom", align = "start", match, label, role = "dialog", id, focus = true, className, style, children }: PopProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  const close = React.useRef(onClose);
  useIsoEffect(() => void (close.current = onClose));
  const at = React.useRef(anchor);
  useIsoEffect(() => void (at.current = anchor));
  const el = () => (at.current && "current" in at.current ? at.current.current : at.current instanceof Element ? at.current : null);

  const put = React.useCallback(() => {
    const p = ref.current;
    if (!p) return;
    const a = at.current;
    const e = el();
    const r = e ? e.getBoundingClientRect() : a && "x" in a ? { left: a.x, right: a.x, top: a.y, bottom: a.y, width: 0 } : null;
    if (!r) return;
    if (match) p.style.minWidth = `${r.width}px`;
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const rtl = getComputedStyle(p).direction === "rtl";
    const start = align === "center" ? r.left + r.width / 2 - w / 2 : (align === "start") !== rtl ? r.left : r.right - w;
    const below = r.bottom + 6 + h <= vh - 8;
    const above = r.top - 6 - h >= 8;
    const down = side === "bottom" ? below || !above : !above && below;
    p.style.left = `${clamp(start, 8, Math.max(8, vw - w - 8))}px`;
    p.style.top = `${clamp(down ? r.bottom + 6 : r.top - 6 - h, 8, Math.max(8, vh - h - 8))}px`;
    p.style.setProperty("--pk-from", down ? "-4px" : "4px");
  }, [align, match, side]);

  useIsoEffect(() => {
    const p = ref.current;
    if (!open || !p) return;
    const before = document.activeElement as HTMLElement | null;
    (p as { showPopover?: () => void }).showPopover?.();
    put();
    p.dataset.in = "";
    if (focus) (p.querySelector<HTMLElement>("[data-autofocus]") ?? p.querySelector<HTMLElement>(FOCUS) ?? p).focus({ preventScroll: true });
    const down = (e: Event) => {
      const t = e.target as Node;
      if (!p.contains(t) && !el()?.contains(t)) close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      close.current();
    };
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(put);
    ro?.observe(p);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    window.addEventListener("scroll", put, true);
    window.addEventListener("resize", put);
    return () => {
      ro?.disconnect();
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", put, true);
      window.removeEventListener("resize", put);
      // Only give the focus back when it is still in here or nowhere.
      const now = document.activeElement;
      if (focus && before?.isConnected && (!now || now === document.body || p.contains(now))) before.focus({ preventScroll: true });
    };
  }, [open, put, focus]);

  if (!open) return null;
  return <div ref={ref} id={id} role={role} aria-label={label} tabIndex={-1} className={`pk-pop ${className ?? ""}`} style={style} {...({ popover: "manual" } as object)}>{children}</div>;
}

/* ---------- dragging ---------- */

export interface DragMove { x: number; y: number; dx: number; dy: number; alt: boolean; event: PointerEvent | null }
export interface DragHandlers<T> {
  /** After 4 px with a mouse, or a short hold with a finger, so that a page still scrolls. Return false to refuse. */
  start?: (data: T, m: DragMove) => boolean | void;
  move?: (data: T, m: DragMove) => void;
  /** `ok` is false after Escape or when the system took the pointer away: put everything back. */
  end?: (data: T, m: DragMove, ok: boolean) => void;
}
/**
 * `const drag = useDrag({ start, move, end })`, then `onPointerDown={(e) => drag(e, data)}`.
 * Scrolls the nearest scroller at its edges. A drag never ends in a click.
 * `now: true` starts at once, also with a finger. Give such a handle `touchAction: "none"`.
 */
export function useDrag<T>(handlers: DragHandlers<T>) {
  const h = React.useRef(handlers);
  useIsoEffect(() => void (h.current = handlers));
  const stop = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => stop.current?.(), []);
  return React.useCallback((e: React.PointerEvent, data: T, now = false) => {
    if (e.button || !e.isPrimary || stop.current) return;
    const el = e.currentTarget as HTMLElement;
    const id = e.pointerId;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const finger = e.pointerType === "touch";
    let last: PointerEvent = e.nativeEvent;
    let on = false;
    let raf = 0;
    let wait = 0;
    const m = (): DragMove => ({ x: last.clientX, y: last.clientY, dx: last.clientX - x0, dy: last.clientY - y0, alt: last.altKey, event: last });
    const scrollers: Element[] = [];
    for (let p: Element | null = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll)/.test(s.overflowX + s.overflowY)) scrollers.push(p);
    }
    const glide = () => {
      raf = requestAnimationFrame(glide);
      for (const s of scrollers) {
        const r = s.getBoundingClientRect();
        const by = (p: number, a: number, b: number) => (p < a + 36 ? Math.max(-14, (p - a - 36) / 3) : p > b - 36 ? Math.min(14, (p - b + 36) / 3) : 0);
        const l = s.scrollLeft;
        const t = s.scrollTop;
        s.scrollBy(by(last.clientX, r.left, r.right), by(last.clientY, r.top, r.bottom));
        if (s.scrollLeft !== l || s.scrollTop !== t) return h.current.move?.(data, m());
      }
    };
    const begin = () => {
      window.clearTimeout(wait);
      if (h.current.start?.(data, m()) === false) return done(false);
      on = true;
      try { el.setPointerCapture(id); } catch { /* it is gone */ }
      raf = requestAnimationFrame(glide);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      last = ev;
      if (!on) {
        const far = Math.hypot(ev.clientX - x0, ev.clientY - y0);
        if (finger && !now) return void (far > 9 && done(false)); // the page scrolls
        if (far < 4) return;
        begin();
      }
      if (on) h.current.move?.(data, m());
    };
    const up = (ev: PointerEvent) => ev.pointerId === id && ((last = ev), done(true));
    const lost = (ev: PointerEvent) => ev.pointerId === id && done(false);
    const key = (ev: KeyboardEvent) => ev.key === "Escape" && on && (ev.preventDefault(), ev.stopPropagation(), done(false));
    const still = (ev: Event) => on && ev.preventDefault();
    const click = (ev: Event) => (ev.preventDefault(), ev.stopPropagation());
    const done = (ok: boolean) => {
      stop.current = null;
      window.clearTimeout(wait);
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", lost);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("touchmove", still);
      window.removeEventListener("contextmenu", still);
      if (!on) return;
      on = false;
      window.addEventListener("click", click, { capture: true, once: true });
      const free = () => void window.setTimeout(() => window.removeEventListener("click", click, true), 0);
      // After Escape the button is still down, and its click comes later.
      if (ok) free();
      else ["pointerup", "pointercancel"].forEach((n) => window.addEventListener(n, free, { capture: true, once: true }));
      h.current.end?.(data, m(), ok);
    };
    stop.current = () => done(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", lost);
    window.addEventListener("keydown", key, true);
    window.addEventListener("touchmove", still, { passive: false });
    window.addEventListener("contextmenu", still);
    if (now) begin();
    else if (finger) wait = window.setTimeout(begin, 260);
  }, []);
}

/**
 * Things that changed their place glide there. Give each one `data-flip="its id"` inside `root`.
 * Call `mark()` just before the state changes.
 */
export function useFlip(root: React.RefObject<HTMLElement | null>) {
  const was = React.useRef<Map<string, DOMRect> | null>(null);
  useIsoEffect(() => {
    const old = was.current;
    was.current = null;
    if (!old || !root.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.current.querySelectorAll<HTMLElement>("[data-flip]").forEach((n) => {
      const a = old.get(n.dataset.flip!);
      if (!a || !n.animate) return;
      const b = n.getBoundingClientRect();
      if (Math.abs(a.left - b.left) + Math.abs(a.top - b.top) < 1) return;
      n.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.9,.25,1.04)" });
    });
  });
  return React.useCallback(() => {
    const m = new Map<string, DOMRect>();
    root.current?.querySelectorAll<HTMLElement>("[data-flip]").forEach((n) => m.set(n.dataset.flip!, n.getBoundingClientRect()));
    was.current = m;
  }, [root]);
}

/* ---------- saying things aloud ---------- */

/** `const [say, voice] = useSay()`: render `voice`, then `say("Moved to Friday")`. */
export function useSay() {
  const [text, set] = React.useState("");
  const n = React.useRef(0);
  const say = React.useCallback((t: string) => set(t + (n.current++ % 2 ? "\u00a0" : "")), []);
  return [say, <span key="say" role="status" aria-live="polite" style={HIDDEN}>{text}</span>] as const;
}

/* ---------- days. Always "2027-03-08", never a Date with a time zone ---------- */

const MS = 864e5;
export const toDay = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / MS);
export const toIso = (day: number) => new Date(day * MS).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => toIso(toDay(iso) + n);
/** 0 is Monday. */
export const weekday = (iso: string) => (((toDay(iso) + 3) % 7) + 7) % 7;
export const formatDay = (iso: string, locale: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" }).format(new Date(toDay(iso) * MS));
/** Minutes since midnight to "09:30". 1440 is "24:00". */
export const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(Math.round(min % 60)).padStart(2, "0")}`;
export const unclock = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
