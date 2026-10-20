"use client";

import { useActionState, type ReactNode } from "react";

export type ActionResult = { error?: string } | void;

// A form that runs a server action and shows a friendly error under it.
export function ActionForm({
  action,
  children,
  className,
}: {
  action: (prev: ActionResult, formData: FormData) => Promise<ActionResult>;
  children: ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className={className} aria-busy={pending}>
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      {pending && (
        <p className="basis-full action-pending" role="status">
          Saving your request…
        </p>
      )}
      {state?.error && (
        <p role="alert" className="basis-full text-sm action-error">
          {state.error}
        </p>
      )}
    </form>
  );
}
