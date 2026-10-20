"use client";

import { useActionState } from "react";
import { sendMagicLink, type LoginState } from "./actions";

const initial: LoginState = { status: "idle" };

export function LoginForm() {
  const [state, action, pending] = useActionState(sendMagicLink, initial);

  if (state.status === "sent") {
    return (
      <div
        role="status"
        className="mt-8 rounded-xl border border-current/15 p-5"
      >
        <p className="font-medium">{state.message}</p>
        <p className="mt-2 text-sm opacity-70">
          Open the link on this same device and browser. It works once and
          expires in an hour.
        </p>
      </div>
    );
  }

  return (
    <form
      aria-busy={pending}
      action={action}
      className="mt-8 flex flex-col gap-3"
    >
      <label htmlFor="email" className="text-sm font-medium">
        Work email
      </label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        autoFocus
        placeholder="you@yourbrand.com"
        className="rounded-lg border border-current/20 bg-transparent px-4 py-3 outline-none focus:border-current/60"
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-foreground px-4 py-3 font-medium text-background disabled:opacity-50"
      >
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
      {state.status === "error" && (
        <p role="alert" className="text-sm text-red-600">
          {state.message}
        </p>
      )}
    </form>
  );
}
