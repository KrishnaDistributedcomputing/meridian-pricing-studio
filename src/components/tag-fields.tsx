"use client";

import { useEffect, useId, useState } from "react";
import { TAG_LABEL, type OrgTerms, type TagKey } from "@/lib/org-terms";
import { api } from "./api";
import { Field } from "./ui";

export type TagValues = { customer: string; businessUnit: string; department: string };

export const NO_TAGS: TagValues = { customer: "", businessUnit: "", department: "" };

/**
 * Record (customer, business unit or department) plus the free-text tags below it.
 * The record list comes from the central records; tags suggest values already in use.
 */
export function TagFields({ terms, value, onChange, suggestions }: {
  terms: OrgTerms;
  value: TagValues;
  onChange: (next: TagValues) => void;
  suggestions?: Partial<Record<TagKey, string[]>>;
}) {
  const id = useId();
  const [records, setRecords] = useState<string[]>([]);
  useEffect(() => {
    void api<{ customers: { name: string; status: string }[] }>("/api/customers")
      .then((data) => setRecords(data.customers.filter((item) => item.status === "active").map((item) => item.name)))
      .catch(() => setRecords([]));
  }, []);
  return (
    <div className="tag-fields">
      <Field label={terms.record}>
        <input className="text-input" list={`${id}-record`} maxLength={140} value={value.customer} onChange={(event) => onChange({ ...value, customer: event.target.value })} placeholder={`Pick or type a ${terms.recordLower}`} />
      </Field>
      <datalist id={`${id}-record`}>{records.map((name) => <option key={name} value={name} />)}</datalist>
      {terms.tags.map((key) => (
        <Field key={key} label={TAG_LABEL[key]}>
          <>
            <input className="text-input" list={`${id}-${key}`} maxLength={80} value={value[key]} onChange={(event) => onChange({ ...value, [key]: event.target.value })} placeholder="Optional" />
            <datalist id={`${id}-${key}`}>{(suggestions?.[key] ?? []).map((name) => <option key={name} value={name} />)}</datalist>
          </>
        </Field>
      ))}
    </div>
  );
}
