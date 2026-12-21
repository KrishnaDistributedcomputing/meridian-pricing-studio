"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { displayAmount, MONTH, type Estimate } from "@/lib/avd/model";
import { useDisplayFormat } from "@/lib/display-client";
import { chargeLabel } from "@/lib/architecture/charge-label";
import { FlowArrow, useFlowMotion } from "./flow-motion";
import s from "./avd-diagram.module.css";

type Pool = Estimate["internal"];
type DiagramProps = { internal: Pool; external: Pool; monthly: number | null; regionName: string };
type Piece = "people" | "broker" | "hosts" | "files";
type Position = [number, number, number];
type Group = "internal" | "external";
function useCount() {
  const { settings } = useDisplayFormat();
  return useMemo(() => new Intl.NumberFormat(settings.locale, { maximumFractionDigits: 2 }).format, [settings.locale]);
}
const tones = { internal: "#54e8eb", external: "#bdadff", service: "#63baff" };
const round = (v: number) => Math.round(v * 100) / 100;

// Orthographic projection. All surfaces, including equipment fronts and the
// control lights on them, are projected from the same 3D coordinates.
function camera(angle: number) {
  const yaw = angle * Math.PI / 180;
  const c = Math.cos(yaw), t = Math.sin(yaw);
  const height = 0.46;
  function project(x: number, y: number, z: number) {
    return [round(c * x - t * y), round((t * x + c * y) * height - z)];
  }
  function plane(side: "front" | "side" | "top", x: number, y: number, z: number) {
    const [u, v] = project(x, y, z);
    const matrix = side === "front" ? [c, t * height, 0, 1] : side === "side" ? [t, -c * height, 0, 1] : [c, t * height, -t, c * height];
    return "matrix(" + [...matrix.map((a) => Math.round(a * 10000) / 10000), u, v].join(" ") + ")";
  }
  function box(center: Position, width: number, depth: number, h: number, paint: [string, string, string], edge = "#cbe6ff50") {
    const [x, y, z] = center;
    const left = x - width / 2, right = x + width / 2, near = y + depth / 2, far = y - depth / 2;
    return <g stroke={edge} strokeWidth=".85" strokeLinejoin="round">
      <rect transform={plane("front", left, near, z + h)} width={width} height={h} fill={paint[0]} />
      <rect transform={plane("side", right, near, z + h)} width={depth} height={h} fill={paint[1]} />
      <rect transform={plane("top", left, far, z + h)} width={width} height={depth} fill={paint[2]} />
    </g>;
  }
  return { project, box, plane };
}

type Lens = ReturnType<typeof camera>;
type Illustration = { camera: Lens; fill: (key: string) => string };

function Platform({ camera: lens, fill }: Illustration) {
  const { box, plane } = lens;
  return <>
    <ellipse cy="21" rx="97" ry="41" fill={fill("halo")} />
    {box([0, 0, -18], 128, 128, 9, ["#0b2645", "#071b38", "#173c60"], "#5083b0")}
    {box([0, 0, -10], 128, 128, 4, ["currentColor", "currentColor", "#143f65"], "currentColor")}
    {box([0, 0, -6], 132, 132, 8, ["#22608c", "#103464", fill("floor")], "currentColor")}
    <g transform={plane("top", 0, 0, 2)}>
      <rect x="-59" y="-59" width="118" height="118" rx="7" stroke="currentColor" fill="none" strokeOpacity=".55" strokeDasharray="26 6 3 6" />
      <circle r="44" stroke="currentColor" strokeOpacity=".3" fill="#031421" fillOpacity=".48" />
      {[-1, 1].flatMap((x) => [-1, 1].map((y) => <circle key={x + ":" + y} r="2.6" cx={x * 52} cy={y * 52} fill="#fff" />))}
    </g>
  </>;
}

