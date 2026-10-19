import { createBrowserClient } from "@supabase/ssr";

// Supabase connection for code that runs in the visitor's browser.
// Uses the publishable key, which is safe to expose: Row-Level Security
// decides what each signed-in brand can see.
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
