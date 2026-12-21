import { byWorkload } from "./expansion";
/**
 * Baseline review notes for the public designs. Quantities refer to templateDrafts
 * at default sizing. The checks and additional purchases are recommendations.
 * The serverless API has its own extended walkthrough.
 *
 * Guidance for the reviews:
 * https://learn.microsoft.com/azure/well-architected/security/design-segmentation
 * https://learn.microsoft.com/azure/well-architected/reliability/disaster-recovery
 * https://learn.microsoft.com/azure/storage/common/storage-redundancy
 */
export const operations: Record<string, { security: string; storage: string; ha: string; dr: string }> = {
  ...byWorkload(item => item.operations),
  "private-app": {
    security: "Limit app ingress to the gateway. Use virtual network integration for outbound calls and grant the app identity access only to its SQL objects and vault secrets.",
    storage: "The SQL line covers four vCores. Size database files, backup retention and private endpoint traffic separately.",
    ha: "Three App Service workers share the gateway and database. Check zone placement and test SQL reconnection while one worker is offline.",
    dr: "Restore SQL and rebuild private DNS in an isolated network. Verify a request from the gateway through to SQL, then price a second region if the restore takes too long.",
  },
  "backup-archive": {
    security: "Separate backup writers from retention administrators. Test whether an operator who can delete source files can also erase recovery copies.",
    storage: "The baseline includes 50 TB of Cool LRS, 50 TB of Cool GRS and 500 TB of Archive LRS. Add copy operations, retrieval and archive rehydration charges.",
    ha: "Only the 50 TB Cool GRS copy includes storage in a second region. Confirm which datasets it contains and how recently the copy completed.",
    dr: "Restore a recent file from the geo copy and rehydrate a full archive sample to an online tier. Record elapsed time and validate file contents before setting recovery targets.",
  },
  "canada-dr": {
    security: "Verify the standby app identity can connect to SQL after promotion. Restrict failover privileges to the recovery team.",
    storage: "Two P30 disks support the primary app. Check whether local files need replication and price SQL data storage and backup retention in both regions.",
    ha: "Each region has two app VMs. The two-vCore SQL standby has half the primary compute, so measure replication lag under peak writes.",
    dr: "Promote the standby, redirect clients and reconcile the last committed transaction before failing back. The 500 GB transfer allowance excludes routing and temporary scale-up.",
  },
  "data-platform": {
    security: "Give the export job read access only to approved Cassandra tables and write access to its lake path. Keep analysts off the operational cluster.",
    storage: "The design allocates six P30 disks and 5 TB of Hot LRS storage. Price lake transactions and the destination for exported backups separately.",
    ha: "Three workers share the database load. Check replication and consistency settings on each keyspace, then test reads and writes with one worker unavailable.",
    dr: "The 1 TB transfer to the backup region covers data movement only. Provision a restore target, recover a partition and compare record counts and checksums.",
  },
  "ai-training": {
    security: "Give training jobs read access to approved data and a separate path for checkpoints. Restrict registry pushes to the image build pipeline.",
    storage: "The baseline holds 20 TB of training data in Hot LRS and one P30 on the scheduler. Add space for successive checkpoints and evaluation results.",
    ha: "Both H100 workers depend on one scheduler. Stop it during a test job and confirm the replacement can identify the last complete checkpoint.",
    dr: "Copy the training manifest, image and checkpoint to a recovery location. Restart a short run there and budget for transfers and replacement GPU hours.",
  },
  "ai": {
    security: "Restrict the chat identity to the pilot corpus. Check document permissions before sending passages to GPT-4o and keep restricted text out of request logs.",
    storage: "The pilot prices 500 GB of Hot LRS blobs. Index storage, conversation history and document version retention need separate estimates.",
    ha: "Two app VMs rely on one document collection and one model route. Test a VM failure and a model timeout separately, including the message shown to staff.",
    dr: "Recover the approved documents and prompt versions in a clean environment. Rerun the reference questions and budget for index rebuilding and test tokens.",
  },
  "ai-docs": {
    security: "Separate upload permissions from extraction and review. Grant the function identity access to incoming files and the results container, and restrict corrections to assigned reviewers.",
    storage: "The model allows 5 TB of Hot LRS for source blobs and 200 GB for Cosmos DB results. Add function host storage, transactions and retention beyond this working set.",
    ha: "A timeout after the result is written can trigger duplicate processing. Use a stable file and version identifier and test retrying a completed extraction.",
    dr: "Restore a batch of originals and extracted records, then rerun only missing versions. Include the extra page and token charges in the recovery exercise.",
  },
  "web-active-active": {
    security: "Apply the same firewall rules at both gateways and limit each cluster identity to its application data. Test direct access to each regional backend.",
    storage: "Each region carries 100 GB of Cosmos DB storage and 2,000 RU/s. Compare actual replication volume with the 1 TB transfer allowance.",
    ha: "Both regions each have four AKS workers and a gateway. Add global health routing and prove either cluster can serve peak traffic alone.",
    dr: "Isolate one region while both receive writes, then reconnect it. Check conflict resolution and missing updates before restoring normal traffic weights.",
  },
  "ai-copilot": {
    security: "Apply the employee’s document permissions to every search. Test that removing group membership also blocks citations from cached answers and earlier conversations.",
    storage: "Cosmos DB includes 100 GB for chat history. Track how much of the search index comes from overlapping passages and price the pipeline that refreshes them.",
    ha: "The two app workers depend on retrieval and model routing. Verify how the three search units are split between replicas and partitions before testing a replica failure.",
    dr: "Rebuild the index from approved sources and restore permissions before enabling chat. Budget for replacement search capacity, embeddings and recovery of conversation history.",
  },
  "enterprise-bom": {
    security: "Use Bastion for administration and separate identities for APIs, queue workers and database operations. Verify each worker can access only its assigned queues and data.",
    storage: "Reconcile the P20 and E10 disks bundled with VMs against the standalone disk list. The 2,048 GB Hot LRS allowance is separate from database and search volumes.",
    ha: "The B20 Redis line includes high availability. Verify the two B10 caches independently and check whether message workers can drain a backlog while a broker is offline.",
    dr: "Restore SQL and Cassandra to consistent checkpoints, then replay queued work and rebuild search. Price backup storage, a recovery cluster and the traffic to move those copies.",
  },
  "ai-search": {
    security: "Give the storefront a query-only identity. Limit index writes to the feed processor and verify that unpublished products disappear from text and vector results.",
    storage: "The estimate includes 500 GB in Cosmos DB. Measure vector and text index size against the two S2 units and add the cost of full catalogue rebuilds.",
    ha: "Two search units could be two replicas or two partitions. Confirm the layout and test a fallback to basic catalogue browsing when ranking is unavailable.",
    dr: "Recreate the index from a restored product feed, including deletions. Time the vector rebuild and budget for embedding tokens and a second search service.",
  },
  "hpc-batch": {
    security: "Scope each render worker to its input bundle and output path. Keep scheduler credentials and other customers’ frames off the Spot nodes.",
    storage: "The farm allocates 20 TB of Hot LRS for input and scratch space and 50 TB of Cool LRS for output. Add checkpoint writes and finished-frame retrieval.",
    ha: "The two schedulers need a common record of assigned frames. Test multiple Spot evictions and ensure a restarted task cannot overwrite a completed frame.",
    dr: "Recover the frame manifest and verified output in another region, then queue only unfinished work. Price data copies and regular VMs for deadlines when Spot capacity is scarce.",
  },
  "iot-streaming": {
    security: "Give every device a distinct identity and test revoking a single device. Let the stream processor read telemetry and update device state without fleet administration rights.",
    storage: "The lake holds 10 TB of Hot LRS telemetry and Cosmos DB holds 100 GB of current state. Add storage operations and any longer replay history.",
    ha: "Four IoT Hub units and six streaming units describe throughput. Simulate a reconnect storm and check that late events cannot overwrite newer device state.",
    dr: "Retain a replayable copy of readings outside the workload region. Rebuild state from the last checkpoint, compare device sequence numbers and price the secondary ingestion path.",
  },
  "ai-mlops": {
    security: "Separate training, model approval and deployment permissions. Give the endpoint identity read access only to released model files and approved images.",
    storage: "The workspace has 5 TB of Hot LRS plus a Premium registry. Measure how many model versions, datasets and evaluation artifacts must survive a rollback.",
    ha: "The endpoint estimate uses three VM equivalents. Verify the actual managed endpoint configuration and test a failed rollout with one replica unavailable.",
    dr: "Recreate the last approved endpoint from an independent copy of its model, image and configuration. Price the recovery compute and repeat the release quality checks.",
  },
  "ai-agents": {
    security: "Give each tool a narrowly scoped identity and require human approval for changes to business records. A planner request alone should never authorize a write.",
    storage: "The design allows 200 GB in Cosmos DB for agent threads. Size the audit history and completed action records separately from conversation text.",
    ha: "A single search unit and gateway route serve the workers. Interrupt a tool call after it commits and confirm a retry recognizes the completed action.",
    dr: "Restore threads alongside the action history. Reconcile unresolved requests with the external system before resuming jobs and price recovery hosting and tool calls.",
  },
  "ai-content": {
    security: "Separate drafting from publishing rights. Require a recorded screening result for each language and version before the publisher can release a translation.",
    storage: "The 50 GB allowance covers log ingestion. Add storage for source documents, translated files, human corrections and evidence of approval.",
    ha: "Two app workers depend on both translation and screening. Pause publication if either service fails and test resuming the pending language versions in order.",
    dr: "Recover the last approved source, translations and screening results together. Reprocess only missing language versions and include repeat character and review charges.",
  },
  "ecommerce": {
    security: "Permit only the checkout service to commit orders. Keep payment credentials out of the cart cache and test that a shopper cannot retrieve another session’s cart.",
    storage: "The baseline includes 200 GB of Cosmos DB catalogue data and 2 TB of Hot LRS images. Size the SQL order database and its backups separately.",
    ha: "The B10 Redis estimate includes high availability. Force a cache interruption and confirm the six checkout workers can retry a purchase without creating another SQL order.",
    dr: "Recover orders first and reconcile payment references before reopening checkout. Rebuild carts and catalogue data separately, allowing for recovery compute and image transfer.",
  },
  "ai-gpu-aks": {
    security: "Restrict inference traffic to the gateway path. Give inference pods read access to approved weights and reserve image publication for the release pipeline.",
    storage: "Hot LRS holds 2 TB of model weights alongside the Premium registry. Budget separately for transferring weights and images when a node or region is replaced.",
    ha: "Two A100 nodes serve predictions. Drain one and measure queue growth while the replacement loads weights, including the time before it can accept requests.",
    dr: "Copy a matched image and model version to the recovery site. Confirm GPU availability there and compare test outputs before directing clients to the new endpoint.",
  },
  "avd": {
    security: "Map desktop groups to entitled users and test each user’s FSLogix folder permissions. Keep Bastion administration separate from ordinary desktop access.",
    storage: "The profile share uses 2,000 GB of Azure Files Hot ZRS. Add transactions, backups and any throughput increase needed for the morning sign-in peak.",
    ha: "Twenty session hosts share the profile service. Check host placement and test 100 sign-ins with a host drained while measuring profile attach failures.",
    dr: "Build a replacement host pool from a known image and attach restored profiles. Validate identity and file access before cutover, and price standby hosts and profile copies.",
  },
  "ai-rag": {
    security: "Apply document permissions at retrieval and obtain approval before sending context to the inference region. Verify that rejected passages never enter GPU prompts or logs.",
    storage: "The source corpus uses 2 TB of Hot LRS. Add the vector index, embedding jobs and transfer between regions beyond the internet egress line.",
    ha: "Two orchestration VMs rely on a single remote inference VM. Test GPU loss and return approved search results only when the fallback meets data-handling rules.",
    dr: "Rebuild retrieval from a protected document copy in an approved region. Provision a GPU in an approved location and budget for standby capacity, private DNS and weight transfers.",
  },
  "aks-prod": {
    security: "Assign each namespace a workload identity and restrict access to Redis and persistent volumes by service. Limit node pool maintenance to cluster operators.",
    storage: "Four P30 LRS volumes hold application data, separate from the node OS disks. Add volume backups and check attachment limits during rescheduling.",
    ha: "The baseline has three system nodes, four user nodes and a highly available B10 cache. Test a node drain with a stateful pod and verify that its volume can reattach.",
    dr: "Restore the volumes to a clean cluster, redeploy workloads and warm Redis from the authoritative store. Price snapshots, a recovery cluster and registry access.",
  },
  "ai-ptu": {
    security: "Authenticate callers at API Management and restrict both model routes to the gateway identity. Apply the same tenant limits and content controls when traffic overflows.",
    storage: "The 300 GB estimate covers monthly log ingestion. Keep request IDs and token counts for reconciliation and budget separately for longer retention or prompt archives.",
    ha: "The model prices 50 provisioned units and metered GPT-4.1 overflow. Test compatibility and quota under throttling, then separately test a gateway outage.",
    dr: "Recreate gateway policies and an approved deployment outside the primary region. Confirm capacity with a traffic replay and price recovery throughput and routing separately.",
  },
  "sap-hana": {
    security: "Allow Web Dispatcher to reach only approved application listeners. Separate SAP Basis administration, database access and cluster failover permissions.",
    storage: "The HANA pair has eight P30 disks, two P40s for shared storage and 20 TB of Cool LRS backups. Validate a supported shared filesystem and price its additional components.",
    ha: "The design pairs HANA servers and central services. Verify replication, cluster fencing and enqueue recovery separately while application users submit test transactions.",
    dr: "Restore a consistent HANA backup and logs to an isolated site. Check business document totals and price remote storage, supported recovery VMs and license requirements.",
  },
  "tenant-gateway": {
    security: "Derive the tenant from validated identity claims and ignore caller-supplied billing identifiers. Limit usage exports to authorized reviewers for that tenant.",
    storage: "The estimate includes 50 GB of log ingestion and 100 GB of Cool LRS exports. Add the export job, retention beyond that volume and retrieval for billing disputes.",
    ha: "One gateway unit serves all tenants. Exhaust one tenant’s quota and check the others can still call GPT-5 mini without bypassing usage accounting.",
    dr: "Restore policies, tenant mappings and usage checkpoints to a replacement gateway. Reconcile duplicate requests before restarting billing and price the second route separately.",
  },
  "aks": {
    security: "Isolate shared application namespaces and allow only their approved services to query Elasticsearch. Reserve shard administration and snapshot deletion for search operators.",
    storage: "The AKS node estimates include OS disks. Add persistent search volumes, replica storage and an independent snapshot repository sized to the index change rate.",
    ha: "The search pool has three nodes. Verify primary and replica shard placement and ensure the remaining nodes can serve queries during a rolling upgrade.",
    dr: "Restore an index snapshot into a replacement cluster and replay changes since the snapshot. Compare search results and add recovery nodes and storage reads to the estimate.",
  },
  "dev-test": {
    security: "Restrict build identities to the development subscription and use sanitized test data. Verify a test pipeline cannot deploy to production or read production secrets.",
    storage: "Ten developer VMs include E10 disks and the lab includes 500 GB of Hot LRS test data. Add artifact storage, registry space and SQL data files.",
    ha: "Two build agents and a three-node test cluster support parallel work. Stop one agent during a build and verify the next agent can rerun it from a clean checkout.",
    dr: "Recreate the lab from versioned infrastructure and seed data, then run a sample build. Budget for retained artifacts and rebuild hours if the lab has a recovery deadline.",
  },
  "landing-zone": {
    security: "Separate rights to change firewall policy, administer Bastion and review logs. Confirm a spoke owner cannot bypass inspection by changing a route.",
    storage: "The hub budget covers 300 GB of Log Analytics ingestion. Add extended retention, export storage and any separate archive for network investigations.",
    ha: "The two site connections share a VpnGw2AZ gateway. Test a tunnel loss at each site and check whether an alternate path still passes through inspection.",
    dr: "Rebuild hub routes, firewall policy and DNS in a test region. Verify both sites can reach a spoke and price a second gateway, firewall and peering separately.",
  },
  "sql-ag": {
    security: "Restrict replication traffic to the two SQL hosts. Allow application identities to connect through the listener and separate backup access from database administration.",
    storage: "Each replica has two P30 data disks and one P20 log disk. The baseline includes 2 TB of Cool ZRS backups, with OS disks and restore operations priced separately.",
    ha: "Both replicas are in the same region on different subnets. Configure quorum and test listener reconnection after a primary failure, then reconcile acknowledged writes.",
    dr: "Keep a separate regional copy of the backup chain. Restore to a chosen transaction time, validate data with the application and price the recovery host and SQL licensing.",
  },
  "ai-vision": {
    security: "Allow cameras to submit frames without reading the lake. Scope preprocessing workers to assigned image paths and keep access tokens out of event payloads.",
    storage: "The design allows 20 TB of Hot LRS image and video storage. Add read and write transactions, inference results and event ingress volume.",
    ha: "Four preprocessing nodes feed two A100 nodes. Pause one GPU worker and track the oldest pending frame to see whether the queue stays within the processing deadline.",
    dr: "Replicate retained frames and their processing checkpoints. Replay missing frame IDs on a replacement GPU pool and budget for copies, event traffic and recovery compute.",
  },
  "three-tier": {
    security: "Expose only the gateway to clients. Allow the web subnet to call the application tier and grant database access solely to the application identity.",
    storage: "The baseline includes two P20 application disks and two P30 data disks. Azure SQL storage and backup capacity require a separate estimate.",
    ha: "The SQL price includes zone redundancy. Confirm the two web VMs and two application VMs span failure boundaries and add internal load balancing where required.",
    dr: "Recover SQL in another region, redeploy both VM tiers and test a complete write through the gateway. Price recovery data copies, standby capacity and traffic routing.",
  },
  "ai-contact-center": {
    security: "Check recording consent before capturing audio. Restrict transcript and summary access to assigned staff and remove sensitive fields before model processing.",
    storage: "Cosmos DB includes 100 GB for call records. Size audio recordings, retained transcripts and deletion workflows separately using minutes retained per call.",
    ha: "Voice calls depend on a carrier and session border controllers outside the estimate. Interrupt transcription and check that agents can continue the conversation without suggestions.",
    dr: "Test a replacement inbound route with the carrier and restore call records by call ID. Add alternate telephony infrastructure and replay costs for unfinished summaries.",
  },
  "web-postgres": {
    security: "Restrict PostgreSQL connections to the app network. Give the application role only the data permissions it needs and run schema migrations under a separate identity.",
    storage: "The two Linux VMs each have a 256 GiB Premium SSD v2 disk. Price PostgreSQL data storage and backup growth independently of the four-vCore compute line.",
    ha: "The load balancer can send requests to either app VM. A database standby is outside the estimate, so test connection recovery and price the required PostgreSQL HA option.",
    dr: "Restore PostgreSQL to a separate server, reconnect the app and verify recent transactions. Include restore storage and a second regional copy if local recovery is insufficient.",
  },
  "windows-migration": {
    security: "Use Bastion for privileged access. Validate directory group membership, file permissions and SQL authorization with a pilot user before switching production traffic.",
    storage: "Four E40 disks serve file shares and four P30s support SQL. Size temporary migration copies, backup retention and growth from measured source usage.",
    ha: "The baseline pairs domain controllers and file servers but prices one SQL VM. Verify file replication and budget for another SQL replica if the outage window requires it.",
    dr: "Rehearse rollback with a defined write cutoff, then verify sign-in, shared files and the last committed SQL transaction. Add source overlap and restore tooling to the budget.",
  },
};