function Desktop({ camera: lens, fill, external }: Illustration & { external: boolean }) {
  const { box, plane, project } = lens;
  // A Windows client, keyboard and a user, on separate depth planes.
  const [u, v] = project(-22, 33, 4);
  return <>
    {box([15, -14, 3], 47, 26, 4, ["#5287ba", "#30567e", "#97c4e6"])}
    {box([15, -17, 7], 12, 7, 22, ["#82abc9", "#3579ad", "#c9f5ff"])}
    {box([15, -17, 24], 88, 7, 61, ["#173b5c", "#618db1", "#b8ecff"], "#b8edff")}
    <g transform={plane("front", -25, -13.4, 81)}>
      <rect width="80" height="52" rx="1.5" fill={fill("glass")} />
      <path d="M0 39 Q20 5 49 30 T80 18 V52 H0Z" fill="#69defa" fillOpacity=".4" />
      <path d="M0 47 Q13 50 39 27 T80 25V52H0Z" fill="#2660ba" fillOpacity=".75" />
      <rect x="11" y="8" width="58" height="34" rx="2" fill="#edf8ff" />
      <rect x="11" y="8" width="58" height="7" rx="2" fill="#104684" />
      <circle cx="15" cy="11.5" r="1.2" fill="currentColor" />
      <path d="M17 21h20m-20 6h13m-13 6h16" stroke="#6ea4cd" strokeWidth="2.5" />
      <path d="M44 36v-8m7 8V21m7 15V25" stroke="#377ef7" strokeWidth="4" />
      <path d="M37 49h7m2 0h4m3 0h4" stroke="#fff" strokeWidth="2" />
    </g>
    <g transform={plane("top", -7, 11, 5)}>
      <rect width="54" height="18" rx="3" fill="#467ba1" stroke="#acd6ef" />
      <path d="M4 5h45M4 9h45M4 13h45" stroke="#e1f2ff" strokeWidth="2.5" strokeDasharray="4 1" />
      <rect x="60" y="2" width="9" height="14" rx="4.5" fill="#a4d1ed" />
    </g>
    <g transform={`translate(${u} ${v})`}>
      <ellipse rx="24" ry="9" fill="#011925" opacity=".55" />
      <path d="M-24-9C-24-39-17-48 0-48S24-38 24-9C21 5-21 5-24-9Z" fill={fill("shirt")} stroke="currentColor" strokeWidth=".9" />
      <path d="M-13-44Q0-24 13-44L7-47H-7Z" fill="#e9ffff" />
      <path d="M-9-55v12q10 8 18 0v-12" fill={external ? "#ab634e" : "#e39a73"} />
      <ellipse cx="1" cy="-63" rx="16.5" ry="19" fill={fill("face")} />
      <path d={external ? "M-15-54Q-22-47-18-72C-18-91 11-89 17-76Q18-69 13-63L9-71C6-67-4-64-10-65L-10-55Z" : "M-14-52Q-22-58-16-75C-11-89 2-80 17-84Q24-74 13-69L-5-70Q-5-60-14-52Z"} fill="#142744" stroke="#366087" />
      <path d="M0-61v2m12-4v2" stroke="#173353" strokeWidth="2" strokeLinecap="round" />
      <path d="M5-55q3 2 5-1" stroke="#904e41" strokeWidth="1.2" fill="none" strokeLinecap="round"/>
      <path d="M-14-65q-2-21 13-21t17 14M-13-56q2 9 13 7" stroke="#b5dcff" strokeWidth="2.5" fill="none"/>
      <rect x="-19" y="-69" width="9" height="16" rx="4" fill="#104077" stroke="currentColor"/>
    </g>
  </>;
}

function Control({ camera: lens, fill }: Illustration) {
  const [u, v] = lens.project(45, 32, 45);
  const cloud = "M-44-28A25 25 0 0 1-48-77A34 34 0 0 1 17-88A22 22 0 0 1 46-72A22 22 0 0 1 43-28Z";
  return <>
    <g transform={lens.plane("top", 0, 0, 4)} fill="none">
      <circle r="51" stroke="#69cfff" strokeWidth="2" strokeDasharray="50 12 12 5" />
      <circle r="34" stroke="currentColor" strokeWidth="4" />
    </g>
    <path d="M-45-66v68L0 20 45 2v-68Z" fill={fill("beam")} />
    <path d="M-31-33V-4m15-29v45m16-40v30m16-36v46m13-53v37" stroke="#76eaff" strokeDasharray="10 4 3 5" opacity=".85" />
    <path d={cloud} transform="translate(4 7)" fill="#1f82d2" stroke="#91e9ff" strokeWidth="1.5" />
    <path d={cloud} fill={fill("cloud")} stroke="#e9ffff" strokeWidth="2"/>
    <rect x="-31" y="-86" width="56" height="36" rx="3" fill="#164b92" stroke="#fff" strokeWidth="2.5"/>
    <rect x="-27" y="-82" width="48" height="28" rx="2" fill={fill("glass")} />
    <path d="M-3-49v7m-12 1H9" fill="none" stroke="#0f458a" strokeWidth="5" strokeLinecap="round" />
    <path d="M-12-72h8m2 0h8m-18 9h8m2 0h8" stroke="#ecffff" strokeWidth="7" />
    <g transform={`translate(${u} ${v})`}>
      <path d="M0-27 21-18v16Q20 13 0 25Q-20 15-21-2v-16Z" fill="#086b91" stroke="#96fbfb" strokeWidth="2" />
      <path d="M0-24V21Q17 10 18-3v-13Z" fill="#0eabb9" />
      <path d="m-9-3 6 7L10-10" stroke="white" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </>;
}

