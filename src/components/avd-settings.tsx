"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { defaults, type Configuration } from "@/lib/avd/model";
import { avdSettingsPrefix, avdSettingsUrl, decodeAvdSettings, encodeAvdSettings } from "@/lib/avd/scenario";
import s from "./avd-costing.module.css";

const draftKey = "meridian.avd.draft.v1";
const defaultHash = encodeAvdSettings(defaults);

export function AvdSettings({ region, config, restore }: {
  region: string;
  config: Configuration;
  restore: (settings: Configuration, recheck: boolean) => void;
}) {
  const hash = encodeAvdSettings(config);
  const [notice, setNotice] = useState<{ text: string; hash: string }>();
  const [warning, setWarning] = useState("");
  const [storageBlocked, setStorageBlocked] = useState(false);
  const initialized = useRef(false);

  const apply = useEffectEvent((settings: Configuration, recheck: boolean) => restore(settings, recheck));

  useEffect(() => {
    function openLink(event?: HashChangeEvent) {
      const url = new URL(window.location.href);
      if (!url.hash.startsWith(avdSettingsPrefix)) return false;
      const shared = decodeAvdSettings(url.hash);
      // Consume the fragment so reloading after edits never reapplies an old link.
      window.history.replaceState(null, "", url.pathname + url.search);
      setNotice(undefined);
      if (!region || !shared) {
        setWarning("This AVD settings link is invalid or incomplete. No settings were applied. Ask for a new link.");
        return true;
      }
      setWarning("");
      setNotice({ text: "Opened shared AVD settings.", hash: url.hash });
      // First load already fetches a card. A same-page link needs a new check.
      apply(shared, !!event);
      return true;
    }
    if (!initialized.current) {
      initialized.current = true;
      if (!openLink() && region) {
        try {
          const draft = sessionStorage.getItem(draftKey);
          if (draft?.startsWith(region + avdSettingsPrefix)) {
            const saved = decodeAvdSettings(draft.slice(region.length));
            if (saved) {
              setNotice({ text: "Restored AVD settings from this tab.", hash: draft.slice(region.length) });
              apply(saved, false);
            } else {
              sessionStorage.removeItem(draftKey);
              setWarning("The saved AVD settings were invalid. The example is shown.");
            }
          }
        } catch { setStorageBlocked(true); }
      }
    }
    window.addEventListener("hashchange", openLink);
    return () => window.removeEventListener("hashchange", openLink);
  }, [region]);

  useEffect(() => {
    // The first render uses the SSR example, before the fragment or draft is read.
    if (!region || config === defaults) return;
    try {
      if (hash === defaultHash) sessionStorage.removeItem(draftKey);
      else sessionStorage.setItem(draftKey, region + hash);
    } catch { setStorageBlocked(true); }
  }, [config, hash, region]);

  return <div className={s.share}>
    <div>
      <strong>Keep or share this estimate</strong>
      <p id="avd-share-help">Anyone with the link can see both pools, schedules, licence prices, setup costs and allowances. Opening it checks Azure rates again, so totals can change.</p>
      <p>{storageBlocked ? "Tab storage is unavailable. Copy a link to keep your settings." : "Changes stay in this tab until you reset the example or close the tab."}</p>
    </div>
    <CopySettings key={region + hash} region={region} hash={hash} />
    {notice?.hash === hash && <p role="status">{notice.text} <a href="#avd-pools">Review host pools</a> or <a href="#avd-budget">view the budget</a>.</p>}
    {warning && <p className={s.caveat} role="alert">{warning} <button type="button" className="btn quiet" onClick={() => setWarning("")}>Dismiss</button></p>}
  </div>;
}

function CopySettings({ region, hash }: { region: string; hash: string }) {
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState("");
  async function copy() {
    const url = avdSettingsUrl(window.location.origin, region, hash);
    if (!url) {
      setMessage("Check the region and cost inputs before sharing.");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setManual("");
      setMessage("Settings link copied.");
    } catch {
      setManual(url);
      setMessage("Clipboard unavailable. Select and copy the link below.");
    }
  }
  return <>
    <button type="button" className="btn quiet" aria-describedby="avd-share-help" disabled={!region} onClick={copy}>Copy settings link</button>
    {message && <p role="status">{message}</p>}
    {manual && <input className="text-input" aria-label="AVD settings link" readOnly value={manual} onFocus={event => event.target.select()} />}
  </>;
}
