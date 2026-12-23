import { useId } from "react";

const palette = {
  site: ["#8fd9ff", "#285aac"], circuit: ["#5cf5e4", "#037b90"],
  gateway: ["#96caff", "#324fc9"], vnet: ["#a59cff", "#5435ac"],
  users: ["#63e8ff", "#09669e"], entra: ["#78cfff", "#275bcb"],
  broker: ["#a4dfff", "#2559bc"], hosts: ["#abafff", "#424bad"],
  files: ["#ffdb84", "#ca6b1c"], client: ["#9ac5ff", "#295bb3"],
  api: ["#6ce9f7", "#087d96"], functions: ["#ffdf84", "#e58e1e"],
  events: ["#d1acff", "#754aca"], cosmos: ["#5df2cf", "#097e84"],
  blob: ["#9ce9ff", "#1274a0"], logs: ["#88baff", "#2158a8"],
  kubernetes: ["#9abfff", "#3554d5"], redis: ["#ffa9a2", "#bb324c"],
  disk: ["#ffe39b", "#b77b21"], sql: ["#7cdfff", "#1760ba"],
  gpu: ["#acffac", "#128363"], private: ["#d5b8ff", "#7542bc"],
  ai: ["#daacff", "#6537c7"], search: ["#94eaff", "#1672ab"],
  vault: ["#ffe98c", "#dd8524"], firewall: ["#ffb89c", "#c43f35"],
  queue: ["#c4b5ff", "#5d50cb"], app: ["#85dfff", "#2265ba"],
  balance: ["#6fffe7", "#0a8797"], pipeline: ["#b0edff", "#216bc1"],
} as const;

export type ServiceKind = keyof typeof palette;

