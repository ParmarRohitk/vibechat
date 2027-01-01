export type FilterSet = "women" | "men";
export type FilterTier = 1 | 2;

export type OverlayAnchor = "eye-corners" | "temples" | "forehead" | "eye-midpoint";

export type OverlaySpec = {
  asset: string;
  anchor: OverlayAnchor;
  scaleFactor: number;
  offsetYRatio: number;
  widthPx: number;
  heightPx: number;
};

export type FilterConfig = {
  id: string;
  label: string;
  set: FilterSet | null; // null only for Normal
  tier: FilterTier | 0; // 0 for Normal
  hybridFaceMask?: boolean; // true for Clean Skin (Tier 1 + Tier 2)
  thumbnail: string;
  shaderChain: readonly string[];
  overlays: readonly OverlaySpec[];
  defaultIntensity: number; // 0..100
  hasIntensitySlider: boolean;
  swatch: string; // lightweight UI preview swatch
};

/** Untouched original frame — always listed first and excluded from the 10-filter count. */
export const NORMAL_FILTER: FilterConfig = {
  id: "normal",
  label: "Normal",
  set: null,
  tier: 0,
  thumbnail: "none",
  shaderChain: ["passthrough"],
  overlays: [],
  defaultIntensity: 100,
  hasIntensitySlider: false,
  swatch: "linear-gradient(135deg, #4b5563, #1f2937)",
};

/**
 * Single catalog containing all 10 camera filters:
 * - 5 in the "For Women" preset set
 * - 5 in the "For Men" preset set
 * Set labels are purely visual groupings. Any user can select any filter;
 * gender is never detected, inferred, requested, or stored.
 */
export const FILTER_CATALOG: readonly FilterConfig[] = [
  // ── For Women (5) ──────────────────────────────────────────────────────────
  {
    id: "beauty-glow",
    label: "Beauty Glow",
    set: "women",
    tier: 1,
    thumbnail: "beauty-glow",
    shaderChain: ["soft-blur-blend", "screen-glow", "brightness-lift"],
    overlays: [],
    defaultIntensity: 65,
    hasIntensitySlider: true,
    swatch: "linear-gradient(135deg, #fde68a, #f9a8d4)",
  },
  {
    id: "rose-tint",
    label: "Rose Tint",
    set: "women",
    tier: 1,
    thumbnail: "rose-tint",
    shaderChain: ["warm-pink-grade", "lift-shadows"],
    overlays: [],
    defaultIntensity: 60,
    hasIntensitySlider: true,
    swatch: "linear-gradient(135deg, #fb7185, #fbcfe8)",
  },
  {
    id: "soft-vintage",
    label: "Soft Vintage",
    set: "women",
    tier: 1,
    thumbnail: "soft-vintage",
    shaderChain: ["fade-tones", "desaturate", "light-grain"],
    overlays: [],
    defaultIntensity: 70,
    hasIntensitySlider: true,
    swatch: "linear-gradient(135deg, #d6c5a9, #8d7f6a)",
  },
  {
    id: "sparkle-eyes",
    label: "Sparkle Eyes",
    set: "women",
    tier: 2,
    thumbnail: "/filters/sparkle-eyes.png",
    shaderChain: ["passthrough"],
    overlays: [
      {
        asset: "/filters/sparkle-eyes.png",
        anchor: "eye-corners",
        scaleFactor: 1.55,
        offsetYRatio: -0.02,
        widthPx: 160,
        heightPx: 80,
      },
    ],
    defaultIntensity: 100,
    hasIntensitySlider: false,
    swatch: "linear-gradient(135deg, #fef08a, #f472b6)",
  },
  {
    id: "bunny-ears",
    label: "Bunny Ears",
    set: "women",
    tier: 2,
    thumbnail: "/filters/bunny-ears.png",
    shaderChain: ["passthrough"],
    overlays: [
      {
        asset: "/filters/bunny-ears.png",
        anchor: "temples",
        scaleFactor: 1.45,
        offsetYRatio: -0.82,
        widthPx: 240,
        heightPx: 180,
      },
    ],
    defaultIntensity: 100,
    hasIntensitySlider: false,
    swatch: "linear-gradient(135deg, #fce7f3, #f3e8ff)",
  },

  // ── For Men (5) ────────────────────────────────────────────────────────────
  {
    id: "clean-skin",
    label: "Clean Skin",
    set: "men",
    tier: 1,
    hybridFaceMask: true,
    thumbnail: "clean-skin",
    shaderChain: ["face-mask-blur", "background-sharpen"],
    overlays: [],
    defaultIntensity: 60,
    hasIntensitySlider: true,
    swatch: "linear-gradient(135deg, #cbd5e1, #64748b)",
  },
  {
    id: "steel-contrast",
    label: "Steel Contrast",
    set: "men",
    tier: 1,
    thumbnail: "steel-contrast",
    shaderChain: ["cool-monochrome", "raised-contrast"],
    overlays: [],
    defaultIntensity: 75,
    hasIntensitySlider: true,
    swatch: "linear-gradient(135deg, #64748b, #0f172a)",
  },
  {
    id: "sport-warm",
    label: "Sport Warm",
    set: "men",
    tier: 1,
    thumbnail: "sport-warm",
    shaderChain: ["warm-grade", "vignette"],
    overlays: [],
    defaultIntensity: 70,
    hasIntensitySlider: true,
    swatch: "linear-gradient(135deg, #f59e0b, #7c2d12)",
  },
  {
    id: "classic-hat",
    label: "Classic Hat",
    set: "men",
    tier: 2,
    thumbnail: "/filters/classic-hat.png",
    shaderChain: ["passthrough"],
    overlays: [
      {
        asset: "/filters/classic-hat.png",
        anchor: "forehead",
        scaleFactor: 1.75,
        offsetYRatio: -0.62,
        widthPx: 260,
        heightPx: 140,
      },
    ],
    defaultIntensity: 100,
    hasIntensitySlider: false,
    swatch: "linear-gradient(135deg, #334155, #7f1d1d)",
  },
  {
    id: "pro-glasses",
    label: "Pro Glasses",
    set: "men",
    tier: 2,
    thumbnail: "/filters/pro-glasses.png",
    shaderChain: ["passthrough"],
    overlays: [
      {
        asset: "/filters/pro-glasses.png",
        anchor: "eye-midpoint",
        scaleFactor: 2.35,
        offsetYRatio: 0,
        widthPx: 260,
        heightPx: 90,
      },
    ],
    defaultIntensity: 100,
    hasIntensitySlider: false,
    swatch: "linear-gradient(135deg, #1e293b, #3b82f6)",
  },
];

export const WOMEN_FILTERS = FILTER_CATALOG.filter((f) => f.set === "women");
export const MEN_FILTERS = FILTER_CATALOG.filter((f) => f.set === "men");

export function getFilterById(id: string): FilterConfig {
  if (id === NORMAL_FILTER.id) return NORMAL_FILTER;
  return FILTER_CATALOG.find((f) => f.id === id) ?? NORMAL_FILTER;
}
