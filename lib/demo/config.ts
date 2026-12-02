// Demo mode switch.
//
// This repository (demo-pos-system) is the "try it yourself" copy of the
// Foohow POS for prospective clients, so demo mode is ON by default.  Set
// NEXT_PUBLIC_DEMO_MODE=0 only to run the real, Supabase-backed POS from this
// code (you normally do that from the foohow-pos repository instead).
//
// In demo mode:
//   • there is NO Supabase connection at all — every read and write goes to
//     an in-browser database (lib/demo/*) filled with sample data, so the
//     real shop's data can never be read or changed;
//   • nothing is printed (print jobs are marked "printed" by a simulator);
//   • each visitor gets their own private copy, kept in their browser, which
//     starts fresh every day or whenever they press "Reset demo".
//
// With demo mode off, nothing here changes how the real POS behaves.

export const IS_DEMO =
  process.env.NEXT_PUBLIC_DEMO_MODE !== '0' && process.env.NEXT_PUBLIC_DEMO_MODE !== 'false';

// One-tap demo sign-ins on the login page.  Any other email + password also
// works in demo mode and signs in as an owner (admin), so visitors can type
// their own name in if they like.
export const DEMO_ADMIN_EMAIL = 'owner@demo.pos';
export const DEMO_STAFF_EMAIL = 'staff@demo.pos';
