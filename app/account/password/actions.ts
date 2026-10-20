"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type PasswordState = { error?: string };

export async function setPassword(_prev: PasswordState, f: FormData): Promise<PasswordState> {
  const password = String(f.get("password") ?? "");
  const confirm = String(f.get("confirm") ?? "");
  if (password.length < 10) return { error: "Use a password of at least 10 characters." };
  if (password !== confirm) return { error: "The two passwords don't match." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.is_anonymous) return { error: "Please sign in first. Use “Forgot it, or never set one?” on the sign-in page." };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (/weak|pwned|leaked/i.test(error.message)) return { error: "That password is too easy to guess. Please pick a stronger one." };
    if (/different from the old/i.test(error.message)) return { error: "That's your current password. Pick a new one." };
    if (/reauthentic/i.test(error.message)) return { error: "For safety, open a fresh “set a password” email link and try again." };
    return { error: "We couldn't save the password. Please try again." };
  }
  redirect("/app?password=set");
}
