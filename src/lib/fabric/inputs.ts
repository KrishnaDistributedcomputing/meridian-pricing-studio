import { limits, type FabricInput } from "./engine";

export type FabricQuantity = keyof typeof limits;

const storage = [0, 50, 100, 250, 500, 1000, 3000, 5000, 10000, 15000, 25000, 50000, 100000];
const people = [0, 1, 2, 5, 8, 10, 25, 45, 50, 100, 250, 475, 500, 1000, 5000, 10000];
const hours = [
  { value: 0, label: "0 h · Paused" },
  { value: 80, label: "80 h · 10 × 8 h" },
  { value: 160, label: "160 h · 20 × 8 h" },
  { value: 176, label: "176 h · 22 × 8 h" },
  { value: 220, label: "220 h · 22 × 10 h" },
  { value: 360, label: "360 h · 30 × 12 h" },
  { value: 730, label: "730 h · Always on" },
  { value: 744, label: "744 h · 31 days" },
];

type Guide = {
  label: string;
  help: string;
  example: string;
  presets: number[] | typeof hours;
};

const guidance: Record<FabricQuantity, Guide> = {
  hours: {
    label: "Active hours / month", presets: hours,
    help: "Count the hours your capacity runs, including overnight refreshes.",
    example: "8 hours on 22 workdays = 176 hours.",
  },
  spark: {
    label: "Spark autoscale (CU-h)", presets: [0, 10, 20, 50, 100, 200, 500, 1000, 5000, 10000],
    help: "Count only Spark usage billed outside the shared capacity. Otherwise choose 0.",
    example: "4 extra CU for 5 hours = 20 CU-h.",
  },
  hot: {
    label: "Hot storage (GB)", presets: storage,
    help: "Average OneLake space for frequently used data across all workspaces.",
    example: "300 GB of orders + 200 GB of reports = 500 GB.",
  },
  cool: {
    label: "Cool storage (GB)", presets: storage,
    help: "Average data kept in the cool tier for occasional access. Count each tier separately.",
    example: "Four quarterly extracts of 250 GB each = 1,000 GB.",
  },
  cold: {
    label: "Cold storage (GB)", presets: storage,
    help: "Average data in the cold tier for long retention and rare reads.",
    example: "Five yearly archives of 1,000 GB each = 5,000 GB.",
  },
  cache: {
    label: "KQL cache (GB)", presets: storage,
    help: "Average cached data billed on the OneLake Cache meter. Exclude it from protected storage.",
    example: "5 GB cached daily for a rolling 10 days = 50 GB.",
  },
  extra: {
    label: "External budget (USD/mo)", presets: [0, 25, 50, 100, 150, 200, 250, 500, 1000, 2500, 5000],
    help: "Monthly costs outside this quote. Replace the example amounts with your own estimates.",
    example: "USD 100 for a gateway + USD 50 for networking = USD 150.",
  },
  authors: {
    label: "Publishers", presets: people,
    help: "People who publish or share Power BI content. Include those already licensed.",
    example: "Two analysts who publish 20 reports count as 2.",
  },
  viewers: {
    label: "Read-only viewers", presets: people,
    help: "People who only view Power BI reports. Leave out publishers.",
    example: "Of 10 users, 2 publish and 8 only view. Enter 8.",
  },
  coveredAuthors: {
    label: "Covered publishers", presets: people,
    help: "Publishers with qualifying licenses you already pay for.",
    example: "Of 5 publishers, 2 have Pro. Enter 2 to buy 3 seats.",
  },
  coveredViewers: {
    label: "Covered viewers", presets: people,
    help: "Viewers with existing paid rights. At F64 or higher this estimate adds no viewer seats.",
    example: "On F16, 8 viewers with 3 covered need 5 new seats.",
  },
  pro: {
    label: "Pro per seat (USD/mo)", presets: [0, 8, 10, 12, 14, 15, 20, 25, 30],
    help: "Enter your monthly price for one new Power BI Pro seat. With uncovered seats, 0 gives a planning subtotal only.",
    example: "At USD 14 per seat, 3 new seats add USD 42 each month.",
  },
};

export function fabricField(key: FabricQuantity, input: FabricInput) {
  const guide = guidance[key];
  const seats = key === "coveredAuthors" ? input.authors : key === "coveredViewers" ? input.viewers : undefined;
  const max = seats !== undefined && Number.isInteger(seats) && seats >= 0
    ? Math.min(seats, limits[key]) : limits[key];
  // A smaller population must not silently discard coverage entered earlier.
  // Offer the new upper bound so the user can correct the quote explicitly.
  const presets = seats === undefined ? guide.presets
    : max <= 10 ? Array.from({ length: max + 1 }, (_, index) => index)
    : [...people.filter(n => n < max), max];
  const code=input.currency??"USD";
  return { ...guide, label:guide.label.replaceAll("USD",code), example:guide.example.replaceAll("USD",code), presets, max, step: key === "pro" || key === "extra" ? 0.01 : 1 };
}
