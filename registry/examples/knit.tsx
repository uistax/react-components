"use client";

import * as React from "react";
import { Knit } from "../parts/knit";

const steps = [
  { id: "1", label: "Opened", note: "09:40" },
  { id: "2", label: "Cropped", note: "09:41" },
  { id: "3", label: "Added a title", note: "09:47" },
];

export default function Example() {
  const [version, setVersion] = React.useState(steps.length);
  return <Knit steps={steps} value={version} onChange={setVersion} />;
}
