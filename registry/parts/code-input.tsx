"use client";
/**
 * CodeInput. One time codes. Paste the whole message and it finds the code. After a mistake the digits stay:
 * go to the wrong one, type over it, and it checks again. One real input, so autofill and screen readers just work.
 */
import * as React from "react";
import { HIDDEN, clamp, cx, useIsoEffect, useReset, useValue } from "./parts-core";
import { Css, Icon, KIT, useSay } from "./parts-kit";

/** What a code is made of. "both" is letters and digits. */
export type CodeKind = "digits" | "letters" | "both";
export interface CodeInputWords {
  hint: string; checking: string; right: string; wrong: string; again: string; trouble: string; none: string;
  resend: string; sent: string; wait: (time: string) => string;
  /** For screen readers, before you start. */
  how: (length: number) => string;
}
export interface CodeInputProps {
  /** 4 to 8 places. */
  length?: number;
  kind?: CodeKind;
  /** How the places stand together, like [3, 3]. */
  groups?: number[];
  /** The code without gaps. */
  value?: string;
  defaultValue?: string;
  onChange?: (code: string) => void;
  /** Called when every place is full, and again after a digit was corrected. Return nothing when it is right, or a message when it is wrong. Throw when you could not check. */
  onComplete?: (code: string) => void | string | Promise<void | string>;
  /** A message from outside. It goes away when the code changes. */
  error?: string;
  /** Sends a new code. Without it there is no such button. */
  onResend?: () => void | Promise<void>;
  /** Seconds before a new code can be sent. */
  wait?: number;
  autoFocus?: boolean;
  /** For a form. */
  name?: string;
  label?: string;
  disabled?: boolean;
  /** Your own words, or another language. */
  words?: Partial<CodeInputWords>;
  className?: string;
  style?: React.CSSProperties;
}

/* ---------- rules. A place that is empty is a space, so the others keep their place ---------- */

const ALLOWED: Record<CodeKind, RegExp> = { digits: /[^0-9]/g, letters: /[^A-Z]/g, both: /[^A-Z0-9]/g };
/** Digits of other scripts become 0 to 9, full width letters become normal ones. */
const latin = (text: string) => text.normalize("NFKC").replace(/\p{Nd}/gu, (d) => {
  const c = d.codePointAt(0)!;
  const zero = [0x30, 0x660, 0x6f0, 0x966, 0x9e6].find((z) => c >= z && c < z + 10);
  return zero === undefined ? "" : String(c - zero);
});
/** Only what may be in a code, in capitals. */
export const cleanCode = (text: string, kind: CodeKind = "digits") => latin(text).toUpperCase().replace(ALLOWED[kind], "");

const NEAR = /(code|pin|otp|password|passcode|token|kod|código|codice|clave|코드|コード|验证码|رمز)\P{L}{0,3}(\p{L}+\P{L}{1,3}){0,3}$/iu;
/** Finds the code in any text: "Your code is 482 913. It works for 10 minutes." gives "482913". Null when it is not sure that there is one. */
export function findCode(text: string, length = 6, kind: CodeKind = "digits"): string | null {
  const t = latin(text).trim();
  // Pieces with one space, dash or dot between them can belong together.
  const piece = kind === "digits" ? "[0-9]+" : "[A-Za-z0-9]+";
  let best: string | null = null;
  let top = 0;
  for (const run of t.matchAll(new RegExp(`${piece}(?:[ .\\-\u2013\u00a0]${piece})*`, "g"))) {
    const parts = [...run[0].matchAll(new RegExp(piece, "g"))];
    for (let i = 0; i < parts.length; i++)
      for (let j = i, joined = ""; j < parts.length && joined.length < length; j++) {
        joined += parts[j][0];
        if (joined.length !== length || cleanCode(joined, kind).length !== length) continue;
        const alone = i === 0 && j === parts.length - 1;
        const from = run.index + parts[i].index;
        const all = joined === t.replace(/[^A-Za-z0-9]/g, "");
        // An ordinary word is no code: it needs a digit or capitals, unless there is nothing else.
        if (kind !== "digits" && !all && !(kind === "both" && /\d/.test(joined) && /^[A-Z0-9]+$|^[a-z0-9]+$/.test(joined)) && !/^[A-Z]+$/.test(joined)) continue;
        // Letters stuck to digits, or a decimal, a time or a phone number, are something else.
        const glued = /[\p{L}\d+:,/]$/u.test(t.slice(0, from)) || /^(?:\p{L}|[:,/]\d)/u.test(t.slice(from + run[0].slice(parts[i].index, parts[j].index + parts[j][0].length).length));
        const score = (all ? 9 : 0) + (NEAR.test(t.slice(Math.max(0, from - 60), from)) ? 5 : 0) + (alone ? 3 : 0) + (i === j ? 2 : 0) + (kind === "both" && /\d/.test(joined) ? 2 : 0) - (glued ? 4 : 0);
        if (score > top) [best, top] = [cleanCode(joined, kind), score];
      }
  }
  return best;
}

