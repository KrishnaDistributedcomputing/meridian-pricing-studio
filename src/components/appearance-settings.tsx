"use client";

import { useEffect, useState } from "react";
import {
  ACCENTS,
  applyAppearance,
  DEFAULT_APPEARANCE,
  DENSITY,
  FONTS,
  readAppearance,
  SIZES,
  type AccentChoice,
  type Appearance,
  type DensityChoice,
  type FontChoice,
  type SizeChoice,
} from "@/lib/appearance";

const FONT_LABELS: { id: FontChoice; label: string }[] = [
  { id: "system", label: "System UI (Bootstrap default)" },
  { id: "segoe", label: "Segoe UI" },
  { id: "inter", label: "Inter" },
  { id: "plex", label: "IBM Plex Sans" },
  { id: "roboto", label: "Roboto" },
  { id: "mono", label: "Monospace" },
];

const SIZE_LABELS: { id: SizeChoice; label: string }[] = [
  { id: "compact", label: "Compact (13px)" },
  { id: "default", label: "Default (14px)" },
  { id: "comfortable", label: "Comfortable (15px)" },
  { id: "large", label: "Large (16px)" },
];

const DENSITY_LABELS: { id: DensityChoice; label: string }[] = [
  { id: "compact", label: "Compact" },
  { id: "default", label: "Default" },
  { id: "comfortable", label: "Comfortable" },
];

export function AppearanceSettings() {
  const [value, setValue] = useState<Appearance>(DEFAULT_APPEARANCE);

  useEffect(() => {
    const stored = readAppearance();
    setValue(stored);
    applyAppearance(stored);
  }, []);

  function update(next: Appearance) {
    setValue(next);
    applyAppearance(next);
  }

  return (
    <section className="card appearance-card">
      <header className="card-header">
        <h2>Appearance and typography</h2>
      </header>
      <div className="card-body stack">
        <p className="muted">These choices stay in this browser and apply as soon as you change them.</p>
        <label className="field">
          <span className="field-label">Font family</span>
          <select className="text-input" value={value.font} onChange={(event) => update({ ...value, font: event.target.value as FontChoice })}>
            {FONT_LABELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Base font size</span>
          <select className="text-input" value={value.size} onChange={(event) => update({ ...value, size: event.target.value as SizeChoice })}>
            {SIZE_LABELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">UI density</span>
          <select className="text-input" value={value.density} onChange={(event) => update({ ...value, density: event.target.value as DensityChoice })}>
            {DENSITY_LABELS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Accent palette</span>
          <select className="text-input" value={value.accent} onChange={(event) => update({ ...value, accent: event.target.value as AccentChoice })}>
            <option value="azure">Azure Blue (#0078D4)</option>
            <option value="bootstrap">Bootstrap Primary (#0d6efd)</option>
          </select>
        </label>
        <button className="btn quiet" type="button" onClick={() => update(DEFAULT_APPEARANCE)}>Reset to defaults</button>
        <div className="appearance-preview" style={{ fontFamily: FONTS[value.font] }}>
          <h3>Preview</h3>
          <p>Body text uses {SIZE_LABELS.find((item) => item.id === value.size)?.label} and {FONT_LABELS.find((item) => item.id === value.font)?.label}.</p>
          <div className="btn-row">
            <button className="btn primary" type="button">Primary</button>
            <button className="btn quiet" type="button">Secondary</button>
          </div>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>Size</th><th>Pay as you go</th><th>1-year</th></tr>
              </thead>
              <tbody>
                <tr><td>D4s v5</td><td className="num">$156.22</td><td className="num">$106.32</td></tr>
                <tr><td>D8s v5</td><td className="num">$312.44</td><td className="num">$212.65</td></tr>
              </tbody>
            </table>
          </div>
          <p className="muted">Accent {ACCENTS[value.accent]} · padding {DENSITY[value.density]}</p>
        </div>
      </div>
    </section>
  );
}
