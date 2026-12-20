import { CalculatorBuilder } from "@/components/calculator/builder";
import { CUSTOMER_ID } from "@/lib/customer-terms";

export const metadata = { title: "Azure cost modeling" };

export default async function CalculatorPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const { customer } = await searchParams;
  const id = typeof customer === "string" && CUSTOMER_ID.test(customer) ? customer : "";
  return <CalculatorBuilder key={id} initialCustomer={id} />;
}