/** Writes text over the places from `at` on. */
export function writeCode(cells: string, at: number, text: string, length: number): string {
  const all = Array.from({ length }, (_, i) => cells[i] ?? " ");
  [...text].slice(0, length - at).forEach((c, i) => (all[at + i] = c));
  return all.join("").trimEnd();
}
/** Backspace: empties this place, or the one before when this one is empty already. */
export function eraseCode(cells: string, at: number): { cells: string; at: number } {
  const i = (cells[at] ?? " ") === " " ? Math.max(0, at - 1) : at;
  return { cells: (cells.slice(0, i) + " " + cells.slice(i + 1)).trimEnd(), at: i };
}
const tight = (cells: string) => cells.replace(/ /g, "");

/* ---------- the part ---------- */

const WORDS: CodeInputWords = {
  hint: "", checking: "Checking", right: "That is right", wrong: "Not right. You can change one digit.", again: "You tried this code already.", trouble: "We could not check it. Please try again.", none: "There is no code in that text.",
  resend: "Send a new code", sent: "A new code is on its way.", wait: (t) => `New code in ${t}`,
  how: (n) => `${n} places. You can paste the whole message. Arrows go to one place, typing replaces it.`,
};
type State = { kind: "idle" | "checking" | "right" | "wrong" | "note"; text?: string };
const IDLE: State = { kind: "idle" };

