"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";

type Team = {
  id: string;
  name: string;
  myRole: "owner" | "editor" | "viewer";
  sheets: { id: string; name: string }[];
};

export function SheetTeams({ sheetId, canAttach }: { sheetId: string; canAttach: boolean }) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [pick, setPick] = useState("");
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirm();

  async function reload() {
    const data = await api<{ teams: Team[] }>("/api/teams");
    setTeams(data.teams);
    setPick((current) => current || data.teams.find((team) => !team.sheets.some((sheet) => sheet.id === sheetId) && team.myRole !== "viewer")?.id || "");
  }

  useEffect(() => {
    void reload().catch(() => setTeams([]));
  }, [sheetId]);

  const attached = teams.filter((team) => team.sheets.some((sheet) => sheet.id === sheetId));
  const available = teams.filter((team) => !attached.some((item) => item.id === team.id) && team.myRole !== "viewer");

  async function attach() {
    if (!pick) return;
    setError("");
    try {
      await api(`/api/teams/${encodeURIComponent(pick)}/sheets`, { method: "POST", body: JSON.stringify({ sheetId }) });
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not attach this sheet");
    }
  }

  async function detach(teamId: string) {
    setError("");
    try {
      await api(`/api/teams/${encodeURIComponent(teamId)}/sheets/${encodeURIComponent(sheetId)}`, { method: "DELETE" });
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not detach this sheet");
    }
  }

  if (!teams.length && !canAttach) return null;

  return (
    <div className="sheet-teams">
      {dialog}
      <span className="field-label">Teams</span>
      {attached.length ? (
        <ul className="check-list">
          {attached.map((team) => (
            <li key={team.id}>
              <Link href="/admin?tab=teams">{team.name}</Link>
              {canAttach || team.myRole !== "viewer" ? (
                <button type="button" className="text-btn" onClick={() => confirm({
                  title: "Detach pricing sheet",
                  item: team.name,
                  confirmLabel: "Detach",
                  detail: "The sheet stays with its owner. People on this team no longer see it here.",
                  onConfirm: () => detach(team.id),
                })}>Detach</button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">This sheet is not on a team yet.</p>
      )}
      {canAttach && available.length ? (
        <div className="team-actions">
          <select className="text-input" value={pick} onChange={(event) => setPick(event.target.value)} aria-label="Team">
            {available.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select>
          <button type="button" className="btn quiet" onClick={() => void attach()}>Add to team</button>
        </div>
      ) : null}
      {error ? <p className="warn">{error}</p> : null}
    </div>
  );
}
