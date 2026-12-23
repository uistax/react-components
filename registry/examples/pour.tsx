"use client";

import { Pour } from "../parts/pour";

export default function Example() {
  return (
    <Pour
      name="budget"
      label="Budget"
      total={100}
      items={[
        { id: "rent", label: "Rent", min: 20 },
        { id: "food", label: "Food" },
        { id: "travel", label: "Travel" },
      ]}
      defaultValue={{ rent: 50, food: 30, travel: 20 }}
      onChange={(value) => console.log(value)}
    />
  );
}
