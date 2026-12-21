"use client";

import { useEffect, useState } from "react";
import { previousFormats, useDisplayFormat, useFormatProfile } from "@/lib/display-client";
import { dateFormats, defaultDisplay, isDisplayPatch, numberFormats, parseDisplay, precisions, type DisplayPreferences } from "@/lib/display-format";
import { CURRENCIES, type CurrencyCode } from "@/lib/pricing/types";
import styles from "./format-settings.module.css";

const commonZones = [
  "UTC", "America/St_Johns", "America/Halifax", "America/Toronto", "America/Winnipeg",
  "America/Edmonton", "America/Vancouver", "America/New_York", "America/Chicago",
  "America/Denver", "America/Los_Angeles", "Europe/London", "Europe/Paris",
  "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney",
];

export function FormatSettings({ username }: { username?: string }) {
  const profile = useFormatProfile();
  const { settings, money, date, time, timeZone, deviceZone } = useDisplayFormat();
  const [zones, setZones] = useState<string[]>([]);
  const [previous, setPrevious] = useState<DisplayPreferences | null>(null);
  useEffect(() => {
    setZones(Intl.supportedValuesOf?.("timeZone") ?? []);
    const raw = previousFormats();
    try {
      if (raw && isDisplayPatch(JSON.parse(raw))) setPrevious(parseDisplay(raw));
    } catch { /* Ignore corrupted browser settings. */ }
  }, []);

  if (!profile || profile.status === "loading" || !username) return <p role="status">Loading your formats…</p>;
  if (profile.status === "signedOut" || (profile.username && profile.username !== username)) {
    return <p className="warn" role="alert">Your account changed. <a href="/settings#formats" onClick={() => window.location.reload()}>Reload settings</a> before editing.</p>;
  }
  if (profile.status === "loadError") return (
    <p role="alert">Unable to load your profile formats. <button className="btn quiet" onClick={profile.reload}>Try again</button></p>
  );

  const { update, status } = profile;
  const saving = status === "saving";
  const selectedZone = settings.timeZone === "auto" ? deviceZone : settings.timeZone;
  const allZones = Array.from(new Set([...commonZones, deviceZone, selectedZone, ...zones]));
  const example = "2026-12-20T19:05:00Z";
  return (
    <section className={`card ${styles.panel}`}>
      <header className="card-header">
        <h2>Currency, date and time</h2>
        <p className="muted">Changes save automatically to your profile and apply on every device where you sign in. Your working currency sets the starting point for new estimates. Saved amounts, imported workbooks and customer agreements keep their original currencies.</p>
      </header>
      {previous && !profile.hasPreferences && (
        <div className={styles.import}>
          <p>This browser has older settings. If they’re yours, copy them to your profile before making changes.</p>
          <button className="btn quiet" type="button" disabled={saving}
            onClick={() => update({ ...previous, timeZone: previous.timeZone === "auto" ? deviceZone : previous.timeZone }, true)}>
            Import browser formats
          </button>
        </div>
      )}
      <div className={`card-body ${styles.layout}`}>
        <div className={styles.fields}>
          <label className={`field ${styles.wide}`}>
            <span className="field-label">Preferred currency</span>
            <select className="text-input" aria-describedby="currency-example" value={settings.currency} onChange={e => update({ currency:e.target.value as CurrencyCode })}>
              {CURRENCIES.map(code => <option key={code} value={code}>{code} · {new Intl.DisplayNames("en", { type:"currency" }).of(code)}</option>)}
            </select>
            <span id="currency-example" className="small muted">For example, choose CAD for new Canadian dollar budgets. Meridian requests Microsoft’s retail prices in the chosen currency. A region or an explicit quote choice can override it.</span>
          </label>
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
            <select aria-label="Time zone" className="text-input" value={settings.timeZone} onChange={(e) => update({ timeZone: e.target.value })}>
              <option value="auto">Follow each device ({deviceZone})</option>
              {allZones.map((zone) => <option key={zone} value={zone}>{zone}</option>)}
            </select>
            <span className="muted">Choose a city for the same local time on every device. “Follow each device” uses its own time zone.</span>
          </label>
        </div>
        <aside className={styles.preview} aria-label="Format preview" aria-live="polite">
          <div className="kicker">Live preview</div>
          <dl>
            <dt>Monthly example in {settings.currency}</dt>
            <dd>{money("5571.12034", settings.currency)}</dd>
            <dt>Sample amount in JPY</dt>
            <dd>{money("12345.6789", "JPY")}</dd>
            <dt>Example upload</dt>
            <dd>{date(example)}<br />{time(example)}</dd>
          </dl>
          <span className="muted">{timeZone}</span>
        </aside>
      </div>
      <footer className={styles.actions}>
        <button type="button" className="btn quiet" onClick={() => update({ ...defaultDisplay, timeZone: deviceZone })}>Reset to defaults</button>
        <span role="status" className={status === "saveError" ? "warn" : "muted"}>
          {saving ? "Saving to your profile…" : status === "saved" ? "Saved to your profile."
            : status === "saveError" ? "Could not save. Last saved formats restored. Please try again." : ""}
        </span>
      </footer>
    </section>
  );
}
