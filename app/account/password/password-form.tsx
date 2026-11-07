"use client";

import { useActionState } from "react";
import { setPassword, type PasswordState } from "./actions";

const input = "rounded-lg border border-current/20 bg-transparent px-4 py-3 outline-none focus:border-current/60";

export function PasswordForm() {
  const [state, action, pending] = useActionState(setPassword, {} as PasswordState);
  return (
    <form action={action} aria-busy={pending} className="mt-8 flex flex-col gap-3">
      <label htmlFor="password" className="text-sm font-medium">New password</label>
      <input id="password" name="password" type="password" required minLength={10} autoComplete="new-password" autoFocus className={input} />
      <label htmlFor="confirm" className="text-sm font-medium">Type it again</label>
      <input id="confirm" name="confirm" type="password" required minLength={10} autoComplete="new-password" className={input} />
      <p className="text-xs opacity-70">At least 10 characters. A short sentence is easy to remember and hard to guess.</p>
      <button type="submit" disabled={pending} className="primary-button justify-center disabled:opacity-60">
        {pending ? "Saving…" : "Save password"}
      </button>
      {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}
