import { useEffect, useId, useRef, useState } from "react";
import { browserShareTransport, performShare, type SharePayload } from "../lib/share";

interface ShareButtonProps {
  label: string;
  payload: SharePayload | (() => SharePayload);
  variant?: "green" | "ghost";
  iconOnly?: boolean;
  testId?: string;
}

function ShareGlyph() {
  return (
    <svg className="share-glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 16V4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M8 8l4-4 4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6 12H5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7a1 1 0 0 0-1-1h-1"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ShareButton({ label, payload, variant = "green", iconOnly = false, testId }: ShareButtonProps) {
  const [notice, setNotice] = useState("");
  const [manualUrl, setManualUrl] = useState("");
  const fieldId = useId();
  const manualRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 1600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!manualUrl) return;
    manualRef.current?.focus();
    manualRef.current?.select();
  }, [manualUrl]);

  async function onShare() {
    const data = typeof payload === "function" ? payload() : payload;
    const result = await performShare(data, browserShareTransport());
    if (result.status === "copied") {
      setManualUrl("");
      setNotice("Link copied");
      return;
    }
    if (result.status === "manual") {
      setNotice("");
      setManualUrl(result.url);
      return;
    }
    setNotice("");
    setManualUrl("");
  }

  const className = ["btn", "share-btn", variant, iconOnly ? "share-icon-only" : ""].filter(Boolean).join(" ");

  return (
    <div className="share-control">
      <button
        type="button"
        className={className}
        aria-label={label}
        title={iconOnly ? label : undefined}
        data-testid={testId}
        onClick={() => void onShare()}
      >
        <ShareGlyph />
        {iconOnly ? null : <span>{label}</span>}
      </button>
      {notice ? (
        <p className="share-toast" role="status">
          {notice}
        </p>
      ) : null}
      {manualUrl ? (
        <label className="share-fallback" htmlFor={fieldId}>
          <span>Copy this link</span>
          <input
            ref={manualRef}
            id={fieldId}
            readOnly
            value={manualUrl}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      ) : null}
    </div>
  );
}
