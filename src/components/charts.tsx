export function HBars({
  rows,
  format,
  scale = "zero",
}: {
  rows: { label: string; value: number; tone?: "good" | "warn" | "accent" | "mid" }[];
  format: (value: number) => string;
  scale?: "zero" | "spread";
}) {
  const magnitudes = rows.map((row) => Math.abs(row.value));
  const max = Math.max(...magnitudes, 0.0001);
  const min = magnitudes.length ? Math.min(...magnitudes) : 0;
  const span = Math.max(max - min, 0);
  const sorted = [...magnitudes].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0;
  return (
    <div className="bars">
      {rows.map((row) => {
        const magnitude = Math.abs(row.value);
        const width = scale === "spread"
          ? (span <= max * 0.005 ? 100 : 8 + ((magnitude - min) / span) * 92)
          : Math.max(2, (magnitude / max) * 100);
        const tone = row.tone ?? (scale === "spread" ? spreadTone(magnitude, min, median, max, span) : "");
        return (
          <div className="bar-row" key={row.label}>
            <span>{row.label}</span>
            <div className="bar-track" aria-hidden="true">
              <div className={`bar-fill ${tone}`} style={{ width: `${width}%` }} />
            </div>
            <b className="num">{format(row.value)}</b>
          </div>
        );
      })}
    </div>
  );
}

function spreadTone(value: number, min: number, median: number, max: number, span: number): "good" | "warn" | "accent" | "mid" {
  const band = Math.max(span * 0.04, max * 0.002, 0.0000001);
  if (Math.abs(value - min) <= band) return "good";
  if (Math.abs(value - max) <= band) return "warn";
  if (Math.abs(value - median) <= Math.max(span * 0.08, band)) return "accent";
  return "mid";
}

const COLORS = ["#0078D4", "#0c7a52", "#8a5a00", "#5b4b8a", "#0e7490", "#9f1239", "#3f6212"];

export function Donut({ slices }: { slices: { label: string; value: number }[] }) {
  const total = slices.reduce((sum, slice) => sum + Math.max(slice.value, 0), 0);
  let angle = 0;
  const arcs = slices.map((slice, index) => {
    const portion = total === 0 ? 0 : Math.max(slice.value, 0) / total;
    const start = angle;
    angle += portion * Math.PI * 2;
    return { ...slice, start, end: angle, color: COLORS[index % COLORS.length] };
  });
  const r = 42;
  const c = 56;
  function point(theta: number) {
    return [c + r * Math.sin(theta), c - r * Math.cos(theta)];
  }
  return (
    <div className="donut-wrap">
      <svg width="112" height="112" viewBox="0 0 112 112" role="img" aria-label="Cost by category">
        {total === 0 ? <circle cx={c} cy={c} r={r} fill="none" stroke="var(--line)" strokeWidth="14" /> : null}
        {arcs.map((arc) => {
          if (arc.end - arc.start < 0.001) return null;
          const [x1, y1] = point(arc.start);
          const [x2, y2] = point(arc.end - 0.0001);
          const large = arc.end - arc.start > Math.PI ? 1 : 0;
          return <path key={arc.label} d={`M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`} fill="none" stroke={arc.color} strokeWidth="14" />;
        })}
        <circle cx={c} cy={c} r="28" fill="var(--bg-elev)" />
      </svg>
      <div className="legend">
        {arcs.map((arc) => (
          <div key={arc.label}>
            <i className="swatch" style={{ background: arc.color }} />
            {arc.label}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DiffBar({ ratio }: { ratio: number | null }) {
  if (ratio == null) return <span className="muted">—</span>;
  const width = Math.min(100, Math.abs(ratio) * 100);
  const cheaper = ratio < 0;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 120 }}>
      <span className="bar-track" style={{ width: 72 }} aria-hidden="true">
        <span className={`bar-fill ${cheaper ? "good" : "warn"}`} style={{ width: `${Math.max(width, 4)}%` }} />
      </span>
      <b className={`num ${cheaper ? "good" : "warn"}`}>{cheaper ? "−" : "+"}{(Math.abs(ratio) * 100).toFixed(1)}%</b>
    </span>
  );
}
