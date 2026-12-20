import { rateLimit, type SessionUser } from "@/lib/auth";
import { recordAudit } from "@/lib/rbac";
import { listAllFeedback, listMyFeedback, submitFeedback, triageFeedback } from "@/lib/feedback";
import { feedbackCsv } from "@/lib/feedback-core";
import { readBody, json } from "@/app/api/_shared/http";
import { organizationRoute } from "@/app/api/_shared/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const dispatch = organizationRoute("feedback", feedbackRoute);
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as DELETE };

async function feedbackRoute(request: Request, user: SessionUser, slug: string) {
  const canManage = user.platformAdmin;
  if (slug === "feedback" && request.method === "GET") return json({ items: await listMyFeedback(user.id), canManage });
  if (slug === "feedback" && request.method === "POST") {
    if (!(await rateLimit(`feedback:${user.id}`, 30, 60 * 60))) return json({ error: "Too much feedback in the last hour. Try again later." }, 429);
    const result = await submitFeedback(user.id, await readBody(request));
    return result.ok ? json({ item: result.item }, 201) : json({ error: result.error }, 400);
  }
  if (!user.platformAdmin) return json({ error: "Feedback is reviewed by the people who run Meridian." }, 403);
  if (slug === "feedback/inbox" && request.method === "GET") return json({ items: await listAllFeedback() });
  if (slug === "feedback/inbox.csv" && request.method === "GET") {
    return new Response(feedbackCsv(await listAllFeedback()), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="meridian-feedback.csv"',
        "cache-control": "no-store",
      },
    });
  }
  const one = slug.match(/^feedback\/(fb_[a-f0-9]{24})$/);
  if (one && request.method === "PATCH") {
    const result = await triageFeedback(one[1], await readBody(request));
    if (result.ok) await recordAudit(user.id, "feedback_triaged", "success", "feedback", one[1]);
    return result.ok ? json({ item: result.item }) : json({ error: result.error }, result.status ?? 400);
  }
  return json({ error: "Not found." }, 404);
}
