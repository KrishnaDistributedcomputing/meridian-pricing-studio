import { additions, allowances, MONTH, type Configuration, type Pool } from "./model";

export type AvdFieldKey = keyof Pool | Exclude<keyof Configuration, "internal" | "external" | "plan" | "v2">;

type Guide = { label: string; meaning: string; example: string };

const guidance: Record<AvdFieldKey, Guide> = {
  users: {
    label: "Named users", meaning: "Count everyone who needs staff access, including contractors working for you.",
    example: "90 employees + 10 contractors = 100 users.",
  },
  peak: {
    label: "Peak sessions", meaning: "Use the most people connected at the same time. Check your busiest shift in AVD Insights.",
    example: "If 70 of 100 connect together, enter 70.",
  },
  density: {
    label: "Users per host", meaning: "How many sessions one VM can handle comfortably. Test with your own apps.",
    example: "70 sessions at 8 per VM need 9 hosts.",
  },
  spare: {
    label: "Peak spare hosts", meaning: "Extra VMs kept running during peak hours for failures or maintenance.",
    example: "9 busy hosts + 1 spare = 10 running.",
  },
  business: {
    label: "Peak hours / month", meaning: "Hours the full pool runs each month. Count the schedule once for the pool.",
    example: "10 hours × 22 workdays = 220 hours.",
  },
  baseline: {
    label: "Off-hours hosts", meaning: "Hosts from the peak fleet that stay on outside the peak schedule.",
    example: "With 220 peak hours, 1 stays on for 510 more.",
  },
  profile: {
    label: "Profile GiB / user", meaning: "Allow space for each user’s saved settings, files and growth in FSLogix.",
    example: "100 profiles × 30 GiB = 3,000 GiB.",
  },
  licensed: {
    label: "Already licensed", meaning: "Count staff who already have eligible AVD access rights. Confirm with your licence administrator.",
    example: "80 covered out of 100 leaves 20 to buy.",
  },
  licence: {
    label: "New licence / mo · CAD", meaning: "Your monthly contract price for one additional user. Replace the example with your quote.",
    example: "20 new licences × CAD 40 = CAD 800 a month.",
  },
  active: {
    label: "Distinct active users", meaning: "Count each customer who connects this month once, even with repeat visits.",
    example: "60 customers making 300 visits count as 60.",
  },
  desktops: {
    label: "Of those, full desktop", meaning: "Count anyone who opens a desktop, even if they also use RemoteApp.",
    example: "20 desktops out of 60 leaves 40 apps-only users.",
  },
  network: {
    label: allowances.network, meaning: "Monthly outbound traffic and connectivity for one pool.",
    example: "CAD 70 for traffic + CAD 30 for DNS = CAD 100.",
  },
  logs: {
    label: allowances.logs, meaning: "Monthly cost to collect, store and query this pool’s logs.",
    example: "CAD 60 for collection + CAD 15 for retention = CAD 75.",
  },
  security: {
    label: allowances.security, meaning: "Monthly host protection and security tools for one pool.",
    example: "10 hosts at CAD 5 each cost CAD 50.",
  },
  backup: {
    label: allowances.backup, meaning: "Monthly protection and storage for routine backups of this pool.",
    example: "CAD 20 for protection + CAD 30 for storage = CAD 50.",
  },
  identity: {
    label: allowances.identity, meaning: "Monthly sign-in or directory costs beyond existing licences.",
    example: "Half of a CAD 50 shared directory costs CAD 25 per pool.",
  },
  support: {
    label: "Managed support", meaning: "Monthly help desk and operations fees for one pool. These fall outside the reserve.",
    example: "4 hours at CAD 50 per hour = CAD 200.",
  },
  setup: {
    label: "One-time setup", meaning: "Initial deployment cost for one pool. Only the first-year budget includes it.",
    example: "2 pools at CAD 5,000 each add CAD 10,000 once.",
  },
  reserve: {
    label: "Reserve on A (%)", meaning: "Contingency on infrastructure including extras. Access, support and setup are excluded.",
    example: "15% of CAD 1,000 adds CAD 150 to the monthly budget.",
  },
  extraNetwork: {
    label: additions.extraNetwork, meaning: "Add private endpoints, firewall hours, DNS or traffic above the network allowance.",
    example: "If the quote is CAD 260 and the base covers CAD 200, enter 60.",
  },
  extraSecurity: {
    label: additions.extraSecurity, meaning: "Add protection or licences beyond the identity and security allowances.",
    example: "If protection costs CAD 250 and the base covers CAD 150, enter 100.",
  },
  audit: {
    label: additions.audit, meaning: "Add longer log retention, archiving or security analysis above the monitoring allowance.",
    example: "For CAD 300 in total log costs with CAD 150 covered, enter 150.",
  },
  governance: {
    label: additions.governance, meaning: "Add compliance tools or policy automation outside your support agreement.",
    example: "For one shared compliance tool costing CAD 75 a month, enter 75 once.",
  },
  recovery: {
    label: additions.recovery, meaning: "Add standby hosts, replicated profiles and recovery drills beyond routine backup.",
    example: "CAD 400 for standby hosts + CAD 100 for replication = CAD 500.",
  },
};

