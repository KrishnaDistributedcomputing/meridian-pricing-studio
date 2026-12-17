import Link from "next/link";
import { getVmSpec, SHARED_SIZE_EXAMPLES } from "@/lib/vm/specs";

export function SharedSizeLinks() {
  return (
    <div className="sku-links">
      {SHARED_SIZE_EXAMPLES.map((sku) => {
        const spec = getVmSpec(sku);
        return (
          <Link key={sku} href={`/vm/${encodeURIComponent(sku)}`}>
            {sku.replace(/^Standard_/, "").replace(/_/g, " ")}
            <span>{spec.seriesTag}</span>
          </Link>
        );
      })}
    </div>
  );
}
