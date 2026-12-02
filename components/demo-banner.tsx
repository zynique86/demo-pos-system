'use client';

// Demo mode only: a small always-visible "DEMO" pill with a Reset button,
// so visitors know this is sample data and can start over at any time.

import { useState } from 'react';
import { IS_DEMO } from '@/lib/demo/config';
import { resetDemo } from '@/lib/demo/db';

export default function DemoBanner() {
  const [open, setOpen] = useState(false);
  if (!IS_DEMO) return null;

  return (
    <div className="fixed bottom-3 left-3 z-[60] print:hidden">
      {open ? (
        <div
          className="w-72 rounded-2xl bg-[var(--ink-900)] text-white p-4 text-sm"
          style={{ boxShadow: 'var(--shadow-lg)' }}
        >
          <p className="font-bold mb-1">This is a demo</p>
          <p className="text-white/75 leading-snug mb-3">
            Everything here is sample data kept in your own browser. Nothing is
            printed, no real payments are taken, and no real shop data is
            touched. It starts fresh when you close the page.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                resetDemo();
                window.location.replace(window.location.origin + '/login');
              }}
              className="flex-1 rounded-xl bg-[var(--brand-600)] hover:bg-[var(--brand-700)] font-bold py-2"
            >
              Reset demo
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex-1 rounded-xl bg-white/10 hover:bg-white/20 font-bold py-2"
            >
              Close
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-full bg-[var(--ink-900)]/90 text-white text-xs font-bold px-3 py-1.5 tracking-wider"
          style={{ boxShadow: 'var(--shadow-lg)' }}
          title="About this demo / reset"
        >
          DEMO · Reset
        </button>
      )}
    </div>
  );
}
