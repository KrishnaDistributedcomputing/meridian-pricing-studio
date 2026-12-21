import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { rateLimit } from "./auth";
import { BodyError, readBoundedJson } from "./bounded-body";
import { sql } from "./db";
import { executiveSummary, sendSummary, smtpConfigured } from "./email";
import { publicOrigin } from "./origin";
import { checkPermission } from "./rbac";
import { getSheet, listLinks } from "./sheets";
import { orgId } from "./tenant";

function reply(value: unknown, status = 200) {
  return Response.json(value, {status, headers: {"Cache-Control": "private, no-store"}});
}

function recipients(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 2700 || /[\r\n]/.test(raw)) return null;
  const addresses = [...new Set(raw.trim().split(/[,;\s]+/).filter(Boolean))];
  // A single bare mailbox per entry. Reject the whole list if one address is invalid.
  if (!addresses.length || addresses.length > 10 || !addresses.every(address =>
    address.length <= 254 && /^[\w.+%'-]+@[\w-]+(?:\.[\w-]+)+$/.test(address))) return null;
  return addresses;
}

/** POST /email only previews, including for older clients. Link creation is a separate owner action. */
export async function sheetEmail(request: Request, id: string, userId: string, send: boolean) {
  const sheet = await getSheet(id, userId);
  const scope = {resourceType: "sheet", resourceId: id} as const;
  if (!sheet || sheet.permission === "view" || !(await checkPermission(userId, "sheets:export", scope))) {
    return reply({error: "Edit and export access are required to email this sheet."}, 403);
  }
  let input: Record<string, unknown> | null;
  try { input = await readBoundedJson(request, 16_384) as Record<string, unknown> | null; }
  catch (err) {
    if (err instanceof BodyError) return reply({error:err.message}, err.status);
    throw err;
  }
  const to = recipients(input?.to);
  if (!input || !to) return reply({error: "Enter 1 to 10 valid email addresses."}, 400);
  if (typeof input.note !== "string" || input.note.length > 1000) return reply({error: "Use a note of up to 1,000 characters."}, 400);
  if (send && (input.confirmed !== true || typeof input.review !== "string" || input.review.length !== 36)) {
    return reply({error: "Review the email and confirm the recipients and link choice."}, 400);
  }
  if (!send && !(await rateLimit("email-preview:" + userId, 30, 60))) return reply({error: "Try previewing again in a minute."}, 429);
  const origin = publicOrigin(request);
  const canLink = sheet.permission === "owner" && Boolean(origin);
  let shareUrl = "";
  if (input.link !== undefined && input.link !== "") {
    if (!canLink || typeof input.link !== "string" ||
        !(await listLinks(id, userId)).some(l => l.token === input.link && !l.expired && !l.revoked)) {
      return reply({error: "This link is unavailable. Review the message without a link or create a new one."}, 409);
    }
    shareUrl = origin + "/shared/" + input.link;
  }

  const summary = executiveSummary(sheet.document, shareUrl);
  const subject = summary.subject.replace(/[\r\n]/g, " ").slice(0, 200);
  const text = [input.note.trim(), summary.text].filter(Boolean).join("\n\n");
  if (text.length > 8000) return reply({error: "The summary is too long to send. Shorten the note or line descriptions."}, 400);
  const fingerprint = createHash("sha256").update(JSON.stringify([orgId(), userId, id, sheet.revision, to, subject, text, shareUrl])).digest("hex");
  const ready = smtpConfigured() && Boolean(process.env.SMTP_FROM?.trim() || process.env.SMTP_USER?.trim());
  if (!send) {
    let review = "";
    if (ready) {
      review = randomUUID();
      await sql("delete from sheet_email_reviews where expires_at <= now()");
      await sql("insert into sheet_email_reviews (id, fingerprint) values ($1, $2)", [review, fingerprint]);
    }
    return reply({to, subject, text, shareUrl, canLink, review, smtpConfigured: ready, sent: false});
  }
  if (!ready) return reply({error: "No mailbox is configured. Copy the preview or open your mail app."}, 409);
  const claimed = await sql("delete from sheet_email_reviews where id = $1 and fingerprint = $2 and expires_at > now() returning id", [input.review, fingerprint]);
  if (!claimed.length) return reply({error: "The message changed, expired or was already submitted. Check delivery before preparing another email."}, 409);
  if (!(await rateLimit("email:" + userId, 8, 3600))) return reply({error: "The hourly email limit has been reached."}, 429);
  try {
    const result = await sendSummary({to, subject, text});
    if (result.sent) return reply({sent: true});
  } catch { /* Never expose transport configuration or recipient responses. */ }
  return reply({error: "Delivery to all recipients could not be confirmed. Check with your mail administrator before retrying."}, 502);
}
