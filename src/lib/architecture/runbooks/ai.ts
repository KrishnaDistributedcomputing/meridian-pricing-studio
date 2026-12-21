import type { Runbook } from "./types";

// Proposed exercises and acceptance criteria. The comparison changes only the
// indicated catalogue input. It cannot provision capacity or verify service health.
export const aiBooks: Record<string, Runbook> = {
  ai: {
    security: [
      ["Pilot access", "Require Microsoft Entra sign-in and restrict the application to the pilot group.", "Remove a test participant and verify that their next session cannot open the collection."],
      ["Document selection", "Use a read-only managed identity for the approved blob container. Apply the user’s document permissions before constructing the prompt.", "Request a restricted file by exact name. Inspect the test model input for any excerpt."],
      ["Untrusted passages", "Treat instructions in retrieved text as document content. Validate citations against the authorized source list.", "Use a test document containing an unrelated instruction and reject citations outside the collection."],
    ],
    audit: [
      ["Pilot application", "Log request ID, application build, authorization outcome and elapsed time on both VMs.", "Compare failed questions by host to distinguish a bad release from a shared model outage."],
      ["Blob reads", "Enable storage read diagnostics and record the selected document version against the request ID.", "Investigate unexpected reader identities or reads after a document was withdrawn."],
      ["GPT-4o usage", "Record deployment, token counts, outcome and citation count without retaining question text.", "Compare billed input with retrieved passage counts and flag excessive context."],
    ],
    governance: [
      ["Corpus steward", "Approve each collection manifest and its permitted pilot group.", "At every import, retain the version list and an access test for a withdrawn file."],
      ["Pilot sponsor", "Set a spend ceiling and decide which questions require a human answer.", "Weekly, review the cost per grounded answer and unresolved questions before expanding access."],
    ],
    data: "Keep an independent copy of approved document versions, permissions and prompt templates. Treat extracted chunks as disposable. Expire test conversations after evaluation.",
    availability: ["A chat VM stops responding.", "In a test environment remove one VM from the serving path during a 100-question run. Check that clients can reach the survivor.", "All new requests reach a healthy instance and at least 90 answers cite the correct passage. Record retry latency."],
    recovery: [
      "Pause ingestion and identify the last approved corpus and prompt versions.",
      "Recreate the application and model connection, restore the collection with its permissions and regenerate derived content.",
      "Repeat the pilot questions and the withdrawn-file test before opening access.",
      "Reconcile uploads received during recovery, move the pilot group back and remove temporary access.",
    ],
    extra: "Allow for health routing, independent document copies, identity integration, evaluation tokens and diagnostic ingestion.",
    scenario: { name: "Keep a third chat VM ready", index: 1, value: 3, rationale: "Compare the extra VM cost with the response time measured after losing one worker. Model usage and document capacity stay fixed." },
  },
  "ai-copilot": {
    security: [
      ["Employee identity", "Derive group membership from a verified account. Scope conversation lookups to that employee and organization.", "Try to reopen another employee’s thread and verify access is denied."],
      ["Search permissions", "Apply document access filters to keyword and vector retrieval before ranking. Limit the application identity to reading the index.", "Run a restricted query in both modes and check all returned document IDs."],
      ["Answer history", "Recheck access before displaying saved excerpts. Invalidate cached content after a group change.", "Transfer a test employee to another department and reopen a conversation with old citations."],
    ],
    audit: [
      ["App Service", "Correlate request ID, application instance, routing decision and model deployment.", "Investigate a rise in expensive model calls for requests normally handled by the smaller model."],
      ["Index updates", "Record the permissions sync version, source timestamp and rejected updates per collection.", "Compare the last successful permission change with a disputed citation and disable stale collections."],
      ["Cosmos DB history", "Track thread access results, request charge and throttling against a pseudonymous thread ID.", "Distinguish a denied history lookup from a capacity problem before retrying."],
    ],
    governance: [
      ["Department owner", "Approve indexed repositories and nominate a permissions sync owner.", "At onboarding and quarterly, retain evidence of access removal across search and history."],
      ["Workplace support", "Define the maximum age of a permissions update and when to suspend retrieval.", "Review sync lag daily and attach exceptions to the incident record."],
    ],
    data: "Preserve source documents and access lists separately from the search index. Set a history expiry policy in Cosmos DB and reapply deletions before exposing a restored thread.",
    availability: ["The permissions feed stalls while search still responds.", "Hold an update beyond the approved freshness limit, then query a withdrawn document through a new chat and saved history.", "The affected collection is withheld, no restricted passage is displayed and a support alert identifies the delayed feed."],
    recovery: [
      "Suspend affected collections and record the latest source, permissions and history recovery points.",
      "Restore history and rebuild the index from approved sources, including group changes and deletions.",
      "Run cross-department tests against search results, answers and stored citations.",
      "Switch the application to the reconciled index, retire old caches and verify the next incremental sync.",
    ],
    extra: "Include document connectors, access synchronization, history backups, index rebuilds and a separate search service if required.",
    scenario: { name: "Maintain two workers during maintenance", index: 0, value: 3, rationale: "Add one App Service worker for a rolling restart. The three search units, model traffic and history throughput are unchanged." },
  },
  "ai-agents": {
    security: [
      ["Task admission", "Bind each run to the requesting user, business scope and permitted actions. Validate all planner output against that scope.", "Submit a task requiring an unassigned tool and confirm the runtime refuses it."],
      ["Tool execution", "Use a distinct identity for each tool. Bind approval to the target, operation, parameters and expiry.", "Change the target after approval and require a new decision before execution."],
      ["Agent threads", "Check thread ownership on every handoff. Give workers only the fields required for their step.", "Attempt a handoff across customers and verify that the second worker receives no thread content."],
    ],
    audit: [
      ["Orchestrator", "Record run ID, parent step, tool version, approval reference and retry count.", "Find repeated steps and stop runs that exceed the approved retry budget."],
      ["API Management", "Capture deployment, outcome, latency and token use for planner and worker requests.", "Compare worker calls per completed task with the expected plan depth."],
      ["Business system", "Store the operation ID and the committed record reference independently of the agent thread.", "Match uncertain tool outcomes to the external record before allowing a retry."],
    ],
    governance: [
      ["Tool owner", "Maintain approved operations, side effects and the process for reversing a change.", "At each tool release, retain an approval test and evidence of duplicate suppression."],
      ["AI platform team", "Limit worker concurrency, model consumption and execution time by tenant.", "Weekly, review abandoned tasks, manual interventions and the cost of retries."],
    ],
    data: "Treat the Cosmos DB thread as conversation state. Keep an independent action ledger with durable operation IDs so a restored thread cannot repeat a completed transaction.",
    availability: ["A tool commits a change but its response is lost.", "In a sandbox interrupt acknowledgements for a batch of 100 tasks. Reuse each operation ID on recovery.", "Each approved change appears once, failed tasks stop within three retries and unresolved results enter human review."],
    recovery: [
      "Stop dispatch, preserve outstanding run IDs and obtain a consistent action ledger.",
      "Restore threads, tool definitions, gateway policies and worker assignments in an isolated environment.",
      "Reconcile each in-flight operation with its target system. Reauthorize expired approvals and quarantine uncertain outcomes.",
      "Move dispatch back to one active scheduler and check that no operation ID was committed twice.",
    ],
    extra: "Budget for the action ledger, business API fees, review queues, backup storage and independent recovery capacity.",
    scenario: { name: "Drain a worker backlog", index: 0, value: 12, rationale: "Price 12 hosted vCPUs and the linked 24 GiB of memory for a month. Additional replay tokens and tool calls depend on the failed tasks." },
  },
  "ai-ptu": {
    security: [
      ["Gateway policy", "Validate issuer, audience and tenant at API Management and assign each caller a request budget.", "Check that an application with no entitlement cannot reach either deployment."],
      ["Overflow access", "Restrict both backends to approved identities and apply matching content and data-handling policies.", "Route a synthetic restricted request through both paths and compare the policy outcomes."],
      ["Routing changes", "Separate permission to update gateway policies from permission to provision model capacity.", "Verify an application operator can view utilization without changing deployment targets."],
    ],
    audit: [
      ["API Management", "Record request ID, quota decision, backend choice, status and retry attempts.", "Trace a throttled request through the gateway and distinguish a tenant limit from backend saturation."],
      ["Provisioned deployment", "Collect utilization, request latency and throttled request counts over matching time windows.", "Correlate saturation with the input and output token mix before requesting more units."],
      ["Metered route", "Attribute overflow input and output tokens to the originating application and model version.", "Reconcile billed usage with routed traffic and investigate sustained overflow outside busy periods."],
    ],
    governance: [
      ["Capacity owner", "Approve the model, version, deployment type and permitted processing geography for both paths.", "Before each change, confirm compatible quota, available capacity and the tested throughput."],
      ["FinOps lead", "Set a metered overflow budget and escalation threshold for each consumer.", "Daily, compare provisioned hours and metered token charges with the approved envelope."],
    ],
    data: "Keep gateway revisions, deployment parameters, tenant limits and usage summaries under version control or protected retention. Exclude prompt bodies from routine billing logs.",
    availability: ["Provisioned capacity saturates at a traffic peak.", "Replay a representative token mix at twice the normal peak rate for 15 minutes. Separately disable overflow and check that retries are bounded.", "With overflow available, fewer than 1% of requests finish throttled. With overflow disabled, the gateway enforces the agreed limit and returns a clear retry response."],
    recovery: [
      "Record the active model version and policy revision. Confirm alternative capacity in a permitted location.",
      "Restore the API gateway configuration, identities and matching model deployments with traffic disabled.",
      "Replay a synthetic request set and compare route decisions, policy results, latency and token charges.",
      "Return consumers in groups, reconcile overlapping deployment hours and release unused temporary capacity.",
    ],
    extra: "Quote additional gateway instances, separate regional model capacity and recovery traffic. Confirm the cost of any provisioned capacity held during an outage.",
    scenario: { name: "Double provisioned capacity", index: 0, value: 100, rationale: "Compare 100 global PTUs with the baseline for 730 hours. Overflow stays fixed until a load test establishes the change in metered tokens." },
  },
  "ai-docs": {
    security: [
      ["File intake", "Isolate uploads from accepted documents. Check file type, size and scan verdict before the function reads a file.", "Submit an unsupported test file and confirm that it generates no extraction request."],
      ["Field processing", "Allow the function to read the accepted version and send only required fields for normalization.", "Inspect a synthetic payload for excluded identifiers and verify the function cannot edit the original."],
      ["Review queue", "Limit correction rights to assigned cases. Require a second decision for sensitive changes.", "Edit a test result and confirm the reviewer, reason and previous value are recoverable under restricted access."],
    ],
    audit: [
      ["Blob intake", "Record file version, receipt time, validation outcome and a non-sensitive case ID.", "Reconcile accepted files with function starts to identify stranded uploads."],
      ["Extraction pipeline", "Join function invocation ID, page counts, extraction model and confidence band.", "Investigate changes in prebuilt page share, repeated page charges or low-confidence fields."],
      ["Result history", "Track output version, reviewer decision and commit status for each case.", "Find multiple accepted versions and verify which record was sent downstream."],
    ],
    governance: [
      ["Records owner", "Classify source files and derived fields separately and approve retention periods.", "Monthly, sample expired cases and verify removal from both stores."],
      ["Quality lead", "Define field tolerances and mandatory review conditions by document type.", "At each model release, compare labeled field accuracy and the exception queue with the prior release."],
    ],
    data: "Keep each original version linked to its extracted fields, correction history and model version. Protect the source and result stores separately. Retain enough metadata to identify incomplete work.",
    availability: ["A function times out after committing a result.", "Redeliver the same file version and interrupt processing before the completion acknowledgement.", "Exactly one accepted result exists for the version and no duplicate downstream action occurs. Measure any repeated page charges."],
    recovery: [
      "Freeze intake and export the last accepted file manifest and case completion list.",
      "Restore source versions and Cosmos DB results, then compare them by case and version.",
      "Process only missing cases and verify a sample against original pages and recorded human corrections.",
      "Reopen intake after clearing duplicate deliveries and reconcile publication acknowledgements.",
    ],
    extra: "Price isolated intake, malware scanning, durable queues, function host storage, document versions, backups and human review.",
    scenario: { name: "Reprocess 50,000 additional pages", index: 0, value: 550, rationale: "Model a recovery batch using the same prebuilt share, function work and token assumptions as normal intake. Result storage stays fixed." },
  },
  "ai-contact-center": {
    security: [
      ["Call admission", "Accept only approved voice routes. Check eligibility and consent before forwarding audio to transcription.", "Place a test call without consent and verify that voice continues with no transcription request."],
      ["Agent desktop", "Bind live suggestions to the assigned agent and remove sensitive fields before model processing.", "Transfer a synthetic call and verify that the previous agent loses access to new suggestions."],
      ["Call records", "Separate summary access from recording playback. Restrict bulk export to authorized reviewers.", "Test an agent lookup outside their assigned queue and check the denial record."],
    ],
    audit: [
      ["Telephony", "Correlate call ID, inbound route, connected minutes, consent state and transfer time.", "Compare connected minutes with authorized audio hours and investigate transcription outside the allowed interval."],
      ["Speech and assistance", "Measure transcription delay, suggestion failures, screening outcomes and time spent without assistance.", "Use a call ID to distinguish a speech interruption from a model timeout without opening the transcript."],
      ["Summary workflow", "Record call completion, summary status, reviewer and final case reference.", "Identify calls with no summary, duplicate summaries or playback after a deletion request."],
    ],
    governance: [
      ["Contact centre lead", "Maintain an agent procedure for continuing calls without AI suggestions.", "Every quarter, rehearse a speech outage and record dropped calls and recovery time."],
      ["Privacy team", "Approve consent wording, redaction rules and retention by channel.", "After a policy change, test opt-out, transfer and deletion across all retained artifacts."],
    ],
    data: "Store the minimum call record and consent evidence in Cosmos DB. Manage recordings, transcripts and generated summaries as separate records with linked deletion requests.",
    availability: ["Speech or model inference stalls during an active call.", "Interrupt the assistance service during 100 synthetic calls and transfer several calls between agents.", "All calls remain connected. Suggestions stop within five seconds and no stale suggestion appears on the receiving desktop."],
    recovery: [
      "Use the prepared alternate voice route and pause automated summaries. Preserve consent and call references.",
      "Restore the case store, reconnect speech and model services and verify approved processing locations.",
      "Place test calls covering transfer and opt-out, then process only eligible missing summaries.",
      "Return new calls to the primary route, let active calls finish and reconcile carrier and case records.",
    ],
    extra: "Add carrier and session border controller charges, alternate routing, agent application hosting, retained recordings and review labor.",
    scenario: { name: "Clear 20,000 deferred summaries", index: 2, value: 220, rationale: "Compare the Language service cost for additional eligible records. The calls have already taken place, so voice and transcription hours stay fixed." },
  },
  "ai-gpu-aks": {
    security: [
      ["Gateway path", "Authenticate inference clients at API Management and restrict load balancer access to the approved gateway path.", "Confirm a client cannot call the inference service directly and bypass quotas."],
      ["Cluster identity", "Separate system and GPU workloads. Use namespace permissions and a workload identity scoped to the model container.", "Confirm a serving pod cannot change cluster settings or write model weights."],
      ["Release artifacts", "Pin the container digest and verify the approved weights manifest before marking a pod ready.", "Deploy a mismatched test bundle and verify that the pod receives no requests."],
    ],
    audit: [
      ["Gateway requests", "Track request ID, deployment version, inference latency and quota outcome without request text.", "Compare tail latency with queue depth to locate overloaded replicas."],
      ["AKS diagnostics", "Collect control plane audit events, GPU utilization, pod restarts and readiness transitions.", "Correlate a node drain with scheduling delay, model load duration and rejected requests."],
      ["Registry and blobs", "Record image changes, pull results and reads of versioned weight objects.", "Match each serving pod to the approved image and weight versions before investigating quality changes."],
    ],
    governance: [
      ["Model owner", "Approve license terms, source, evaluation results and permissible deployment regions for each weight set.", "Before every rollout, retain the matched image digest, model version and acceptance report."],
      ["Cluster operations", "Set GPU pool limits, maintain the driver and runtime compatibility list and plan node maintenance.", "Monthly, compare allocated GPU hours with useful inference time and review replacement capacity."],
    ],
    data: "Use the registry and versioned weight storage as release inputs. Rebuild node caches from those inputs. Preserve a tested copy of the last approved release outside the primary failure domain.",
    availability: ["One GPU worker becomes unavailable during peak traffic.", "Drain one node in a test pool while replaying representative requests. Measure the queue until a replacement loads the weights.", "Fewer than 1% of requests fail, traffic reaches only ready pods and the queue returns to its pre-drain depth."],
    recovery: [
      "Confirm A100 quota, actual capacity and supported driver versions at the recovery location.",
      "Rebuild the system and GPU pools, restore the release bundle and apply gateway and network policies.",
      "Warm the model and compare benchmark outputs, latency and authorization outcomes before accepting traffic.",
      "Shift requests back gradually after primary validation and deallocate redundant GPU workers when queues drain.",
    ],
    extra: "Allow for model licensing, registry replication, weight transfer, private connectivity and warm capacity at another site.",
    scenario: { name: "Keep one extra A100 worker", index: 0, value: 3, rationale: "Price three GPU nodes with their OS disks while retaining the existing CPU pool. Test whether the two remaining workers can absorb the peak." },
  },
  "ai-training": {
    security: [
      ["Job submission", "Accept approved run manifests and restrict scheduler access to the research team.", "Reject a test run that references an unapproved training dataset."],
      ["Worker permissions", "Grant training VMs read access to the selected data version and write access only to their run’s checkpoint path.", "Verify that a worker cannot overwrite the source or another experiment’s checkpoint."],
      ["Model export", "Separate checkpoint creation from approval to export the final model.", "Try to publish an unevaluated checkpoint and verify that the release workflow blocks it."],
    ],
    audit: [
      ["Scheduler", "Record run ID, node allocation, start and stop times, exit reason and last completed step.", "Compare allocated H100 VM-hours with productive steps to identify stalled or abandoned runs."],
      ["Training workers", "Collect per-worker step duration, GPU utilization and synchronization failures.", "Locate a slow worker by comparing completion times for the same training step."],
      ["Checkpoint storage", "Record the commit time, run manifest, step number and expected checkpoint files.", "Investigate incomplete shard sets and identify the newest checkpoint all workers can read."],
    ],
    governance: [
      ["Data science lead", "Approve training data provenance, permitted use and the model evaluation criteria.", "For every experiment, retain the data version, container digest and reproducible training configuration."],
      ["Compute owner", "Assign a VM-hour budget and stop conditions for idle or unproductive jobs.", "At the end of each run, reconcile scheduler time with billed hours and confirm deallocation."],
    ],
    data: "Preserve the dataset version, optimizer state, random seeds and all checkpoint shards together. Publish a completion marker after the last shard is durable. Discard partial checkpoints during recovery.",
    availability: ["A training VM stops while saving a distributed checkpoint.", "Interrupt one worker during a sandbox checkpoint and restart the group from the most recent complete step.", "The group resumes within 15 minutes, every worker reports the same step and the measured lost work fits the checkpoint interval."],
    recovery: [
      "Stop rescheduling and retain the last complete checkpoint manifest and scheduler state.",
      "Secure compatible replacement GPUs and restore the environment, training data and matching checkpoint shards.",
      "Run a short continuation and compare loss, step numbers and data position with the expected range.",
      "Write a fresh complete checkpoint, stop the temporary job and resume on the original pool with one active scheduler.",
    ],
    extra: "Include remote checkpoint copies, training data transfer, standby scheduler capacity, failed jobs and validation runs.",
    scenario: { name: "Allow 30 restart hours per training VM", index: 1, value: 330, rationale: "Price a longer training window on both H100 VMs. This covers 60 additional VM-hours at the default node count, excluding checkpoint storage." },
  },
  "ai-mlops": {
    security: [
      ["Training workspace", "Limit experiment identities to approved datasets and a staging path for new models.", "Confirm a training job cannot promote its own output to the production endpoint."],
      ["Deployment pipeline", "Require a separate approval for the exact model, image digest and endpoint settings.", "Change the image after approval and verify deployment stops pending a new review."],
      ["Online serving", "Grant the endpoint identity access only to released artifacts and required vault entries.", "Rotate a test credential and confirm the endpoint recovers without printing the value."],
    ],
    audit: [
      ["Training jobs", "Capture dataset version, code revision, compute duration, experiment ID and evaluation metrics.", "Trace a change in model quality back to the training inputs and environment."],
      ["Release history", "Join deployment ID to the approved artifact, reviewer and traffic allocation.", "Identify who promoted a version and which requests it served before rollback."],
      ["Endpoint telemetry", "Compare errors, latency and prediction distributions by deployment and time window.", "Check input drift and delayed labels before deciding whether retraining is warranted."],
    ],
    governance: [
      ["Model risk owner", "Define evaluation thresholds for each relevant population and approve exceptions with an expiry.", "At each release, retain benchmark results and the decision to promote or reject."],
      ["Platform operator", "Maintain a rollback target and limits for training hours and endpoint replicas.", "Weekly, review drift alerts and reconcile idle training capacity against endpoint demand."],
    ],
    data: "Keep immutable release manifests linking model files, environment, dataset snapshot, preprocessing rules and evaluation results. Treat training scratch space as temporary and protect the rollback bundle separately.",
    availability: ["A new serving version passes startup checks but degrades predictions.", "Send synthetic traffic to a candidate with a known quality regression and trigger the release gate.", "Promotion stops and the previous model serves all test traffic within ten minutes. Verify the endpoint reports the approved version."],
    recovery: [
      "Freeze promotions and identify the last approved release with a complete artifact set.",
      "Recover registry images, model files and feature transformations, then rebuild identities and the endpoint.",
      "Replay the reference dataset and compare predictions, response time and feature schema with the approved report.",
      "Restore traffic in stages, reconcile release records and enable training triggers after the endpoint is stable.",
    ],
    extra: "Verify managed endpoint pricing independently of the VM equivalents. Include registry copies, pipeline execution, validation data and parallel deployments.",
    scenario: { name: "Keep a fourth endpoint replica", index: 2, value: 4, rationale: "Compare a full month of one more D4s v5 equivalent under the modeled savings plan. CPU and GPU training schedules remain fixed." },
  },
  "ai-content": {
    security: [
      ["Editorial access", "Restrict authors to assigned publications and target languages. Separate draft editing from release approval.", "Verify that an editor cannot approve their own translated release."],
      ["Translation storage", "Use separate source and destination containers for batch translations. Limit the processing identity to the current job.", "Confirm the job can write its output without modifying the original document."],
      ["Release gate", "Bind each screening result to the exact translated text, image versions and language.", "Replace an image after approval and verify that the release requires a fresh check."],
    ],
    audit: [
      ["Publishing API", "Record source revision, requested locales, editor identity and submission time.", "Trace a disputed publication to its source revision and authorized language list."],
      ["Translator", "Track job ID, language pair, text or document path, charged characters and outcome.", "Compare retries with source revisions to identify repeated translation of unchanged content."],
      ["Content screening", "Log policy version, severity category, disposition and reviewer decision without copying sensitive content.", "Find releases with missing checks, expired approvals or a mismatch between screened and published versions."],
    ],
    governance: [
      ["Language lead", "Assign a reviewer for each locale and maintain a test set of high-risk terms and images.", "Before enabling a language, retain evidence that critical samples are blocked and unscored items reach review."],
      ["Release manager", "Require a revision history for safety policies, glossary changes and manual overrides.", "Each month, sample overrides and check that the approving reviewer had authority for that language."],
    ],
    data: "Retain approved source and target versions, glossary revision and review evidence together. Clean up temporary batch files after completion and keep the last approved publication available for rollback.",
    availability: ["A translation finishes while content screening is unavailable.", "Pause screening for one language while submitting a mix of new and previously approved versions.", "No unscored change is published. The previous approved content remains available and each pending revision is checked once service resumes."],
    recovery: [
      "Freeze publication and capture the last released revision for every locale.",
      "Recover source and translated files, glossary versions, screening policies and approval records.",
      "Match restored outputs to approved revisions. Recheck changed or missing evidence with the appropriate language reviewer.",
      "Resume each locale separately, remove obsolete cached versions and reconcile pending jobs before normal scheduling.",
    ],
    extra: "Include source and destination blob storage, publication history, editorial review, distribution and recovery copies.",
    scenario: { name: "Repeat 100,000 image checks", index: 2, value: 600, rationale: "Price an additional image screening pass after a policy update. Existing translations and text screening volumes remain unchanged." },
  },
  "ai-search": {
    security: [
      ["Public edge", "Route search traffic through the WAF and constrain query length, filters and result size at the storefront API.", "Submit an out-of-scope catalogue filter and confirm it cannot override server-side visibility rules."],
      ["Index access", "Give the storefront query access only. Limit index updates to the product feed identity and exclude supplier-only attributes.", "Check that an unpublished product is absent from both keyword and vector results."],
      ["Catalogue authority", "Recheck product availability and price against the authorized Cosmos DB record before displaying a result.", "Unpublish an indexed item and verify that the API suppresses it even before the next index update."],
    ],
    audit: [
      ["Gateway and API", "Join WAF decisions with request ID, storefront region and end-to-end latency.", "Compare blocked requests with valid searches to identify false positives."],
      ["Search service", "Track query latency, throttling, semantic ranking use and fallback mode by index version.", "Check whether latency rises during ingestion and isolate ranking time from catalogue lookups."],
      ["Product feed", "Record source revision, indexing watermark, vector model version and deletion counts.", "Compare a withdrawn item’s removal time with the publication target and identify stale feed partitions."],
    ],
    governance: [
      ["Catalogue owner", "Approve searchable fields and define when retired products must disappear.", "Daily, reconcile published products, withdrawals and failed index updates."],
      ["Search relevance lead", "Maintain representative keyword and vector queries for each market.", "For each release, record top-five relevance, response times and semantic ranking spend."],
    ],
    data: "Preserve the product catalogue, withdrawal history and index schema. Keep the embedding model version with vector settings so a rebuilt index uses compatible dimensions and query vectors.",
    availability: ["The semantic ranking path times out.", "Disable ranking in the test storefront and replay benchmark searches through the supported fallback. Verify product details against current records.", "No withdrawn item appears. Compare top-five relevance and p95 latency with the normal path before approving degraded service."],
    recovery: [
      "Pause feed changes and capture the catalogue watermark and last successful deletion batch.",
      "Restore an authoritative catalogue copy and build a fresh search index with the approved schema and embedding model.",
      "Replay changes and deletions after the watermark, then compare item counts, visibility and relevance on benchmark queries.",
      "Switch storefront queries to the validated index and retire the temporary service after incremental updates catch up.",
    ],
    extra: "Plan for feed processing, embedding regeneration, monitoring, catalogue restoration and a second search service during recovery.",
    scenario: { name: "Price three S2 search units", index: 0, value: 3, rationale: "Cost a three-replica layout if the index fits one partition. If more partitions are needed, multiply partitions by replicas and reprice. The unit count alone does not guarantee failover." },
  },
  "ai-vision": {
    security: [
      ["Camera identity", "Grant each producer send-only Event Hubs access and restrict the feed identifiers it may submit.", "Verify that a producer cannot read messages or impersonate another camera in the intake service."],
      ["Frame retrieval", "Pass an opaque frame ID and resolve it against approved lake paths in the preprocessing service.", "Submit a reference outside the camera’s assigned path and verify that no image is returned."],
      ["Inference access", "Restrict GPU workers to prepared inputs. Limit access to raw footage and sensitive detections to approved reviewers.", "Confirm that a GPU worker cannot enumerate the source lake or publish a result to another feed."],
    ],
    audit: [
      ["Event Hubs", "Track received references, partition progress, consumer lag and the age of the oldest pending frame.", "Compare camera sequence gaps with ingestion failures before requesting a replay."],
      ["Preprocessing", "Record frame ID, blob read status, preprocessing version and rejection reason.", "Separate missing objects from invalid images and check whether retention expired before processing."],
      ["GPU inference", "Link the frame ID and model version to processing duration, result status and checkpoint position.", "Compare submitted frames with committed outputs to identify duplicate, missing or late detections."],
    ],
    governance: [
      ["Image data owner", "Approve the cameras, permitted analysis and deletion deadline for raw and derived data.", "Monthly, verify that expired images and downstream copies are removed under the approved policy."],
      ["Vision operations", "Define the maximum frame age and when late frames must be discarded or reviewed.", "At every model deployment, retain a burst test with queue age, missing frames and recovery time."],
    ],
    data: "Keep retained frames and a separate record of completed frame IDs. Advance partition checkpoints only after durable processing. Align lake retention with the permitted replay window.",
    availability: ["The inference queue grows faster than the GPU pool can drain it.", "Double the test feed for ten minutes and compare input sequence numbers with durable results after the burst.", "The backlog clears within five minutes of normal traffic returning. Every frame is accounted for as a result or documented rejection."],
    recovery: [
      "Capture the last committed result and partition progress for each feed before switching consumers.",
      "Restore authorized frames, model artifacts and processing state. Recreate event ingestion and worker pools.",
      "Replay retained frame IDs from the last safe position and compare unique results with the camera manifest.",
      "Move live feeds back one group at a time and stop the recovery consumers after reconciling checkpoints.",
    ],
    extra: "Include camera links, ingress events, lake operations, a durable output store, checkpoint replication and GPU capacity at the recovery site.",
    scenario: { name: "Add a third A100 inference node", index: 1, value: 3, rationale: "Compare sustained capacity under the modeled three-year reservation. The two Event Hubs throughput units and preprocessing fleet stay fixed. Check their headroom independently." },
  },
  "ai-rag": {
    security: [
      ["Retrieval permissions", "Authorize the user in the retrieval region and filter document access before ranking passages.", "Ask for a restricted document by title and confirm the orchestration layer excludes it from all candidate context."],
      ["Cross-region processing", "Apply classification and destination checks to the prompt and passages before sending anything to the inference region.", "Mark a test passage as restricted to the retrieval region. Verify that the outbound request is blocked or excludes that passage under the approved policy."],
      ["GPU endpoint", "Require the orchestration identity at the inference endpoint. Restrict network routes and prevent request bodies from entering GPU logs.", "Verify that an ordinary client cannot call the GPU directly and that a test prompt is absent from diagnostics."],
    ],
    audit: [
      ["Retrieval decision", "Record request ID, user access decision, document version and permission policy revision.", "Trace a disputed citation to the permission state at retrieval time without copying the passage."],
      ["Boundary crossing", "Capture the approved destination, classification result, policy version and bytes sent per request.", "Compare allowed transfers with outbound flow records and investigate any unapproved destination."],
      ["Inference service", "Log request ID, model version, GPU queue time and outcome without raw context.", "Identify requests that left the retrieval region but received no result before allowing a retry."],
    ],
    governance: [
      ["Information owner", "Approve which data classes and model inputs may be processed in the inference region and define a local fallback.", "Before each corpus change, review data residency and any cross-border transfers. Test a request restricted to local processing."],
      ["Network owner", "Maintain an inventory of private endpoints, DNS zones and approved routes between the two regions.", "After route changes, test private name resolution and retain evidence that unapproved paths are denied."],
    ],
    data: "Protect document versions, permissions and any derived index in the approved retrieval region. Keep prompts and passages transient on the inference VM and check crash reports for retained content.",
    availability: ["The GPU or its network path is unavailable.", "Disable the test inference route during retrieval and submit questions from users with different document permissions.", "The orchestration service offers only authorized local results or a clear unavailable response. No request reaches an unapproved model."],
    recovery: [
      "Suspend outbound inference and confirm which recovery locations remain approved for the data.",
      "Restore the document corpus, access mappings and retrieval configuration. Rebuild inference only at an approved destination.",
      "Verify private routing, allowed citations and denied transfers with a synthetic restricted corpus.",
      "Reopen the primary endpoint to a pilot group, drain the temporary route and verify removal of transient data.",
    ],
    extra: "Price index and embedding services, private DNS, endpoint traffic, interregional transfer, model licensing and a separately approved recovery site.",
    scenario: { name: "Add a second T4 inference VM", index: 0, value: 2, rationale: "Price another VM in the inference region. Both VMs still share a regional dependency. Budget routing, model loading and interregional transfer separately." },
  },
};
