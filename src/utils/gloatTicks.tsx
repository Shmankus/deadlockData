import type { PlayerRow } from "../types/rowTypes";

const gloatModules = import.meta.glob<{ default: string }>(
  '../assets/gloats/*.{png,jpg,jpeg,svg,webp,gif}',
  { eager: true }
);

// Creates a lookup map: { "filename": "resolved-url" }
const gloatImages: Record<string, string> = {};

for (const [path, module] of Object.entries(gloatModules)) {
  // Extracts "Abrams" from "./assets/gloats/Abrams.png"
  const fileName = path.split('/').pop()?.replace(/\.[^/.]+$/, '');
  if (fileName) {
    gloatImages[fileName] = module.default;
  }
}

interface HeroTickProps {
  x?: number;
  y?: number;
  payload?: {
    value: string;
    index?: number;
  };

  // "bottom" (default): icon hangs below an X axis tick.
  // "left": icon sits left of a Y axis tick, vertically centered (horizontal bar charts).
  side?: "right" | "left";
  size?: number;
  rows?: PlayerRow[];
  setTrackedPlayerId?: (id: number) => void;
}

export function CustomHeroTick({ x = 0, y = 0, payload, side = "right", size = 50, setTrackedPlayerId, rows }: HeroTickProps) {
  const heroName = payload?.value ?? "";
  // payload.index is the row's position in the chart's data, so it finds the right player
  // even if two players are on the same hero.
  const index = payload?.index;
  const accountId = index !== undefined ? rows?.[index]?.account_id : undefined;
  const imageSrc = gloatImages[heroName]; // Dynamically picks the image for each hero
  const imgX = side === "left" ? -size - 4 : 4;
  const imgY = side === "left" ? -size / 2 : -15  ;
  const pad = 3;

  return (
    <g transform={`translate(${x},${y})`} style={{ cursor: accountId !== undefined ? "pointer" : "default" }}>
      {imageSrc && (
        <>
          <rect
            x={imgX - pad}
            y={imgY - pad}
            width={size + pad * 2}
            height={size + pad * 2}
            rx={6}                 // rounded corners; use rx={(size + pad * 2) / 2} for a circle
            fill="#1f2937"
            stroke="#4b5563"
            strokeWidth={1}
          />
          <image
            href={imageSrc}
            x={imgX}
            y={imgY}
            width={size}
            height={size}
            onClick={() => { if (accountId !== undefined) setTrackedPlayerId?.(accountId); }}
          />
        </>
      )}
    </g>
  );
}