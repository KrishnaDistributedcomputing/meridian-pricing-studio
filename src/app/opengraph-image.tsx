import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Meridian — Azure Pricing Calculator & FinOps Studio";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          background: "linear-gradient(145deg, #102033 0%, #0b3a5b 55%, #0078D4 140%)",
          color: "#f4f7fb",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 22, letterSpacing: 3, color: "#7EBFEE" }}>AZURETOOLS.WIKI</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.05, maxWidth: 900 }}>Meridian</div>
          <div style={{ fontSize: 32, color: "#d6e6f5" }}>Azure Pricing Calculator & FinOps Studio</div>
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#b7d7ef" }}>pricing.azuretools.wiki · Live Azure Retail Prices</div>
      </div>
    ),
    { ...size },
  );
}
