"use client";

import { useEffect, useState } from "react";
import { saveDisplay, useDisplayFormat } from "@/lib/display-client";
import { dateFormats, numberFormats, precisions, type DisplayPreferences } from "@/lib/display-format";
import styles from "./format-settings.module.css";

const commonZones = [
  "UTC", "America/St_Johns", "America/Halifax", "America/Toronto", "America/Winnipeg",
  "America/Edmonton", "America/Vancouver", "America/New_York", "America/Chicago",
  "America/Denver", "America/Los_Angeles", "Europe/London", "Europe/Paris",
  "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney",
];

export function FormatSettings() {
  const { settings, money, date, time, timeZone, deviceZone } = useDisplayFormat();
  const [zones, setZones] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    setZones(Intl.supportedValuesOf?.("timeZone") ?? []);
  }, []);

  function update(change: Partial<DisplayPreferences> | null) {
    const saved = saveDisplay(change && { ...settings, ...change });
    setNotice(saved ? change ? "Saved in this browser." : "Default formats restored."
      : "Browser storage is unavailable. Changes apply to this tab until refresh.");
  }

  const selectedZone = settings.timeZone === "auto" ? deviceZone : settings.timeZone;
  const allZones = Array.from(new Set([...commonZones, deviceZone, selectedZone, ...zones]));
  const example = "2026-12-20T19:05:00Z";
  return (
    <section className={`card ${styles.panel}`}>
      <header className="card-header">
        <h2>Currency, date and time</h2>
        <p className="muted">Changes apply immediately in this browser. Calculations, exports and original currencies stay the same.</p>
      </header>
      <div className={`card-body ${styles.layout}`}>
        <div className={styles.fields}>
          <label className="field">
            <span className="field-label">Currency display</span>
            <select className="text-input" value={settings.notation} onChange={(e) => update({ notation: e.target.value as DisplayPreferences["notation"] })}>
              <option value="code">Code (USD, CAD)</option>
              <option value="symbol">Symbol ($, ¥, €)</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Number separators</span>
            <select className="text-input" value={settings.locale} onChange={(e) => update({ locale: e.target.value as DisplayPreferences["locale"] })}>
              {Object.entries(numberFormats).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className={`field ${styles.wide}`}>
            <span className="field-label">Decimal places</span>
            <select className="text-input" value={settings.precision} onChange={(e) => update({ precision: e.target.value as DisplayPreferences["precision"] })}>
              {precisions.map((id) => <option key={id} value={id}>{id === "auto" ? "Automatic by currency (USD 2, JPY 0)" : id}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Date format</span>
            <select className="text-input" value={settings.dateFormat} onChange={(e) => update({ dateFormat: e.target.value as DisplayPreferences["dateFormat"] })}>
              {Object.entries(dateFormats).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Time format</span>
            <select className="text-input" value={settings.clock} onChange={(e) => update({ clock: e.target.value as DisplayPreferences["clock"] })}>
              <option value="12">12-hour (2:05 PM)</option>
              <option value="24">24-hour (14:05)</option>
            </select>
          </label>
          <label className={`field ${styles.wide}`}>
            <span className="field-label">Time zone</span>
            <select className="text-input" value={settings.timeZone} onChange={(e) => update({ timeZone: e.target.value })}>
              <option value="auto">Device time zone ({deviceZone})</option>
              {allZones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </select>
          </label>
        </div>
        <aside className={styles.preview} aria-label="Format preview" aria-live="polite">
          <div className="kicker">Live preview</div>
          <dl>
            <dt>Monthly cost in USD</dt>
            <dd>{money("5571.12034", "USD")}</dd>
            <dt>Sample amount in JPY</dt>
            <dd>{money("12345.6789", "JPY")}</dd>
            <dt>Example upload</dt>
            <dd>{date(example)}<br />{time(example)}</dd>
          </dl>
          <span className="muted">{timeZone}</span>
        </aside>
      </div>
      <footer className={styles.actions}>
        <button type="button" className="btn quiet" onClick={() => update(null)}>Reset to defaults</button>
        <span role="status" className="muted">{notice}</span>
      </footer>
    </section>
  );
}
