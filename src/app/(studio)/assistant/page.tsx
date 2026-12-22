import { Assistant } from "./assistant";
import { Activity } from "./records";
import { planningExamples } from "./examples";

export const metadata = { title: "Ask Meridian · Azure planning" };

export default async function AssistantPage({ searchParams }: {
  searchParams: Promise<{ tab?: string; prompt?: string | string[]; example?: string | string[] }>;
}) {
  const params=await searchParams;
  // Deep links can populate a draft question. Only a deliberate submit starts a run.
  const prompt=params.example!==undefined
    ? planningExamples.find(item=>item.id===params.example)?.prompt ?? ""
    : typeof params.prompt==="string" ? params.prompt.slice(0,1200) : "";
  return params.tab === "activity" ? <Activity /> : <Assistant key={prompt} initialPrompt={prompt} />;
}
