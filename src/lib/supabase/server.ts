import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { env } from "@/lib/env";
import type { Database } from "./database.types";

/**
 * A Supabase client bound to the current request's cookies. Every query runs
 * as the signed-in user, so Row Level Security in Postgres decides what they
 * can see and change. There is deliberately no service-role client here.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // supabase-js reads the clock to check token expiry. Tell Next.js this is
  // request-time work so it is never baked into the prerendered shell.
  await io();

  return createServerClient<Database>(env.supabaseUrl, env.supabasePublishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // proxy.ts refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}
