import { createServerClient } from "@supabase/ssr";
import { connection } from "next/server";
import { cookies } from "next/headers";

// Supabase connection for code that runs on our server (pages, actions).
// Acts as the signed-in user, so Row-Level Security still applies.
// Never use the service-role key here.
export async function createClient() {
  // Auth SDK timers must run for a request, never during static prerendering.
  await connection();
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Called from a Server Component, where cookies are read-only.
            // Safe to ignore once middleware refreshes sessions (added with login).
          }
        },
      },
    },
  );
}
