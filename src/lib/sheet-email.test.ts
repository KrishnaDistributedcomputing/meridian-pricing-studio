import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sheetEmail } from "./sheet-email";
import { blankDocument } from "./pricing/types";
import { describeChange } from "./activity-core";
import { runInOrg } from "./tenant";

const mock = vi.hoisted(() => ({
  send: vi.fn(), links: vi.fn(), create: vi.fn(), sheet: vi.fn(), canExport: vi.fn(),
}));
const db = new PGlite();
vi.mock("./db", () => ({sql: async (text: string, args: unknown[]) => (await db.query(text, args)).rows}));
vi.mock("./auth", () => ({rateLimit: vi.fn(async () => true)}));
vi.mock("./rbac", () => ({checkPermission: mock.canExport}));
vi.mock("./sheets", () => ({getSheet: mock.sheet, listLinks: mock.links, createShareLink: mock.create}));
vi.mock("nodemailer", () => ({createTransport: () => ({sendMail: mock.send})}));

const draft = {to: "first@example.invalid, second@example.invalid", note: "For review"};
const sheet = {permission: "owner", revision: "5", document: blankDocument({name: "March"})};
const post = (body: object, send = false, user = "author") => runInOrg("test", () => sheetEmail(
  new Request("https://example.invalid/api/sheets/a/email" + (send ? "/send" : ""), {
    method:"POST", body:JSON.stringify(body), headers:{"content-type":"application/json"},
  }), "a", user, send,
));

describe("reviewed email delivery", () => {
  beforeAll(async () => {await db.exec(await readFile("db/migrations/023_sheet_email_reviews.sql","utf8"));}, 60000);
  afterAll(async () => {vi.unstubAllEnvs(); await db.close();});
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SMTP_HOST", "fake.invalid");
    vi.stubEnv("SMTP_FROM", "meridian@example.invalid");
    vi.stubEnv("APP_ORIGIN","https://example.invalid");
    mock.send.mockResolvedValue({rejected: []});
    mock.sheet.mockResolvedValue(sheet);
    mock.canExport.mockResolvedValue(true);
    mock.links.mockResolvedValue([{token:"abc",expired:false,revoked:false}]);
  });

  it("previews even a legacy POST without sending, creating a link or recording delivery", async () => {
    const preview = await (await post({...draft, subject:"Legacy"})).json();
    expect(preview).toMatchObject({sent:false,shareUrl:"",smtpConfigured:true});
    expect(preview.text).toContain("March");
    expect(mock.send).not.toHaveBeenCalled();
    expect(mock.create).not.toHaveBeenCalled();
    expect(mock.links).not.toHaveBeenCalled();
    expect(describeChange("app","POST",["sheets","a","email"])).toBeNull();
    expect(describeChange("app","POST",["sheets","a","email","send"])?.action).toBe("emailed sheet");
  });
  it("accepts a confirmed preview only once, including racing submissions", async () => {
    const preview = await (await post({...draft,link:"abc"})).json();
    expect(preview.text).toContain("https://example.invalid/shared/abc");
    expect(mock.create).not.toHaveBeenCalled();
    expect(mock.send).not.toHaveBeenCalled();
    const confirm = {...draft,link:"abc",review:preview.review,confirmed:true};
    const responses = await Promise.all([post(confirm,true),post(confirm,true)]);
    expect(responses.map(r=>r.status).sort()).toEqual([200,409]);
    expect(mock.send).toHaveBeenCalledTimes(1);
    expect(mock.send).toHaveBeenCalledWith(expect.objectContaining({subject:preview.subject,text:preview.text,to:draft.to}));
  });
  it("rejects edits, a different sender, expired reviews and missing confirmation", async () => {
    const {review} = await (await post(draft)).json();
    const confirm = {...draft, review, confirmed:true};
    expect((await post({...confirm,confirmed:false},true)).status).toBe(400);
    expect((await post(confirm,true,"another")).status).toBe(409);
    for (const edit of [{to:"third@example.invalid"},{note:"New"},{link:"abc"}]) {
      expect((await post({...confirm,...edit},true)).status).toBe(409);
    }
    mock.sheet.mockResolvedValueOnce({...sheet,revision:"6"});
    expect((await post(confirm,true)).status).toBe(409);
    await db.query("update sheet_email_reviews set expires_at=now() where id=$1",[review]);
    expect((await post(confirm,true)).status).toBe(409);
    expect(mock.send).not.toHaveBeenCalled();
  });
  it("blocks ineligible users, malformed recipient lists and revoked links", async () => {
    mock.canExport.mockResolvedValueOnce(false);
    expect((await post(draft)).status).toBe(403);
    mock.sheet.mockResolvedValueOnce({...sheet,permission:"view"});
    expect((await post(draft)).status).toBe(403);
    for (const to of ["ok@example.invalid, bad", "bad\nrecipient@example.invalid", Array.from({length:11},(_,n)=>n+"@example.invalid").join(",")]) {
      expect((await post({...draft,to})).status).toBe(400);
    }
    mock.links.mockResolvedValueOnce([{token:"abc",revoked:true}]);
    expect((await post({...draft,link:"abc"})).status).toBe(409);
    expect(mock.send).not.toHaveBeenCalled();
  });
  it("provides a copyable summary without SMTP and never attempts delivery", async () => {
    vi.stubEnv("SMTP_HOST","");
    const preview = await (await post(draft)).json();
    expect(preview).toMatchObject({sent:false,smtpConfigured:false,review:""});
    expect(preview.text).toContain(draft.note);
    expect(mock.send).not.toHaveBeenCalled();
  });
  it("reports partial rejection and transport errors without leaking details", async () => {
    mock.send.mockResolvedValueOnce({rejected:["first@example.invalid"]}).mockRejectedValueOnce(new Error("SMTP internal details"));
    for (let n=0;n<2;n++) {
      const {review} = await (await post(draft)).json();
      const failure = await post({...draft,review,confirmed:true},true);
      expect(failure.status).toBe(502);
      expect(await failure.text()).not.toContain("SMTP internal");
    }
  });
});
