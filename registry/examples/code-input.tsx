"use client";

import { CodeInput } from "../parts/code-input";

/** Your server decides. Return a message when the code is wrong, and nothing when it is right. */
async function check(code: string) {
  await new Promise((r) => setTimeout(r, 600));
  if (code !== "482913") return "That code is not right.";
}

export default function Example() {
  return <CodeInput label="Code from the message" name="code" onComplete={check} onResend={() => console.log("send again")} />;
}
