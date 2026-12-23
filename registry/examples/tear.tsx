"use client";

import * as React from "react";
import { Tear } from "../parts/tear";

export default function Example() {
  const [rows, setRows] = React.useState(["Invoice 104", "Invoice 105", "Invoice 106"]);
  return (
    <div>
      {rows.map((row) => (
        <Tear key={row} label={row} onDelete={() => setRows((all) => all.filter((r) => r !== row))}>
          <div style={{ padding: "16px 20px" }}>{row}</div>
        </Tear>
      ))}
    </div>
  );
}
