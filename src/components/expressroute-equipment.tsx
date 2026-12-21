import { useId } from "react";

export type EquipmentKind = "wan" | "edge" | "msee" | "gateway" | "app" | "blob" | "dns" | "vault";

type Paint = { lid: string; face: string; metal: string };

function device(kind: EquipmentKind, { lid, face, metal }: Paint) {
  switch (kind) {
    case "wan":
      return <>
        {/* Two office towers on a shared campus. */}
        <path d="M-26-30 -9-37 6-31V10L-10 17-26 10Z" fill={face}/>
        <path d="M-10-23 6-31V10L-10 17Z" fill="#0d2847"/>
        <path d="M-26-30 -9-37 6-31 -10-23Z" fill={lid}/>
        {[-23,-16,-9,-2,5].map(y => <path key={y} transform={`translate(0 ${y})`}
          d="M-22 0l8 3.5M-6 3.5 2 0" stroke="#d5faff" strokeWidth="2.8" strokeDasharray="3 2.5"/>)}
        <path d="M-3-12 13-19 27-13V10L11 18-3 12Z" fill={face}/>
        <path d="M11-6 27-13V10L11 18Z" fill="#153a5a"/>
        <path d="M-3-12 13-19 27-13 11-6Z" fill={lid}/>
        <path d="M1-5 7-2M1 1 7 4M15-1 23-5M15 5 23 1M15 11 23 7" stroke="#d5faff" strokeWidth="2.4"/>
        <path d="M1 13V7l6 2.5V16" fill="#071c34"/>
      </>;
    case "edge":
      return <>
        {/* One customer edge router per private peering. */}
        {[[7,-25],[-6,-6]].map(([x,y]) => <g transform={`translate(${x} ${y})`} key={x}>
          <path d="M-23 0V13a23 9 0 0 0 46 0V0Z" fill={metal}/>
          <ellipse rx="23" ry="9" fill={lid}/>
          <path d="M-14 0H14M-8-3-14 0-8 3M8-3 14 0 8 3M0-6V6" stroke="#092845" strokeWidth="2" fill="none"/>
          <path d="M-18 10q16 8 36 0" stroke="#05223f" strokeWidth="4.5" fill="none"/>
          <path d="M-16 11l6 2m2 .5 3 .3" stroke="white" strokeWidth="2"/>
          <circle cx="14" cy="11.5" r="1.6" fill="currentColor"/>
        </g>)}
      </>;
    case "msee":
      return <>
        {[-23,-3].map(y => <g key={y} transform={`translate(${y === -23 ? 3 : -3} ${y})`}>
          <path d="M-29-2 -3-13 29 0V12L3 23-29 10Z" fill={face}/>
          <path d="M3 11 29 0V12L3 23Z" fill="#113052"/>
          <path d="M-29-2 -3-13 29 0 3 11Z" fill={lid}/>
          <path d="M-25 5 -1 15" stroke="#041d37" strokeWidth="6"/>
          <path d="M-25 5 -1 15" stroke="#d6faff" strokeWidth="3" strokeDasharray="3 2.5"/>
          <path d="M8 15 16 12M21 10 25 8.5" strokeWidth="2.5"/>
        </g>)}
        <path d="M-8-24 0-27 8-24 0-21Z M2-28 10-31 18-28 10-25Z M2-20 10-23 18-20 10-17Z M12-24 20-27 28-24 20-21Z"
          transform="translate(-7 0)" fill="#164f92" stroke="none"/>
      </>;
    case "gateway":
      return <>
        <path d="M-24 11V-17L-3-36 23-26 28-20V9L19 14Z" fill={lid}/>
        <path d="M19-16 28-20V9L19 14Z" fill="#163559"/>
        <path d="M-24 11V-16L-3-32 19-16V14L7 20V-8L-3-16-12-8V17Z" fill={face}/>
        <path d="M-12-8-3-16 7-8 7 17-12 17Z" fill="#051e3e" stroke="none"/>
        <path d="M-24-16 -3-32 19-16M-12 17V-8L-3-16 7-8V19" fill="none" stroke="#ddfaff" strokeWidth="1.6"/>
        <path d="M-18 0H23L17-6M23 0 17 6M13 10H-28L-22 4M-28 10-22 16" stroke="#061b39" strokeWidth="6" fill="none"/>
        <path d="M-18 0H23L17-6M23 0 17 6M13 10H-28L-22 4M-28 10-22 16" stroke="white" strokeWidth="3" fill="none"/>
      </>;
    case "app":
      return <>
        {[-23,1].map(x => <g key={x} transform={`translate(${x} ${x===1?3:0})`}>
          <path d="M0-30 9-36 23-30V5L14 11 0 5Z" fill={face}/>
          <path d="M14-24 23-30V5L14 11Z" fill="#113052"/>
          <path d="M0-30 9-36 23-30 14-24Z" fill={lid}/>
          {[-25,-16,-7].map(y => <g key={y} transform={`translate(0 ${y})`}>
            <path d="M2 0 12 4" stroke="#061b39" strokeWidth="6"/>
            <path d="M3 0 7 1.6M9 2.5l2 .8" strokeWidth="1.8"/>
            <path d="M17 5 20 3M17 8 20 6" strokeWidth="1.5"/>
          </g>)}
        </g>)}
        <circle cy="8" r="13" fill="#0c3656" strokeWidth="1.8"/>
        <path d="M0 15V7M-7 3V7H7V3" stroke="white" strokeWidth="2" fill="none"/>
        <path d="M-10 4 -7-1 -4 4ZM4 4 7-1 10 4ZM-2 13H2V17H-2Z" fill="white" stroke="none"/>
      </>;
    case "blob":
      return <>
        <path d="M-25-26V8a22 9 0 0 0 44 0V-26Z" fill={metal}/>
        <ellipse cx="-3" cy="-26" rx="22" ry="9" fill={lid}/>
        <ellipse cx="-3" cy="-26" rx="16" ry="5.5" fill="#104968" fillOpacity=".55" stroke="#e8fdff"/>
        {[-16,-5,6].map(y => <g key={y} transform={`translate(-3 ${y})`}>
          <path d="M-22 0a22 9 0 0 0 44 0" stroke="#071f3c" strokeWidth="3" fill="none"/>
          <path d="M-22 1.5a22 9 0 0 0 44 0" strokeWidth="1.5" fill="none"/>
          <circle cx="-15" cy="1" r="1.4" fill="#e3ffff"/>
        </g>)}
        <path d="M9 0V-5a7 7 0 0 1 14 0V0" stroke="white" strokeWidth="3.5" fill="none"/>
        <rect x="4" y="-1" width="24" height="19" rx="4" fill={face} stroke="#e0fbff" strokeWidth="1.6"/>
        <path d="M16 8V13" stroke="white" strokeWidth="3.2"/>
        <circle cx="16" cy="6" r="3.1" fill="white" stroke="none"/>
      </>;
    case "dns":
      return <>
        <circle cx="-4" cy="-12" r="23" fill={face} strokeWidth="2"/>
        <ellipse cx="-4" cy="-12" rx="11" ry="23" fill="none" strokeWidth="1.6"/>
        <path d="M-4-35V11M-27-12H19M-24-23Q-4-17 16-23M-24-1Q-4-7 16-1" fill="none" strokeWidth="1.6"/>
        <path d="M19 9 29 19" stroke="#072743" strokeWidth="10" strokeLinecap="round"/>
        <path d="M19 9 29 19" strokeWidth="6" strokeLinecap="round"/>
        <circle cx="11" cy="1" r="12" fill="#0d4263" fillOpacity=".86" stroke="white" strokeWidth="3.5"/>
        <path d="M5 0Q6-5 11-5" strokeWidth="2.6" fill="none" strokeLinecap="round"/>
      </>;
    case "vault":
      return <>
        <path d="M-25-27 -9-36 26-26V8L10 18-25 8Z" fill={lid}/>
        <path d="M10-17 26-26V8L10 18Z" fill="#173f60"/>
        <path d="M-25-27 10-17V18L-25 8Z" fill={face}/>
        <g transform="translate(-7 -5) skewY(16)">
          <rect x="-14" y="-14" width="28" height="28" rx="3" fill="#0b2b4a"/>
          <circle r="8" fill={metal} stroke="#dfffff" strokeWidth="1.6"/>
          <path d="M-6-6 6 6M6-6 -6 6" stroke="white" strokeWidth="2.6"/>
          <circle r="3.2" fill="#071f3c"/>
        </g>
        <path d="M12 1l6 6L30-8" fill="none" stroke="#081c37" strokeWidth="8" strokeLinecap="round"/>
        <path d="M12 1l6 6L30-8" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round"/>
      </>;
  }
}

