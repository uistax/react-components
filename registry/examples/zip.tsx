"use client";

import { Zip } from "../parts/zip";

export default function Example() {
  return (
    <Zip
      name="stay"
      start="2027-03-01"
      days={14}
      busy={["2027-03-05", "2027-03-06"]}
      defaultValue={{ from: "2027-03-08", to: "2027-03-10" }}
      summary={(days) => `${days} days, €${days * 80}`}
      onChange={(range) => console.log(range)}
    />
  );
}
