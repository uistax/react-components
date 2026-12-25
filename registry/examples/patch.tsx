"use client";

import { Patch } from "../parts/patch";

export default function Example() {
  return (
    <Patch
      name="map"
      sourcesLabel="guests.csv"
      targetsLabel="Guest list"
      sources={[
        { id: "full", label: "full_name", note: "Ada Brandt" },
        { id: "mail", label: "e-mail", note: "ada@example.com" },
      ]}
      targets={[
        { id: "name", label: "Name", required: true },
        { id: "email", label: "Email" },
      ]}
      defaultValue={{ name: "full" }}
      onChange={(value) => console.log(value)}
    />
  );
}
