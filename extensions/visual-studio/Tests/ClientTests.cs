// Compile alongside MeridianClient.cs as a .NET Framework console executable.
// Requests are intercepted in-process unless --live is explicitly selected.
using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Json = System.Collections.Generic.Dictionary<string, object>;

namespace Meridian.VisualStudio.Tests
{
    internal static class ClientTests
    {
        private static readonly CancellationToken None = CancellationToken.None;
        private static readonly JavaScriptSerializer Serializer = new JavaScriptSerializer();

        private static void Check(bool ok, string reason)
        {
            if (!ok) throw new Exception("Contract test failed: " + reason);
        }

        private sealed class Fake : HttpMessageHandler
        {
            public int Count;
            public Func<int, string, Json, HttpResponseMessage> Reply;

            protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
            {
                Count++;
                Check(request.Method == HttpMethod.Post && request.RequestUri.AbsoluteUri == "https://pricing.azuretools.wiki/mcp/public", "public POST only");
                Check(request.Headers.Authorization == null && !request.Headers.Contains("Cookie"), "anonymous requests");
                var rpc = (Json)Serializer.DeserializeObject(await request.Content.ReadAsStringAsync());
                var args = (Json)rpc["params"];
                var meta = (Json)args["_meta"];
                var tool = (string)args["name"];
                Check((string)rpc["jsonrpc"] == "2.0" && (string)rpc["method"] == "tools/call", "method");
                Check(request.Headers.GetValues("MCP-Method").Single() == "tools/call" && request.Headers.GetValues("MCP-Name").Single() == tool, "routing headers");
                Check(request.Headers.GetValues("MCP-Protocol-Version").Single() == "2026-07-28" &&
                    (string)meta["io.modelcontextprotocol/protocolVersion"] == "2026-07-28", "version");
                Check(meta["io.modelcontextprotocol/clientCapabilities"] is Json && meta.Count == 3 && args.Count == 3 && rpc.Count == 4, "bounded metadata");
                Check((string)((Json)meta["io.modelcontextprotocol/clientInfo"])["version"] == "1.1.0", "VSIX version");
                return Reply((int)rpc["id"], tool, (Json)args["arguments"]);
            }
        }

        private static HttpResponseMessage JsonResponse(string content) => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(content, Encoding.UTF8, "application/json")
        };

        private static HttpResponseMessage Result(int id, object structuredContent, bool isError = false)
        {
            var meta = new Json { ["io.modelcontextprotocol/serverInfo"] = new { name = "meridian-public", version = "1" } };
            return JsonResponse(Serializer.Serialize(new
            {
                jsonrpc = "2.0", id, result = new { _meta = meta, resultType = "complete", isError, structuredContent }
            }));
        }

        private static object Line(string label, string monthly) => new
        {
            lineId = label, service = label, sku = "Standard", meter = "Test", quantity = "1", unit = "month",
            region = "eastus", source = new { sourceId = "test-meter", asOf = "2026-07-01T00:00:00Z" },
            status = monthly == null ? "unavailable" : "priced", monthly, upfront = monthly == null ? null : "0"
        };

        private static object Plan(bool incomplete, bool executionEnabled = false, bool falseTotal = false)
        {
            string architectureId = incomplete ? "expressroute" : "avd", coverage = incomplete ? "partial" : "complete";
            return new
            {
                architectureId, region = "eastus", currency = "CAD", environment = "production",
                section = "all", executionEnabled, coverage,
                warnings = incomplete ? new[] { "Carrier missing" } : new string[0], exclusions = new[] { "Tax" }, guidance = "Check Azure Pricing Calculator.",
                estimate = new
                {
                    architectureId, region = "eastus", currency = "CAD", coverage,
                    totals = new { monthly = incomplete && !falseTotal ? null : "31.25", annual = incomplete ? null : "375", upfront = incomplete ? null : "0" },
                    pricedSubtotal = "31.25", quantities = new { circuits = 2 }, defaultsUsed = new[] { "storageGB" },
                    lines = incomplete ? new[] { Line("Gateway", "31.25"), Line("Carrier", null) } : new[] { Line("Host", "31.25") }
                },
                readiness = new { status = "blocked" },
                design = new
                {
                    architectureId, narrative = "Review network paths.", components = new[] { new { name = "Gateway" } },
                    flows = Enumerable.Range(1, 5).Select(step => new { step }).ToArray()
                },
                plan = new
                {
                    executionEnabled, blockers = new[] { "Review" },
                    steps = new[] { new { stepId = "s1", phase = "Prepare", ownerRole = "Architect",
                        task = "Test route", acceptance = "Pass", rollback = "Restore routing" } }
                }
            };
        }

