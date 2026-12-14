export interface SharePayload {
  title: string;
  text: string;
  url: string;
}

export interface ShareFields {
  title?: string;
  text?: string;
  url?: string;
}

export type ShareResult =
  | { status: "shared" }
  | { status: "copied" }
  | { status: "cancelled" }
  | { status: "manual"; url: string };

export interface ShareTransport {
  share?: (data: ShareFields) => Promise<void>;
  canShare?: (data: ShareFields) => boolean;
  writeText?: (value: string) => Promise<void>;
  prompt?: (message: string, value?: string) => string | null;
}

export function listenerUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}/listen/${code}`;
}

export function appShare(origin: string): SharePayload {
  return {
    title: "Vital Voice",
    text: "Live AI voice translation for events — open on your phone",
    url: origin.replace(/\/+$/, ""),
  };
}

export function roomShare(origin: string, code: string): SharePayload {
  return {
    title: "Vital Voice",
    text: `Join the live translation — room ${code}`,
    url: listenerUrl(origin, code),
  };
}

export function isAbortError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("name" in error)) return false;
  return (error as { name: unknown }).name === "AbortError";
}

function shareOptions(payload: SharePayload): ShareFields[] {
  return [
    { title: payload.title, text: payload.text, url: payload.url },
    { text: payload.text, url: payload.url },
    { title: payload.title, url: payload.url },
    { url: payload.url },
    { text: `${payload.text} ${payload.url}`.trim() },
  ];
}

export function chooseShareData(payload: SharePayload, canShare?: (data: ShareFields) => boolean): ShareFields | null {
  const options = shareOptions(payload);
  const full = options[0];
  if (!full) return null;
  if (!canShare) return full;
  for (const option of options) {
    try {
      if (canShare(option)) return option;
    } catch {
      // A throwing canShare check is the same as "this payload is not shareable".
    }
  }
  return null;
}

export async function performShare(payload: SharePayload, transport: ShareTransport): Promise<ShareResult> {
  if (transport.share) {
    const data = chooseShareData(payload, transport.canShare);
    if (data) {
      try {
        await transport.share(data);
        return { status: "shared" };
      } catch (error) {
        // Closing the share sheet is not a failure and must not copy the link.
        if (isAbortError(error)) return { status: "cancelled" };
      }
    }
  }

  if (transport.writeText) {
    try {
      await transport.writeText(payload.url);
      return { status: "copied" };
    } catch {
      // Clipboard can be denied outside a secure context or without permission.
    }
  }

  if (transport.prompt) {
    try {
      transport.prompt("Copy this link:", payload.url);
    } catch {
      // A blocked prompt still leaves the link in the selectable field.
    }
  }

  return { status: "manual", url: payload.url };
}

export function browserShareTransport(): ShareTransport {
  if (typeof navigator === "undefined") return {};
  const share = navigator.share;
  const canShare = navigator.canShare;
  const clipboard = navigator.clipboard;
  return {
    share: typeof share === "function" ? (data) => share.call(navigator, data) : undefined,
    canShare: typeof canShare === "function" ? (data) => canShare.call(navigator, data) : undefined,
    writeText:
      clipboard && typeof clipboard.writeText === "function"
        ? (value) => clipboard.writeText(value)
        : undefined,
    prompt:
      typeof window !== "undefined" && typeof window.prompt === "function"
        ? (message, value) => window.prompt(message, value)
        : undefined,
  };
}
