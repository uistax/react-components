"use client";
/**
 * YearMap. A year of days as squares. Drag over any stretch of days and read its sum, average and best day
 * while you drag, next to the same stretch before.
 */
import * as React from "react";
import { HIDDEN, cx, useIsoEffect, useValue } from "./parts-core";
import { Css, Icon, KIT, addDays, toDay, toIso, useDrag, useSay, weekday } from "./parts-kit";

/** First and last day, both included, as "2027-03-08". */
export interface YearMapSpan { from: string; to: string }
/** "before" is the same number of days just before. "year" is 52 weeks earlier, so weekdays meet weekdays. */
export type YearMapCompare = "before" | "year";
export type YearMapWords = typeof WORDS;
export interface YearMapProps {
  /** One number per day: `{ "2027-03-08": 42 }`. A day that is missing counts as "no data", not as zero. */
  data: Record<string, number>;
  /** Later days stay empty. Give it yourself, so a server and a browser agree. */
  today: string;
  /** The stretch of days that is selected. */
  value?: YearMapSpan | null;
  defaultValue?: YearMapSpan | null;
  /** Called when a drag ends, not on every day of it. */
  onChange?: (span: YearMapSpan | null) => void;
  /** The year on show, or "all" for every year below each other. */
  year?: number | "all";
  /** Default is the year of `today`. */
  defaultYear?: number | "all";
  onYearChange?: (year: number | "all") => void;
  /** How many shades. They are cut so that each one holds about as many days. Default 4. */
  levels?: number;
  /** Your own lower ends of the shades, like `[1, 10, 50]`. */
  cuts?: number[];
  /** What is counted, for one and for many. Default `["", ""]`. */
  unit?: [one: string, many: string];
  /** How numbers are written. */
  format?: Intl.NumberFormatOptions;
  /** Colour a change: "up" when more is good, "down" when less is good. Left out, a change has no colour. */
  good?: "up" | "down";
  /** What a stretch is compared with at first. */
  defaultCompare?: YearMapCompare;
  /** First day of the week. 0 is Monday, 6 is Sunday. */
  weekStart?: number;
  /** Colour of the fullest day. Default is your accent. */
  tone?: string;
  label?: string;
  /** Any visible text. `{n}`, `{day}` and `{of}` are filled in. */
  words?: Partial<YearMapWords>;
  locale?: string;
  /** Only look, no selecting. */
  readOnly?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const WORDS = {
  all: "All years", years: "Year", total: "Total", mean: "Per day", best: "Best day", none: "None", noData: "no data", day: "day", days: "days",
  hint: "Drag over days to add them up", clear: "Clear", earlier: "The stretch before", later: "The stretch after", compare: "Compare with",
  before: "Days before", year: "Year before", beforeRow: "{n} in the {of} before", beforeOne: "{n} the day before", yearRow: "{n} a year before, same weekdays", yearSoFar: "{n} a year before, same dates", was: "{n} before", nothing: "No data to compare with",
  perDay: "per day", part: "{n} of {of} days with data", showLevel: "Show only {n}",
  keys: "Arrows move through the days. Enter selects a day, Shift with arrows makes the stretch longer, Escape clears it.",
};
const fill = (s: string, o: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(o[k] ?? ""));

/* ---------- rules ---------- */

export const stretch = (a: string, b: string): YearMapSpan => (a <= b ? { from: a, to: b } : { from: b, to: a });
export const daysIn = (s: YearMapSpan) => toDay(s.to) - toDay(s.from) + 1;

export interface YearMapStats { days: number; filled: number; sum: number; mean: number; best: { day: string; value: number } | null }
/** `mean` is over the days that have data. The first of two equal days is the best one. */
export function statsOf(data: Record<string, number>, s: YearMapSpan): YearMapStats {
  const out: YearMapStats = { days: daysIn(s), filled: 0, sum: 0, mean: 0, best: null };
  for (let d = toDay(s.from), end = toDay(s.to); d <= end; d++) {
    const day = toIso(d);
    const value = data[day];
    if (value === undefined || !Number.isFinite(value)) continue;
    out.filled++;
    out.sum += value;
    if (!out.best || value > out.best.value) out.best = { day, value };
  }
  // 0.1 + 0.2 must not become 0.30000000000000004.
  out.sum = +out.sum.toPrecision(12);
  out.mean = out.filled ? out.sum / out.filled : 0;
  return out;
}
/** The stretch to compare with. */
export const earlier = (s: YearMapSpan, how: YearMapCompare): YearMapSpan => {
  const by = how === "year" ? -364 : -daysIn(s);
  return { from: addDays(s.from, by), to: addDays(s.to, by) };
};
/** Change as a part of one. By the sum, or by the day when one side has fewer days with data. */
export function changeOf(now: YearMapStats, then: YearMapStats): { by: number; perDay: boolean } | null {
  const perDay = now.filled !== then.filled;
  const base = perDay ? then.mean : then.sum;
  if (!now.filled || !then.filled || base <= 0) return null;
  return { by: (perDay ? now.mean : now.sum) / base - 1, perDay };
}
/** Lower ends of the shades. Each shade gets about as many days, so one huge day does not make all others pale. */
export function cutsOf(values: number[], levels = 4): number[] {
  const v = values.filter((n) => n > 0 && Number.isFinite(n)).sort((a, b) => a - b);
  if (!v.length) return [];
  const round = (n: number) => +n.toPrecision(n >= 100 ? 2 : 3);
  const out = [v[0]];
  for (let i = 1; i < levels; i++) {
    const c = round(v[Math.floor((i * v.length) / levels)]);
    if (c > out[out.length - 1] && c <= v[v.length - 1]) out.push(c);
  }
  return out;
}
/** 0 for nothing, then 1 and up. -1 when there is no data. */
export const levelOf = (value: number | undefined, cuts: number[]) => {
  if (value === undefined || !Number.isFinite(value)) return -1;
  let n = 0;
  while (n < cuts.length && value >= cuts[n]) n++;
  return n;
};

/* ---------- the squares ---------- */

/** The outline of a stretch, counted in squares: columns are weeks, rows are weekdays. */
function outline(a: number, b: number) {
  const [c1, r1, c2, r2] = [Math.floor(a / 7), a % 7, Math.floor(b / 7), b % 7];
  const box = (x: number, y: number, y2: number) => `M${x} ${y}H${x + 1}V${y2}H${x}Z`;
  if (c1 === c2) return box(c1, r1, r2 + 1);
  if (c2 === c1 + 1 && r2 < r1) return box(c1, r1, 7) + box(c2, 0, r2 + 1);
  return `M${c1} ${r1}H${c1 + 1}V0H${c2 + 1}V${r2 + 1}H${c2}V7H${c1}Z`;
}
interface CellProps { day: string; col: number; level: number; share: number; label: string; tab: boolean; on: boolean; dim: boolean; now: boolean; edge: boolean }
const Cell = React.memo(function Cell({ day, col, level, share, label, tab, on, dim, now, edge }: CellProps) {
  return <div role="gridcell" data-day={day} data-level={level} data-dim={dim || undefined} data-now={now || undefined} data-edge={edge || undefined} aria-label={label} aria-selected={on} aria-current={now ? "date" : undefined}
    tabIndex={tab ? 0 : -1} className="part-year-map-day" style={{ gridColumn: col + 2, ["--share" as string]: `${share}%` }} />;
});

/* ---------- the part ---------- */

export function YearMap({ data, today, value, defaultValue = null, onChange, year, defaultYear, onYearChange, levels = 4, cuts, unit = ["", ""], format, good, defaultCompare = "before", weekStart = 0, tone, label = "Days of the year", words, locale = "en-GB", readOnly, className, style }: YearMapProps) {
  const w: YearMapWords = { ...WORDS, ...words };
  const thisYear = +today.slice(0, 4);
  const [span, set, latest] = useValue<YearMapSpan | null>(value, defaultValue, onChange);
  const [shown, setShown] = useValue<number | "all">(year, defaultYear ?? thisYear, onYearChange);
  const [how, setHow] = React.useState(defaultCompare);
  const [live, setLive] = React.useState<YearMapSpan | null>(null);
  const [tip, setTip] = React.useState<{ day: string; x: number; y: number; low: boolean; off: number } | null>(null);
  const [only, setOnly] = React.useState<number | null>(null);
  const [spot, setSpot] = React.useState(span?.to ?? today);
  const [folds, setFolds] = React.useState(1);
  const [say, voice] = useSay();
  const root = React.useRef<HTMLDivElement>(null);
  const anchor = React.useRef(span?.from ?? today);
  const pulling = React.useRef<YearMapSpan | null>(null);
  const wish = React.useRef(false);

  /* ---------- numbers and words ---------- */
  const { edges, years } = React.useMemo(() => {
    const keys = Object.keys(data);
    const ys = keys.map((k) => +k.slice(0, 4)).filter(Number.isFinite);
    const a = ys.reduce((m, y) => Math.min(m, y), thisYear);
    const b = ys.reduce((m, y) => Math.max(m, y), a);
    return { edges: cuts ?? cutsOf(Object.values(data), levels), years: Array.from({ length: b - a + 1 }, (_, i) => a + i) };
  }, [data, cuts, levels, thisYear]);
  const whole = React.useMemo(() => Object.values(data).every(Number.isInteger), [data]);
  const f = React.useMemo(() => {
    const date = (o: Intl.DateTimeFormatOptions) => {
      const x = new Intl.DateTimeFormat(locale, { ...o, timeZone: "UTC" });
      return (d: string) => x.format(new Date(toDay(d) * 864e5));
    };
    const num = new Intl.NumberFormat(locale, format);
    const fine = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, ...format });
    const pct = new Intl.NumberFormat(locale, { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 0 });
    return { long: date({ weekday: "long", day: "numeric", month: "long", year: "numeric" }), short: date({ weekday: "short", day: "numeric", month: "short" }), date: date({ day: "numeric", month: "short" }), full: date({ day: "numeric", month: "short", year: "numeric" }), month: date({ month: "short" }), monthLong: date({ month: "long", year: "numeric" }), wd: date({ weekday: "short" }), wdLong: date({ weekday: "long" }), num: (n: number) => num.format(n), fine: (n: number) => fine.format(n), pct: (n: number) => pct.format(n) };
  }, [locale, format]);
  const count = (n: number) => `${f.num(n)}${unit[n === 1 ? 0 : 1] ? ` ${unit[n === 1 ? 0 : 1]}` : ""}`;
  const long = (n: number) => `${f.num(n)} ${n === 1 ? w.day : w.days}`;
  const name = (s: YearMapSpan) => (s.from === s.to ? f.full(s.from) : `${s.from.slice(0, 4) === s.to.slice(0, 4) ? f.date(s.from) : f.full(s.from)} \u2013 ${f.full(s.to)}`);

  /* ---------- what is shown ---------- */
  const now = live ?? span;
  const list = shown === "all" ? [...years].reverse() : [shown];
  const first = `${String(list[list.length - 1]).padStart(4, "0")}-01-01`;
  const end = `${String(list[0]).padStart(4, "0")}-12-31`;
  const last = end < today ? end : today;
  // Without a selection the figures are about the whole year, up to today.
  const about = now ?? { from: first, to: first <= last ? last : first };
  const back = now ? earlier(now, how) : shown === "all" ? null : { from: `${shown - 1}${about.from.slice(4)}`, to: `${shown - 1}${about.to.slice(4).replace("02-29", "02-28")}` };
  const stats = React.useMemo(() => statsOf(data, { from: about.from, to: about.to }), [data, about.from, about.to]);
  const then = React.useMemo(() => (back ? statsOf(data, { from: back.from, to: back.to }) : null), [data, back?.from, back?.to]);
  const change = then && changeOf(stats, then);

  const tell = (s: YearMapSpan) => {
    const t = statsOf(data, s);
    say(`${name(s)}: ${count(t.sum)}. ${w.mean} ${f.fine(t.mean)}.${t.best ? ` ${w.best} ${f.short(t.best.day)}, ${f.num(t.best.value)}.` : ""}`);
  };
  const choose = (s: YearMapSpan | null) => {
    if (s && latest.current && s.from === latest.current.from && s.to === latest.current.to) return;
    set(s);
    if (s) tell(s);
    else say(w.clear);
  };
  const cap = (s: YearMapSpan): YearMapSpan => (s.to > today ? { from: s.from, to: today } : s);

  /* ---------- the hand ---------- */
  const dayOf = (t: EventTarget | null) => (t instanceof Element && root.current?.contains(t) ? t.closest<HTMLElement>("[data-day]") : null);
  const point = (el: HTMLElement | null, finger = false) => {
    if (!el || !root.current) return setTip(null);
    const r = el.getBoundingClientRect();
    const b = root.current.getBoundingClientRect();
    // Not over the edge of the part, and below the day when there is no room above.
    const half = Math.min(110, b.width / 2);
    setTip({ day: el.dataset.day!, x: Math.min(b.width - half, Math.max(half, r.left + r.width / 2 - b.left)), y: (r.top < 70 ? r.bottom : r.top) - b.top, low: r.top < 70, off: finger ? 34 : 8 });
  };
  const drag = useDrag<string>({
    start: (d) => {
      if (readOnly) return false;
      const s = latest.current;
      anchor.current = s && s.from !== s.to ? (d === s.from ? s.to : d === s.to ? s.from : d) : d;
      setLive((pulling.current = stretch(anchor.current, d)));
    },
    move: (_d, m) => {
      const el = dayOf(document.elementFromPoint(m.x, m.y));
      if (!el) return;
      const next = stretch(anchor.current, el.dataset.day!);
      if (next.from === pulling.current?.from && next.to === pulling.current.to) return;
      setLive((pulling.current = next));
      point(el, m.event?.pointerType === "touch");
    },
    end: (d, m, ok) => {
      const s = pulling.current;
      pulling.current = null;
      setLive(null);
      if (m.event?.pointerType !== "mouse") setTip(null);
      if (!ok || !s) return;
      setSpot(anchor.current === s.from ? s.to : s.from);
      choose(Math.hypot(m.dx, m.dy) < 4 ? stretch(d, d) : s);
    },
  });
  const click = (e: React.MouseEvent) => {
    const d = dayOf(e.target)?.dataset.day;
    if (!d || readOnly) return;
    setSpot(d);
    if (e.shiftKey) return choose(stretch(anchor.current, d));
    anchor.current = d;
    choose(span?.from === d && span.to === d ? null : stretch(d, d));
  };

  /* ---------- keys ---------- */
  const visible = (d: string) => d >= first && d <= last;
  const tab = visible(spot) ? spot : first <= last ? last : first;
  const go = (d: string) => {
    const lo = `${String(years[0]).padStart(4, "0")}-01-01`;
    const to = d > today ? today : d < lo ? lo : d;
    wish.current = true;
    setSpot(to);
    if (shown !== "all" && +to.slice(0, 4) !== shown) setShown(+to.slice(0, 4));
    return to;
  };
  useIsoEffect(() => {
    if (!wish.current) return;
    wish.current = false;
    root.current?.querySelector<HTMLElement>(`[data-day="${spot}"]`)?.focus();
  });
  const keys = (e: React.KeyboardEvent) => {
    const el = dayOf(e.target);
    if (!el || e.altKey || e.metaKey || e.ctrlKey) return;
    const d = el.dataset.day!;
    const rtl = getComputedStyle(el).direction === "rtl" ? -1 : 1;
    const by = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7 * rtl, ArrowRight: 7 * rtl, PageUp: -364, PageDown: 364, Home: toDay(`${d.slice(0, 4)}-01-01`) - toDay(d), End: toDay(`${d.slice(0, 4)}-12-31`) - toDay(d) }[e.key];
    if (by !== undefined) {
      e.preventDefault();
      if (e.shiftKey && !readOnly && !(span && (d === span.from || d === span.to))) anchor.current = d;
      else if (e.shiftKey && span) anchor.current = d === span.to ? span.from : span.to;
      const to = go(addDays(d, by));
      if (e.shiftKey && !readOnly) choose(stretch(anchor.current, to));
    } else if ((e.key === "Enter" || e.key === " ") && !readOnly) {
      e.preventDefault();
      anchor.current = d;
      choose(stretch(d, d));
    } else if (e.key === "Escape" && span && !readOnly) e.preventDefault(), choose(null);
  };
  const shift = (by: number) => {
    if (!span) return;
    const s = { from: addDays(span.from, by * daysIn(span)), to: addDays(span.to, by * daysIn(span)) };
    choose(s);
    setSpot(s.to);
    anchor.current = s.from;
    if (shown !== "all" && +s.to.slice(0, 4) !== shown) setShown(+s.to.slice(0, 4));
  };

  useIsoEffect(() => {
    const el = root.current;
    if (!el) return;
    // A year needs 53 columns. When they would get too small it folds into halves or quarters, so nothing has to scroll.
    const fit = () => setFolds(!el.clientWidth || el.clientWidth >= 700 ? 1 : el.clientWidth >= 460 ? 2 : 4);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---------- drawing ---------- */
  /** With one shade only it is the full colour. */
  const shade = (lv: number) => (edges.length < 2 ? 100 : Math.round(26 + (74 * (lv - 1)) / (edges.length - 1)));
  const heads = Array.from({ length: 7 }, (_, i) => addDays("2027-03-08", weekStart + i));
  const row = (d: string) => (weekday(d) - weekStart + 7) % 7;
  const block = (y: number, part: number) => {
    const size = 12 / folds;
    const month = (m: number) => `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-01`;
    const from = month(part * size);
    const to = part === folds - 1 ? `${String(y).padStart(4, "0")}-12-31` : addDays(month((part + 1) * size), -1);
    const pad = row(from);
    const zero = toDay(from) - pad;
    const weeks = Math.ceil((toDay(to) - zero + 1) / 7);
    const months = Array.from({ length: size }, (_, i) => month(part * size + i));
    const at = (d: string) => toDay(d) - zero;
    const col = (d: string) => Math.floor(at(d) / 7);
    const cut = (s: YearMapSpan | null) => (s && s.from <= to && s.to >= from ? outline(at(s.from < from ? from : s.from), at(s.to > to ? to : s.to)) : undefined);
    const title = folds === 1 ? `${label}, ${y}` : `${label}, ${f.monthLong(months[0])} \u2013 ${f.monthLong(months[size - 1])}`;
    return (
      <div key={`${y}-${part}`} role="grid" aria-label={title} aria-multiselectable={!readOnly || undefined} aria-readonly={readOnly || undefined} className="part-year-map-grid" style={{ ["--weeks" as string]: weeks }}
        onPointerDown={(e) => {
          const el = dayOf(e.target);
          if (el && !e.shiftKey) drag(e, el.dataset.day!, e.pointerType === "touch" && !!el.dataset.edge);
        }}
        onPointerOver={(e) => e.pointerType === "mouse" && !live && point(dayOf(e.target))} onPointerLeave={() => !live && setTip(null)} onClick={click} onKeyDown={keys}>
        <div role="row" className="part-year-map-row">
          <span role="columnheader" className="part-year-map-corner"><span style={HIDDEN}>{w.day}</span></span>
          {months.map((m, i) => {
            const all = { from: m, to: addDays(i + 1 < size ? months[i + 1] : addDays(to, 1), -1) };
            const next = i + 1 < size ? col(months[i + 1]) : weeks;
            const place = { gridColumn: `${col(m) + 2} / ${next + 2}` };
            return <span role="columnheader" key={m} style={place} className="part-year-map-month">
              {readOnly || m > today ? <span>{f.month(m)}</span> : <button type="button" aria-label={f.monthLong(m)} aria-pressed={!!span && span.from === m && span.to === cap(all).to} onClick={(e) => (e.stopPropagation(), (anchor.current = m), setSpot(cap(all).to), choose(cap(all)))}>{f.month(m)}</button>}
            </span>;
          })}
        </div>
        {heads.map((h, r) => (
          <div role="row" key={h} className="part-year-map-row">
            <span role="rowheader" className="part-year-map-wd" aria-label={f.wdLong(h)}>{r % 2 ? "" : f.wd(h)}</span>
            {Array.from({ length: weeks }, (_, c) => {
              const n = c * 7 + r;
              if (n < pad || n > at(to)) return null;
              const d = toIso(zero + n);
              if (d > today) return <span role="gridcell" key={d} aria-disabled="true" className="part-year-map-day" data-later="" style={{ gridColumn: c + 2 }} />;
              const v = data[d];
              const lv = levelOf(v, edges);
              return <Cell key={d} day={d} col={c} level={lv} share={lv > 0 ? shade(lv) : 0} label={`${f.long(d)}: ${v === undefined ? w.noData : count(v)}`}
                tab={d === tab} on={!!now && d >= now.from && d <= now.to} dim={only !== null && only !== lv} now={d === today} edge={!readOnly && !live && !!span && span.from !== span.to && (d === span.from || d === span.to)} />;
            })}
          </div>
        ))}
        <svg className="part-year-map-lines" viewBox={`0 0 ${weeks} 7`} preserveAspectRatio="none" aria-hidden="true">
          {months.slice(1).map((m) => <path key={m} d={row(m) ? `M${col(m)} 7V${row(m)}H${col(m) + 1}V0` : `M${col(m)} 7V0`} className="part-year-map-step" />)}
          {now && back && !!then?.filled && <path d={cut(back) ?? ""} className="part-year-map-then" />}
          {now && <path d={cut(now) ?? ""} className="part-year-map-now" />}
        </svg>
      </div>
    );
  };

  const range = (i: number) => {
    const a = f.num(edges[i]);
    if (i === edges.length - 1) return `${a}+`;
    return whole && edges.every(Number.isInteger) ? (edges[i + 1] - 1 > edges[i] ? `${a}\u2013${f.num(edges[i + 1] - 1)}` : a) : `${a}\u2013${f.num(edges[i + 1])}`;
  };
  const tipStats = live && stats;
  return (
    <div ref={root} role="group" aria-label={label} className={cx("pk pk-card part-year-map", className)} data-live={live ? "" : undefined} data-readonly={readOnly || undefined} style={{ ...KIT, ["--tone" as string]: tone ?? "var(--pk-main)", ...style }}>
      <Css>{STYLES}</Css>
      <div className="part-year-map-top">
        <b>{label}</b>
        {years.length > 1 && (
          <div role="group" aria-label={w.years} className="part-year-map-tabs">
            {([...years, "all"] as const).map((y) => <button type="button" key={y} aria-pressed={shown === y} onClick={() => (setTip(null), setShown(y))}>{y === "all" ? w.all : y}</button>)}
          </div>
        )}
      </div>
      <div className="part-year-map-body" data-folds={folds}>
        {list.map((y) => (
          <div key={y} className="part-year-map-year">
            {list.length > 1 && <b>{y}</b>}
            {Array.from({ length: folds }, (_, i) => block(y, i))}
          </div>
        ))}
      </div>
      <div className="part-year-map-key">
        {[0, ...edges.map((_, i) => i + 1)].map((lv) => {
          const text = lv ? range(lv - 1) : w.none;
          return <button type="button" key={lv} aria-pressed={only === lv} aria-label={fill(w.showLevel, { n: text })} onClick={() => setOnly(only === lv ? null : lv)}>
            <i data-level={lv} style={{ ["--share" as string]: `${lv ? shade(lv) : 0}%` }} /><bdi>{text}</bdi>
          </button>;
        })}
        {!readOnly && !now && <span className="part-year-map-hint">{w.hint}</span>}
      </div>
      <div className="part-year-map-sum">
        <div className="part-year-map-what">
          <b><bdi>{now ? name(now) : shown === "all" ? w.all : shown}</bdi></b>
          <span className="pk-soft"><bdi>{stats.filled < stats.days ? fill(w.part, { n: f.num(stats.filled), of: f.num(stats.days) }) : long(stats.days)}</bdi></span>
          {!readOnly && (
            // Always there, so the part keeps its height when a drag begins.
            <span className="part-year-map-tools" data-off={!span || undefined}>
              <button type="button" className="pk-ico" aria-label={w.earlier} title={w.earlier} onClick={() => shift(-1)}><Icon name="left" /></button>
              <button type="button" className="pk-ico" aria-label={w.later} title={w.later} disabled={!!span && addDays(span.to, daysIn(span)) > today} onClick={() => shift(1)}><Icon name="right" /></button>
              <button type="button" className="pk-ico" aria-label={w.clear} title={w.clear} onClick={() => { wish.current = true; choose(null); }}><Icon name="x" size={14} /></button>
            </span>
          )}
        </div>
        <dl>
          <div className="part-year-map-total">
            <dt>{w.total}</dt>
            <dd><bdi>{count(stats.sum)}</bdi>{change && <em data-good={good && Math.round(change.by * 100) ? (change.by > 0 === (good === "up") ? "yes" : "no") : undefined}><bdi>{f.pct(change.by)}{change.perDay ? ` ${w.perDay}` : ""}</bdi></em>}</dd>
            <dd className="pk-soft"><bdi>{!back ? "" : !then?.filled ? w.nothing : fill(!now ? w.yearSoFar : how === "year" ? w.yearRow : daysIn(back) === 1 ? w.beforeOne : w.beforeRow, { n: f.num(then.sum), of: long(daysIn(back)) })}</bdi></dd>
          </div>
          <div><dt>{w.mean}</dt><dd>{stats.filled ? f.fine(stats.mean) : "\u2013"}</dd><dd className="pk-soft"><bdi>{then?.filled ? fill(w.was, { n: f.fine(then.mean) }) : ""}</bdi></dd></div>
          <div><dt>{w.best}</dt><dd>{stats.best ? f.num(stats.best.value) : "\u2013"}</dd><dd className="pk-soft">{stats.best ? f.short(stats.best.day) : ""}</dd></div>
        </dl>
        {!readOnly && (
          <div role="group" aria-label={w.compare} className="part-year-map-tabs" data-off={!now || undefined}>
            {(["before", "year"] as const).map((h) => <button type="button" key={h} aria-pressed={how === h} onClick={() => setHow(h)}>{w[h]}</button>)}
          </div>
        )}
      </div>
      {tip && (
        <div className="part-year-map-tip" aria-hidden="true" data-low={tip.low || undefined} style={{ transform: `translate(${tip.x}px,${tip.y}px) translate(-50%,${tip.low ? `${tip.off}px` : `calc(-100% - ${tip.off}px)`})` }}>
          {tipStats ? <><b>{count(tipStats.sum)}</b><span>{long(tipStats.days)}{change ? `, ${f.pct(change.by)}` : ""}</span></> : <><b>{data[tip.day] === undefined ? w.noData : count(data[tip.day])}</b><span>{f.short(tip.day)}</span></>}
        </div>
      )}
      <span style={HIDDEN}>{w.keys}</span>
      {voice}
    </div>
  );
}

const STYLES = `
.part-year-map{position:relative;user-select:none;-webkit-user-select:none;container-type:inline-size}
.part-year-map-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;padding:12px 12px 4px 18px}.part-year-map-top>b{font-weight:600;font-size:15px;min-height:32px;display:flex;align-items:center}
.part-year-map-tabs{display:flex;flex-wrap:wrap;gap:2px}
.part-year-map-tabs button{min-height:32px;padding:0 10px;border:0;border-radius:var(--pk-r-s);background:none;color:var(--pk-soft);white-space:nowrap;transition:background .12s}
.part-year-map-tabs button:hover{background:var(--pk-fill)}.part-year-map-tabs button[aria-pressed=true]{background:var(--pk-fill-2);color:inherit;font-weight:600}
.part-year-map [data-off]{visibility:hidden}
.part-year-map-body{display:grid;gap:18px;padding:4px 18px 6px 14px}
.part-year-map-year{display:grid;gap:8px;min-width:0}.part-year-map-year>b{font-weight:600}
.part-year-map-grid{position:relative;display:grid;grid-template-columns:34px repeat(var(--weeks),minmax(0,1fr));min-width:0}
.part-year-map-row{display:contents}
.part-year-map-corner{grid-column:1;grid-row:1}
.part-year-map-month{grid-row:1;display:flex;align-items:center;min-width:0;font-size:12px;color:var(--pk-soft)}
.part-year-map-month :is(button,span){display:flex;align-items:center;min-height:26px;padding:0 5px 0 2px;border:0;background:none;border-radius:5px;white-space:nowrap}
.part-year-map-month button:hover{color:var(--part-text,var(--foreground,inherit));text-decoration:underline;text-underline-offset:3px}.part-year-map-month button[aria-pressed=true]{color:var(--pk-main);font-weight:600}
.part-year-map-wd{grid-column:1;align-self:center;font-size:11.5px;line-height:1;color:var(--pk-soft);white-space:nowrap}
.part-year-map-day{position:relative;aspect-ratio:1;outline:none;touch-action:manipulation}
.part-year-map-day::before,.part-year-map-key i{content:"";background:var(--pk-fill-2);border-radius:3px}
.part-year-map-day::before{position:absolute;inset:1.5px;transition:opacity .15s}
.part-year-map-day[data-level="-1"]::before{background:none;box-shadow:inset 0 0 0 1px var(--pk-line)}.part-year-map-day[data-later]::before{background:var(--pk-fill);opacity:.6}
.part-year-map-day:not([data-level="0"],[data-level="-1"],[data-later])::before,.part-year-map-key i:not([data-level="0"]){background:color-mix(in oklab,var(--tone) var(--share),var(--part-paper))}
.part-year-map:not([data-readonly]) .part-year-map-day[data-day]{cursor:pointer}
.part-year-map-day[data-dim]::before{opacity:.16}
.part-year-map-day[data-now]::before{box-shadow:0 0 0 1.5px var(--part-paper),0 0 0 3px var(--part-ink)}
.part-year-map-day:focus-visible::after{content:"";position:absolute;z-index:2;inset:-1px;border:2px solid var(--part-ink);border-radius:5px}
.part-year-map:not([data-readonly]) .part-year-map-day[data-edge]{cursor:ew-resize;touch-action:none}
.part-year-map[data-live],.part-year-map[data-live] *{cursor:ew-resize!important}
.part-year-map-lines{position:absolute;grid-column:2/-1;grid-row:2/9;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.part-year-map-lines path{fill:none;vector-effect:non-scaling-stroke}
.part-year-map-step{stroke:var(--pk-line-2);stroke-width:1}
.part-year-map-lines .part-year-map-now{stroke:var(--part-ink);stroke-width:2;stroke-linejoin:round;fill:color-mix(in oklab,var(--part-ink) 5%,transparent)}
.part-year-map-then{stroke:var(--pk-soft);stroke-width:1.5;stroke-dasharray:3 3}
[dir=rtl] .part-year-map-lines,[dir=rtl] .part-year-map-tools svg{transform:scaleX(-1)}
.part-year-map-key{display:flex;flex-wrap:wrap;align-items:center;gap:0 2px;padding:2px 12px 10px 40px;font-size:12px;color:var(--pk-soft)}
.part-year-map-key button{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0 8px;border:0;border-radius:var(--pk-r-s);background:none;white-space:nowrap}.part-year-map-key button:hover{background:var(--pk-fill-2)}.part-year-map-key button[aria-pressed=true]{background:var(--pk-fill-2);font-weight:600}
.part-year-map-key i{width:12px;height:12px;flex:none}
.part-year-map-hint{margin-inline-start:auto;padding-inline:8px}
.part-year-map-sum{display:flex;flex-wrap:wrap;align-items:flex-start;gap:14px 36px;padding:14px 12px 14px 18px;border-top:1px solid var(--pk-line)}
.part-year-map-what{display:grid;align-content:start;flex:0 0 190px}.part-year-map-what>b{font-weight:600}.part-year-map-what>span{font-size:13px}
.part-year-map-tools{display:flex;margin:4px 0 -4px -8px}
.part-year-map dl{flex:1 1 380px;display:grid;grid-template-columns:minmax(0,2.7fr) minmax(0,1fr) minmax(0,1fr);gap:0 20px;margin:0;min-width:0}
.part-year-map dl>div{min-width:0}.part-year-map dt{font-size:13px;color:var(--pk-soft)}.part-year-map dd{margin:0;font-size:13px}
.part-year-map dt+dd{font-size:20px;line-height:1.35;font-weight:600;letter-spacing:-.01em;display:flex;flex-wrap:wrap;align-items:baseline;gap:0 10px}
.part-year-map em{font-style:normal;font-size:14px;letter-spacing:0}.part-year-map em[data-good=yes]{color:var(--pk-good)}.part-year-map em[data-good=no]{color:var(--pk-bad)}
.part-year-map-tip{position:absolute;z-index:3;left:0;top:0;pointer-events:none;display:grid;max-width:220px;padding:6px 10px;border-radius:var(--pk-r-s);background:var(--part-ink);font-size:12px;line-height:1.35;white-space:nowrap;text-align:center}.part-year-map-tip>*{color:var(--part-paper)}.part-year-map-tip b{font-weight:600;font-size:13px}.part-year-map-tip span{opacity:.8}
@container(max-width:700px){.part-year-map-sum .part-year-map-what{flex:1 1 100%;grid-template-columns:1fr auto}.part-year-map-tools{grid-column:2;grid-row:1/3;margin:0;align-self:center}}
@container(max-width:459px){.part-year-map dl{flex-basis:100%;grid-template-columns:1fr 1fr;gap:12px 20px}.part-year-map-total{grid-column:1/-1}.part-year-map-body{gap:22px}.part-year-map-key{padding-inline-start:10px}.part-year-map-hint{margin:0}}
@media(pointer:coarse){.part-year-map-tabs button,.part-year-map-key button,.part-year-map-month button{min-height:44px}.part-year-map-month button{min-width:44px}}
@media(forced-colors:active){.part-year-map-day,.part-year-map-key i{forced-color-adjust:none}}
`;
