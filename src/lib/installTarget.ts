export const INSTALL_DISMISS_KEY = "vital-voice-install-dismissed";

export type InstallOffer = "hidden" | "native" | "ios";

export function isStandaloneMode(displayModeStandalone: boolean, navigatorStandalone: boolean | undefined): boolean {
  return displayModeStandalone || navigatorStandalone === true;
}

export function isIosDevice(userAgent: string, platform: string, maxTouchPoints: number): boolean {
  if (/iPad|iPhone|iPod/.test(userAgent)) return true;
  // iPadOS 13+ uses a desktop Macintosh user agent. Touch points separate it from a Mac.
  return (
    platform === "MacIntel" &&
    maxTouchPoints > 1 &&
    /Safari/i.test(userAgent) &&
    !/Chrome|CriOS|FxiOS|EdgiOS/.test(userAgent)
  );
}

export function isIosSafari(userAgent: string, platform: string, maxTouchPoints: number): boolean {
  if (!isIosDevice(userAgent, platform, maxTouchPoints)) return false;
  if (/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|OPT\//.test(userAgent)) return false;
  return /Safari/i.test(userAgent);
}

export function installOffer(input: {
  standalone: boolean;
  dismissed: boolean;
  hasNativePrompt: boolean;
  ios: boolean;
}): InstallOffer {
  if (input.standalone || input.dismissed) return "hidden";
  if (input.hasNativePrompt) return "native";
  if (input.ios) return "ios";
  return "hidden";
}
