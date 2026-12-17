export const APPEARANCE_KEY = "meridian-appearance";

export const FONTS = {
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  segoe: '"Segoe UI", system-ui, sans-serif',
  inter: 'var(--font-inter), Inter, system-ui, sans-serif',
  plex: 'var(--font-plex), "IBM Plex Sans", system-ui, sans-serif',
  roboto: 'var(--font-roboto), Roboto, system-ui, sans-serif',
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
} as const;

export const SIZES = {
  compact: "13px",
  default: "14px",
  comfortable: "15px",
  large: "16px",
} as const;

export const DENSITY = {
  compact: "10px",
  default: "16px",
  comfortable: "22px",
} as const;

export const ACCENTS = {
  azure: "#0078D4",
  bootstrap: "#0d6efd",
} as const;

export type FontChoice = keyof typeof FONTS;
export type SizeChoice = keyof typeof SIZES;
export type DensityChoice = keyof typeof DENSITY;
export type AccentChoice = keyof typeof ACCENTS;

export type Appearance = {
  font: FontChoice;
  size: SizeChoice;
  density: DensityChoice;
  accent: AccentChoice;
};

export const DEFAULT_APPEARANCE: Appearance = {
  font: "system",
  size: "default",
  density: "default",
  accent: "azure",
};

export function readAppearance(): Appearance {
  if (typeof localStorage === "undefined") return DEFAULT_APPEARANCE;
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<Appearance>;
    return {
      font: parsed.font && parsed.font in FONTS ? parsed.font : DEFAULT_APPEARANCE.font,
      size: parsed.size && parsed.size in SIZES ? parsed.size : DEFAULT_APPEARANCE.size,
      density: parsed.density && parsed.density in DENSITY ? parsed.density : DEFAULT_APPEARANCE.density,
      accent: parsed.accent && parsed.accent in ACCENTS ? parsed.accent : DEFAULT_APPEARANCE.accent,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function applyAppearance(value: Appearance) {
  const root = document.documentElement;
  root.style.setProperty("--font-sans", FONTS[value.font]);
  root.style.setProperty("--ui-font-size", SIZES[value.size]);
  root.style.setProperty("--ui-pad", DENSITY[value.density]);
  root.style.setProperty("--accent", ACCENTS[value.accent]);
  localStorage.setItem(
    APPEARANCE_KEY,
    JSON.stringify({
      ...value,
      fontFamily: FONTS[value.font],
      sizePx: SIZES[value.size],
      pad: DENSITY[value.density],
      accentHex: ACCENTS[value.accent],
    }),
  );
}
