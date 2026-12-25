"use client";
/**
 * Toasts. Short messages from anywhere in your code. The same message again joins the first one with a
 * count, and its undo takes back all of them. After a toast is gone, undo waits behind a small button.
 */
import * as React from "react";
import { HIDDEN, cx, useIsoEffect } from "./parts-core";
import { Css, Icon, KIT, Pop, clock, type IconName } from "./parts-kit";

export type ToastKind = "plain" | "good" | "warn" | "bad" | "busy";
/** A function gets the count, for "3 invoices archived". Give such a toast a `key`. */
export type ToastText = string | ((count: number) => string);
type Act = () => unknown;
export interface ToastOptions {
  kind?: ToastKind;
  /** A second, quieter line. */
  detail?: string;
  /** One button. The toast closes after it. */
  action?: { label: string; run: Act };
  /** Takes the thing back. May return a promise. Stays reachable in the history. */
  undo?: Act;
  /** Toasts with the same key join into one. Default: the kind and the text. */
  key?: string;
  /** Milliseconds on screen. 0 stays until closed. Default: as long as it takes to read, errors stay. */
  life?: number;
}
export interface ToastItem extends Omit<ToastOptions, "undo" | "key" | "kind" | "action"> {
  id: string;
  key: string;
  kind: ToastKind;
  text: ToastText;
  /** Without a label the button says `words.retry`. */
  action?: { label?: string; run: Act };
  /** Oldest first. A joined toast has several. */
  undos: Act[];
  undo?: "busy" | "done" | "failed";
  count: number;
  /** Goes up with every change, so the clock of the toast starts again. */
  turn: number;
  /** Minutes since midnight, for the history. */
  at: number;
}
export interface ToastState {
  /** Newest first. */
  live: ToastItem[];
  past: ToastItem[];
}
export interface ToastPromise<T> {
  busy: string;
  good: string | ((result: T) => string);
  bad: string | ((error: unknown) => string);
  /** The second line when it failed. */
  badDetail?: string | ((error: unknown) => string);
}
export interface Toaster {
  /** Show a message. Returns its id. */
  (text: ToastText, options?: ToastOptions): string;
  /** One toast that waits, then tells how it went. Give a function instead of a promise, and a failure offers to try again. */
  promise: <T>(work: Promise<T> | (() => Promise<T>), text: ToastPromise<T>) => Promise<T>;
  /** Close one, or all. */
  dismiss: (id?: string) => void;
  /** Run the undo of a toast, also when it is already gone. */
  undo: (id: string) => Promise<void>;
  /** Undo is no longer possible, for example after the mail went out. */
  settle: (id: string) => void;
  /** Empty the history. */
  clear: () => void;
  get: () => ToastState;
  /** For `<Toasts>`. */
  listen: (fn: () => void) => () => void;
  /** For `<Toasts>`: only the first one on a page draws. */
  host: (me: object) => () => void;
  first: (me: object) => boolean;
}
export interface ToastsProps {
  /** Your own toaster from `createToaster()`. Default: the shared `toast`. */
  from?: Toaster;
  place?: "bottom-end" | "bottom-start" | "bottom-center" | "top-end" | "top-start" | "top-center";
  /** Stay inside the nearest positioned parent instead of the window. */
  inside?: boolean;
  /** The small button with the past toasts. */
  history?: boolean;
  /** Goes to the toasts, and back again. */
  hotkey?: string;
  label?: string;
  words?: Partial<ToastWords>;
  className?: string;
  style?: React.CSSProperties;
}
const WORDS = {
  close: "Close", undo: "Undo", undoAll: (n: number) => `Undo all ${n}`, undone: "Undone", undoFailed: "Could not undo. Try again", retry: "Try again",
  recent: "Recent", clear: "Clear", times: (n: number) => `${n} times`, past: (n: number) => (n ? `Recent messages, ${n} can be undone` : "Recent messages"), jump: (key: string) => `Press ${key} to reach it.`,
};
export type ToastWords = typeof WORDS;

/* ---------- rules ---------- */

export const EMPTY: ToastState = { live: [], past: [] };
const KEEP = 20;
export const toastText = (t: Pick<ToastItem, "text" | "count">) => (typeof t.text === "function" ? t.text(t.count) : t.text);