/** The 82 × 76 footprint leaves the connection points clear on both sides. */
export function Equipment({ kind, color, down = false }: { kind: EquipmentKind; color: string; down?: boolean }) {
  const id = useId();
  const paint = { lid: `url(#${id}-lid)`, face: `url(#${id}-face)`, metal: `url(#${id}-metal)` };
  const dark = down ? "#442437" : "#112f53";
  return <g aria-hidden="true" color={down ? "#c57882" : color} stroke="currentColor" strokeLinejoin="round">
    <defs>
      <linearGradient id={`${id}-lid`} x2="85%" y2="100%">
        <stop stopColor="#f3ffff"/><stop offset=".5" stopColor="currentColor"/><stop offset="1" stopColor={dark}/>
      </linearGradient>
      <linearGradient id={`${id}-face`} x2="65%" y2="100%">
        <stop stopColor="currentColor"/><stop offset=".85" stopColor={dark}/>
      </linearGradient>
      <linearGradient id={`${id}-metal`}>
        <stop stopColor={dark}/><stop offset=".22" stopColor="currentColor"/>
        <stop offset=".76" stopColor={dark}/><stop offset="1" stopColor="#061c38"/>
      </linearGradient>
    </defs>
    <path d="M-40 12 0-5 40 12V20L0 37-40 20Z" fill="#06182e"/>
    <path d="M-40 16 0 33 40 16" strokeWidth="2" fill="none"/>
    <path d="M-40 12 0-5 40 12 0 29Z" fill={dark}/>
    <path d="M-34 12 0-2 34 12 0 26Z" fill="currentColor" fillOpacity=".16" strokeOpacity=".35"/>
    <g opacity={down ? .58 : 1}>{device(kind, paint)}</g>
  </g>;
}
