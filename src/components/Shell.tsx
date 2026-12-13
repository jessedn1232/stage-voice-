import { NavLink, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useHealth } from "../hooks/useHealth";
import { InstallPrompt } from "./InstallPrompt";

export function Shell({ children }: { children: ReactNode }) {
  const health = useHealth();
  const location = useLocation();
  const quiet = location.pathname.startsWith("/listen/");
  const neural = health?.voiceLabel === "Neural AI Voice" || health?.voiceLabel === "Free Live AI Voice";
  const label = health?.voiceLabel ?? "Checking voice…";

  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" end className="brand" aria-label="StageVoice home">
          <span className="mark" aria-hidden />
          <span>
            Stage<span>Voice</span>
          </span>
        </NavLink>
        {quiet ? null : (
          <nav className="modes" aria-label="Modes">
            <NavLink to="/host">Live event</NavLink>
            <NavLink to="/listen">Headphones</NavLink>
            <NavLink to="/interpret">1-on-1</NavLink>
          </nav>
        )}
        <p
          className={neural ? "badge neural" : "badge fallback"}
          data-testid="voice-badge"
          title={
            health
              ? `Translation ${health.translationEngine}. Voice ${health.voiceEngine}.`
              : "Waiting for the server"
          }
        >
          <i aria-hidden />
          {label}
        </p>
      </header>
      <InstallPrompt />
      <main>{children}</main>
    </div>
  );
}