export function CodeInput({ length = 6, kind = "digits", groups, value, defaultValue = "", onChange, onComplete, error, onResend, wait = 30, autoFocus, name, label = "Code", disabled, words, className, style }: CodeInputProps) {
  const w = { ...WORDS, ...words };
  const size = clamp(Math.round(length), 1, 12);
  const [code, set, latest] = useValue(value, defaultValue, onChange);
  // The value has no gaps, but the places can have one. The gaps are kept as long as they still mean the same code.
  const [held, setHeld] = React.useState("");
  const clean = cleanCode(code, kind).slice(0, size);
  const cells = tight(held) === clean ? held : clean;
  const [at, setAt] = React.useState(() => Math.min(clean.length, size - 1));
  const [on, setOn] = React.useState(false);
  const [state, setState] = React.useState<State>(IDLE);
  const [say, voice] = useSay();
  const root = React.useRef<HTMLDivElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const wrap = React.useRef<HTMLDivElement>(null);
  const picked = React.useRef<[number, number]>([0, 0]);
  const tried = React.useRef(new Map<string, string>());
  const turn = React.useRef(0);
  const id = React.useId();
  useReset(root, value !== undefined, defaultValue, (v) => {
    turn.current++;
    setHeld("");
    setState(IDLE);
    setAt(0);
    set(v);
  });
  React.useEffect(() => () => void turn.current++, []);
  React.useEffect(() => {
    if (autoFocus) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // An error from outside belongs to the code it came with.
  const [blamed, setBlamed] = React.useState({ error, clean });
  if (blamed.error !== error) setBlamed({ error, clean });
  const outside = error && blamed.clean === clean ? error : undefined;
  const now: State = state.kind === "idle" && outside ? { kind: "wrong", text: outside } : state;
  const locked = disabled || now.kind === "checking" || now.kind === "right";

  const check = async (full: string) => {
    if (!onComplete) return;
    const mine = ++turn.current;
    const old = tried.current.get(full);
    // The same wrong code again would only cost an attempt.
    if (old !== undefined) return setState({ kind: "wrong", text: w.again }), say(w.again);
    let end: State = { kind: "right", text: w.right };
    try {
      const answer = onComplete(full);
      if (answer instanceof Promise) setState({ kind: "checking", text: w.checking });
      const no = await answer;
      if (typeof no === "string") {
        tried.current.set(full, no);
        end = { kind: "wrong", text: no || w.wrong };
      }
    } catch {
      end = { kind: "note", text: w.trouble };
    }
    if (mine !== turn.current) return;
    setState(end);
    say(end.text!);
  };
  const change = (next: string, to: number) => {
    setHeld(next);
    setAt(clamp(to, 0, size - 1));
    const v = tight(next);
    if (v === clean && next === cells) {
      // Typed the same digit. After trouble with the connection that means: try again.
      if (now.kind === "note" && v.length === size) void check(v);
      return;
    }
    turn.current++;
    setState(IDLE);
    set(v);
    // A parent that keeps the old value has not accepted it.
    if (v.length === size && v === latest.current) void check(v);
  };
  const fill = (text: string, from: number) => {
    const found = findCode(text, size, kind);
    const some = cleanCode(text, kind);
    if (found) return change(found, size - 1);
    // A part of a code goes where you are. A sentence without a code goes nowhere.
    if (some && some.length <= size && some.length === latin(text).replace(/[\s.\-\u2013]/g, "").length) return change(writeCode(cells, from, some, size), from + some.length);
    setState({ kind: "note", text: w.none });
    say(w.none);
  };

  // Always exactly one place is selected, so that typing replaces it.
  useIsoEffect(() => {
    const el = input.current;
    if (!el || document.activeElement !== el) return;
    const to = Math.min(at + 1, cells.length);
    const from = Math.min(at, cells.length);
    if (el.selectionStart !== from || el.selectionEnd !== to) el.setSelectionRange(from, to);
    picked.current = [from, to];
  });
  const typed = (raw: string) => {
    if (locked) return;
    const [a, b] = picked.current;
    const added = raw.length - (cells.length - (b - a));
    const text = added > 0 ? raw.slice(a, a + added) : "";
    if (!text) {
      if (b - a > 1) return change((cells.slice(0, a) + " ".repeat(b - a) + cells.slice(b)).trimEnd(), a);
      const e = eraseCode(cells, at);
      return change(e.cells, e.at);
    }
    // More than one at once is autofill or a keyboard that offers the code.
    if ([...text].length > 1) return fill(cleanCode(raw, kind).length === size ? raw : text, a);
    const c = cleanCode(text, kind)[0];
    if (!c) return void setState((s) => ({ ...s }));
    const base = b - a > 1 ? cells.slice(0, a) + " ".repeat(b - a) + cells.slice(b) : cells;
    // A free place further left is filled first, so there is never a gap by accident.
    const spot = Math.min(a, size - 1);
    const next = writeCode(base, spot, c, size);
    const gap = next.padEnd(size).indexOf(" ");
    change(next, spot + 1 > size - 1 && gap >= 0 ? gap : spot + 1);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") return void (cells.length === size && tight(cells).length === size && now.kind === "note" && !locked && (e.preventDefault(), check(tight(cells))));
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    // The places always go from left to right, also on a page from right to left.
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, ArrowUp: at, ArrowDown: at, End: size - 1 }[e.key];
    if (to !== undefined) return e.preventDefault(), setAt(clamp(to, 0, Math.min(cells.length, size - 1)));
    if (locked) return;
    if (e.key === "Backspace" && picked.current[1] - picked.current[0] < 2) {
      e.preventDefault();
      const x = eraseCode(cells, at);
      change(x.cells, x.at);
    }
    if (e.key === "Delete") e.preventDefault(), change(writeCode(cells, at, " ", size), at);
  };
  const point = (e: React.MouseEvent) => {
    if (e.button) return;
    e.preventDefault();
    input.current!.focus({ preventScroll: true });
    let best = 0;
    let far = Infinity;
    wrap.current!.querySelectorAll("[data-cell]").forEach((c, i) => {
      const r = c.getBoundingClientRect();
      const d = Math.abs(r.left + r.width / 2 - e.clientX);
      if (d < far) [best, far] = [i, d];
    });
    setAt(Math.min(best, cells.length, size - 1));
  };

  const cuts = new Set<number>();
  let sum = 0;
  for (const g of groups ?? (size > 5 && size % 2 === 0 ? [size / 2] : [])) if ((sum += g) < size) cuts.add(sum);
  const text = now.text ?? w.hint;

  return (
    <div ref={root} className={cx("pk part-code-input", className)} data-state={now.kind} data-disabled={disabled || undefined} style={{ ...KIT, ["--n" as string]: size, ...style }}>
      <Css>{STYLES}</Css>
      <label htmlFor={id}>{label}</label>
      <div ref={wrap} dir="ltr" className="part-code-input-cells" onMouseDown={point}>
        {Array.from({ length: size }, (_, i) => {
          const c = (cells[i] ?? " ").trim();
          return (
            <React.Fragment key={i}>
              {cuts.has(i) && <span className="part-code-input-cut" aria-hidden="true" />}
              <span aria-hidden="true" data-cell="" className="part-code-input-cell" data-on={(on && !locked && i === at) || undefined}>{c || (on && !locked && i === at ? <i /> : "")}</span>
            </React.Fragment>
          );
        })}
        <input ref={input} id={id} value={cells} readOnly={locked && !disabled} disabled={disabled} type="text" inputMode={kind === "digits" ? "numeric" : "text"} autoComplete="one-time-code" autoCapitalize="characters" autoCorrect="off" spellCheck={false} data-1p-ignore=""
          aria-invalid={now.kind === "wrong" || undefined} aria-describedby={`${id}-how ${id}-text`} aria-busy={now.kind === "checking" || undefined}
          onFocus={() => setOn(true)} onBlur={() => setOn(false)} onKeyDown={keys} onChange={(e) => typed(e.target.value)}
          onSelect={(e) => {
            const { selectionStart: a, selectionEnd: b } = e.currentTarget;
            picked.current = [a ?? 0, b ?? 0];
            // Somebody else moved the selection, a phone for example. Select all is left alone.
            if (a !== null && b !== null && b - a < 2 && Math.min(a, size - 1) !== at) setAt(Math.min(a, size - 1));
          }}
          onPaste={(e) => {
            e.preventDefault();
            if (!locked) fill(e.clipboardData.getData("text"), Math.min(at, size - 1));
          }} />
      </div>
      <div className="part-code-input-foot">
        <span id={`${id}-text`} className="part-code-input-text">{now.kind === "right" && <Icon name="check" />}{(now.kind === "wrong" || now.kind === "note") && <Icon name="warn" />}{now.kind === "checking" && <i className="part-code-input-spin" />}<span>{text}</span></span>
        {onResend && now.kind !== "right" && <Resend wait={wait} disabled={disabled} w={w} send={onResend} done={() => {
          tried.current.clear();
          turn.current++;
          setHeld("");
          setAt(0);
          set("");
          setState({ kind: "idle", text: w.sent });
          say(w.sent);
          input.current?.focus({ preventScroll: true });
        }} fail={() => (setState({ kind: "note", text: w.trouble }), say(w.trouble))} />}
      </div>
      <span id={`${id}-how`} style={HIDDEN}>{w.how(size)}</span>
      {name && <input type="hidden" name={name} value={tight(cells)} disabled={disabled} />}
      {voice}
    </div>
  );
}

/** The count down lives here, so that the places are not drawn again every second. */
function Resend({ wait, disabled, w, send, done, fail }: { wait: number; disabled?: boolean; w: CodeInputWords; send: () => void | Promise<void>; done: () => void; fail: () => void }) {
  const [left, setLeft] = React.useState(wait);
  const [round, setRound] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    // Counted from a clock, because a sleeping tab skips its timers.
    const end = Date.now() + wait * 1000;
    const tick = () => {
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(s);
      if (!s) clearInterval(t);
    };
    const t = setInterval(tick, 250);
    tick();
    return () => clearInterval(t);
  }, [wait, round]);
  const go = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await send();
      setLeft(wait);
      setRound((n) => n + 1);
      done();
    } catch {
      fail();
    }
    setBusy(false);
  };
  return <button type="button" className="part-code-input-again" disabled={disabled || busy || left > 0} onClick={go}>{left > 0 ? w.wait(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`) : w.resend}</button>;
}

const STYLES = `
.part-code-input{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;width:calc(var(--n)*56px + 16px);max-width:100%;container-type:inline-size}
.part-code-input label{font-weight:600}
.part-code-input-cells{position:relative;display:flex;align-items:center;gap:8px;cursor:text}
.part-code-input-cell{flex:1 1 0;min-width:0;height:56px;display:grid;place-items:center;border:1px solid var(--pk-line-2);border-radius:var(--pk-r-s);background:var(--part-paper);font-size:24px;font-weight:600;transition:border-color .12s,background .12s}
.part-code-input-cells:hover .part-code-input-cell{border-color:color-mix(in oklab,var(--part-ink) 36%,var(--part-paper))}
.pk .part-code-input-cells .part-code-input-cell[data-on]{border-color:var(--pk-main);box-shadow:0 0 0 1px var(--pk-main);background:var(--pk-wash)}
.part-code-input-cell i{width:1.5px;height:24px;background:var(--pk-main);animation:part-code-input-blink 1.1s steps(1) infinite}@keyframes part-code-input-blink{50%{opacity:0}}
.part-code-input-cut{width:8px;height:1.5px;flex:none;background:var(--pk-line-2)}
.part-code-input-cells input{position:absolute;inset:0;width:100%;height:100%;border:0;padding:0;background:none;color:transparent;caret-color:transparent;font-size:16px;cursor:text;opacity:.011}.pk .part-code-input-cells input:focus-visible{outline:none}.part-code-input-cells input::selection{background:transparent}
.part-code-input[data-state=wrong] .part-code-input-cell{border-color:color-mix(in oklab,var(--pk-bad) 60%,var(--part-paper))}
.part-code-input[data-state=right] .part-code-input-cell{border-color:color-mix(in oklab,var(--pk-good) 60%,var(--part-paper));background:color-mix(in oklab,var(--pk-good) 8%,var(--part-paper))}
.part-code-input[data-state=checking] .part-code-input-cell{background:var(--pk-fill)}
.part-code-input[data-disabled] .part-code-input-cells{opacity:.5}.part-code-input[data-disabled] input{cursor:not-allowed}
.part-code-input-foot{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:2px 14px;min-height:20px;font-size:13px}
.part-code-input-text{display:inline-flex;gap:6px;flex:1 1 180px;color:var(--pk-soft)}.part-code-input-text svg,.part-code-input-spin{margin-top:1px}
[data-state=wrong]>*>.part-code-input-text{color:var(--pk-bad)}[data-state=right]>*>.part-code-input-text{color:var(--pk-good);font-weight:600}[data-state=note]>*>.part-code-input-text{color:var(--pk-warn)}
.part-code-input-spin{width:14px;height:14px;flex:none;border-radius:50%;border:1.6px solid var(--pk-line-2);border-top-color:var(--pk-main);animation:part-code-input-turn .7s linear infinite}@keyframes part-code-input-turn{to{rotate:1turn}}
.part-code-input-again{border:0;padding:0;background:none;font-weight:600;white-space:nowrap}.pk .part-code-input-again{color:var(--pk-main)}.pk .part-code-input-again:disabled{color:var(--pk-soft);font-weight:450;opacity:1}.part-code-input-again:hover:not(:disabled){text-decoration:underline;text-underline-offset:3px}
@container(max-width:350px){.part-code-input-cells{gap:5px}.part-code-input-cell{height:50px;font-size:21px}.part-code-input-cut{width:5px}}
@media(pointer:coarse){.part-code-input-foot{align-items:center}.part-code-input-again{min-height:44px}}
@media(forced-colors:active){.part-code-input-cell[data-on]{outline:2px solid Highlight}}
`;
