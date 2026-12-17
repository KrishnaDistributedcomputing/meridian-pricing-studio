import { redirect } from "next/navigation";

export default function TeamsRoute() {
  redirect("/admin?tab=teams");
}
