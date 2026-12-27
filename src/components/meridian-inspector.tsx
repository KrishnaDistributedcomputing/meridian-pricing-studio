import { useEffect, useRef } from "react";
import { designUrl, exampleCurrency } from "@/lib/cost-models/walkthrough";
import type { CurrencyCode } from "@/lib/pricing/types";
import Link from "next/link";
import { scenarios, serviceRates, workflowTarget } from "@/lib/meridian-workflow";
import { trafficMarker, type Connection, type ServiceInfo, type Topology } from "./meridian-topologies";
import styles from "./meridian-flow.module.css";

export type Selection = ServiceInfo | Connection;

export function connectionName(nodes: ServiceInfo[], route: Connection) {
  return nodes.find(n => n.id === route.from)!.label + " → " + nodes.find(n => n.id === route.to)!.label;
}

// The circuit's peering zone and provider quote are independent of the gateway region.
function serviceAction(model: string, node: ServiceInfo) {
  if (node.action) return node.action;
  const id = scenarios.find(item => item.id === model)?.id;
  if (!id) return { href: "/architectures/" + model + "#costs", text: "Review charges" };
  switch (node.kind) {
    case "site":
    case "circuit": return { href: "/architectures/expressroute#provider-costs", text: "Review provider costs" };
    case "users": return { href: "/avd", text: "Model desktop costs" };
    case "entra": return { href: "/avd#avd-identity", text: "Review identity requirements" };
    case "broker": return { href: "/avd#avd-architecture", text: "Explore the desktop design" };
    case "client": return id === "serverless-api"
      ? { href: "/architectures/serverless-api#serverless-guide", text: "Review API sizing" }
      : { href: workflowTarget("estimate", id), text: "Open this public example" };
    default: {
      const services: Record<string, string> = {
        kubernetes: node.id === "system" ? "Azure Kubernetes Service" : "Virtual Machines",
        redis: "Redis Cache", disk: "Storage", sql: "SQL Database", gpu: "Virtual Machines", private: "Virtual Network",
        gateway: "ExpressRoute", vnet: "Virtual Network", hosts: "Virtual Machines",
        files: "Storage", blob: "Storage", logs: "Log Analytics", api: "API Management",
        functions: "Functions", cosmos: "Azure Cosmos DB", events: "Event Hubs",
      };
      const service = services[node.kind];
      if (!service) return { href: workflowTarget("design", id), text: "Review the design" };
      const region = node.kind === "gpu" ? "eastus" : node.kind === "private" ? "global" :
        id === "canada-dr" && (node.id === "standby" || node.id === "secondary") ? "canadaeast" : undefined;
      const label = node.kind === "redis" ? "Managed Redis" : service;
      return { href: serviceRates(id, service, region), text: "View " + label + " rates" };
    }
  }
}

type InspectorProps = {
  id: string;
  graph: Topology;
  location: string;
  currency: CurrencyCode;
  selection: Selection;
  onExplore: (item: Selection) => void;
  onDismiss: () => void;
  stepNumber: number;
  compact: boolean;
};

export function Inspector({ id, graph, location, currency, selection, onExplore, onDismiss, stepNumber, compact }: InspectorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const { nodes, connections } = graph;
  const service = "id" in selection;
  const position = nodes.findIndex(node => node === selection);
  const context = position >= 0 ? "Traffic " + trafficMarker(nodes[position], position)
    : service ? "Supporting service" : "Traffic flow";
  const title = service ? selection.label : connectionName(nodes, selection);
  const action = service ? serviceAction(id, selection) :
    { href: "/architectures/" + id, text: "Explore the full architecture" };
  const href = action.href.startsWith("/architectures/"+id) && exampleCurrency(id)
    ? action.href.replace("/architectures/"+id,designUrl(id,currency))
    : action.href.replace(/currency=[A-Z]{3}/,"currency="+currency);
  const related = service ? connections.filter(c => c.from === selection.id || c.to === selection.id) :
    [selection.from, selection.to].map(key => nodes.find(n => n.id === key)!);

  useEffect(() => {
    const sheet = dialog.current;
    sheet?.showModal();
    return () => sheet?.close();
  }, [compact]);

  useEffect(() => {
    back.current?.focus({ preventScroll: true });
    if (dialog.current) dialog.current.scrollTop = 0;
    else back.current?.scrollIntoView({ block: "nearest" });
  }, [compact, selection]);

  const content = (
    <>
      <button type="button" className={styles.return} ref={back} onClick={onDismiss}>
        <span aria-hidden="true">← </span>{compact ? "Back to diagram" : "Back to step " + stepNumber}
      </button>
      <div aria-live="polite" aria-atomic="true">
        <div className={styles.progress}>{context} · {location}</div>
        <h2>{title}</h2>
        <p>{selection.role}</p>
        <div className={styles.cost}><strong>What to cost</strong>{selection.cost.replace(/\b(?:USD|CAD|EUR)\b/g,currency)}</div>
      </div>
      <Link prefetch={false} className={styles.inspectLink} href={href}>{action.text} <span aria-hidden="true">→</span></Link>
      {related.length > 0 && <h3>{service ? "Trace a connection" : "Explore either component"}</h3>}
      <div className={styles.related}>
        {related.map(item => (
          <button key={"id" in item ? item.id : item.from + "-" + item.to} type="button" onClick={() => onExplore(item)}>
            {"id" in item ? item.label : (
              "id" in selection && item.from === selection.id
                ? "To " + nodes.find(n => n.id === item.to)!.label
                : "From " + nodes.find(n => n.id === item.from)!.label
            )}
          </button>
        ))}
      </div>
    </>
  );

  const label = service ? "Component details" : "Connection details";
  return compact ? (
    <dialog className={styles.sheet} ref={dialog} aria-label={label}
      onCancel={event => { event.preventDefault(); onDismiss(); }}
      onClick={event => { if (event.target === event.currentTarget) onDismiss(); }}>
      <div className={styles.panel}>{content}</div>
    </dialog>
  ) : <section className={styles.panel} aria-label={label}>{content}</section>;
}
