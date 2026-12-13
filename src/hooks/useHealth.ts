import { useEffect, useState } from "react";
import type { EngineSelection } from "@shared/engines";

export type Health = EngineSelection & { ok: boolean };

export function useHealth(): Health | null {
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    let cancel = false;
    fetch("/api/health")
      .then((response) => response.json() as Promise<Health>)
      .then((data) => {
        if (!cancel) setHealth(data);
      })
      .catch(() => {
        if (!cancel) setHealth(null);
      });
    return () => {
      cancel = true;
    };
  }, []);
  return health;
}
