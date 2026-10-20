"use client";

import { useActionState } from "react";
import { startDemo, type DemoState } from "./actions";

/** One click into the sample brand. Works for signed-out visitors (they become anonymous demo users). */
export function DemoButton({ className = "secondary-button", label = "Try the demo" }: { className?: string; label?: string }) {
  const [state, action, pending] = useActionState(startDemo, {} as DemoState);
  return (
    <form action={action} className="flex flex-col gap-2">
      <button type="submit" className={className} disabled={pending} aria-busy={pending}>
        {pending ? "Opening the demo…" : label}
      </button>
      {state.error && <p role="alert" className="action-error text-sm">{state.error}</p>}
    </form>
  );
}
