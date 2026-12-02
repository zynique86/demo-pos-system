// Admin whitelist — single source of truth.
//
// Kept in its own module (with no Supabase or app-code imports) so the
// Edge middleware can import it without pulling the browser Supabase
// client into the Edge bundle.
//
import { IS_DEMO, DEMO_STAFF_EMAIL } from './demo/config';

// ★  EDIT THIS LIST WHEN YOU HIRE OR PROMOTE PEOPLE  ★

export const ADMIN_EMAILS = [
  'zynique86@gmail.com',
  'ezjiet@gmail.com',
  'poyee4963@gmail.com',
  'rickytan5791@gmail.com',
  'tan523567@gmail.com',
] as const;

function normalise(e: string | null | undefined): string {
  return (e ?? '').trim().toLowerCase();
}

export function isAdminEmail(email: string | null | undefined): boolean {
  const needle = normalise(email);
  if (!needle) return false;
  // Demo builds: every visitor is the owner, except the demo staff login.
  if (IS_DEMO) return needle !== DEMO_STAFF_EMAIL;
  return ADMIN_EMAILS.some((a) => normalise(a) === needle);
}
