import { createBrowserClient } from '@supabase/ssr';
import { IS_DEMO } from './demo/config';
import { createDemoClient } from './demo/client';

// Cookie-based Supabase client (via @supabase/ssr).
// The session lives in an httpOnly cookie the Next.js middleware can read,
// so route guards actually run on the server BEFORE the page HTML is sent.
//
// Demo builds (NEXT_PUBLIC_DEMO_MODE=1) get an in-browser stand-in instead,
// so they never connect to the real database.  See lib/demo/config.ts.
export const supabase: ReturnType<typeof createBrowserClient> = IS_DEMO
  ? (createDemoClient() as unknown as ReturnType<typeof createBrowserClient>)
  : createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