/** Time to read it: errors and work in progress stay, a button gives three seconds more. */
export function lifeOf(t: ToastItem): number {
  if (t.undo === "done") return 2200;
  if (t.life !== undefined) return t.life;
  if (t.kind === "bad" || t.kind === "busy" || t.undo) return 0;
  return Math.min(10000, Math.max(4000, 2500 + 60 * (toastText(t).length + (t.detail?.length ?? 0)))) + (t.action || t.undos.length ? 3000 : 0);
}

/** A new toast on top. One with the same key that is still there takes it in and counts. */
export function push(s: ToastState, t: ToastItem): ToastState {
  const twin = s.live.find((x) => x.key === t.key && !x.undo && x.kind !== "busy");
  if (!twin) return { ...s, live: [t, ...s.live] };
  const joined = { ...t, id: twin.id, count: twin.count + t.count, undos: [...twin.undos, ...t.undos], turn: twin.turn + 1 };
  return { ...s, live: [joined, ...s.live.filter((x) => x !== twin)] };
}

/** Off the screen, into the history. Equal ones without an undo become one line there too. */
export function retire(s: ToastState, id: string): ToastState {
  const t = s.live.find((x) => x.id === id);
  if (!t) return s;
  const [top, ...rest] = s.past;
  const same = top && top.key === t.key && !top.undos.length && !t.undos.length && !top.undo && !t.undo;
  return { live: s.live.filter((x) => x !== t), past: (same ? [{ ...t, count: t.count + top.count }, ...rest] : [t, ...s.past]).slice(0, KEEP) };
}

/** Change a toast where it is. Bad news about one that was already closed brings it back. */
export function change(s: ToastState, id: string, patch: Partial<ToastItem>): ToastState {
  const alter = (t: ToastItem) => (t.id === id ? { ...t, ...patch, turn: t.turn + 1 } : t);
  const old = s.past.find((t) => t.id === id);
  if (old && patch.kind === "bad") return { live: [alter(old), ...s.live], past: s.past.filter((t) => t !== old) };
  return { live: s.live.map(alter), past: s.past.map(alter) };
}

/** True when a swipe is far or fast enough to throw the toast away. `speed` in px per ms. */
export const thrown = (dx: number, width: number, speed: number) => Math.abs(dx) > width * 0.4 || (Math.abs(dx) > 24 && Math.abs(speed) > 0.5 && dx * speed > 0);

/* ---------- toast() ---------- */

/** A separate set of toasts, for example for one panel. */
export function createToaster(): Toaster {
  let state = EMPTY;
  let n = 0;
  const ears = new Set<() => void>();
  let hosts: object[] = [];
  const set = (s: ToastState) => {
    if (s === state) return;
    state = s;
    ears.forEach((f) => f());
  };
  const find = (id: string) => state.live.find((t) => t.id === id) ?? state.past.find((t) => t.id === id);
  const make = (text: ToastText, o: Omit<ToastOptions, "action"> & Pick<ToastItem, "action"> = {}): string => {
    // A server is shared by all visitors, so a message must not stay there.
    if (typeof window === "undefined") return "";
    const { undo, kind = "plain", key, ...rest } = o;
    const now = new Date();
    const id = `t${++n}`;
    set(push(state, { ...rest, id, kind, text, key: key ?? (kind === "busy" ? id : `${kind}:${typeof text === "string" ? text : text(1)}:${o.detail ?? ""}`), undos: undo ? [undo] : [], count: 1, turn: 0, at: now.getHours() * 60 + now.getMinutes() }));
    return state.live[0].id;
  };
  const words = <A,>(w: string | ((a: A) => string) | undefined, a: A) => (typeof w === "function" ? w(a) : w);
  const wait = <T,>(work: Promise<T> | (() => Promise<T>), text: ToastPromise<T>, id: string): Promise<T> => {
    const p = typeof work === "function" ? work() : work;
    p.then(
      (r) => set(change(state, id, { kind: "good", text: words(text.good, r)!, detail: undefined })),
      (e) => set(change(state, id, {
        kind: "bad", text: words(text.bad, e)!, detail: words(text.badDetail, e),
        action: typeof work === "function" ? { run: () => (set(change(state, id, { kind: "busy", text: text.busy, detail: undefined, action: undefined })), void wait(work, text, id).catch(() => {}), KEEP_OPEN) } : undefined,
      })),
    );
    return p;
  };
  return Object.assign(make, {
    promise: <T,>(work: Promise<T> | (() => Promise<T>), text: ToastPromise<T>) => wait(work, text, make(text.busy, { kind: "busy" })),
    dismiss: (id?: string) => set(id ? retire(state, id) : state.live.reduceRight((s, t) => retire(s, t.id), state)),
    undo: async (id: string) => {
      const t = find(id);
      if (!t?.undos.length || t.undo === "busy" || t.undo === "done") return;
      set(change(state, id, { undo: "busy" }));
      const left = [...t.undos];
      try {
        // The last thing first, like every undo.
        while (left.length) {
          await left[left.length - 1]();
          left.pop();
        }
        set(change(state, id, { undo: "done", undos: [] }));
      } catch {
        // What did work must not run twice.
        set(change(state, id, { undo: "failed", undos: left }));
      }
    },
    settle: (id: string) => set(change(state, id, { undos: [] })),
    clear: () => set({ ...state, past: [] }),
    get: () => state,
    listen: (fn: () => void) => (ears.add(fn), () => void ears.delete(fn)),
    host: (me: object) => {
      hosts = [...hosts, me];
      ears.forEach((f) => f());
      return () => {
        hosts = hosts.filter((h) => h !== me);
        ears.forEach((f) => f());
      };
    },
    first: (me: object) => hosts[0] === me,
  });
}
const KEEP_OPEN = Symbol();

