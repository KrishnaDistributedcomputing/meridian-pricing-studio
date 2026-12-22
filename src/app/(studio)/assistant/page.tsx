import { Assistant } from "./assistant";
import { Activity } from "./records";

export const metadata = { title: "Ask Meridian · Azure planning" };

export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return (await searchParams).tab === "activity" ? <Activity /> : <Assistant />;
}