        private static async Task Fails(Func<Task> operation, string reason)
        {
            try { await operation(); }
            catch (InvalidOperationException) { return; }
            throw new Exception("Expected rejection: " + reason);
        }

        private static async Task CheckExamples()
        {
            var fake = new Fake();
            using (var client = new MeridianClient(fake))
            {
                var expected = new object[]
                {
                    new { circuits=2 }, new { sessionHosts=20, profileGB=2000 }, new { callsMillions=5 },
                    new { aksAppNodes=6, egressGB=2000 }, new { orchestrationVMs=3, documentTB=4 },
                    new { standbyServers=2, primaryServers=4, replicationGB=1000 }
                };
                Check(PlanningExample.All.Length == expected.Length, "six native examples");
                for (int i=0; i<expected.Length; i++)
                {
                    var sample=PlanningExample.All[i];
                    var sizes=(Json)Serializer.DeserializeObject(Serializer.Serialize(expected[i]));
                    bool changeSize=false, changeGoal=false;
                    fake.Reply=(id,tool,args)=>
                    {
                        Check(tool=="plan_workload" && (string)args["section"]=="all" &&
                            (string)args["architectureId"]==sample.Id && (string)args["region"]==sample.Region &&
                            (string)args["currency"]==sample.Currency, "example market");
                        Check((int)args["rtoMinutes"]==sample.Rto && (int)args["rpoMinutes"]==sample.Rpo &&
                            (sample.Secondary==null ? !args.ContainsKey("secondaryRegion") : (string)args["secondaryRegion"]==sample.Secondary),
                            "example recovery targets");
                        var sent=(Json)args["quantities"];
                        Check(sizes.Count==sent.Count && sizes.All(k=>Equals(sent[k.Key],k.Value)), "only example fields sent");
                        var data=(Json)Serializer.DeserializeObject(Serializer.Serialize(Plan(sample.Id=="expressroute")));
                        var estimate=(Json)data["estimate"];
                        var design=(Json)data["design"];
                        data["architectureId"]=estimate["architectureId"]=design["architectureId"]=sample.Id;
                        data["region"]=estimate["region"]=sample.Region;
                        data["currency"]=estimate["currency"]=sample.Currency;
                        if(changeSize) sent[PlannerSizing.For(sample.Id).Key]=999;
                        estimate["quantities"]=sent;
                        design["targets"]=new { rtoMinutes=sample.Rto, rpoMinutes=changeGoal?999:sample.Rpo, secondaryRegion=sample.Secondary };
                        return Result(id,data);
                    };
                    Func<Task<PlanSummary>> plan=()=>client.PlanSizedAsync(sample.Id, sample.Region, sample.Currency, sample.Size, None, sample);
                    await plan();
                    changeSize=true;
                    await Fails(()=>plan(),"mismatched example quantity");
                    changeSize=false; changeGoal=true;
                    await Fails(()=>plan(),"mismatched recovery goal");
                }
                await Fails(()=>client.PlanSizedAsync("avd","eastus","USD",0,None),"invalid preset size");
                await Fails(()=>client.PlanSizedAsync("three-tier","eastus","USD",5,None),"unrecognized preset field");
                await Fails(()=>client.PlanSizedAsync("avd","eastus","USD",20,None,PlanningExample.All[0]),"wrong example");
                Check(fake.Count==expected.Length*3, "invalid selections stay local");
            }
        }