/** Works everywhere, also outside React. Needs one `<Toasts />` on the page. */
export const toast: Toaster = createToaster();

/* ---------- the part ---------- */

const ICON: Record<Exclude<ToastKind, "busy" | "plain">, IconName> = { good: "check", warn: "warn", bad: "warn" };
const Mark = ({ kind }: { kind: ToastKind }) => kind === "plain" ? null : <span className="part-toasts-mark" data-kind={kind} aria-hidden="true">{kind === "busy" ? <i /> : <Icon name={ICON[kind]} weight={1.8} />}</span>;
const PEEK = 9;
const GAP = 8;

export function Toasts({ from = toast, place = "bottom-end", inside, history = true, hotkey = "F8", label = "Messages", words, className, style }: ToastsProps) {
  const w = { ...WORDS, ...words };
  const { live, past } = React.useSyncExternalStore(from.listen, from.get, () => EMPTY);
  const [me] = React.useState(() => ({}));
  const draws = React.useSyncExternalStore(from.listen, () => from.first(me), () => false);
  const [over, setOver] = React.useState(false);
  const [within, setWithin] = React.useState(false);
  const [away, setAway] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [high, setHigh] = React.useState<Record<string, number>>({});
  const [news, setNews] = React.useState({ calm: "", loud: "" });
  const root = React.useRef<HTMLElement>(null);
  const list = React.useRef<HTMLOListElement>(null);
  const button = React.useRef<HTMLButtonElement>(null);
  const back = React.useRef<HTMLElement | null>(null);
  const heard = React.useRef(new Map<string, number>());

  React.useEffect(() => from.host(me), [from, me]);
  React.useEffect(() => {
    const see = () => setAway(document.hidden);
    const out = (e: PointerEvent) => !list.current?.contains(e.target as Node) && setOver(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== hotkey || !from.first(me)) return;
      const to = list.current?.querySelector<HTMLElement>("li") ?? button.current;
      if (root.current?.contains(document.activeElement)) back.current?.focus();
      else if (to) back.current = document.activeElement as HTMLElement, to.focus();
      else return;
      e.preventDefault();
    };
    see();
    document.addEventListener("visibilitychange", see);
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("visibilitychange", see);
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", key);
    };
  }, [from, hotkey, me]);

  // Say every new or changed toast once.
  React.useEffect(() => {
    if (!draws) return;
    const fresh = live.filter((t) => heard.current.get(t.id) !== t.turn);
    heard.current = new Map(live.map((t) => [t.id, t.turn]));
    const read = (loud: boolean) => fresh.filter((t) => (t.kind === "bad") === loud).map((t) => [toastText(t), t.count > 1 && typeof t.text === "string" ? w.times(t.count) : "", t.detail, t.undo === "done" ? w.undone : t.undo === "failed" ? w.undoFailed : t.undos.length || t.action ? w.jump(hotkey) : ""].filter(Boolean).join(". ")).join(". ");
    if (fresh.length) setNews({ calm: read(false), loud: read(true) });
  }, [live, draws]); // eslint-disable-line react-hooks/exhaustive-deps

  const wide = (over || within) && live.length > 0;
  React.useEffect(() => {
    if (!live.length) setOver(false), setWithin(false);
  }, [live.length]);

  /** The focus goes to the next toast, then to the history, then to where it came from. */
  const close = (id: string) => {
    const i = live.findIndex((t) => t.id === id);
    const had = list.current?.children[i]?.contains(document.activeElement);
    const next = live[i + 1] ?? live[i - 1];
    if (had && next) (list.current?.querySelector(`[data-id="${next.id}"]`) as HTMLElement)?.focus();
    from.dismiss(id);
    if (had && !next) window.setTimeout(() => (back.current?.isConnected ? back.current : button.current)?.focus(), 0);
  };

  if (!draws) return null;
  const top = place.startsWith("top");
  const size = (t: ToastItem) => high[t.id] ?? 56;
  const undoable = past.filter((t) => t.undos.length).length;
  const front = live[0] ? size(live[0]) : 0;
  const tall = live.reduce((n, t) => n + size(t) + GAP, -GAP);
  let y = 0;

  return (
    <section ref={root} aria-label={label} className={cx("pk part-toasts", className)} data-place={place} data-inside={inside || undefined} style={{ ...KIT, ...style }}>
      <Css>{STYLES}</Css>
      <ol ref={list} className="part-toasts-list" data-wide={wide || undefined} style={{ height: live.length ? (wide ? tall : front + Math.min(2, live.length - 1) * PEEK) : 0 }}
        onPointerEnter={(e) => e.pointerType === "mouse" && setOver(true)} onPointerLeave={(e) => e.pointerType === "mouse" && setOver(false)}
        onFocus={(e) => {
          if (!root.current?.contains(e.relatedTarget as Node) && e.relatedTarget) back.current = e.relatedTarget as HTMLElement;
          // A press with the mouse also gives focus. That is not looking.
          if ((e.target as HTMLElement).matches(":focus-visible")) setWithin(true);
        }}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setWithin(false)}
        onKeyDown={(e) => {
          const li = (e.target as HTMLElement).closest("li");
          if (!li) return;
          const to = e.key === "ArrowDown" ? (top ? li.nextElementSibling : li.previousElementSibling) : e.key === "ArrowUp" ? (top ? li.previousElementSibling : li.nextElementSibling) : null;
          if (to) e.preventDefault(), (to as HTMLElement).focus();
          if (e.key === "Escape" || e.key === "Delete") e.preventDefault(), close(li.dataset.id!);
        }}>
        {live.map((t, i) => {
          const at = wide ? y : Math.min(i, 3) * PEEK;
          y += size(t) + GAP;
          return (
            <Row key={t.id} t={t} w={w} from={from} close={close} hold={over || within || away || open || i > 2} covered={!wide && i > 0} onTap={() => setOver(true)}
              measure={(h) => setHigh((m) => (m[t.id] === h ? m : { ...Object.fromEntries(live.filter((x) => x.id in m).map((x) => [x.id, m[x.id]])), [t.id]: h }))}
              style={{ zIndex: 99 - i, height: wide || !i ? undefined : front, opacity: wide || i < 3 ? 1 : 0, transform: `translateY(${top ? at : -at}px) scale(${wide ? 1 : 1 - Math.min(i, 3) * 0.045})` }} />
          );
        })}
      </ol>
      {history && past.length > 0 && (
        <button ref={button} type="button" className="part-toasts-past" aria-label={w.past(undoable)} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={undoable ? "undo" : "clock"} />{undoable > 0 && <b>{undoable}</b>}
        </button>
      )}
      <Pop open={open && past.length > 0} onClose={() => setOpen(false)} anchor={button} side={top ? "bottom" : "top"} align={place.endsWith("start") ? "start" : place.endsWith("center") ? "center" : "end"} label={w.recent} className="part-toasts-pop">
        <header><b>{w.recent}</b><button type="button" onClick={() => (setOpen(false), from.clear())}>{w.clear}</button></header>
        <ul>
          {past.map((t) => (
            <li key={t.id}>
              {t.kind === "plain" ? <span className="part-toasts-mark" aria-hidden="true"><Icon name="clock" /></span> : <Mark kind={t.kind} />}
              <span className="part-toasts-words"><b>{toastText(t)}{t.count > 1 && typeof t.text === "string" && <Count n={t.count} say={w.times(t.count)} />}</b><small>{clock(t.at)}{t.detail && <>, {t.detail}</>}</small></span>
              <Undo t={t} w={w} run={() => void from.undo(t.id)} />
            </li>
          ))}
        </ul>
      </Pop>
      <span role="status" aria-live="polite" style={HIDDEN}>{news.calm}</span>
      <span role="alert" style={HIDDEN}>{news.loud}</span>
    </section>
  );
}