function Racks({ camera: lens, fill, running, hosts }: Illustration & { running: number; hosts: number }) {
  const { box, plane } = lens;
  // The ten visible bays show utilisation proportionally as the model grows.
  const lit = hosts ? Math.ceil(10 * running / hosts) : 0;
  return <>
    {[-26, 26].map((x, rack) => <g key={x}>
      {box([x, 0, 3], 46, 69, 90, ["#132d48", fill("steel"), "#89c5ef"], "#9fd5fa")}
      <g transform={plane("top", x - 19, -29, 94)}>
        <rect width="38" height="58" rx="3" fill="#4790c8" />
        <path d="M6 9h26M6 14h26M6 19h26M6 24h26M6 29h26" stroke="#295f93" strokeWidth="2" />
        <rect x="6" y="38" width="26" height="13" rx="2" fill="#d3f3ff" />
        <path d="M10 41v7m4-7v7m6-7v7m8-7v7" stroke="#4d728d" strokeWidth="1.8" />
      </g>
      <g transform={plane("side", x + 23, 34.5, 93)}>
        <path d="M8 5v79M62 5v79" stroke="#bfefff" strokeOpacity=".4" />
        <path d="M15 20h38M15 25h38M15 30h38M15 35h38M15 40h38M15 45h38M15 50h38" stroke="#071e43" strokeOpacity=".67" strokeWidth="2" />
        <path d="M23 65h24m-24 6h24" stroke="currentColor" strokeWidth="3" />
      </g>
      <g transform={plane("front", x - 22, 34.5, 92)}>
        {Array.from({ length: 5 }, (_, i) => <g key={i} transform={`translate(2 ${3 + i * 16.7})`} opacity={rack * 5 + i < lit ? 1 : .32}>
          <rect width="40" height="14" rx="2" fill="#0c2038" stroke="#5785ad" />
          <rect x="4" y="4" width="21" height="6" rx="1" fill="#2e5277" />
          <path d="M6 7h18" stroke="#a1c6e1" strokeWidth="3" strokeDasharray="1 2" />
          <circle cx="33" cy="7" r="2.6" fill={rack * 5 + i < lit ? "#91ffcb" : "#69829a"} />
        </g>)}
      </g>
    </g>)}
  </>;
}

function Profiles({ camera: lens, fill }: Illustration) {
  const [u, v] = lens.project(34, 23, 44);
  return <>
    {[-10, -35, -60].map((y) => <g key={y} transform={`translate(-6 ${y})`}>
      <path d="M-42-23v21a42 17 0 0 0 84 0v-21Z" fill={fill("steel")} stroke="#91cfff" strokeWidth="1.2" />
      <ellipse cy="-23" rx="42" ry="17" fill={fill("floor")} stroke="#a9ddff" strokeWidth="1.5" />
      <ellipse cy="-23" rx="30" ry="11" fill="currentColor" opacity=".6" />
      <path d="M-36-6Q-9 11 31-3" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="-24" cy="-6" r="2" fill="#a2ffec" />
    </g>)}
    <g transform={`translate(${u} ${v})`}>
      <g transform={lens.plane("front", 8, 12, 5)}>
        <path d="M-27-14v-14h22l7 8h26v36h-55Z" fill="#efac34" stroke="#ffe48e"/>
        <path d="M-18-18h40v27h-40Z" fill="#fff8d9" />
        <path d="M-27-10h57l-4 30h-56Z" fill="#ffda76" stroke="#fff4ae" />
        <path d="M-18 0H8m-26 7H0" stroke="#c98123" strokeWidth="3" strokeLinecap="round" />
      </g>
    </g>
  </>;
}

