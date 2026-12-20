import type { Metadata } from "next";
import { IBM_Plex_Sans, Inter, Roboto } from "next/font/google";
import { SITE_NAME, SITE_URL } from "@/lib/agent/site";
import { DisplayProvider } from "@/components/display-provider";
import "./globals.css";

// The default UI font is the system font. These three are optional choices under Settings → Appearance,
// so they are not preloaded: a browser downloads one only after someone picks it.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap", preload: false });
const plex = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex", display: "swap", preload: false });
const roboto = Roboto({ subsets: ["latin"], weight: ["400", "500", "700"], variable: "--font-roboto", display: "swap", preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_NAME, template: "%s" },
  description: "Enterprise Azure what-if sheets priced from Microsoft's Retail Prices API. Compare pay as you go, reservations, and savings plans across regions.",
  applicationName: "Meridian",
  openGraph: {
    type: "website",
    siteName: "Meridian",
    title: SITE_NAME,
    description: "Price Azure estates from Microsoft's public Retail Prices API.",
    url: SITE_URL,
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: SITE_NAME }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${plex.variable} ${roboto.variable}`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var root=document.documentElement;var theme=localStorage.getItem("meridian-theme");if(theme==="dark")root.setAttribute("data-theme","dark");var raw=localStorage.getItem("meridian-appearance");if(raw){var a=JSON.parse(raw);if(a.fontFamily)root.style.setProperty("--font-sans",a.fontFamily);if(a.sizePx)root.style.setProperty("--ui-font-size",a.sizePx);if(a.pad)root.style.setProperty("--ui-pad",a.pad);if(a.accentHex)root.style.setProperty("--accent",a.accentHex);}}catch(e){}`,
          }}
        />
      </head>
      <body>
        <DisplayProvider>{children}</DisplayProvider>
      </body>
    </html>
  );
}
