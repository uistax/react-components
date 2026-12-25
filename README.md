# React components you own

A one-time code input that finds the code in a pasted message. A calendar heatmap you can drag over. And form controls made of water, paper, wool and wax. Each one is a TypeScript file in your project, plus one or two small files they share. No packages besides React, and they install with the shadcn command.

**[Try every one of them live](https://uistax.com/demos/parts/)**

### YearMap

![YearMap](pictures/year-map.jpg)

Drag over any days and read their sum, average and best day while you drag, next to the same stretch before or a year ago.

- **The job:** See a year of activity, sales or attendance, one square per day.
- **Keys:** Arrows move through days and weeks, Enter selects a day, Shift with arrows makes the stretch longer, Page Up and Page Down change the year, Escape clears.

```
npx shadcn@latest add https://uistax.com/demos/parts/r/year-map.json
```

### CodeInput

![CodeInput](pictures/code-input.jpg)

Paste the whole message and it finds the code. After a mistake you change only the wrong digit, and it checks again.

- **The job:** Type or paste the code from a message.
- **Keys:** Type to fill, arrows go to one place, typing there replaces it, Backspace empties it. Paste works with any text.

```
npx shadcn@latest add https://uistax.com/demos/parts/r/code-input.json
```

### Toasts


The same message joins into one with a count, and one Undo takes all of it back. When the toast is gone, Undo still waits behind a small button.

- **The job:** Say what just happened, and let people take it back.
- **Keys:** F8 goes to the messages and back, arrows move between them, Tab reaches the buttons, Escape closes one.

```
npx shadcn@latest add https://uistax.com/demos/parts/r/toasts.json
```

### Pour

![Pour](pictures/pour.jpg)

You tip a glass into its neighbour. What leaves one arrives in the other, so the sum is always right.

- **The job:** Split a fixed total: a budget, shares, time, a mix.
- **Keys:** Up fills this glass from the one you were on before, down pours back. Page keys pour more. Tab goes to the next glass.

```
npx shadcn@latest add https://uistax.com/demos/parts/r/pour.json
```

### Tear

![Tear](pictures/tear.jpg)

The row tears off like paper from its edge. The roll waits in the gap, and you can heal the tear at any point.

- **The job:** Delete a row, with time to think again.
- **Keys:** Delete tears it off, Enter on the button too. Then Put back has the focus, and the row waits until you leave it.

```
npx shadcn@latest add https://uistax.com/demos/parts/r/tear.json
```

### Knit

![Knit](pictures/knit.jpg)

Every change is a few rows of wool. Pull the thread and the last changes come undone, push it back and they knit up again.

- **The job:** Go back through the history of a file.
- **Keys:** Left and right arrow go one change back and forth. Home is the start, End is the newest.

```
npx shadcn@latest add https://uistax.com/demos/parts/r/knit.json
```

### Seal

![Seal](pictures/seal.jpg)

You press a stamp into warm wax. How long and how firm you press is how deep it goes, and a light tap is not enough.

- **The job:** Approve or lock something that matters.
- **Keys:** Hold Space or Enter to press. On a sealed one it breaks the wax.

```
npx shadcn@latest add https://uistax.com/demos/parts/r/seal.json
```

### Zip

![Zip](pictures/zip.jpg)

A zip along the days. Two sliders open it, taken days are sewn shut, and the length and price are inside the opening.

- **The job:** Pick a range of days.
- **Keys:** Tab goes to each slider. Arrows move a day, page keys a week.

```
npx shadcn@latest add https://uistax.com/demos/parts/r/zip.json
```

### Patch

![Patch](pictures/patch.jpg)

A patch panel. Cables hang from plugs, the first value of the column runs through and appears at the field, and a lamp turns green. You see the whole map at once.

- **The job:** Match the columns of a file to your fields.
- **Keys:** Arrows plug a cable into the next free socket. Delete pulls it out.

```
npx shadcn@latest add https://uistax.com/demos/parts/r/patch.json
```

## By hand

Copy the part you want from `registry/parts` and the shared files `parts-core.ts` and `parts-kit.tsx` next to each other. Tailwind is not needed. React 18 and 19, rendered on a server or not.

```tsx
"use client";

import { Pour } from "@/components/ui/pour";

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
```

There is a short example for each one in `registry/examples`.

## What they share

- `value` with `onChange`, or `defaultValue`. `name` adds hidden fields for forms, and a form reset puts them back. Tear is not a value field: it has `onDelete`.
- Keyboard and screen reader use. Less movement when the visitor asks for it.
- They sleep. No frames are drawn when nothing moves, when a part is off screen or when the tab is hidden.
- Give the same `locale` on server and client. The default is English.

## Colours

Set these on `:root` or on any element around a part. They fall back to the shadcn variables.

`--part-text`, `--part-surface`, `--part-accent`, `--part-danger`, `--part-radius`, `--part-font`

If your theme keeps bare HSL numbers (`--primary: 24 90% 50%`), write `--part-accent: hsl(var(--primary))`.

## The full set

In the full set: Roster, Scheduler, Gantt, Kanban, DataGrid, FilterBuilder, Tree, OrgChart, Metric, DateRange, MultiSelect, Command, Composer, Upload, Crop, Signature, ColorPicker, PriceRange, MoneyInput, Steps, SeatMap, Shelf, Sieve, Blind, Letterbox, Spike. https://uistax.com/apps/parts

## Licence

MIT, see `LICENSE`. It covers the files in this folder.