// Stages 1–3 are directory provisioning. Stages 4–5 are access decisions,
// not network hops. An AVD connection never travels through the sync host.
const identitySteps = [
  { key: "ad", name: "On-premises AD DS", short: "Users & groups", hue: "#79e7e2",
    title: "Directory source · Active Directory Domain Services",
    detail: "Scope staff accounts and security groups to the required organizational units. Verify the sign-in domain and match the user principal name or SID across directories. Hybrid hosts need private DNS and a resilient path to domain controllers.",
    test: "Test name resolution and sign-in after losing one domain controller. Keep privileged administration separate from desktop user accounts.",
    reference: "azure/virtual-desktop/authentication" },
  { key: "sync", name: "Entra Connect Sync", short: "Password hash sync", hue: "#58d1fc",
    title: "On-premises AD sync · Microsoft Entra Connect Sync",
    detail: "A dedicated server reads scoped users and groups from AD DS and exports them to Microsoft Entra ID. Password hash synchronization sends a further derived hash over an encrypted connection. The desktop session never passes through this server.",
    test: "Protect the sync server as a privileged asset. Monitor export failures and sync age. Prepare a staging server and rehearse failover with only one active exporter.",
    reference: "entra/identity/hybrid/connect/how-to-connect-password-hash-synchronization" },
  { key: "entra", name: "Microsoft Entra ID", short: "Azure AD · one tenant", hue: "#76c7ff",
    title: "Cloud identity · Microsoft Entra ID (Azure AD)",
    detail: "Internal users sign in with their synchronized identity. Keep external customers in separate groups. For invited users, confirm supported clients, Entra-joined hosts and single sign-on. Commercial licensing alone does not grant desktop access.",
    test: "Verify the expected identity and group membership in Entra. Test external access separately, including profile storage. External identities cannot use Kerberos or NTLM for on-premises resources.",
    reference: "azure/virtual-desktop/authentication" },
  { key: "policy", name: "Conditional Access", short: "MFA & device policy", hue: "#b5acff",
    title: "Sign-in protection · Conditional Access",
    detail: "Require multifactor authentication for Azure Virtual Desktop. For single sign-on, align the Windows Cloud Login policy. Pilot device compliance rules in report-only mode and check how client and external device claims are evaluated before enforcing them.",
    test: "Compare one permitted sign-in and one denied test in Entra sign-in logs. Review the applied policies, authentication method and device state. Protect and monitor emergency access separately.",
    reference: "azure/virtual-desktop/set-up-mfa" },
  { key: "grant", name: "AVD app groups", short: "Least privilege", hue: "#8ce6c2",
    title: "Desktop access · Application group assignment",
    detail: "Assign Desktop Virtualization User to the correct group at the application group scope. Associate the application group with its workspace. Verify host sign-in rights separately and limit each FSLogix share and folder to authorized identities.",
    test: "Confirm the user sees only the assigned desktop or apps. Test removal of access and verify cross-pool profile access is denied. Review changes in Azure Activity Log and sessions in AVD diagnostics.",
    reference: "azure/virtual-desktop/delegated-access-virtual-desktop" },
] as const;
type IdentityPiece = typeof identitySteps[number]["key"];

function IdentityGlyph({ kind, camera: lens, fill }: Illustration & { kind: IdentityPiece }) {
  const { box, plane } = lens;
  if (kind === "ad") return <>
    {[-27, 27].map(x => <g key={x}>
      {box([x, 0, 3], 43, 54, 85, [fill("steel"), "#1a5276", "#78d3f0"], "currentColor")}
      <g transform={plane("front", x - 17, 27.1, 81)}>
        {[0, 18, 36, 54].map(y => <g key={y}><rect y={y} width="34" height="13" rx="2" fill="#091e3e"/>
          <path d={`M5 ${y+6.5}h14`} stroke="#98d2fc" strokeWidth="3"/><circle cx="27" cy={y+6.5} r="2.5" fill="#67ffbf"/></g>)}
      </g>
    </g>)}
  </>;
  return <>
    {box([0,0,3], 66, 36, 10, ["#327caa", "#17487e", "#7cd1ff"])}
    <g transform={plane("front", 0, 6, 59)} strokeLinejoin="round" strokeLinecap="round">
      {kind === "entra" ? <>
        <path d="M0-55 58 16 0 53-58 16Z" fill="#0661c3" stroke="#9dedff" strokeWidth="3"/>
        <path d="M0-55 0 2-58 16Z" fill="#53cfff"/><path d="M0 53 0 2 58 16Z" fill="#084194"/>
        <path d="M0-25 25 8 0 22-25 8Z" fill="#fff"/>
      </> : kind === "policy" ? <>
        <path d="M0-53Q22-37 49-37V-6Q46 32 0 54Q-46 32-49-6V-37Q-22-37 0-53Z" fill="#433ca5" stroke="#d5d3ff" strokeWidth="4"/>
        <path d="M-23 0-5 16 25-16" fill="none" stroke="#fff" strokeWidth="9"/>
      </> : <>
        <rect x="-56" y="-39" width="112" height="81" rx="10" fill="#10436e" stroke="currentColor" strokeWidth="4"/>
        {kind === "sync" ? <path d="M-36-13h72l-16-14m16 40h-72l16 14" fill="none" stroke="#adf7ff" strokeWidth="8"/>
          : [-26, 6].flatMap(x => [-26, 6].map(y => <rect key={x+":"+y} x={x} y={y} width="24" height="24" fill="currentColor" rx="3"/>))}
      </>}
    </g>
  </>;
}

