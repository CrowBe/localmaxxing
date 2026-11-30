import { useEffect, useState } from "react";
import {
  GLOBAL_WEBMCP_TOOL_NAMES,
  detectWebMcp,
  registerGlobalLocalMaxxingWebMcpTools,
  type WebMcpSurface,
} from "../lib/webmcp";

export default function WebMcpStatusCard() {
  const [status, setStatus] = useState<{
    checked: boolean;
    available: boolean;
    surface: WebMcpSurface;
    registered: string[];
  }>({
    checked: false,
    available: false,
    surface: null,
    registered: [],
  });

  useEffect(() => {
    let active = true;
    const initial = detectWebMcp();
    if (!initial.available) {
      setStatus({
        checked: true,
        available: false,
        surface: null,
        registered: [],
      });
      return;
    }

    void registerGlobalLocalMaxxingWebMcpTools().then((res) => {
      if (!active) return;
      setStatus({
        checked: true,
        available: res.available,
        surface: res.surface,
        registered: res.registered,
      });
    });

    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="not-content lm-workbench" aria-label="WebMCP Browser Support Status">
      <div className="lm-wb-head">
        <div>
          <h3 className="lm-wb-title">WebMCP Live Browser Status</h3>
          <p className="lm-wb-sub">
            Zero-config browser-native tool registration via{" "}
            <code>document.modelContext</code> (W3C / Chrome 150+) with{" "}
            <code>navigator.modelContext</code> fallback.
          </p>
        </div>
        <span
          className={`lm-status ${
            !status.checked
              ? "lm-status-info"
              : status.available
                ? "lm-status-ok"
                : "lm-status-warn"
          }`}
        >
          {!status.checked
            ? "Detecting..."
            : status.available
              ? `Active (${status.surface})`
              : "Not exposed in this browser"}
        </span>
      </div>

      <div className="lm-section">
        <p style={{ margin: "0 0 0.65rem", fontSize: "var(--lm-text-sm)" }}>
          {status.available ? (
            <>
              Registered{" "}
              <strong>
                {status.registered.length || GLOBAL_WEBMCP_TOOL_NAMES.length} global read-only
                tools
              </strong>{" "}
              directly against the client-side LocalMaxxing engine. Opening the{" "}
              <a href="/tools/rig-auditor/">Rig Auditor</a> also exposes the interactive{" "}
              <code>configure_rig_auditor</code> co-browsing tool and declarative{" "}
              <code>audit_local_ai_machine</code> HTML form.
            </>
          ) : (
            <>
              This browser does not currently expose <code>document.modelContext</code> or{" "}
              <code>navigator.modelContext</code>. When visited in a WebMCP-enabled browser (such
              as Chrome with WebMCP enabled), LocalMaxxing automatically registers{" "}
              <strong>{GLOBAL_WEBMCP_TOOL_NAMES.length} global tools</strong> on every page plus{" "}
              <code>configure_rig_auditor</code> on the Rig Auditor workbench—no extensions or
              server config needed.
            </>
          )}
        </p>

        <div className="lm-chip-row">
          {GLOBAL_WEBMCP_TOOL_NAMES.map((name) => (
            <code key={name} className="lm-chip">
              {name}
            </code>
          ))}
          <code className="lm-chip lm-chip-accent">configure_rig_auditor (workbench)</code>
          <code className="lm-chip lm-chip-accent">audit_local_ai_machine (HTML form)</code>
        </div>
      </div>
    </section>
  );
}
