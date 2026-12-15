import { NavLink, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useHealth } from "../hooks/useHealth";
import { InstallPrompt } from "./InstallPrompt";
import { Mark } from "./Mark";

export function Shell({ children }: { children: ReactNode }) {
  const health = useHealth();
  const location = useLocation();
  const quiet = location.pathname.startsWith("/listen/");
  const neural = health?.voiceLabel === "Neural AI Voice" || health?.voiceLabel === "Free Live AI Voice";
  const label = health?.voiceLabel ?? "Checking voice…";

  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" end className="brand" aria-label="Vital Voice home">
          <Mark />
          <span className="wordmark">
            Vital <span className="voice">Voice</span>
          </span>
        </NavLink>
        {quiet ? null : (
          <nav className="modes" aria-label="Modes">
            <NavLink to="/host">Live Event</NavLink>
            <NavLink to="/listen">Headphones</NavLink>
            <NavLink to="/interpret">1-on-1</NavLink>
            <NavLink to="/zoom">Zoom</NavLink>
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
      <footer className="site-foot">
        <p className="foot-brand">
          <Mark />
          <span className="wordmark">
            Vital <span className="voice">Voice</span>
          </span>
        </p>
        <p>Live translation for the room</p>
      </footer>
    </div>
  );
}
