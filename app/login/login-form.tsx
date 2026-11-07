"use client";

import { useActionState, useState } from "react";
import {
  requestPasswordReset,
  sendMagicLink,
  signInWithPassword,
  signUpWithPassword,
  type LoginState,
} from "./actions";

type Mode = "signin" | "signup" | "reset" | "link";
const initial: LoginState = { status: "idle" };

const COPY: Record<Mode, { button: string; busy: string }> = {
  signin: { button: "Sign in", busy: "Signing in…" },
  signup: { button: "Create account", busy: "Creating…" },
  reset: { button: "Email me a link to set a password", busy: "Sending…" },
  link: { button: "Email me a sign-in link", busy: "Sending…" },
};

const input =
  "rounded-lg border border-current/20 bg-transparent px-4 py-3 outline-none focus:border-current/60";

function ModeForm({ mode, onMode }: { mode: Mode; onMode: (m: Mode) => void }) {
  const fn = { signin: signInWithPassword, signup: signUpWithPassword, reset: requestPasswordReset, link: sendMagicLink }[mode];
  const [state, action, pending] = useActionState(fn, initial);

  if (state.status === "sent") {
    return (
      <div role="status" className="mt-8 rounded-xl border border-current/15 p-5">
        <p className="font-medium">{state.message}</p>
        <p className="mt-2 text-sm opacity-70">
          Open the link on this same device and browser. It works once and expires in an hour.
        </p>
        <button type="button" className="link-button mt-4" onClick={() => onMode("signin")}>
          Back to sign in
        </button>
      </div>
    );
  }

  const needsPassword = mode === "signin" || mode === "signup";
  return (
    <form aria-busy={pending} action={action} className="mt-8 flex flex-col gap-3">
      <label htmlFor="email" className="text-sm font-medium">Work email</label>
      <input id="email" name="email" type="email" required autoComplete="email" autoFocus placeholder="you@yourbrand.com" className={input} />
      {needsPassword && (
        <>
          <div className="flex items-baseline justify-between">
            <label htmlFor="password" className="text-sm font-medium">Password</label>
            {mode === "signin" && (
              <button type="button" className="link-button" onClick={() => onMode("reset")}>
                Forgot it, or never set one?
              </button>
            )}
          </div>
          <input
            id="password" name="password" type="password" required
            minLength={mode === "signup" ? 10 : undefined}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            className={input}
          />
          {mode === "signup" && <p className="text-xs opacity-70">At least 10 characters.</p>}
        </>
      )}
      {mode === "reset" && (
        <p className="text-sm opacity-70">We&apos;ll email you a link. Open it and choose a new password.</p>
      )}
      <button type="submit" disabled={pending} className="primary-button justify-center disabled:opacity-60">
        {pending ? COPY[mode].busy : COPY[mode].button}
      </button>
      {state.status === "error" && <p role="alert" className="text-sm text-red-600">{state.message}</p>}
    </form>
  );
}

export function LoginForm() {
  const [mode, setMode] = useState<Mode>("signin");
  return (
    <div>
      {/* key resets the form state when switching modes */}
      <ModeForm key={mode} mode={mode} onMode={setMode} />
      <p className="login-switch">
        {mode !== "signin" && <button type="button" className="link-button" onClick={() => setMode("signin")}>Sign in with a password</button>}
        {mode !== "signup" && <button type="button" className="link-button" onClick={() => setMode("signup")}>New here? Create an account</button>}
        {mode !== "link" && <button type="button" className="link-button" onClick={() => setMode("link")}>Email me a link instead</button>}
      </p>
    </div>
  );
}
