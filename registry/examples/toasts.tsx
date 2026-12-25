"use client";

import { Toasts, toast } from "../parts/toasts";

export default function Example() {
  return (
    <>
      <button onClick={() => toast("Draft saved", { kind: "good" })}>Save</button>
      <button onClick={() => toast((n) => (n === 1 ? "Invoice archived" : `${n} invoices archived`), { key: "archive", undo: () => console.log("take it back") })}>Archive</button>
      <button onClick={() => void toast.promise(() => new Promise((ok) => setTimeout(ok, 1500)), { busy: "Sending", good: "Sent", bad: "Not sent" })}>Send</button>
      {/* Once, near the root of your app. */}
      <Toasts />
    </>
  );
}
