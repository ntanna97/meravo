"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { continueConnections } from "./actions";

export function ConnectionProgress({
  orgId,
  checking,
  advance,
  refreshCheck,
}: {
  orgId: string;
  checking: boolean;
  advance: boolean;
  refreshCheck: boolean;
}) {
  const router = useRouter();
  const [elapsed, setElapsed] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (!checking && !refreshCheck) return;
    const refresh = setInterval(() => router.refresh(), 3000);
    const stop = setTimeout(() => {
      clearInterval(refresh);
      setElapsed(true);
    }, 45_000);
    return () => {
      clearInterval(refresh);
      clearTimeout(stop);
    };
  }, [checking, refreshCheck, router]);
  useEffect(() => {
    if (advance && !checking && !started.current) {
      started.current = true;
      form.current?.querySelector("form")?.requestSubmit();
    }
  }, [advance, checking]);
  if (checking || refreshCheck)
    return (
      <div className="connection-notice" role="status">
        <strong>
          {elapsed
            ? "Verification is taking a little longer."
            : "Checking your TikTok access…"}
        </strong>
        <p>
          {elapsed
            ? "Your approval is saved. Refresh this page or use Check access to try again. An expired approval needs a reconnect."
            : "You can leave this page and come back. Your progress is saved."}
        </p>
      </div>
    );
  if (!advance) return null;
  return (
    <div ref={form} className="connection-notice">
      <p>Continuing to the next TikTok approval…</p>
      <ActionForm action={continueConnections.bind(null, orgId)}>
        <button className="secondary-button">Continue setup</button>
      </ActionForm>
    </div>
  );
}
