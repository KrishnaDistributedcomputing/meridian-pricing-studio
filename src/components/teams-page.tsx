"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { api } from "./api";
import { useConfirm } from "./confirm-dialog";
import { Field } from "./ui";

type Role = "owner" | "editor" | "viewer";
type Team = {
  id: string;
  name: string;
  description: string;
  myRole: Role;
  members: { userId: string; username: string; role: Role }[];
  sheets: { id: string; name: string }[];
  estimates: { id: string; name: string }[];
};
type Sheet = { id: string; name: string; permission: string };
type Estimate = { id: string; name: string };

export function TeamsPage({ embedded = false, canCreate = true }: { embedded?: boolean; canCreate?: boolean }) {
  const [teams, setTeams] = useState<Team[]>([]);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function reload() {
    const [teamData, sheetData, estimateData] = await Promise.all([
      api<{ teams: Team[] }>("/api/teams"),
      api<{ sheets: Sheet[] }>("/api/sheets"),
      api<{ estimates: Estimate[] }>("/api/estimates?tab=mine"),
    ]);
    setTeams(teamData.teams);
    setSheets(sheetData.sheets.filter((sheet) => sheet.permission === "owner"));
    setEstimates(estimateData.estimates);
  }

  useEffect(() => {
    void reload().catch((reason: Error) => setError(reason.message));
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    try {
      await api("/api/teams", { method: "POST", body: JSON.stringify({ name, description }) });
      setName("");
      setDescription("");
      setMessage("Team created. You are the owner.");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create that team.");
    }
  }

  return (
    <div className={embedded ? "stack" : "page teams-page"}>
      {embedded ? null : (
        <header className="page-head">
          <div>
            <div className="kicker">Collaboration</div>
            <h1>Teams</h1>
            <p>A team groups collaborators, what-if sheets, and saved estimates.</p>
          </div>
        </header>
      )}
      {error ? <p className="warn">{error}</p> : null}
      {message ? <p className="good">{message}</p> : null}
      {canCreate ? (
      <form className="card pad stack" onSubmit={(event) => void create(event)}>
        <h2>Create team</h2>
        <Field label="Name"><input className="text-input" value={name} onChange={(event) => setName(event.target.value)} /></Field>
        <Field label="Description"><input className="text-input" value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
        <button className="btn primary" type="submit">Create team</button>
      </form>
      ) : null}
      <div className="team-list">
        {teams.length === 0 ? <p className="muted">{canCreate ? "No teams yet." : "You're not on a team yet. An administrator or team owner can add you."}</p> : teams.map((team) => (
          <TeamCard key={team.id} team={team} sheets={sheets} estimates={estimates} onChange={() => void reload().catch((reason: Error) => setError(reason.message))} />
        ))}
      </div>
    </div>
  );
}

function TeamCard({ team, sheets, estimates, onChange }: { team: Team; sheets: Sheet[]; estimates: Estimate[]; onChange: () => void }) {
  const [login, setLogin] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [sheetId, setSheetId] = useState(sheets[0]?.id ?? "");
  const [estimateId, setEstimateId] = useState(estimates[0]?.id ?? "");
  const [error, setError] = useState("");
  const canEdit = team.myRole === "owner" || team.myRole === "editor";
  const { confirm, dialog } = useConfirm();
  const available = sheets.filter((sheet) => !team.sheets.some((item) => item.id === sheet.id));
  const availableEstimates = estimates.filter((estimate) => !team.estimates.some((item) => item.id === estimate.id));

  async function addMember(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api(`/api/teams/${encodeURIComponent(team.id)}/members`, { method: "POST", body: JSON.stringify({ username: login, role }) });
      setLogin("");
      onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add that member.");
    }
  }

  async function removeMember(userId: string) {
    setError("");
    try {
      await api(`/api/teams/${encodeURIComponent(team.id)}/members/${encodeURIComponent(userId)}`, { method: "DELETE" });
      onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove that member.");
    }
  }

  async function attach(event: FormEvent) {
    event.preventDefault();
    if (!sheetId) return;
    setError("");
    try {
      await api(`/api/teams/${encodeURIComponent(team.id)}/sheets`, { method: "POST", body: JSON.stringify({ sheetId }) });
      onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add that what-if sheet.");
    }
  }

  async function attachEstimate(event: FormEvent) {
    event.preventDefault();
    const chosen = estimateId || availableEstimates[0]?.id;
    if (!chosen) return;
    setError("");
    try {
      await api(`/api/teams/${encodeURIComponent(team.id)}/estimates`, { method: "POST", body: JSON.stringify({ estimateId: chosen }) });
      onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add that saved estimate.");
    }
  }

  async function detachEstimate(id: string) {
    setError("");
    try {
      await api(`/api/teams/${encodeURIComponent(team.id)}/estimates/${encodeURIComponent(id)}`, { method: "DELETE" });
      onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not detach that saved estimate.");
    }
  }

  async function detach(id: string) {
    setError("");
    try {
      await api(`/api/teams/${encodeURIComponent(team.id)}/sheets/${encodeURIComponent(id)}`, { method: "DELETE" });
      onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not detach that what-if sheet.");
    }
  }

  return (
    <article className="card pad stack">
      {dialog}
      <div>
        <h2>{team.name}</h2>
        {team.description ? <p className="muted">{team.description}</p> : null}
        <p className="muted">Your role: {team.myRole}</p>
      </div>
      {error ? <p className="warn">{error}</p> : null}
      <div>
        <h3>Members</h3>
        <ul className="check-list">
          {team.members.map((member) => (
            <li key={member.userId}>
              <span>{member.username} · {member.role}</span>
              {team.myRole === "owner" ? <button type="button" className="text-btn" onClick={() => confirm({
                title: "Remove team member",
                item: member.username,
                confirmLabel: "Remove",
                detail: `They lose the access that came from ${team.name}. The team’s what-if sheets stay where they are.`,
                onConfirm: () => removeMember(member.userId),
              })}>Remove</button> : null}
            </li>
          ))}
        </ul>
        {team.myRole === "owner" ? (
          <form className="team-actions" onSubmit={(event) => void addMember(event)}>
            <input className="text-input" placeholder="Username or email" value={login} onChange={(event) => setLogin(event.target.value)} aria-label="Member username or email" />
            <select className="text-input" value={role} onChange={(event) => setRole(event.target.value as Role)} aria-label="Role">
              <option value="owner">Owner</option>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            <button className="btn quiet" type="submit">Add member</button>
          </form>
        ) : null}
      </div>
      <div>
        <h3>What-if sheets</h3>
        {team.sheets.length ? (
          <ul className="check-list">
            {team.sheets.map((sheet) => (
              <li key={sheet.id}>
                <Link href={`/s/${sheet.id}`}>{sheet.name}</Link>
                {canEdit ? <button type="button" className="text-btn" onClick={() => confirm({
                  title: "Detach what-if sheet",
                  item: sheet.name,
                  confirmLabel: "Detach",
                  detail: `It leaves ${team.name}. The sheet stays with its owner.`,
                  onConfirm: () => detach(sheet.id),
                })}>Detach</button> : null}
              </li>
            ))}
          </ul>
        ) : <p className="muted">No what-if sheets on this team yet.</p>}
        {canEdit && available.length ? (
          <form className="team-actions" onSubmit={(event) => void attach(event)}>
            <select className="text-input" value={sheetId} onChange={(event) => setSheetId(event.target.value)} aria-label="What-if sheet">
              {available.map((sheet) => <option key={sheet.id} value={sheet.id}>{sheet.name}</option>)}
            </select>
            <button className="btn quiet" type="submit">Add what-if sheet</button>
          </form>
        ) : null}
      </div>
      <div>
        <h3>Saved estimates</h3>
        {team.estimates.length ? (
          <ul className="check-list">
            {team.estimates.map((estimate) => (
              <li key={estimate.id}>
                <Link href={`/estimates/${estimate.id}`}>{estimate.name}</Link>
                {canEdit ? <button type="button" className="text-btn" onClick={() => confirm({
                  title: "Detach saved estimate",
                  item: estimate.name,
                  confirmLabel: "Detach",
                  detail: `It leaves ${team.name}. The saved estimate stays with its owner.`,
                  onConfirm: () => detachEstimate(estimate.id),
                })}>Detach</button> : null}
              </li>
            ))}
          </ul>
        ) : <p className="muted">No saved estimates on this team yet.</p>}
        {canEdit && availableEstimates.length ? (
          <form className="team-actions" onSubmit={(event) => void attachEstimate(event)}>
            <select className="text-input" value={estimateId || availableEstimates[0]?.id || ""} onChange={(event) => setEstimateId(event.target.value)} aria-label="Saved estimate">
              {availableEstimates.map((estimate) => <option key={estimate.id} value={estimate.id}>{estimate.name}</option>)}
            </select>
            <button className="btn quiet" type="submit">Add saved estimate</button>
          </form>
        ) : null}
      </div>
      {team.myRole === "owner" ? (
        <button
          type="button"
          className="btn quiet"
          onClick={() => confirm({
            title: "Delete team",
            item: team.name,
            detail: "Members lose this team. Attached what-if sheets stay with their owners. Calculator estimates shared with the team are revoked.",
            onConfirm: async () => {
              await api(`/api/teams/${encodeURIComponent(team.id)}`, { method: "DELETE" });
              onChange();
            },
          })}
        >
          Delete team
        </button>
      ) : null}
    </article>
  );
}