export function ServiceIcon({ kind }: { kind: ServiceKind }) {
  const uid = useId();
  const [light, shade] = palette[kind];
  const face = `url(#${uid}-face)`;
  const white = "#f3fbff", ink = "#092542";
  const cloud = <path d="M25 46a13 13 0 0 1 0-26 19 19 0 0 1 37-3 15 15 0 1 1 6 29Z"
    fill={face} stroke={white} strokeWidth="1.8" />;

  function glyph() {
    switch (kind) {
      case "site":
        return <>
          <path d="M21 49V12L42 3l16 6v40l-21 9Z" fill={shade} stroke={light} />
          <path d="M21 12 42 3l16 6-21 9Z" fill={light} stroke={white} />
          <path d="M37 18 58 9v40l-21 9Z" fill={face} stroke={white} />
          {[24, 33, 42].map(y => <path key={y} d={`M26 ${y - 3}l5 2m12 0 9-4`} strokeWidth="3.5" />)}
          <path d="M49 55V32l15-6 12 5v22l-15 6Z" fill={shade} stroke={light} />
          <path d="M49 32l15-6 12 5-15 6Z" fill={light} />
          <path d="m61 37 15-6v22l-15 6Z" fill={face} />
          <path d="m66 42 5-2m-5 9 5-2" strokeWidth="3" />
        </>;
      case "circuit":
        return <>
          <path d="M25 35V21C25 5 48 5 48 21v10c0 16 23 16 23 0V18" stroke={shade} strokeWidth="9" />
          <path d="M25 35V21C25 5 48 5 48 21v10c0 16 23 16 23 0V18" stroke={light} strokeWidth="4" />
          <path d="M25 33v-9M48 20v5M71 27v-6" strokeWidth="4" />
          {[[25, 40], [71, 12]].map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}>
            <path d="M-14 0v10a14 7 0 0 0 28 0V0" fill={face} stroke={light} />
            <ellipse rx="14" ry="7" fill={ink} /><path d="M-6 0H6M0-3v6" stroke={light} strokeWidth="2.5" />
          </g>)}
        </>;
      case "gateway":
        return <>{cloud}
          <rect x="26" y="24" width="44" height="32" rx="8" fill={ink} stroke={light} />
          <path d="M35 34h24l-5-5m5 5-5 5M61 46H37l5-5m-5 5 5 5" strokeWidth="3.5" />
        </>;
      case "vnet":
        return <>
          <path d="M18 31 48 10l30 21-30 21ZM48 10v42M18 31h60" stroke={light} strokeWidth="2.5" />
          {[[18, 31], [48, 10], [78, 31], [48, 52], [48, 31]].map(([x, y]) =>
            <circle key={x + "-" + y} cx={x} cy={y} r="7.5" fill={face} />)}
        </>;
      case "users":
        return <>
          <path d="M47 46v-6a15 15 0 0 1 30 0v6q-15 7-30 0Z" fill={shade} stroke={light} />
          <circle cx="62" cy="16" r="10" fill={face} />
          <path d="M16 53v-6a20 20 0 0 1 40 0v6q-20 10-40 0Z" fill={face} />
          <circle cx="36" cy="17" r="12" fill={face} />
        </>;
      case "entra":
        return <>
          <path d="M48 3 75 14v12q0 20-27 35Q21 46 21 26V14Z" fill={face} strokeWidth="2" />
          <path d="M48 6v51Q24 44 24 26V16Z" fill={shade} stroke="none" />
          <path d="m36 30 8 8 17-18" strokeWidth="5" />
        </>;
      case "broker":
        return <>{cloud}
          <path d="M48 46v10m-12 1h24" strokeWidth="4" stroke={light} />
          <rect x="26" y="17" width="44" height="30" rx="3" fill={ink} strokeWidth="2.5" />
          <path d="M36 25h24v14H36Z" fill={face} stroke="none" />
          <path d="M48 25v14m-12-7h24" stroke={ink} strokeWidth="2.4" />
        </>;
      case "hosts":
        return <>{[14, 44].map((x, i) => <g key={x} transform={`translate(${x} ${i ? 19 : 10})`}>
          <path d="M0 0 13-6l24 6-13 7Z" fill={light} />
          <path d="M24 7 37 0v35l-13 7Z" fill={face} stroke={light} />
          <path d="M0 0 24 7v35L0 35Z" fill={ink} stroke={light} />
          {[8, 19, 30].map(y => <g key={y}>
            <path d={`M5 ${y}l8 2`} strokeWidth="2.5" /><circle cx="19" cy={y + 3} r="2" stroke="none" fill="#65ffd9" />
          </g>)}
        </g>)}</>;
      case "files":
        return <>
          <path d="M17 49V11l20-5 9 7 28-7v39L17 54Z" fill={shade} stroke={light} />
          <path d="M23 47V21l46-9v34Z" fill={white} />
          <path d="M17 55 26 29l55-10-8 28Z" fill={face} strokeWidth="2" />
          <path d="m35 36 21-4" stroke={ink} strokeWidth="3" />
        </>;
      case "client":
        return <>
          <path d="M25 5 77 15v36L25 40Z" fill={face} strokeWidth="2" />
          <path d="M30 11 72 19v25l-42-8Z" fill={ink} stroke="none" />
          <path d="M25 40 77 51 60 61 8 50Z" fill={face} />
          <path d="m43 19 15 12-8 1-4 7Z" fill={white} />
          <path d="m27 46 30 6" stroke={ink} strokeWidth="3" />
        </>;
      case "api":
        return <>
          <path d="M48 3 76 17v30L48 61 20 47V17Z" fill={face} strokeWidth="2" />
          <path d="m36 24-8 8 8 8m24-16 8 8-8 8m-8-21-8 26" strokeWidth="3.8" />
        </>;
      case "functions":
        return <>
          <path d="m27 21-13 12 13 12m42-24 13 12-13 12" stroke="#96d8ff" strokeWidth="5" />
          <path d="M44 4h22L51 25h15L34 60l9-26H29Z" fill={face} strokeWidth="1.7" />
        </>;
      case "events":
        return <>
          <path d="M15 17h66v29H15Z" fill={shade} stroke={light} />
          {[7, 17, 10, 26, 15, 20, 7].map((h, i) =>
            <path key={i} d={`M${24 + i * 8} ${31 - h}v${h * 2}`} stroke={i % 2 ? light : white} strokeWidth="4" />)}
        </>;
      case "cosmos":
        return <>
          <circle cx="48" cy="32" r="25" fill={face} stroke={light} />
          <path d="M68 17c25-4 17 8-15 21C17 53 1 49 24 33" strokeWidth="3.5" />
          <path d="M20 6v12m-6-6h12m49 34v10m-5-5h10" strokeWidth="2.5" />
        </>;
      case "blob":
        return <>
          <path d="M23 14v34a25 10 0 0 0 50 0V14Z" fill={face} strokeWidth="2" />
          <ellipse cx="48" cy="14" rx="25" ry="10" fill={shade} strokeWidth="2" />
          <path d="M23 25a25 10 0 0 0 50 0M23 37a25 10 0 0 0 50 0" strokeWidth="2" />
        </>;
      case "kubernetes":
        return <>
          <path d="M48 19 24 45H72Z" stroke={light} strokeWidth="4" />
          {[[48, 17], [24, 46], [72, 46]].map(([x, y]) => <g key={x} transform={`translate(${x} ${y})`}>
            <path d="M-14-7 0-14 14-7V7L0 14-14 7Z" fill={shade} />
            <path d="M-14-7 0-14 14-7 0 0Z" fill={light} />
            <path d="M0 0 14-7V7L0 14Z" fill={face} />
          </g>)}
        </>;
      case "redis":
        return <>
          {[45, 30, 15].map(y => <g key={y} transform={`translate(48 ${y})`}>
            <path d="M-31 0V6L0 17 31 6V0Z" fill={shade} stroke={light} />
            <path d="M-31 0 0-11 31 0 0 11Z" fill={face} />
          </g>)}
          <path d="M49 8 36 16H47L44 23 60 13H50L54 8Z" fill={white} stroke="none" />
        </>;
      case "disk":
        return <>
          <path d="M14 38 25 9H71L82 38V53H14Z" fill={face} strokeWidth="2" />
          <path d="M14 38H82V54H14Z" fill={ink} stroke={light} strokeWidth="2" />
          <path d="M32 16H64L68 30H28Z" fill={shade} />
          <path d="M36 23H58M23 46H45" strokeWidth="3" />
          <circle cx="72" cy="46" r="3" fill="#65ffd9" stroke="none" />
        </>;
      case "sql":
        return <>
          <path d="M21 14V48a27 11 0 0 0 54 0V14Z" fill={face} strokeWidth="2" />
          <ellipse cx="48" cy="14" rx="27" ry="10" fill={shade} strokeWidth="2" />
          <path d="M37 31H29V38H37V45H29M59 31V45H67" strokeWidth="3" />
          <rect x="43" y="31" width="10" height="14" rx="4" strokeWidth="3" />
          <path d="M49 41 55 48" strokeWidth="3" />
        </>;
      case "gpu":
        return <>
          {[32, 43, 53, 64].map(x => <path key={x} d={`M${x} 4V12M${x} 51V59M14 ${x - 16}h9m50 0h9`} stroke={light} strokeWidth="4" />)}
          <rect x="21" y="10" width="54" height="43" rx="6" fill={face} strokeWidth="2" />
          <rect x="28" y="16" width="40" height="31" rx="3" fill={ink} stroke={light} />
          {[0, 1, 2, 3, 4, 5].map(i => <rect key={i} x={33 + i % 3 * 11} y={21 + Math.floor(i / 3) * 12}
            width="8" height="9" rx="1" fill={light} stroke="none" />)}
        </>;
      case "private":
        return <>
          <path d="M14 39H82" stroke={light} strokeWidth="4" />
          {[14, 82].map(x => <circle key={x} cx={x} cy="39" r="6" fill={shade} strokeWidth="2" />)}
          <path d="M35 27V18a13 13 0 0 1 26 0V27" strokeWidth="5" />
          <rect x="27" y="24" width="42" height="33" rx="6" fill={face} strokeWidth="2" />
          <circle cx="48" cy="37" r="5" stroke="none" fill={ink} />
          <path d="M48 38V47" stroke={ink} strokeWidth="5" />
        </>;
      case "ai":
        return <>
          <path d="M20 17 48 10 76 32 48 54 20 47 48 10M20 17 48 54M20 17 48 32 20 47M48 32H76"
            stroke={light} strokeWidth="2.5" />
          {[[20, 17], [20, 47], [48, 10], [48, 32], [48, 54], [76, 32]].map(([x, y]) =>
            <circle key={x + "-" + y} cx={x} cy={y} r="7" fill={face} strokeWidth="2" />)}
        </>;
      case "search":
        return <>
          <path d="m55 42 17 15" stroke={light} strokeWidth="10" />
          <path d="m55 42 17 15" stroke={shade} strokeWidth="6" />
          <circle cx="40" cy="26" r="22" fill={face} strokeWidth="2" />
          <circle cx="40" cy="26" r="16" fill={ink} stroke={light} />
          <path d="M31 25q1-8 9-8" strokeWidth="3" />
        </>;
      case "vault":
        return <>
          <path d="M48 32A17 17 0 1 0 36 44L53 61H64V51H72V41H57Z" fill={face} strokeWidth="2" />
          <circle cx="28" cy="22" r="6" fill={ink} />
          <path d="m42 36 16 16" stroke={shade} strokeWidth="3" />
        </>;
      case "firewall":
        return <>
          <rect x="14" y="10" width="62" height="42" rx="3" fill={face} strokeWidth="2" />
          <path d="M14 24H76M14 38H76M34 10V24M55 10V24M24 24V38M45 24V38M34 38V52"
            stroke={ink} strokeWidth="2.5" />
          <path d="M65 21 83 28V37Q83 50 65 61Q47 50 47 37V28Z" fill={ink} strokeWidth="2" />
          <path d="M57 40H73" stroke={light} strokeWidth="5" />
        </>;
      case "queue":
        return <>
          {[0, 1, 2].map(i => <rect key={i} x={34 - i * 10} y={5 + i * 9} width="48" height="34"
            rx="4" fill={i === 2 ? face : shade} stroke={i === 2 ? white : light} strokeWidth="2" />)}
          <path d="m17 27 21 16 21-16M17 54l14-13m28 13L45 41" strokeWidth="2.5" />
        </>;
      case "app":
        return <>
          <rect x="15" y="7" width="66" height="49" rx="5" fill={face} strokeWidth="2" />
          <path d="M16 19H80V51Q80 55 76 55H20Q16 55 16 51Z" fill={ink} stroke={light} />
          {[23, 30, 37].map(x => <circle key={x} cx={x} cy="13" r="2" fill={ink} stroke="none" />)}
          <circle cx="48" cy="37" r="14" fill={face} strokeWidth="2" />
          <ellipse cx="48" cy="37" rx="6" ry="14" strokeWidth="2" />
          <path d="M34 37H62" strokeWidth="2" />
        </>;
      case "balance":
        return <>
          <path d="M48 19V43M20 43V31H76V43" stroke={light} strokeWidth="3.5" />
          <path d="M48 3 64 12 48 21 32 12Z" fill={face} strokeWidth="2" />
          {[20, 48, 76].map(x => <g key={x} transform={`translate(${x} 49)`}>
            <rect x="-10" y="-8" width="20" height="16" rx="3" fill={face} strokeWidth="2" />
            <path d="M-4 0H4" stroke={ink} strokeWidth="3" />
          </g>)}
        </>;
      case "pipeline":
        return <>
          <path d="M12 7H63L45 29V43L30 52V29Z" fill={face} strokeWidth="2" />
          <path d="M20 14H55M27 21H48" stroke={ink} strokeWidth="3" />
          <path d="M54 38H77L69 30M77 38 69 46" strokeWidth="4" />
          <path d="M51 48V56H82V48" stroke={light} strokeWidth="4" />
        </>;
      case "logs":
        return <>
          <rect x="17" y="8" width="62" height="47" rx="6" fill={ink} stroke={light} strokeWidth="2" />
          <path d="M27 45h43M31 37v-7m11 7V18m11 19V25m11 12V15" strokeWidth="4" />
        </>;
    }
  }

  return <svg viewBox="0 0 96 84" width="96" height="84" aria-hidden="true" focusable="false"
    fill="none" stroke={white} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <linearGradient id={uid + "-face"} x2=".55" y2="1">
        <stop stopColor={light} /><stop offset="1" stopColor={shade} />
      </linearGradient>
      <linearGradient id={uid + "-floor"} x2=".4" y2=".9">
        <stop stopColor={light} stopOpacity=".5" /><stop offset="1" stopColor={shade} stopOpacity=".15" />
      </linearGradient>
    </defs>
    <g stroke={light}>
      <path d="M5 54v8l43 19 43-19v-8Z" fill={ink} strokeOpacity=".55" />
      <path d="m5 59 43 19 43-19" strokeWidth="2" />
      <path d="m5 54 43-19 43 19-43 19Z" fill={ink} />
      <path d="m10 54 38-16 38 16-38 16Z" stroke="none" fill={`url(#${uid}-floor)`} />
    </g>
    {glyph()}
  </svg>;
}
