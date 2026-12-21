import { CalculatorBuilder } from "@/components/calculator/builder";
import { CUSTOMER_ID } from "@/lib/customer-terms";

export const metadata = { title: "Azure cost modeling" };

export default async function CalculatorPage({ searchParams }: { searchParams: Promise<{ customer?: string; demo?: string; design?: string }> }) {
  const { customer, demo, design } = await searchParams;
  const id = typeof customer === "string" && CUSTOMER_ID.test(customer) ? customer : "";
  const initialDesign = typeof design === "string" && /^[a-z0-9-]{1,60}$/.test(design) ? design : "";
  return <CalculatorBuilder initialDesign={initialDesign} key={id + (demo === "1" ? "-demo" : "") + initialDesign} initialCustomer={id} startDemo={demo === "1"} />;
}
