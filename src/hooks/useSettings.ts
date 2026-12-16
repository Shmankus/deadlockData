import { useState, useEffect } from "react";

export interface AppSettings {
  defaultID: number;
}

export function useSettings<T extends object>(key: string, defaultValue: T) {
  const [settings, setSettings] = useState<T>(() => {
    const saved = localStorage.getItem(key);
    if (!saved) return defaultValue;

    try {
      return { ...defaultValue, ...JSON.parse(saved) };
    } catch {
      return defaultValue;
    }
  });

  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(settings));
  }, [key, settings]);

  return [settings, setSettings] as const;
}
