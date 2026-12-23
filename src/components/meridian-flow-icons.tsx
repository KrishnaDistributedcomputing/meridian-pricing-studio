import { useId } from "react";

const colors: Record<string, readonly [string, string]> = {
  workload: ["#65e2ff", "#0067a7"],
  design: ["#a59bff", "#533bc6"],
  rates: ["#ffca72", "#be6024"],
  estimate: ["#52e0d1", "#00767e"],
  calculator: ["#78baff", "#2259c4"],
  baseline: ["#93e9a6", "#157851"],
  plan: ["#ff9eb2", "#b23364"],
};

// Local coordinates are shared by the nodes of the workflow. The surrounding
// button supplies the accessible name and owns all motion and focus styling.
export function FlowIcon({ id }: { id: string }) {
  const uid = useId();
  const [light, shade] = colors[id] ?? colors.workload;
  const face = `url(#${uid}-face)`;
  const base = `url(#${uid}-base)`;
  const white = "#f2fcff";
  const ink = "#0b2343";

  function cube(x: number, y: number) {
    return <g transform={`translate(${x} ${y})`} stroke={light} strokeWidth=".8">
      <path fill={shade} d="M-11 0v12L0 18V6Z" />
      <path fill={face} d="M11 0v12L0 18V6Z" />
      <path fill={light} stroke={white} d="M0-6 11 0 0 6-11 0Z" />
      <path d="M-7 7v2" stroke={white} strokeWidth="2" />
    </g>;
  }

  function illustration() {
    switch (id) {
      case "design":
        return <>
          <path d="m39 19-12 7v11m30-18 12 7v11M36 48l12 6 12-6" stroke={light} strokeWidth="2.5" fill="none" />
          <circle cx="48" cy="54" r="2.6" fill={white} />
          {cube(48, 12)}{cube(27, 38)}{cube(69, 38)}
        </>;
      case "rates":
        return <>
          <path d="M13 32 40 6h21v23L33 56l-20-20Z" fill={shade} stroke={light} />
          <path d="M13 32 40 6h21v19L33 52Z" fill={face} stroke={white} strokeWidth="1.4" />
          <circle cx="52" cy="15" r="4" fill={ink} stroke={white} strokeWidth="2" />
          <path d="m25 30 10 10m-6-14 6 6m-1-11 3 3" stroke={white} strokeWidth="3" />
          {[50, 42, 34].map(y => <g key={y} transform={`translate(62 ${y})`} stroke={light} strokeWidth="1.2">
            <path d="M-16 0v7a16 5.5 0 0 0 32 0V0Z" fill={face} />
            <path d="M-10 6v4m5-3v4" stroke={white} />
            <ellipse rx="16" ry="5.5" fill={light} stroke={white} />
          </g>)}
        </>;
      case "plan":
        return <>
          <path d="M19 42h13V32h15V21h13" fill="none" stroke={white} strokeWidth="2.5" strokeDasharray="3 5" />
          <path d="M56 43V5" stroke={white} strokeWidth="3.5" />
          <path d="M57 8c10-9 16 6 26 0l-5 9 5 8c-10 6-17-8-26 0Z" fill={face} stroke={light} strokeWidth="1.4" />
          {cube(24, 40)}{cube(44, 48)}{cube(64, 38)}
        </>;
      case "calculator":
        return <g transform="translate(22 6) skewY(10)">
          <rect x="6" y="-4" width="45" height="53" rx="5" fill={shade} stroke={light} />
          <rect width="45" height="53" rx="5" fill={face} stroke={white} strokeWidth="1.4" />
          <rect x="5" y="5" width="35" height="12" rx="2" fill={ink} />
          <path d="M23 11h3m6 0h3" stroke={light} strokeWidth="3" />
          {[21, 31, 41].map(y => <path key={y} d={`M6 ${y}h7v6H6Zm13 0h7v6h-7Z`} fill={white} />)}
          <rect x="32" y="21" width="8" height="6" rx="1" fill={ink} />
          <rect x="32" y="31" width="8" height="16" rx="1" fill={ink} />
        </g>;
      default:
        return <g transform="translate(24 6) skewY(10)">
          <path d="M6 0 12-4h25L49 8v38l-6 5Z" fill={shade} stroke={light} />
          <path d="M0 0h31l12 12v39H0Z" fill={face} stroke={white} strokeWidth="1.5" />
          <path d="M30 0v13h13" fill={white} />
          {id === "workload" ? <>
            <rect x="9" y="-4" width="17" height="9" rx="3" fill={ink} stroke={white} strokeWidth="1.5" />
            {[17, 29, 41].map((y, i) => <g key={y}>
              <path d={`M7 ${y}h28`} stroke={white} strokeWidth="2.5" />
              <circle cx={[15, 28, 20][i]} cy={y} r="4" fill={ink} stroke={white} strokeWidth="1.5" />
            </g>)}
          </> : id === "estimate" ? <>
            <path d="M8 10h13M8 17h7" stroke={white} strokeWidth="3" />
            <path d="M8 42v-9h6v9Zm10 0V27h6v15Zm10 0V19h6v23Z" fill={white} />
          </> : <>
            <path d="M8 11h13M8 20h22M8 29h9M8 38h6" stroke={white} strokeWidth="3" />
            <circle cx="39" cy="39" r="16" fill={ink} stroke={light} strokeWidth="2.5" />
            <path d="m31 39 6 6 10-12" stroke={light} strokeWidth="4" fill="none" />
          </>}
        </g>;
    }
  }

  return <svg viewBox="0 0 96 84" width={96} height={84} aria-hidden="true" focusable="false"
    fill="none" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id={`${uid}-face`} x2=".46" y2=".95">
        <stop stopColor={light} /><stop offset="1" stopColor={shade} />
      </linearGradient>
      <linearGradient id={`${uid}-base`} x2=".6" y2=".9">
        <stop stopColor={light} stopOpacity=".65" /><stop offset="1" stopColor={ink} />
      </linearGradient>
    </defs>
    <path d="M5 55v7l43 19 43-19v-7" stroke={light} strokeOpacity=".55" fill="#071529" />
    <path d="m5 59 43 19 43-19" stroke={light} strokeWidth="2" />
    <path d="M5 54v3l43 19 43-19v-3Z" fill={shade} />
    <path d="m5 54 43-19 43 19-43 19Z" fill={ink} stroke={light} strokeWidth="1.6" />
    <path d="m10 54 38-16 38 16-38 16Z" fill={base} />
    <path d="m18 56 3 1.4M75 57.4l3-1.4" stroke={white} strokeWidth="1.8" />
    {illustration()}
  </svg>;
}
