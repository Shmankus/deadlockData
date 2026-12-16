export function mapRangeToHex(
  value: number,
  minVal: number,
  maxVal: number,
  startHex: string,
  endHex: string
): string {
  const ratio =
    maxVal === minVal
      ? 0
      : (Math.min(Math.max(value, minVal), maxVal) - minVal) / (maxVal - minVal);
  const hexToRgb = (hex: string): [number, number, number] => {
    const clean = hex.replace(/^#/, '');
    const full = clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean;
    const num = parseInt(full, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  };
  const [r1, g1, b1] = hexToRgb(startHex);
  const [r2, g2, b2] = hexToRgb(endHex);
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  const r = toHex(r1 + ratio * (r2 - r1));
  const g = toHex(g1 + ratio * (g2 - g1));
  const b = toHex(b1 + ratio * (b2 - b1));
  return `#${r}${g}${b}`;
}

export function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);

  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}


// gloat images

export const gloatModules = import.meta.glob<{ default: string }>(
  '../assets/gloats/*.{png,jpg,jpeg,svg,webp,gif}',
  { eager: true }
);

// Creates a lookup map: { "filename": "resolved-url" }
export const gloatImages: Record<string, string> = {};

for (const [path, module] of Object.entries(gloatModules)) {
  // Extracts "Abrams" from "./assets/gloats/Abrams.png"
  const fileName = path.split('/').pop()?.replace(/\.[^/.]+$/, '');
  if (fileName) {
    gloatImages[fileName] = module.default;
  }
}

export function dateToTimestamp(dateString: string): number | null {
    if (!dateString) return null;
    const date = new Date(dateString);
    // Check for invalid date
    if (isNaN(date.getTime())) return null;
    return Math.floor(date.getTime() / 1000);
}

export function timestampToDate(timestamp: number | null): string | null {
  if (timestamp === null || timestamp === undefined) return null;
  
  const date = new Date(timestamp * 1000);
  
  // Check for invalid date
  if (isNaN(date.getTime())) return null;
  
  return date.toISOString();
}

export function bytesToMb(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(2);
}

export function bytesToGb(bytes: number): string {
  return (bytes / 1024 / 1024 / 1024).toFixed(2);
}

