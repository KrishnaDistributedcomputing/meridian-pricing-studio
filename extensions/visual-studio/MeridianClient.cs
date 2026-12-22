using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Json = System.Collections.Generic.Dictionary<string, object>;

namespace Meridian.VisualStudio
{
    public sealed class Architecture
    {
        public string Id { get; internal set; }
        public string Title { get; internal set; }
        public string Purpose { get; internal set; }
        public override string ToString() => Title;
    }

    public sealed class CostLine
    {
        public string LineId { get; internal set; }
        public string Service { get; internal set; }
        public string Sku { get; internal set; }
        public string Meter { get; internal set; }
        public string Quantity { get; internal set; }
        public string Unit { get; internal set; }
        public string Region { get; internal set; }
        public string Monthly { get; internal set; }
        public string Upfront { get; internal set; }
        public string Status { get; internal set; }
        public string SourceId { get; internal set; }
        public string AsOf { get; internal set; }
    }

    public sealed class PlanStep
    {
        public string StepId { get; internal set; }
        public string Phase { get; internal set; }
        public string OwnerRole { get; internal set; }
        public string Task { get; internal set; }
        public string Acceptance { get; internal set; }
        public string Rollback { get; internal set; }
    }

    public sealed class PlanSummary
    {
        public string ArchitectureId { get; internal set; }
        public string Region { get; internal set; }
        public string Currency { get; internal set; }
        public string Environment { get; internal set; }
        public string Coverage { get; internal set; }
        public string Readiness { get; internal set; }
        public string Guidance { get; internal set; }
        public string Narrative { get; internal set; }
        // Preserve the server's exact decimal strings. Incomplete totals are null.
        public string Monthly { get; internal set; }
        public string Annual { get; internal set; }
        public string Upfront { get; internal set; }
        public string PricedSubtotal { get; internal set; }
        public string[] Warnings { get; internal set; }
        public string[] Blockers { get; internal set; }
        public string[] Exclusions { get; internal set; }
        public string[] DefaultsUsed { get; internal set; }
        public int ComponentCount { get; internal set; }
        public int FlowCount { get; internal set; }
        public CostLine[] Lines { get; internal set; }
        public PlanStep[] Steps { get; internal set; }
    }

    // One adjustable field per supported architecture. Unspecified quantities
    // stay on the server's current template defaults.
    internal sealed class PlannerSizing
    {
        internal readonly string Key, Caption, Unit;
        internal readonly int[] Choices;

        private PlannerSizing(string key, string caption, string unit, params int[] choices)
        {
            Key = key; Caption = caption; Unit = unit; Choices = choices;
        }

        private static readonly Dictionary<string, PlannerSizing> Fields = new Dictionary<string, PlannerSizing>
        {
            ["expressroute"] = new PlannerSizing("circuits", "Circuits", "circuits", 1, 2),
            ["serverless-api"] = new PlannerSizing("callsMillions", "Calls (M)", "million API calls", 1, 5, 10, 12, 20, 50, 100),
            ["avd"] = new PlannerSizing("sessionHosts", "Hosts", "session hosts", 5, 10, 12, 20, 40, 80),
            ["aks-prod"] = new PlannerSizing("aksAppNodes", "App nodes", "application nodes", 3, 4, 6, 8, 12, 24),
            ["ai-rag"] = new PlannerSizing("orchestrationVMs", "Orchestrators", "orchestration VMs", 1, 2, 3, 4, 6, 8),
            ["canada-dr"] = new PlannerSizing("standbyServers", "Standbys", "standby servers", 1, 2, 3, 4, 6, 8)
        };

        internal static PlannerSizing For(string id) => Fields.TryGetValue(id ?? "", out var value) ? value : null;
    }

    // Match the public agent examples. Extra quantities and recovery goals
    // are local, fixed values and are only sent for a loaded example.
    internal sealed class PlanningExample
    {
        internal readonly string Title, Id, Region, Currency, Review, Secondary;
        internal readonly int Size, Rto, Rpo;
        private readonly Json extras;
        private readonly string assumptions;

        private PlanningExample(string title, string id, string region, string currency, int size, int rto, int rpo,
            string review, string assumptions = "", Json extras = null, string secondary = null)
        {
            Title=title; Id=id; Region=region; Currency=currency; Size=size; Rto=rto; Rpo=rpo;
            Review=review; this.assumptions=assumptions; this.extras=extras ?? new Json(); Secondary=secondary;
        }
        internal string Scope => assumptions+"RTO "+Rto+" minutes and RPO "+Rpo+" minutes";
        internal Json ExtraQuantities() => new Json(extras);
        public override string ToString() => Title;