const customers = {
  label: "Registered customers", meaning: "Count all customers who keep a profile, including those who skip this month.",
  example: "100 registered and 60 active still need 100 profiles.",
};

export function avdGuidance(field: AvdFieldKey, external = false): Guide {
  return field === "users" && external ? customers : guidance[field];
}

const schedules = new Map([
  [0, "No peak"], [160, "8 h × 20 days"], [176, "8 h × 22 days"], [200, "10 h × 20 days"],
  [220, "10 h × 22 days"], [264, "12 h × 22 days"], [360, "12 h × 30 days"], [MONTH, "24/7"],
]);

const base = [0, 25, 50, 75, 100, 150, 200, 250, 500, 1000];
const presets: Partial<Record<AvdFieldKey, number[]>> = {
  users: [0, 10, 25, 50, 100, 200, 250, 500, 750, 1000],
  density: [1, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32],
  spare: [0, 1, 2, 3, 4, 5, 10, 20],
  business: [...schedules.keys()],
  profile: [5, 10, 15, 20, 30, 40, 50, 75, 100],
  licence: [0, 10, 20, 30, 40, 50, 60, 75, 100],
  setup: [0, 500, 1000, 2500, 5000, 7500, 10000, 25000],
  reserve: [0, 5, 10, 15, 20, 25, 30, 50],
  extraNetwork: [...base, 60, 2500],
  recovery: [...base, 2500, 5000],
};

// A percentage shortcut selects a whole count. It never silently rescales a user’s estimate.
function proportion(field: AvdFieldKey) {
  return field === "peak" || field === "active" || field === "licensed" || field === "desktops";
}

export function avdOptions(field: AvdFieldKey, max: number) {
  const candidates = proportion(field)
    ? [0, 25, 50, 60, 70, 75, 80, 90, 100].map(p => Math.round(max * p / 100))
    : field === "baseline" ? [0, 1, 2, 3, 5, 10, Math.ceil(max / 2), max]
    : presets[field] ?? base;
  return [...new Set(candidates)].filter(n => n <= max).sort((a, b) => a - b);
}

export function avdChoice(field: AvdFieldKey, n: number, max: number, locale: string) {
  const count = n.toLocaleString(locale);
  if (field === "users") return n ? count + " users" : "0 · Pool off";
  if (field === "business") return count + " h · " + schedules.get(n);
  if (field === "profile") return count + " GiB";
  if (field === "density") return count + (n === 1 ? " user per host" : " users per host");
  if (field === "spare" || field === "baseline") return count + (n === 1 ? " host" : " hosts");
  if (field === "reserve") return count + "%";
  if (proportion(field)) {
    if (field === "desktops" && max && !n) return "0 · RemoteApp only";
    if (field === "desktops" && max && n === max) return count + " · All desktops";
    if (max && (100 * n) % max === 0) return count + " · " + (100 * n / max) + "% of " + max.toLocaleString(locale);
    return count + " of " + max.toLocaleString(locale);
  }
  if (!n) return field === "licence" ? "Price omitted" : "No allowance";
  return "CAD " + count + (field === "setup" ? " once" : " / month");
}
