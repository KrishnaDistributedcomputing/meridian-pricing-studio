import "server-only";

import { randomUUID } from "node:crypto";
import type { SessionUser } from "../auth";
import { sql, withTransaction, type SqlQuery } from "../db";
import { costSheet } from "../pricing/engine";
import { checkPermission } from "../rbac";
import { getSheet, sanitizeDocument } from "../sheets";
import { orgId } from "../tenant";
import {
  ChangeError, MAX_CHANGES, MAX_DEFERRALS, changeSheetId, validateChange,
  type ChangeDecision, type ChangeRegister, type CreateChange, type DecideChange, type ProjectChange,
} from "./changes";

type Actor = Pick<SessionUser, "id" | "orgId" | "username">;
type Access = { canEdit: boolean; canDecide: boolean };

function unavailable() {
  return new ChangeError("That sheet is unavailable.", 404);
}

async function accessFor(user: Actor, sheetId: string): Promise<Access> {
  if (!user.orgId || user.orgId !== orgId()) throw new ChangeError("Choose an organization first.", 403);
  const sheet = await getSheet(sheetId, user.id);
  if (!sheet) throw unavailable();
  const canEdit = sheet.permission !== "view" && await checkPermission(user.id, "sheets:edit", {
    resourceType: "sheet", resourceId: sheetId,
  });
  return { canEdit, canDecide: canEdit && sheet.permission === "owner" };
}

type Row = { name: string; document: string; owner_id: string; updated_at: Date | string };

async function snapshot(query: SqlQuery, user: Actor, sheetId: string, access: Access, lock: boolean): Promise<ChangeRegister> {
  const [row] = await query<Row>(
    `select s.name, s.document, s.owner_id, s.updated_at from sheets s
     join memberships m on m.org_id = s.org_id and m.user_id = $3
     join organizations o on o.id = s.org_id and o.status = 'active'
     where s.id = $1 and s.org_id = $2${lock ? " for update of s" : ""}`,
    [sheetId, orgId(), user.id],
  );
  if (!row || (access.canDecide && row.owner_id !== user.id)) throw unavailable();
  // Same persisted snapshot for both the financial baseline and the private register.
  const raw = JSON.parse(row.document);
  const changes = raw.projectChanges === undefined ? [] : raw.projectChanges;
  if (!Array.isArray(changes)) throw new ChangeError("The saved change register needs review.", 409);
  const doc = sanitizeDocument(raw);
  const { monthly, upfront, unpricedCount } = costSheet(doc);
  if (![monthly, upfront].every(Number.isFinite)) throw new ChangeError("Review the pricing on this sheet.", 409);
  return {
    sheetId, sheetName: row.name, changes, ...access, currency: doc.currency,
    monthly, upfront, unpricedCount, updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function readChanges(user: Actor, id: unknown) {
  const sheetId = changeSheetId(id);
  return snapshot(sql, user, sheetId, await accessFor(user, sheetId), false);
}

function propose(register: ChangeRegister, input: CreateChange, author: string): ProjectChange {
  if (input.currency !== register.currency || input.expectedUpdatedAt !== register.updatedAt) {
    throw new ChangeError("The sheet changed. Reload it and check the baseline before submitting.", 409);
  }
  if (register.changes.length >= MAX_CHANGES) throw new ChangeError("This sheet has reached its limit of 100 changes.", 409);
  const { action, sheetId, expectedUpdatedAt, ...proposal } = input;
  return {
    ...proposal, id: randomUUID(), author, createdAt: new Date().toISOString(), revision: 1, status: "pending",
    baselineMonthly: register.monthly, baselineUpfront: register.upfront, baselineUpdatedAt: register.updatedAt,
    history: [], decision: null,
  };
}

function decide(register: ChangeRegister, input: DecideChange, actor: string) {
  const change = register.changes.find((item) => item.id === input.changeId);
  if (!change) throw new ChangeError("That change request is unavailable.", 404);
  if (change.revision !== input.revision) throw new ChangeError("This request changed. Reload it before deciding.", 409);
  if (change.status !== "pending" && change.status !== "deferred") throw new ChangeError("This request already has a final decision.", 409);
  if (input.action === "defer" && change.history.length >= MAX_DEFERRALS) throw new ChangeError("This request has reached its deferral limit.", 409);
  if (input.action === "approve") {
    if (register.unpricedCount) throw new ChangeError("Resolve unpriced lines before approval.", 409);
    if (change.baselineUpdatedAt !== register.updatedAt || change.currency !== register.currency ||
        change.baselineMonthly !== register.monthly || change.baselineUpfront !== register.upfront) {
      throw new ChangeError("The sheet changed. Submit a new request against its current baseline.", 409);
    }
  }
  const decision: ChangeDecision = {
    status: input.action === "approve" ? "approved" : input.action === "reject" ? "rejected" : "deferred",
    actor, note: input.note, at: new Date().toISOString(),
  };
  change.history.push(decision);
  change.decision = decision;
  change.status = decision.status;
  change.revision++;
}

export async function writeChange(user: Actor, body: unknown) {
  const input = validateChange(body);
  const { sheetId } = input;
  const access = await accessFor(user, sheetId);
  if (!access.canEdit) throw new ChangeError("Only sheet editors can request changes.", 403);
  if (input.action !== "create" && !access.canDecide) throw new ChangeError("Only the sheet owner can decide a change.", 403);

  return withTransaction(async (query) => {
    // Read and validate the request revision under the same row lock used to write it.
    const register = await snapshot(query, user, sheetId, access, true);
    if (input.action === "create") register.changes.unshift(propose(register, input, user.username));
    else decide(register, input, user.username);

    // A decision records a proposal only. Keep the sheet's pricing and baseline timestamp intact.
    await query(
      `update sheets set document = jsonb_set(document::jsonb, '{projectChanges}', $1::jsonb)::text
       where id = $2 and org_id = $3`,
      [JSON.stringify(register.changes), sheetId, orgId()],
    );
    return register;
  });
}
