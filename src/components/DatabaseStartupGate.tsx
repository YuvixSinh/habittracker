import { isTauri } from "@tauri-apps/api/core";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { type DatabaseStartupStatus, databaseStartupApi } from "../api/databaseStartup";
import "../styles/databaseStartup.css";

function reasonText(reason: unknown): string {
  if (typeof reason === "string") return reason;
  if (reason instanceof Error && reason.message) return reason.message;
  return "The database startup check could not be completed.";
}

function failedStatus(details: string): DatabaseStartupStatus {
  return {
    ready: false,
    problem:
      "Daymark could not confirm that your local database is ready. It will not reset or replace your data. Retry the startup check.",
    details,
  };
}

function RecoveryScreen({
  status,
  onRetry,
  retrying,
}: {
  status: DatabaseStartupStatus;
  onRetry: () => void;
  retrying: boolean;
}) {
  const [copyStatus, setCopyStatus] = useState("");
  const diagnostic = [status.problem, status.details].filter(Boolean).join("\n\n");
  const newerDatabase = status.details
    ?.toLowerCase()
    .includes("newer than the latest supported version");

  async function copyDiagnostic() {
    try {
      await navigator.clipboard.writeText(diagnostic);
      setCopyStatus("Diagnostic copied.");
    } catch {
      setCopyStatus("Copy failed. Select and copy the diagnostic details below.");
    }
  }

  return (
    <main className="database-recovery-shell">
      <section className="database-recovery-card" aria-labelledby="database-recovery-title">
        <p className="eyebrow">YOUR LOCAL DATA NEEDS ATTENTION</p>
        <h1 id="database-recovery-title">Daymark could not open your local data</h1>
        <p className="database-recovery-problem" role="alert">
          {status.problem ?? "Daymark could not open its local database."}
        </p>
        <p>Retry uses the same database. Daymark will not reset or replace your data.</p>
        <p>
          {newerDatabase
            ? "This copy of Daymark is older than the one that last used this data. Open that newer version to continue."
            : "Close any other Daymark windows, check that your computer has free disk space, then retry. If it still fails, copy the diagnostic details when asking for help."}
        </p>
        {status.details && (
          <details className="database-recovery-details" open>
            <summary>Diagnostic details</summary>
            <pre>{status.details}</pre>
          </details>
        )}
        <div className="database-recovery-actions">
          {status.details && (
            <button
              className="secondary-button"
              type="button"
              onClick={() => void copyDiagnostic()}
            >
              Copy diagnostic
            </button>
          )}
          <button className="primary-button" type="button" onClick={onRetry} disabled={retrying}>
            {retrying ? "Retrying…" : "Retry database access"}
          </button>
        </div>
        {copyStatus && (
          <p className="database-recovery-copy-status" role="status">
            {copyStatus}
          </p>
        )}
      </section>
    </main>
  );
}

export function DatabaseStartupGate({ children }: { children: ReactNode }) {
  const desktop = isTauri();
  const [status, setStatus] = useState<DatabaseStartupStatus | null>(
    desktop ? null : { ready: true, problem: null, details: null },
  );
  const [retrying, setRetrying] = useState(false);

  const checkStartup = useCallback(async () => {
    try {
      setStatus(await databaseStartupApi.status());
    } catch (reason) {
      setStatus(failedStatus(reasonText(reason)));
    }
  }, []);

  useEffect(() => {
    if (desktop) void checkStartup();
  }, [checkStartup, desktop]);

  const retryStartup = useCallback(async () => {
    setRetrying(true);
    try {
      setStatus(await databaseStartupApi.retry());
    } catch (reason) {
      setStatus(failedStatus(reasonText(reason)));
    } finally {
      setRetrying(false);
    }
  }, []);

  if (status?.ready) return children;
  if (!status) {
    return (
      <main className="database-recovery-shell" aria-live="polite">
        <p className="database-recovery-checking">Opening your local Daymark data…</p>
      </main>
    );
  }

  return <RecoveryScreen status={status} onRetry={() => void retryStartup()} retrying={retrying} />;
}