        internal static readonly PlanningExample[] All = {
            new PlanningExample("ExpressRoute · 2 circuits · East US · USD", "expressroute", "eastus", "USD", 2, 120, 15,
                "Compare one and two circuits. Check carrier charges, site diversity and the cost of a second regional gateway."),
            new PlanningExample("AVD · 20 hosts · Canada Central · CAD", "avd", "canadacentral", "CAD", 20, 240, 30,
                "Compare 12 and 20 session hosts. Check concurrency, FSLogix storage and licensing.",
                "2000 GB of profile storage. ", new Json { ["profileGB"]=2000 }),
            new PlanningExample("Serverless API · 5M monthly calls · East US · USD", "serverless-api", "eastus", "USD", 5, 60, 15,
                "Compare 5 and 12 million monthly calls. Check event volume, logs and peak throughput separately."),
            new PlanningExample("Production AKS · 6 app nodes · West Europe · EUR", "aks-prod", "westeurope", "EUR", 6, 60, 15,
                "Compare 6 and 8 application nodes. Check system nodes, disks and upgrade capacity.",
                "2000 GB of egress. ", new Json { ["egressGB"]=2000 }),
            new PlanningExample("Enterprise RAG · 3 orchestrators · Canada Central · CAD", "ai-rag", "canadacentral", "CAD", 3, 120, 30,
                "Review where documents are stored and where inference runs. Confirm data residency requirements.",
                "Secondary in East US. 4 TB of document storage. ", new Json { ["documentTB"]=4 }, "eastus"),
            new PlanningExample("Warm standby · 2 standby servers · Canada Central · CAD", "canada-dr", "canadacentral", "CAD", 2, 60, 15,
                "Check standby capacity, billable replication and the failover and rollback tests.",
                "Secondary in Canada East. 4 primary servers and 1000 GB of replication traffic. ",
                new Json { ["primaryServers"]=4, ["replicationGB"]=1000 }, "canadaeast")
        };
    }

    // Only public catalog reads and a structured planning request. No IDE context,
    // sign-in, arbitrary tool calls, browser cookies, or redirects.
    public sealed class MeridianClient : IDisposable
    {
        private const string Endpoint = "https://pricing.azuretools.wiki/mcp/public";
        private const string Protocol = "2026-07-28";
        private const string IdPattern = @"\A[a-z0-9-]{1,64}\z";
        private readonly HttpClient http;
        private int sequence;

        public MeridianClient() : this(new HttpClientHandler
        {
            UseCookies = false, UseDefaultCredentials = false, AllowAutoRedirect = false
        }) { }

        internal MeridianClient(HttpMessageHandler handler)
        {
            http = new HttpClient(handler)
            {
                Timeout = TimeSpan.FromSeconds(95),
                MaxResponseContentBufferSize = 1024 * 1024
            };
        }

        public void Dispose() => http.Dispose();

        public async Task<Architecture[]> SearchAsync(CancellationToken token)
        {
            var list = new List<Architecture>();
            var seen = new HashSet<string>();
            var cursors = new HashSet<string>();
            string cursor = null;
            do
            {
                var args = new Json { ["limit"] = 20 };
                if (cursor != null) args["cursor"] = cursor;
                var page = await CallAsync("architecture_search", args, token).ConfigureAwait(false);
                foreach (var row in Items<Json>(page, "architectures"))
                {
                    var id = Field<string>(row, "architectureId");
                    Require(Regex.IsMatch(id, IdPattern) && seen.Add(id));
                    list.Add(new Architecture { Id = id, Title = Field<string>(row, "title"), Purpose = Field<string>(row, "purpose") });
                }
                cursor = Value(page, "nextCursor") == null ? null : Field<string>(page, "nextCursor");
                if (cursor != null) Require(Regex.IsMatch(cursor, @"\A[0-9]{1,6}\z") && cursors.Add(cursor) && cursors.Count < 20);
            } while (cursor != null);
            return list.ToArray();
        }

        public Task<PlanSummary> PlanAsync(string architectureId, string region, string currency, int? circuits, CancellationToken token)
        {
            if (circuits.HasValue && architectureId != "expressroute")
                throw new InvalidOperationException("Only ExpressRoute accepts a circuit count.");
            return PlanSizedAsync(architectureId, region, currency, circuits, token);
        }

