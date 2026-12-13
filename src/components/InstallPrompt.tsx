import { useEffect, useState } from "react";
import {
  INSTALL_DISMISS_KEY,
  installOffer,
  isIosDevice,
  isIosSafari,
  isStandaloneMode,
} from "../lib/installTarget";
import { Mark } from "./Mark";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function readStandalone(): boolean {
  const display = window.matchMedia("(display-mode: standalone)").matches;
  const nav = (navigator as Navigator & { standalone?: boolean }).standalone;
  return isStandaloneMode(display, nav);
}

function readDismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export function InstallPrompt() {
  const [standalone, setStandalone] = useState(readStandalone);
  const [dismissed, setDismissed] = useState(readDismissed);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [guide, setGuide] = useState(false);
  const ios = isIosDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
  const safari = isIosSafari(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
  const offer = installOffer({
    standalone,
    dismissed,
    hasNativePrompt: promptEvent !== null,
    ios,
  });

  useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const onMode = () => setStandalone(readStandalone());
    media.addEventListener?.("change", onMode);

    const onPrompt = (event: Event) => {
      if (readStandalone() || readDismissed()) return;
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setPromptEvent(null);
      setStandalone(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      media.removeEventListener?.("change", onMode);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (offer === "hidden") return null;

  async function onInstall() {
    if (!promptEvent) {
      setGuide((open) => !open);
      return;
    }
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      setPromptEvent(null);
      if (choice.outcome === "accepted") setStandalone(true);
    } catch {
      setPromptEvent(null);
    }
  }

  function dismiss() {
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, "1");
    } catch {
      // Private mode can refuse storage. Hiding for this visit is enough.
    }
    setDismissed(true);
  }

  return (
    <aside className="install-banner" data-testid="install-banner">
      <Mark />
      <p className="install-copy">
        <strong>Install Vital Voice</strong>
        <span>Keep live translation one tap from your home screen.</span>
      </p>
      <button
        type="button"
        className="btn green"
        data-testid="install-action"
        aria-expanded={offer === "ios" ? guide : undefined}
        aria-controls={offer === "ios" && guide ? "install-guide" : undefined}
        onClick={() => void onInstall()}
      >
        {offer === "native" ? "Install App" : "Add to Home Screen"}
      </button>
      <button type="button" className="install-dismiss" data-testid="install-dismiss" aria-label="Dismiss install prompt" onClick={dismiss}>
        <span aria-hidden>×</span>
      </button>
      {offer === "ios" && guide ? (
        <div className="install-guide" id="install-guide" data-testid="install-guide">
          {safari ? null : <p className="install-safari">Open this page in Safari.</p>}
          <ol aria-label="Tap Share → Add to Home Screen">
            <li>
              <span>1</span> Tap Share
            </li>
            <li>
              <span>2</span> Add to Home Screen
            </li>
          </ol>
        </div>
      ) : null}
    </aside>
  );
}
