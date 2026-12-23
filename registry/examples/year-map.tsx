"use client";

import { YearMap } from "../parts/year-map";

const data = { "2027-03-01": 12, "2027-03-02": 30, "2027-03-03": 0, "2027-03-04": 18, "2027-03-05": 41, "2027-03-08": 25, "2027-03-09": 33 };

export default function Example() {
  return <YearMap label="Orders" today="2027-03-10" data={data} unit={["order", "orders"]} good="up" onChange={(span) => console.log(span)} />;
}