        internal async Task<PlanSummary> PlanSizedAsync(string architectureId, string region, string currency, int? quantity, CancellationToken token, PlanningExample example = null)
        {
            if (!Regex.IsMatch(architectureId ?? "", IdPattern) || !Regex.IsMatch(region ?? "", @"\A[a-z0-9]{1,64}\z")
                || !Regex.IsMatch(currency ?? "", @"\A[A-Z]{3}\z"))
                throw new InvalidOperationException("Select a design, an Azure region code and a three-letter currency.");
            var args = new Json
            {
                ["architectureId"] = architectureId, ["region"] = region, ["currency"] = currency, ["section"] = "all"
            };
            var sizing = PlannerSizing.For(architectureId);
            var overrides = example?.ExtraQuantities() ?? new Json();
            if (example != null)
            {
                if (!quantity.HasValue || example.Id != architectureId || example.Region != region)
                    throw new InvalidOperationException("Reload the example for the selected architecture and region.");
                args["rtoMinutes"] = example.Rto;
                args["rpoMinutes"] = example.Rpo;
                if (example.Secondary != null) args["secondaryRegion"] = example.Secondary;
            }
            if (quantity.HasValue)
            {
                if (sizing == null || !sizing.Choices.Contains(quantity.Value))
                    throw new InvalidOperationException("Choose one of the listed sizes for this architecture.");
                overrides[sizing.Key] = quantity.Value;
                args["quantities"] = overrides;
            }
            var data = await CallAsync("plan_workload", args, token).ConfigureAwait(false);
            Require(Field<string>(data, "section") == "all" && !Field<bool>(data, "executionEnabled")
                && Field<string>(data, "architectureId") == architectureId && Field<string>(data, "region") == region
                && Field<string>(data, "currency") == currency);
            var estimate = Field<Json>(data, "estimate");
            var design = Field<Json>(data, "design");
            var deployment = Field<Json>(data, "plan");
            Require(!Field<bool>(deployment, "executionEnabled") && Field<string>(design, "architectureId") == architectureId
                && Field<string>(estimate, "architectureId") == architectureId && Field<string>(estimate, "region") == region
                && Field<string>(estimate, "currency") == currency && Field<string>(estimate, "coverage") == Field<string>(data, "coverage"));
            foreach (var item in overrides)
                Require(Field<int>(Field<Json>(estimate, "quantities"), item.Key) == (int)item.Value);
            if (example != null)
            {
                var targets = Field<Json>(design, "targets");
                Require(Field<int>(targets, "rtoMinutes") == example.Rto && Field<int>(targets, "rpoMinutes") == example.Rpo
                    && Equals(Value(targets, "secondaryRegion"), example.Secondary) && Field<string>(data, "environment") == "production");
            }
            var totals = Field<Json>(estimate, "totals");
            var plan = new PlanSummary
            {
                ArchitectureId = architectureId, Region = region, Currency = currency,
                Environment = Field<string>(data, "environment"), Coverage = Field<string>(data, "coverage"),
                Guidance = Field<string>(data, "guidance"), Readiness = Field<string>(Field<Json>(data, "readiness"), "status"),
                Narrative = Field<string>(design, "narrative"),
                Monthly = Amount(totals, "monthly"), Annual = Amount(totals, "annual"), Upfront = Amount(totals, "upfront"),
                PricedSubtotal = Amount(estimate, "pricedSubtotal"),
                Warnings = Items<string>(data, "warnings"), Exclusions = Items<string>(data, "exclusions"),
                Blockers = Items<string>(deployment, "blockers"), DefaultsUsed = Items<string>(estimate, "defaultsUsed"),
                ComponentCount = Items<Json>(design, "components").Length, FlowCount = Items<Json>(design, "flows").Length,
                Lines = Items<Json>(estimate, "lines").Select(line => new CostLine
                {
                    LineId = Field<string>(line, "lineId"), Service = Field<string>(line, "service"), Sku = Field<string>(line, "sku"),
                    Meter = Field<string>(line, "meter"), Region = Field<string>(line, "region"), Quantity = Field<string>(line, "quantity"),
                    Unit = Field<string>(line, "unit"), Monthly = Amount(line, "monthly"), Upfront = Amount(line, "upfront"),
                    Status = Field<string>(line, "status"), SourceId = Field<string>(Field<Json>(line, "source"), "sourceId"),
                    AsOf = Field<string>(Field<Json>(line, "source"), "asOf")
                }).ToArray(),
                Steps = Items<Json>(deployment, "steps").Select(step => new PlanStep
                {
                    StepId = Field<string>(step, "stepId"), Phase = Field<string>(step, "phase"), OwnerRole = Field<string>(step, "ownerRole"),
                    Task = Field<string>(step, "task"), Acceptance = Field<string>(step, "acceptance"), Rollback = Field<string>(step, "rollback")
                }).ToArray()
            };
            if (plan.Coverage == "complete")
                Require(plan.Monthly != null && plan.Annual != null && plan.Upfront != null && plan.Monthly == plan.PricedSubtotal
                    && plan.Lines.Length > 0 && plan.Lines.All(l => l.Monthly != null) && plan.Warnings.Length == 0);
            else
                Require((plan.Coverage == "partial" || plan.Coverage == "unavailable")
                    && plan.Monthly == null && plan.Annual == null && plan.Upfront == null);
            return plan;
        }

