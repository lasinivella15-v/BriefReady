import { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyTextButtonProps {
  content: string;
  sectionLabel: string;
  className?: string;
}

type CopyState = "idle" | "copying" | "copied" | "error";

export default function CopyTextButton({
  content,
  sectionLabel,
  className = "",
}: CopyTextButtonProps) {
  const [copyState, setCopyState] = useState<CopyState>("idle");

  async function copyContent() {
    setCopyState("copying");
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API is unavailable.");
      }
      await navigator.clipboard.writeText(content);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  }

  return (
    <span className={`br-copy-action ${className}`.trim()}>
      <button
        type="button"
        className="br-btn br-btn-secondary br-btn-sm br-copy-button"
        onClick={() => void copyContent()}
        disabled={copyState === "copying" || content.length === 0}
        aria-label={`Copy ${sectionLabel}`}
        aria-busy={copyState === "copying"}
      >
        {copyState === "copied" ? (
          <Check size={15} aria-hidden="true" />
        ) : (
          <Copy size={15} aria-hidden="true" />
        )}
        {copyState === "copying" ? "Copying…" : "Copy"}
      </button>
      {copyState === "copied" && (
        <span className="br-copy-feedback" role="status">
          {sectionLabel} copied to clipboard.
        </span>
      )}
      {copyState === "error" && (
        <span className="br-copy-feedback br-copy-feedback-error" role="alert">
          Clipboard access failed. Check browser permissions and try again.
        </span>
      )}
    </span>
  );
}