function IdentityPath({ angle, playing }: { angle: number; playing: boolean }) {
  const [step, select] = useState<number | null>(null);
  const current = step !== null ? identitySteps[step] : null;
  const panel = useId();
  return <section className={s.identity} id="avd-identity" aria-label="Hybrid identity and security">
    <div className={s.identityTitle}>
      <strong>Hybrid identity &amp; security</strong>
      <span>1–3 · Provision staff identities</span>
      <span>4–5 · Check access at sign-in</span>
    </div>
    <ol className={s.steps}>
      {identitySteps.map((entry, i) => <li key={entry.key} style={{color:entry.hue}}>
        <button type="button" aria-expanded={step === i} aria-controls={panel} data-identity={entry.key}
          onClick={() => select(step === i ? null : i)}>
          <Artwork kind={entry.key} angle={angle} external={false} />
          <span><b>{i + 1} · {entry.name}</b><small>{entry.short}</small></span>
        </button>
        {i < identitySteps.length-1 &&
          <svg className={s.handoff} viewBox="0 0 56 14" aria-hidden="true"
            data-flow-from={entry.key} data-flow-to={identitySteps[i+1].key}>
            <FlowArrow d="M1 7H54" color="currentColor" index={i} playing={playing} duration={2}
              strokeDasharray={i < 2 ? undefined : "5 3"} strokeWidth={2} arrowSize={9} radius={3}/>
          </svg>}
      </li>)}
    </ol>
    <div id={panel} className={s.identityDetails} hidden={!current} aria-live="polite">
      {current && <>
        <strong>{current.title}</strong>
        <p>{current.detail}</p>
        <p><b>Verify</b> · {current.test}</p>
        <div><a href={"https://learn.microsoft.com/en-us/" + current.reference} target="_blank" rel="noopener noreferrer">Microsoft Learn ↗</a>
          <a href="#avd-audit">Audit queries</a><a href="#avd-allowance-security">Identity &amp; security costs</a></div>
      </>}
    </div>
    <div className={s.identityNote}>Staff sync runs separately from sign-in. External users follow their own access policy. <a href="#avd-allowance-security">Review identity costs</a></div>
  </section>;
}