        private async Task<Json> CallAsync(string name, Json args, CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            int id = Interlocked.Increment(ref sequence);
            var meta = new Json
            {
                ["io.modelcontextprotocol/protocolVersion"] = Protocol,
                ["io.modelcontextprotocol/clientCapabilities"] = new Json(),
                ["io.modelcontextprotocol/clientInfo"] = new { name = "meridian-visual-studio", version = "1.1.0" }
            };
            var body = new { jsonrpc = "2.0", id, method = "tools/call", @params = new { name, arguments = args, _meta = meta } };
            var serializer = new JavaScriptSerializer { MaxJsonLength = 1024 * 1024, RecursionLimit = 32 };
            string json;
            try
            {
                using (var request = new HttpRequestMessage(HttpMethod.Post, Endpoint))
                {
                    request.Headers.Add("Accept", "application/json, text/event-stream");
                    request.Headers.Add("MCP-Protocol-Version", Protocol);
                    request.Headers.Add("MCP-Method", "tools/call");
                    request.Headers.Add("MCP-Name", name);
                    request.Content = new StringContent(serializer.Serialize(body), Encoding.UTF8, "application/json");
                    using (var response = await http.SendAsync(request, token).ConfigureAwait(false))
                    {
                        if ((int)response.StatusCode == 429)
                            throw new InvalidOperationException("Meridian request limit reached. Retry in one minute.");
                        if (!response.IsSuccessStatusCode)
                            throw new InvalidOperationException("Meridian returned HTTP " + (int)response.StatusCode + ". Retry later.");
                        Require(response.Content != null && string.Equals(response.Content.Headers.ContentType?.MediaType,
                            "application/json", StringComparison.OrdinalIgnoreCase));
                        json = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                    }
                }
            }
            catch (OperationCanceledException) when (!token.IsCancellationRequested)
            {
                throw new InvalidOperationException("Meridian took too long to respond. Retry the request.");
            }
            catch (HttpRequestException)
            {
                throw new InvalidOperationException("Cannot reach Meridian. Check your connection and try again.");
            }
            token.ThrowIfCancellationRequested();
            Json rpc;
            try { rpc = serializer.DeserializeObject(json) as Json; }
            catch (Exception ex) when (ex is ArgumentException || ex is InvalidOperationException || ex is FormatException || ex is OverflowException)
            {
                throw InvalidReply();
            }
            Require(Field<string>(rpc, "jsonrpc") == "2.0" && Field<int>(rpc, "id") == id);
            if (rpc.ContainsKey("error")) throw new InvalidOperationException("Meridian rejected the MCP request. Check for extension updates.");
            var result = Field<Json>(rpc, "result");
            Require(Field<string>(Field<Json>(Field<Json>(result, "_meta"), "io.modelcontextprotocol/serverInfo"), "name") == "meridian-public");
            if (Field<bool>(result, "isError"))
                throw new InvalidOperationException("Meridian could not process the request. Check the design, region, currency and sizing.");
            Require(Field<string>(result, "resultType") == "complete");
            return Field<Json>(result, "structuredContent");
        }

        private static InvalidOperationException InvalidReply() => new InvalidOperationException("Meridian returned an unexpected response. Refresh the catalog and retry.");
        private static void Require(bool valid) { if (!valid) throw InvalidReply(); }

        private static object Value(Json obj, string key)
        {
            if (obj == null || !obj.TryGetValue(key, out var value)) throw InvalidReply();
            return value;
        }

        private static T Field<T>(Json obj, string key)
        {
            if (Value(obj, key) is T typed) return typed;
            throw InvalidReply();
        }

        private static T[] Items<T>(Json obj, string key)
        {
            var list = Field<IList>(obj, key);
            return list.Cast<object>().Select(x => x is T item ? item : throw InvalidReply()).ToArray();
        }

        private static string Amount(Json obj, string key)
        {
            if (Value(obj, key) == null) return null;
            var amount = Field<string>(obj, key);
            Require(Regex.IsMatch(amount, @"\A[0-9]+(?:\.[0-9]+)?\z"));
            return amount;
        }
    }
}
