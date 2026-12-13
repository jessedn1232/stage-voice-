import { useEffect, useState } from "react";
import type { EngineSelection } from "@shared/engines";

export type Health = EngineSelection & { ok: boolean };

export function useHealth(): Health | null {
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    let cancel = false;
    const load = () => {
      fetch("/api/health")
        .then((response) => response.json() as Promise<Health>)
        .then((data) => {
          if (!cancel) setHealth(data);
        })
        .catch(() => {
          if (!cancel) setHealth(null);
        });
    };
    load();
    const timer = window.setInterval(load, 5000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, []);
  return health;
}
