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
  };
}

export function CustomHeroTick({ x = 0, y = 0, payload }: HeroTickProps) {
  const heroName = payload?.value ?? "";
  const imageSrc = gloatImages[heroName]; // Dynamically picks the image for each hero
  return (
    <g transform={`translate(${x},${y})`}>
      {imageSrc ? (
        <image
          href={imageSrc}
          x={-25} // Centers a 24px wide image on the tick
          y={-10}   // Adds slight padding below the axis line
          width={50}
          height={50}
        />
      ) : (
        <text x={0} y={16} textAnchor="middle" fill="#666" fontSize={12}>
          {heroName}
        </text>
      )}
    </g>
  );
}