const Count = ({ n, say }: { n: number; say: string }) => <span className="part-toasts-count" key={n}><span aria-hidden="true">×{n}</span><span style={HIDDEN}>{say}</span></span>;

function Undo({ t, w, skip, run }: { t: ToastItem; w: ToastWords; skip?: boolean; run: () => void }) {
  if (t.undo === "done") return <span className="part-toasts-done"><Icon name="check" />{w.undone}</span>;
  if (!t.undos.length) return null;
  // aria-disabled and not disabled: the focus would fall out.
  return <button type="button" tabIndex={skip ? -1 : 0} className="part-toasts-act" aria-disabled={t.undo === "busy" || undefined} data-bad={t.undo === "failed" || undefined} onClick={run}>{t.undo === "failed" ? w.undoFailed : t.undos.length > 1 ? w.undoAll(t.undos.length) : w.undo}</button>;
}

function Row({ t, w, from, close, hold, covered, onTap, measure, style }: { t: ToastItem; w: ToastWords; from: Toaster; close: (id: string) => void; hold: boolean; covered: boolean; onTap: () => void; measure: (h: number) => void; style: React.CSSProperties }) {
  const li = React.useRef<HTMLLIElement>(null);
  const card = React.useRef<HTMLDivElement>(null);
  const body = React.useRef<HTMLDivElement>(null);
  const swipe = React.useRef<{ id: number; x: number; dx: number; t: number; v: number } | null>(null);
  const [held, setHeld] = React.useState(false);
  const life = lifeOf(t);
  const left = React.useRef(life);
  const now = React.useRef({ close, measure });
  useIsoEffect(() => void (now.current = { close, measure }));

  React.useEffect(() => void (left.current = life), [life, t.turn]);
  React.useEffect(() => {
    if (!life || hold || held) return;
    const since = performance.now();
    const timer = window.setTimeout(() => now.current.close(t.id), left.current);
    return () => {
      window.clearTimeout(timer);
      // Never gone at once after you looked away.
      left.current = Math.max(1500, left.current - (performance.now() - since));
    };
  }, [life, hold, held, t.id, t.turn]);

  useIsoEffect(() => {
    const el = body.current!;
    const read = () => now.current.measure(el.offsetHeight + 2);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A copy fades out, so that the real one can leave the page at once.
  useIsoEffect(() => {
    const el = li.current!;
    const inner = card.current!;
    return () => {
      if (from.get().live.some((x) => x.id === t.id) || !el.animate || !el.parentElement || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const copy = el.cloneNode(true) as HTMLElement;
      copy.setAttribute("aria-hidden", "true");
      copy.setAttribute("inert", "");
      copy.style.pointerEvents = "none";
      el.parentElement.parentElement?.querySelector(".part-toasts-ghosts")?.remove();
      const box = Object.assign(document.createElement("div"), { className: "part-toasts-list part-toasts-ghosts" });
      box.appendChild(copy);
      el.parentElement.after(box);
      const dx = new DOMMatrix(getComputedStyle(inner).transform).m41;
      const go = copy.firstElementChild!.animate([{ opacity: 1 - Math.min(0.6, Math.abs(dx) / 500), transform: `translateX(${dx}px)` }, { opacity: 0, transform: dx ? `translateX(${dx + Math.sign(dx) * 160}px)` : "scale(.96)" }], { duration: 180, easing: "ease-out", fill: "forwards" });
      go.onfinish = go.oncancel = () => box.remove();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const move = (dx: number, calm: boolean) => {
    const c = card.current!;
    c.style.transition = calm ? "" : "none";
    c.style.transform = dx ? `translateX(${dx}px)` : "";
    c.style.opacity = dx ? String(1 - Math.min(0.6, Math.abs(dx) / 500)) : "";
  };
  const up = (e: React.PointerEvent, ok: boolean) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    swipe.current = null;
    setHeld(false);
    if (ok && Math.abs(s.dx) < 4 && e.pointerType !== "mouse") onTap();
    // A pause before letting go is not a throw.
    if (ok && thrown(s.dx, card.current!.offsetWidth, e.timeStamp - s.t > 80 ? 0 : s.v)) close(t.id);
    else move(0, true);
  };

  return (
    <li ref={li} data-id={t.id} tabIndex={covered ? -1 : 0} aria-label={toastText(t)} style={style} data-covered={covered || undefined}>
      <div ref={card} className="part-toasts-card"
        onPointerDown={(e) => {
          if (e.button || (e.target as HTMLElement).closest("button")) return;
          swipe.current = { id: e.pointerId, x: e.clientX, dx: 0, t: e.timeStamp, v: 0 };
          setHeld(true);
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* it is gone */ }
        }}
        onPointerMove={(e) => {
          const s = swipe.current;
          if (!s || s.id !== e.pointerId) return;
          const dx = e.clientX - s.x;
          s.v = (dx - s.dx) / Math.max(1, e.timeStamp - s.t);
          s.dx = dx;
          s.t = e.timeStamp;
          move(dx, false);
        }}
        onPointerUp={(e) => up(e, true)} onPointerCancel={(e) => up(e, false)}>
        <div ref={body} className="part-toasts-body">
          <Mark kind={t.kind} />
          <span className="part-toasts-words"><b>{toastText(t)}{t.count > 1 && typeof t.text === "string" && <Count n={t.count} say={w.times(t.count)} />}</b>{t.detail && <small>{t.detail}</small>}
            {t.action && <button type="button" tabIndex={covered ? -1 : 0} className="part-toasts-act" onClick={() => t.action!.run() !== KEEP_OPEN && close(t.id)}>{t.action.label ?? w.retry}</button>}
          </span>
          <span className="part-toasts-acts">
            <Undo t={t} w={w} skip={covered} run={() => void from.undo(t.id)} />
            <button type="button" tabIndex={covered ? -1 : 0} className="pk-ico part-toasts-x" aria-label={`${w.close}: ${toastText(t)}`} onClick={() => close(t.id)}><Icon name="x" size={14} /></button>
          </span>
        </div>
      </div>
    </li>
  );
}

const STYLES = `
.part-toasts{position:fixed;z-index:var(--part-toasts-z,2147483000);display:flex;flex-direction:column;gap:8px;width:min(388px,100% - 32px);pointer-events:none}
.part-toasts[data-inside]{position:absolute;z-index:var(--part-toasts-z,5)}
.part-toasts[data-place^=bottom]{bottom:max(16px,env(safe-area-inset-bottom))}.part-toasts[data-place^=top]{top:max(16px,env(safe-area-inset-top));flex-direction:column-reverse;justify-content:flex-end}
.part-toasts[data-place$=end]{inset-inline-end:16px;align-items:flex-end}.part-toasts[data-place$=start]{inset-inline-start:16px;align-items:flex-start}
.part-toasts[data-place$=center]{inset-inline:0;margin-inline:auto;align-items:center}
.part-toasts-list{position:relative;width:100%;margin:0;padding:0;list-style:none;pointer-events:auto;transition:height .24s var(--pk-ease)}
.part-toasts[data-place^=top] .part-toasts-list{order:1}
.part-toasts-ghosts{height:0!important;margin-top:-8px;pointer-events:none}
.part-toasts-list>li{position:absolute;inset-inline:0;bottom:0;border-radius:var(--pk-r);transition:transform .24s var(--pk-ease),opacity .2s}
.part-toasts[data-place^=top] li{bottom:auto;top:0}
.part-toasts-list>li[data-covered]{transform-origin:50% 0}.part-toasts[data-place^=top] li[data-covered]{transform-origin:50% 100%}
.part-toasts-card{height:100%;overflow:hidden;border:1px solid var(--pk-line-2);border-radius:var(--pk-r);background:var(--part-paper);box-shadow:0 1px 2px rgb(0 0 0/.06),0 6px 18px -6px rgb(0 0 0/.16);touch-action:pan-y;user-select:none;-webkit-user-select:none;animation:part-toasts-in .26s var(--pk-ease);transition:transform .22s var(--pk-ease),opacity .2s}
@keyframes part-toasts-in{from{opacity:0;transform:translateY(var(--from,18px))}}
.part-toasts[data-place^=top]{--from:-18px}
.part-toasts-body{display:flex;align-items:flex-start;gap:10px;min-height:52px;padding-block:8px;padding-inline:14px 8px;transition:opacity .15s}
li[data-covered] .part-toasts-body{opacity:0}
.part-toasts-mark{display:grid;place-items:center;flex:none;width:18px;height:20px;margin-top:8px;color:var(--pk-soft)}
.part-toasts-mark[data-kind=good]{color:var(--pk-good)}.part-toasts-mark[data-kind=warn]{color:var(--pk-warn)}.part-toasts-mark[data-kind=bad]{color:var(--pk-bad)}
.part-toasts-mark i{width:14px;height:14px;border-radius:50%;border:1.75px solid var(--pk-line-2);border-top-color:var(--pk-main);animation:part-toasts-turn .8s linear infinite}
@keyframes part-toasts-turn{to{transform:rotate(1turn)}}
.part-toasts-words{flex:1;min-width:0;display:grid;gap:1px;padding-block:8px;overflow-wrap:anywhere}.part-toasts-words b{font-weight:600;line-height:20px}.part-toasts-words small{font-size:13px;line-height:18px;color:var(--pk-soft)}
.part-toasts-count{display:inline-block;margin-inline-start:7px;padding:0 6px;border-radius:99px;background:var(--pk-fill-2);font-size:12px;line-height:18px;animation:part-toasts-bump .24s var(--pk-ease)}
@keyframes part-toasts-bump{from{transform:scale(1.35)}}
.part-toasts-acts{display:flex;align-items:center;gap:2px;flex:none;min-height:36px}
.part-toasts-act{min-height:32px;padding:0 10px;border:0;border-radius:var(--pk-r-s);background:none;color:var(--pk-main)!important;font-weight:600;font-size:13px!important}
.part-toasts-words .part-toasts-act{justify-self:start;margin:4px 0 -4px;margin-inline-start:-10px}
.part-toasts .part-toasts-x{color:var(--pk-soft)}.part-toasts .part-toasts-x:hover{color:var(--part-ink)}
.part-toasts-act:hover{background:var(--pk-wash)}.part-toasts-act[aria-disabled]{opacity:.5;cursor:default}.part-toasts-act[data-bad]{color:var(--pk-bad)!important}
.part-toasts-done{display:inline-flex;align-items:center;gap:5px;padding:0 8px;min-height:32px;font-size:13px;color:var(--pk-soft)}
.part-toasts-past{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:36px;height:36px;padding:0 10px;border:1px solid var(--pk-line-2);border-radius:99px;background:var(--part-paper);color:var(--pk-soft)!important;box-shadow:0 1px 2px rgb(0 0 0/.06);pointer-events:auto}
.part-toasts-past:hover,.part-toasts-past[aria-expanded=true]{background:var(--pk-fill);color:var(--part-ink)!important}.part-toasts-past b{font-weight:600;font-size:13px}
.part-toasts-pop{width:372px;padding:0;pointer-events:auto}
.part-toasts-pop header{position:sticky;top:0;display:flex;align-items:center;justify-content:space-between;padding-block:6px;padding-inline:14px 6px;background:var(--part-paper);border-bottom:1px solid var(--pk-line);z-index:1}.part-toasts-pop header b{font-weight:600}
.part-toasts-pop header button{min-height:32px;padding:0 10px;border:0;border-radius:var(--pk-r-s);background:none;color:var(--pk-soft);font-size:13px}.part-toasts-pop header button:hover{background:var(--pk-fill-2);color:var(--part-ink)}
.part-toasts-pop ul{margin:0;padding:0;list-style:none}.part-toasts-pop li{display:flex;align-items:flex-start;gap:10px;padding-block:3px;padding-inline:14px 8px}.part-toasts-pop li+li{border-top:1px solid var(--pk-line)}
.part-toasts-pop li .part-toasts-act,.part-toasts-pop .part-toasts-done{margin-top:3px}.part-toasts-pop b{font-weight:550}
@media(pointer:coarse){.part-toasts-act,.part-toasts-done,.part-toasts-pop header button{min-height:44px}.part-toasts-past{height:44px;min-width:44px}.part-toasts-mark{margin-top:12px}.part-toasts-words{padding-block:12px}.part-toasts-act{padding:0 12px}.part-toasts-words .part-toasts-act{margin:0 0 -12px;margin-inline-start:-12px}}
@media(prefers-reduced-motion:reduce){.part-toasts-mark i{animation-duration:2.4s!important}}
`;