function Artwork({ kind, angle, external, running = 0, hosts = 0 }: {
  kind: Piece | IdentityPiece; angle: number; external: boolean; running?: number; hosts?: number;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const props = { camera: camera(angle), fill: (part: string) => `url(#${id}-${part})` };
  const gradient = (key: string, colors: string[], vertical = false) =>
    <linearGradient id={id + "-" + key} x2={vertical ? 0 : 1} y2={vertical ? 1 : 0}>
      {colors.map((color, i) => <stop key={i} offset={i / (colors.length - 1)} stopColor={color} stopOpacity={color === "transparent" ? 0 : 1}/>)}
    </linearGradient>;
  return <svg className={s.art} viewBox="-110 -132 220 200" aria-hidden="true">
    <defs>
      <radialGradient id={id + "-halo"}><stop stopColor="currentColor" stopOpacity=".44"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></radialGradient>
      {gradient("floor", ["#103563", "#2b5687", "#12325d"])}
      {gradient("steel", ["#316fac", "#589ad1", "#174982", "#092c55"])}
      {kind === "people" || kind === "broker" ? gradient("glass", ["#135eff", "currentColor"], true) : null}
      {kind === "people" ? gradient("shirt", ["#105e99", "currentColor", "#3678ab"]) : null}
      {kind === "people" ? gradient("face", external ? ["#99553f", "#e49e6b"] : ["#e69b77", "#ffe4b9"]) : null}
      {kind === "broker" ? gradient("beam", ["#81eaff", "transparent"], true) : null}
      {kind === "broker" ? gradient("cloud", ["#ddf8ff", "#81caff", "#4cacf6"], true) : null}
    </defs>
    <Platform {...props} />
    {kind === "people" ? <Desktop {...props} external={external} /> :
      kind === "hosts" ? <Racks {...props} running={running} hosts={hosts} /> :
        kind === "files" ? <Profiles {...props} /> : kind === "broker" ? <Control {...props} /> : <IdentityGlyph kind={kind} {...props} />}
  </svg>;
}

const points: { key: string; group?: Group; kind: Piece; x: number; y: number; phoneX: number; phoneY: number }[] = [
  { key: "internal-users", group: "internal", kind: "people", x: 144, y: 130, phoneX: 147, phoneY: 145 },
  { key: "external-users", group: "external", kind: "people", x: 976, y: 130, phoneX: 453, phoneY: 145 },
  { key: "service", kind: "broker", x: 560, y: 130, phoneX: 300, phoneY: 410 },
  { key: "internal-hosts", group: "internal", kind: "hosts", x: 386, y: 412, phoneX: 147, phoneY: 745 },
  { key: "internal-files", group: "internal", kind: "files", x: 144, y: 412, phoneX: 147, phoneY: 1060 },
  { key: "external-hosts", group: "external", kind: "hosts", x: 734, y: 412, phoneX: 453, phoneY: 745 },
  { key: "external-files", group: "external", kind: "files", x: 976, y: 412, phoneX: 453, phoneY: 1060 },
];
// The client and host initiate separate outbound connections. The host also
// initiates the SMB mount. Terminate on visible ports around each plinth.
const routes = [
  ["internal-users","service","M234 130H460", "M241 145H272Q288 145 288 161V276"],
  ["external-users","service","M886 130H660", "M359 145H328Q312 145 312 161V276"],
  ["internal-hosts","service","M386 302V255Q386 239 402 239H420Q436 239 436 223V173Q436 157 452 157H480", "M147 613V434Q147 410 171 410H194"],
  ["external-hosts","service","M734 302V255Q734 239 718 239H700Q684 239 684 223V173Q684 157 668 157H640", "M453 613V434Q453 410 429 410H406"],
  ["internal-hosts","internal-files","M297 412H244", "M242 745H259Q275 745 275 761V1048Q275 1060 263 1060H251"],
  ["external-hosts","external-files","M823 412H876", "M358 745H341Q325 745 325 761V1048Q325 1060 337 1060H349"],
] as const;

type PoolActivity = { running: boolean; sessions: boolean };
function Connections({ phone, playing, active }: { phone?: boolean; playing: boolean; active: Record<Group, PoolActivity> }) {
  return <svg viewBox={phone ? "0 0 600 1240" : "0 0 1120 558"} className={phone ? s.phone : s.desktop} aria-hidden="true">
    {routes.map(([from,to,wide,narrow], i) => {
      const d = phone ? narrow : wide;
      const external = from.startsWith("external");
      const color = external ? tones.external : tones.internal;
      const pool = active[external ? "external" : "internal"];
      // Idle session hosts maintain the broker connection. User sign-ins and
      // FSLogix mounts require sessions as well as a running host.
      const live = to === "service" && from.endsWith("-hosts") ? pool.running : pool.sessions;
      return <g key={from+to} data-flow-from={from} data-flow-to={to} opacity={live ? 1 : .18}>
        <path d={d} stroke={color} fill="none" strokeWidth="11" opacity=".11" />
        <FlowArrow color={color} d={d} strokeWidth={2.5} arrowSize={phone ? 16 : 18} showDot={live}
          duration={to === "service" ? 2.8 : 1.8} playing={playing} index={i} radius={5} />
      </g>;
    })}
  </svg>;
}

function Boundary({ group, children }: { group: Group; children: ReactNode }) {
  return <div className={`${s.boundary} ${s[group]}`}>
    <span><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="2.7" y="7" width="10.6" height="7.6" rx="1.7"/><path d="M5 7V4.6a3 3 0 0 1 6 0V7m-3 3v2"/>
    </svg>{children}</span>
  </div>;
}

function Scene({ scenario, selected, inspect, angle, afterHours, playing, detailId }: {
  scenario?: DiagramProps; selected?: number; inspect?: (index: number) => void; angle: number;
  afterHours?: boolean; playing: boolean; detailId?: string;
}) {
  const n = useCount();
  const running = (pool: Pool) => afterHours ? (pool.business === MONTH ? 0 : pool.baseline) : (pool.business ? pool.hosts : 0);
  function activity(pool?: Pool): PoolActivity {
    if (!pool) return { running: true, sessions: true };
    const online = running(pool) > 0;
    return { running: online, sessions: online && pool.peak > 0 };
  }
  const active = { internal: activity(scenario?.internal), external: activity(scenario?.external) };
  return <div className={`${s.stage} ${!scenario ? s.teaser : ""}`}>
    <Connections playing={playing} active={active} />
    {scenario ? <Connections playing={playing} active={active} phone /> : null}
    <Boundary group="internal">{scenario ? "Internal subscription" : "Internal"}</Boundary>
    <Boundary group="external">{scenario ? "External subscription" : "External"}</Boundary>
    {points.map(({ key, kind, group, x, y, phoneX, phoneY }, i) => {
      const pool = group ? scenario?.[group] : undefined;
      const label = kind === "people" ? (group === "internal" ? "Internal users" : "External users") :
        kind === "broker" ? (scenario ? "AVD control plane" : "AVD gateway") : kind === "files" ? "FSLogix profiles" : "Session hosts";
      const sub = !scenario ? "" : !pool ? "One Entra tenant" : kind === "people" ? n(pool.users) + " users" :
        kind === "hosts" ? (afterHours ? pool.business === MONTH : pool.business === 0) ? "No scheduled hours" : n(running(pool)) + " of " + n(pool.hosts) + " running" : n(pool.profiles) + " GiB";
      const style = {
        "--x": x / 11.2 + "%", "--y": (y - 132) / 5.58 + "%",
        "--phone-x": phoneX / 6 + "%", "--phone-y": (phoneY - 144) / 12.4 + "%",
        color: tones[group ?? "service"],
      } as CSSProperties;
      const media = <>
        <Artwork kind={kind} angle={angle} external={group === "external"} running={pool ? running(pool) : 10} hosts={pool?.hosts ?? 10} />
        <span className={s.caption}>{label}{sub && <small>{sub}</small>}</span>
      </>;
      if (!scenario) return <span className={s.node} key={key} style={style}>{media}</span>;
      const name = (kind === "hosts" || kind === "files" ? group + " " : "") + label + ", " + sub;
      return <button key={key} type="button" className={s.node} style={style}
        aria-label={name} data-part={key} data-empty={pool?.users === 0} aria-pressed={i === selected}
        aria-controls={detailId} onClick={() => inspect?.(i)}>{media}</button>;
    })}
  </div>;
}

/** A non-interactive illustration, safe to embed in the landing-page link. */
export function AvdPreview() {
  const [playing] = useFlowMotion();
  return <div className={s.preview} aria-hidden="true"><Scene angle={34} playing={playing} /></div>;
}

function insight(model: DiagramProps, selection: number, off: boolean, cad: (value: number) => string, n: (value: number) => string) {
  const { kind, group } = points[selection];
  if (!group) return {
    title: "AVD gateway and broker",
    body: "After Entra sign-in and application group authorization, the broker selects a host. Block public inbound RDP on the hosts. Both clients and session hosts open outbound TLS connections to the AVD gateway. Each host mounts its pool’s FSLogix share. The arrows show who initiates each connection. Session traffic then travels both ways.",
    metric: n(model.internal.users + model.external.users) + " users",
    caption: "One region · " + model.regionName,
  };
  const pool = model[group];
  const scope = group === "internal" ? "Internal" : "External";
  if (!pool.users) return {
    title: scope + " subscription",
    body: "This pool has no users in the current model. Add users to include its access rights, session hosts and storage in the budget.",
    metric: cad(pool.budget), caption: "Monthly pool budget",
  };
  if (kind === "people") return {
    title: scope + " access rights",
    body: group === "internal"
      ? `Of ${n(pool.users)} people doing internal work, ${n(pool.users - pool.newLicences)} already have eligible licences and ${n(pool.newLicences)} need new ones. Include contractors working on the organization’s behalf. Access to the internal host pool stays outside per-user commercial billing.`
      : `Of ${n(pool.users)} registered customers, ${n(pool.active)} connect this month. Count ${n(pool.desktops)} on Desktops + apps and ${n(pool.active - pool.desktops)} on Apps only. Each active customer is billed once in the enrolled subscription.`,
    metric: cad(pool.access), caption: "Monthly user access",
  };
  if (kind === "files") return {
    title: scope + " storage",
    body: `Each host keeps its P10 OS disk. Azure Files holds ${n(pool.profiles)} GiB of FSLogix profiles for all ${n(pool.users)} users, even with ${n(pool.peak)} concurrent sessions at peak. Disks and profiles remain billable while hosts are deallocated. Restrict each share to its pool’s identities.`,
    metric: cad(pool.storage), caption: "OS disks and profiles per month",
  };
  return {
    title: scope + " host pool",
    body: off
      ? `${n(pool.baseline)} of ${n(pool.hosts)} hosts run for ${n(MONTH - pool.business)} off-hours. Deallocate idle VMs to stop PAYG compute charges. ${pool.baseline < 2 ? "There is no spare capacity for a host failure in this period." : "Check spare capacity against expected off-hours demand."} The full month includes ${n(pool.hours)} VM-hours.`
      : `${n(pool.peak)} concurrent sessions at ${n(pool.density)} users per VM need ${n(pool.hosts - pool.spare)} demand hosts plus ${n(pool.spare)} spare. Run ${n(pool.hosts)} D8s v5 hosts for ${n(pool.business)} hours and ${n(pool.baseline)} for the remaining ${n(MONTH - pool.business)}. That totals ${n(pool.hours)} VM-hours.`,
    metric: cad(pool.compute), caption: "Monthly VM compute",
  };
}

export function AvdDiagram(model: DiagramProps) {
  const [playing, toggle] = useFlowMotion();
  const [selected, inspect] = useState(2);
  const [off, setOff] = useState(false);
  const [angle, setAngle] = useState(34);
  const frame = useRef<number | undefined>(undefined);
  const detailId = useId();
  const { money } = useDisplayFormat();
  const cad = (value: number) => model.monthly === null ? "Unpriced" : chargeLabel(displayAmount(value), "CAD", money, "No additional cost");
  const n = useCount();
  const detail = insight(model, selected, off, cad, n);

  useEffect(() => () => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
  }, []);

  function rotate() {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    const next = angle < 24 ? 34 : angle < 54 ? 64 : 14;
    if (!playing) return setAngle(next);
    const start = performance.now();
    const animate = (now: number) => {
      const t = Math.min(1, (now - start) / 420);
      setAngle(angle + (next - angle) * t * t * (3 - 2 * t));
      if (t < 1) frame.current = requestAnimationFrame(animate);
    };
    frame.current = requestAnimationFrame(animate);
  }

  return <figure className={s.wrapper}>
    <figcaption className={s.toolbar}>
      <div><b>{model.monthly === null ? "Budget unavailable" : cad(model.monthly) + " monthly budget"}</b><span>Select a component to see what drives the cost.</span></div>
      <div className={s.controls}>
        <div role="group" aria-label="Host schedule" className={s.schedule}>
          {["Business hours", "Off hours"].map((label, index) => (
            <button key={label} type="button" aria-pressed={off === !!index} onClick={() => {
              setOff(!!index);
              if (points[selected].kind !== "hosts") inspect(points[selected].group === "external" || !model.internal.hosts ? 5 : 3);
            }}>{label}</button>
          ))}
        </div>
        <button type="button" onClick={rotate} aria-label="Rotate 3D models">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinecap="round">
            <path d="M15 6Q22 12 15 15Q10 18 4 15Q-3 11 4 7Q7 5 11 5M8 2l3 3-3 3"/>
          </svg>Rotate
        </button>
        <button type="button" onClick={toggle} aria-label={playing ? "Pause flow" : "Play flow"}>
          <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" fill="currentColor">
            <path d={playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"} />
          </svg>{playing ? "Pause" : "Play"}
        </button>
      </div>
    </figcaption>
    <IdentityPath angle={angle} playing={playing} />
    <div role="group" aria-label="Select an AVD component for details">
      <Scene scenario={model} angle={angle} playing={playing} afterHours={off} selected={selected} inspect={inspect} detailId={detailId} />
    </div>
    <div className={s.insight} id={detailId} aria-live="polite">
      <div><strong>{detail.title}</strong><p>{detail.body}</p></div>
      <div className={s.metric}><strong>{detail.metric}</strong><span>{detail.caption}</span></div>
    </div>
  </figure>;
}
