"use client";

import { useEffect, useState } from "react";
import { bundledReference, type ReferenceData } from "./reference-core";

let cached: ReferenceData | null = null;
let pending: Promise<ReferenceData> | null = null;

function fetchReference(): Promise<ReferenceData> {
  pending ??= fetch("/api/reference")
    .then((response) => (response.ok ? (response.json() as Promise<ReferenceData>) : bundledReference()))
    .catch(() => bundledReference())
    .then((data) => {
      cached = data;
      return data;
    });
  return pending;
}

/** Azure reference data from the database; the bundled copy until it arrives. */
export function useReference(): ReferenceData {
  const [data, setData] = useState<ReferenceData>(() => cached ?? bundledReference());
  useEffect(() => {
    let alive = true;
    void fetchReference().then((next) => {
      if (alive) setData(next);
    });
    return () => {
      alive = false;
    };
  }, []);
  return data;
}

/** The latest reference data this page has loaded (bundled until /api/reference answers). Call useReference() in the component so it re-renders when it arrives. */
export function liveReference(): ReferenceData {
  return cached ?? bundledReference();
}
