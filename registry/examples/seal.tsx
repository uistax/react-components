"use client";

import * as React from "react";
import { Seal } from "../parts/seal";

export default function Example() {
  const [sealed, setSealed] = React.useState(false);
  return <Seal mark="AB" label="Seal the contract" value={sealed} onChange={setSealed} note="Sealed by Ada Brandt" />;
}
