import { useId, useRef, useState } from "react";

interface CopyCommandBoxProps {
  command: string;
  label?: string;
}

let lastAnnouncement = "";

export default function CopyCommandBox({
  command,
  label = "Copy launch command",
}: CopyCommandBoxProps) {
  const codeId = useId();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<{
    text: string;
    visible: boolean;
    failed: boolean;
  }>({ text: "", visible: false, failed: false });

  const handleCopy = async () => {
    if (timerRef.current) clearTimeout(timerRef.current);

    let ok = false;
    try {
      await navigator.clipboard.writeText(command);
      ok = true;
    } catch {
      ok = false;
    }

    let msg = ok ? "Copied" : "Copy failed";
    // Avoid VoiceOver skipping identical consecutive live-region announcements
    if (msg === lastAnnouncement) msg += "\u00A0";
    lastAnnouncement = msg;

    setStatus({ text: msg, visible: true, failed: !ok });
    timerRef.current = setTimeout(() => {
      setStatus({ text: "", visible: false, failed: false });
    }, 2000);
  };

  return (
    <div className="lm-codebox">
      <pre tabIndex={0}>
        <code id={codeId}>{command}</code>
      </pre>
      <span className="lm-copy-wrap">
        <button
          type="button"
          className="lm-copy-btn"
          aria-label={label}
          onClick={handleCopy}
        >
          Copy
        </button>
        <span
          className="lm-copy-status"
          role="status"
          data-visible={status.visible ? "true" : "false"}
          data-failed={status.failed ? "true" : "false"}
        >
          {status.text}
        </span>
      </span>
    </div>
  );
}
