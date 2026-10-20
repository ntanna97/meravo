"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { status: "idle" | "sent" | "error"; message?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const readEmail = (f: FormData) => String(f.get("email") ?? "").trim().toLowerCase();
const tooMany = (e: { status?: number; message: string }) => e.status === 429 || /rate limit|too many/i.test(e.message);
const TOO_MANY = "Too many sign-in emails were sent recently. Please wait a few minutes, or sign in with your password.";

async function origin() {
  const h = await headers();
  return h.get("origin") ?? `https://${h.get("host")}`;
}

/** Email + password. The everyday way in: no email is sent, so no email limits. */
export async function signInWithPassword(_prev: LoginState, f: FormData): Promise<LoginState> {
  const email = readEmail(f);
  const password = String(f.get("password") ?? "");
  if (!EMAIL.test(email)) return { status: "error", message: "Please enter a valid email address." };
  if (!password) return { status: "error", message: "Please enter your password." };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (tooMany(error)) return { status: "error", message: "Too many tries. Please wait a minute and try again." };
    if (/not confirmed/i.test(error.message)) return { status: "error", message: "Please confirm your email first: open the link we sent you." };
    return { status: "error", message: "That email and password don't match. Try again, or set a new password below." };
  }
  redirect("/app");
}

/** New account with a password. Supabase sends one confirmation email. */
export async function signUpWithPassword(_prev: LoginState, f: FormData): Promise<LoginState> {
  const email = readEmail(f);
  const password = String(f.get("password") ?? "");
  if (!EMAIL.test(email)) return { status: "error", message: "Please enter a valid email address." };
  if (password.length < 10) return { status: "error", message: "Use a password of at least 10 characters." };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${await origin()}/auth/callback?next=/app` } });
  if (error) {
    if (tooMany(error)) return { status: "error", message: TOO_MANY };
    if (/weak|pwned|leaked/i.test(error.message)) return { status: "error", message: "That password is too easy to guess. Please pick a stronger one." };
    return { status: "error", message: "We couldn't create the account. Please try again." };
  }
  if (data.session) redirect("/app"); // email confirmation is off
  return { status: "sent", message: `Check ${email} to confirm your account. Meravo is invite-only for now, so your account is approved before you can open a brand. You can explore the demo meanwhile.` };
}

/** Sends a "set a new password" link (also how an existing magic-link user gets a password). */
export async function requestPasswordReset(_prev: LoginState, f: FormData): Promise<LoginState> {
  const email = readEmail(f);
  if (!EMAIL.test(email)) return { status: "error", message: "Please enter a valid email address." };
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${await origin()}/auth/callback?next=/account/password` });
  if (error) return { status: "error", message: tooMany(error) ? TOO_MANY : "We couldn't send the email. Please try again." };
  // Same answer whether or not the account exists, so this can't be used to check who has an account.
  return { status: "sent", message: `If ${email} has a Meravo account, a link to set a new password is on its way.` };
}

export async function sendMagicLink(_prev: LoginState, f: FormData): Promise<LoginState> {
  const email = readEmail(f);
  if (!EMAIL.test(email)) return { status: "error", message: "Please enter a valid email address." };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${await origin()}/auth/callback?next=/app` } });
  if (error) return { status: "error", message: tooMany(error) ? TOO_MANY : "We couldn't send the email. Please try again." };
  return { status: "sent", message: `Check ${email} for a sign-in link.` };
}
