import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/mcp/public/route";
import { rateLimit } from "@/lib/auth";
import { modern } from "./transport";

vi.mock("@/lib/auth", () => ({
  clientKey: () => "192.0.2.3:443",
  rateLimit: vi.fn(async () => true),
}));

const url = "https://pricing.azuretools.wiki/mcp/public";
const send = (body: unknown, headers: Record<string, string> = {}) => POST(new Request(url, {
  method: "POST", headers: { "Content-Type": "application/json", ...headers },
  body: typeof body === "string" ? body : JSON.stringify(body),
}));
const rpc = (method: string, params = {}, id: number | null = 1) => ({
  jsonrpc: "2.0", ...(id !== null && { id }), method, params,
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("Public MCP endpoint", () => {
  it("negotiates stateless HTTP and never attaches session data", async () => {
    const header = { "MCP-Protocol-Version": "2025-11-25", Cookie: "meridian_session=ignored" };
    const hello = await send(rpc("initialize", { protocolVersion: "2025-11-25" }));
    expect((await hello.json()).result).toMatchObject({
      serverInfo: { name: "meridian-public" }, capabilities: { tools: {} }, protocolVersion: "2025-11-25",
    });
    expect(hello.headers.get("cache-control")).toContain("no-store");
    expect((await send(rpc("notifications/initialized", {}, null), header)).status).toBe(202);
    const listed = await send(rpc("tools/list"), header);
    expect((await listed.json()).result.tools).toHaveLength(6);
    const request = rpc("tools/call", { name: "architecture_get", arguments: { architectureId: "expressroute" } });
    const result = (await (await send(request, header)).json()).result;
    expect(result.isError).toBe(false);
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
    expect(result.structuredContent.architectureId).toBe("expressroute");
    const denied = await send(rpc("tools/call", { name: "revision_commit" }), header);
    expect((await denied.json()).error.code).toBe(-32602);
    expect((await send(request, { Authorization: "Bearer rejected" })).status).toBe(400);
  });

  it("supports discovery and checks method and tool metadata", async () => {
    const _meta = {
      "io.modelcontextprotocol/protocolVersion": modern,
      "io.modelcontextprotocol/clientInfo": { name: "meridian-test", version: "1" },
      "io.modelcontextprotocol/clientCapabilities": {},
    };
    const headers = { "MCP-Protocol-Version": modern, "MCP-Method": "server/discover" };
    const discovery = await send(rpc("server/discover", { _meta }), headers);
    expect((await discovery.json()).result.supportedVersions).toContain(modern);
    const minimal = { ..._meta, "io.modelcontextprotocol/clientInfo": undefined };
    const list = await send(rpc("tools/list", { _meta: minimal }), { ...headers, "MCP-Method": "tools/list" });
    expect((await list.json()).result._meta["io.modelcontextprotocol/serverInfo"].name).toBe("meridian-public");
    const read = rpc("tools/call", { _meta, name: "architecture_search", arguments: { query: "ExpressRoute" } });
    expect((await send(read, headers)).status).toBe(400);
    const ok = await send(read, { ...headers, "MCP-Method": "tools/call", "MCP-Name": "architecture_search" });
    expect((await ok.json()).result.structuredContent.architectures[0].architectureId).toBe("expressroute");
  });

  it("bounds input, rejects unknown browser origins and fails closed", async () => {
    expect(GET(new Request(url)).status).toBe(405);
    expect((await send({}, { Origin: "https://bad.invalid" })).status).toBe(403);
    expect((await send({}, { Origin: "null" })).status).toBe(403);
    expect((await send({}, { "Content-Type": "text/plain" })).status).toBe(415);
    expect((await send("x".repeat(32769))).status).toBe(413);
    expect((await send("{")).status).toBe(400);
    vi.stubEnv("MERIDIAN_PUBLIC_MCP_DISABLED", "true");
    expect((await send(rpc("tools/list"))).status).toBe(503);
  });

  it("accepts normalized loopback only on the local listener with a matching host and port", () => {
    const origin="http://127.0.0.1:3021";
    const probe=(target:string,host:string) => GET(new Request(target, {headers:{origin,host}})).status;
    expect(probe("http://localhost:3021/mcp/public","127.0.0.1:3021")).toBe(405);
    expect(probe("http://localhost:3021/mcp/public","127.0.0.1:3022")).toBe(403);
    expect(probe(url,"127.0.0.1:3021")).toBe(403);
  });

  it("limits rate-intensive calls separately, before invoking any engines", async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const reply = await send(rpc("tools/call", { name: "plan_workload" }));
    expect(reply.status).toBe(429);
    expect(reply.headers.get("retry-after")).toBe("60");
    expect(rateLimit).toHaveBeenLastCalledWith(expect.stringMatching(/^public-mcp-rates:[0-9a-f]{32}$/), 12, 60);
    vi.mocked(rateLimit).mockRejectedValueOnce(new Error("internal details"));
    const down = await send(rpc("tools/list"));
    expect(down.status).toBe(503);
    expect(await down.text()).not.toContain("internal details");
  });
});