        private static async Task Run()
        {
            await CheckExamples();
            var fake = new Fake();
            using (var client = new MeridianClient(fake))
            {
                fake.Reply = (id, tool, args) =>
                {
                    int offset = (fake.Count - 1) * 20;
                    Check(tool == "architecture_search" && (int)args["limit"] == 20, "paged catalog");
                    Check(offset == 0 ? args.Count == 1 : args.Count == 2 && (string)args["cursor"] == offset.ToString(), "only cursor and limit");
                    var rows = Enumerable.Range(offset, Math.Min(20, 55 - offset))
                        .Select(i => new { architectureId = "a" + i, title = "Title " + i, purpose = "Workload" }).ToArray();
                    return Result(id, new { architectures = rows, nextCursor = offset < 40 ? (offset + 20).ToString() : null });
                };
                var catalog = await client.SearchAsync(None);
                Check(fake.Count == 3 && catalog.Length == 55 && catalog[54].Id == "a54" && catalog[0].ToString() == "Title 0", "all 55 designs");

                fake.Reply = (id, tool, args) =>
                {
                    bool er = (string)args["architectureId"] == "expressroute";
                    Check(tool == "plan_workload" && (string)args["section"] == "all", "full planning request");
                    Check((string)args["region"] == "eastus" && (string)args["currency"] == "CAD", "market");
                    Check(er ? args.Count == 5 && ((Json)args["quantities"]).Count == 1 && (int)((Json)args["quantities"])["circuits"] == 2
                        : args.Count == 4 && (string)args["architectureId"] == "avd", "restricted planning inputs");
                    return Result(id, Plan(er));
                };
                Func<Task<PlanSummary>> plan = () => client.PlanAsync("expressroute", "eastus", "CAD", 2, None);
                var partial = await plan();
                Check(partial.Monthly == null && partial.PricedSubtotal == "31.25" && partial.Lines[1].Monthly == null, "no incomplete total");
                Check(partial.Narrative == "Review network paths." && partial.Steps[0].Task == "Test route" &&
                    partial.Steps[0].Acceptance == "Pass" && partial.Steps[0].Rollback == "Restore routing", "design and runbook");
                Check(partial.Readiness == "blocked" && partial.Steps[0].OwnerRole == "Architect" && partial.Warnings[0] == "Carrier missing" &&
                    partial.Lines[0].SourceId == "test-meter" && partial.Blockers.Length == 1 && partial.FlowCount == 5, "evidence and steps");
                var complete = await client.PlanAsync("avd", "eastus", "CAD", null, None);
                Check(complete.Coverage == "complete" && complete.Annual == "375" && complete.Monthly == "31.25", "complete pricing");

                await Fails(() => client.PlanAsync("avd", "eastus", "CAD", 2, None), "wrong design for circuits");
                await Fails(() => client.PlanAsync("expressroute", "eastus", "CAD", 3, None), "unsupported quantity");
                await Fails(() => client.PlanAsync("avd", "a/file", "CAD", null, None), "invalid region");
                try { await client.SearchAsync(new CancellationToken(true)); throw new Exception("Expected cancellation"); }
                catch (OperationCanceledException) { }
                Check(fake.Count == 5, "invalid or cancelled inputs stay local");

                fake.Reply = (id, tool, args) => Result(id, new { architectures = new object[0], nextCursor = "20" });
                await Fails(() => client.SearchAsync(None), "repeated cursor");
                fake.Reply = (id, tool, args) => Result(id, Plan(true, false, true));
                await Fails(() => plan(), "partial total supplied");
                fake.Reply = (id, tool, args) => Result(id, Plan(true, true));
                await Fails(() => plan(), "execution enabled");
                fake.Reply = (id, tool, args) => Result(id, Plan(false));
                await Fails(() => plan(), "different workload");
                fake.Reply = (id, tool, args) => Result(id + 1, Plan(true));
                await Fails(() => plan(), "wrong response ID");
                fake.Reply = (id, tool, args) => Result(id, null, true);
                await Fails(() => plan(), "MCP tool failure");
                fake.Reply = (id, tool, args) => JsonResponse(Serializer.Serialize(new { id, jsonrpc = "2.0", error = new { code = -32602 } }));
                await Fails(() => plan(), "RPC error");
                fake.Reply = (id, tool, args) => JsonResponse("{");
                await Fails(() => plan(), "invalid JSON");
                fake.Reply = (id, tool, args) => new HttpResponseMessage((HttpStatusCode)429);
                await Fails(() => plan(), "rate limit");
                fake.Reply = (id, tool, args) => throw new HttpRequestException();
                await Fails(() => plan(), "network failure");
            }
        }

        private static async Task Live()
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            using (var client = new MeridianClient())
            {
                var catalog = await client.SearchAsync(None);
                Check(catalog.Length >= 55 && catalog.Any(a => a.Id == "expressroute"), "live catalog");
                var plan = await client.PlanAsync("expressroute", "eastus", "USD", 1, None);
                Check(plan.Coverage == "partial" && plan.PricedSubtotal != null && plan.Monthly == null && plan.Warnings.Length > 0, "partial carrier pricing");
                Check(plan.Lines.Count(line => line.LineId.StartsWith("carrier-", StringComparison.Ordinal) && line.Monthly == null) == 1,
                    "one unpriced ExpressRoute provider");
                Check(plan.Readiness == "blocked" && plan.FlowCount > 0 && plan.Narrative.Length > 0 &&
                    plan.Steps.Length > 0 && plan.Steps.All(s => s.Acceptance.Length > 0 && s.Rollback.Length > 0), "live design and deployment plan");
                Console.WriteLine("Production check passed. {0} designs, {1} price lines, {2} steps.", catalog.Length, plan.Lines.Length, plan.Steps.Length);
            }
        }

        public static void Main(string[] args)
        {
            if (args.Length == 1 && args[0] == "--live") { Live().GetAwaiter().GetResult(); return; }
            Run().GetAwaiter().GetResult();
            Console.WriteLine("Meridian public MCP client contract tests passed.");
        }
    }
}
