import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Meridian — Azure Pricing Calculator & FinOps Studio";

const services = [
  { left: 85, top: 115, color: "#42dbec" },
  { left: 230, top: 201, color: "#58b7ff" },
  { left: 375, top: 115, color: "#a998ff" },
  { left: 375, top: 287, color: "#44e2c1" },
  { left: 85, top: 287, color: "#7bb4ff" },
];

export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{
      width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between",
      padding: 68, background: "linear-gradient(125deg, #0d2039 0%, #0e304e 60%, #0b4574 100%)",
      color: "#f4f7fb", fontFamily: "sans-serif",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 36, fontWeight: 700 }}>
        <svg width="50" height="50" viewBox="0 0 32 32" fill="none">
          <rect width="32" height="32" rx="8" fill="#174263" />
          <path d="M7 23Q16 1 25 23" stroke="#8ad8ff" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="16" cy="11.5" r="3" fill="#54e4d5" />
        </svg>
        Meridian
      </div>
      <div style={{ display: "flex", flexDirection: "column", fontSize: 69, fontWeight: 700, letterSpacing: -2, lineHeight: 1.12 }}>
        <div>What will your</div>
        <div style={{ color: "#78ceff" }}>Azure design</div>
        <div>cost?</div>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 25, color: "#bdd6f2" }}>
        <div>Azure pricing and FinOps studio</div>
        <div>pricing.azuretools.wiki</div>
      </div>
      <svg width="500" height="435" viewBox="0 0 460 400" style={{ position: "absolute", top: 95, right: 56 }}>
        <path d="M85 115L375 287M85 287L375 115" stroke="#72cafa" strokeWidth="4" fill="none" />
        {services.map(({ left, top, color }) => (
          <g key={color} transform={`translate(${left} ${top})`} fill={color}>
            <path d="M-68 0L0-37L68 0V12L0 49L-68 12Z" fill="#0c2142" stroke={color} strokeWidth="2" />
            <path d="M-68 0L0 37L68 0" fill="none" stroke={color} strokeWidth="2" />
            <path d="M-38 -43L0-64L38-43L0-22Z" />
            <path d="M-38 -43L0-22V19L-38-2Z" fillOpacity=".8" />
            <path d="M0-22L38-43V-2L0 19Z" fillOpacity=".45" />
          </g>
        ))}
      </svg>
    </div>,
    size,
  );
}
