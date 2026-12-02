'use client';

// Demo mode only: the Order page loads its menu from the visitor's own
// in-browser demo database (so menu edits made in Admin show up here),
// instead of the server-side fetch the real shop uses.

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { FALLBACK_SETTINGS } from '@/lib/settings';
import POSTerminal from '@/components/pos-terminal';
import type { MenuItem, ShopSettings } from '@/lib/types';

export default function DemoHome() {
  const [data, setData] = useState<{ items: MenuItem[]; settings: ShopSettings } | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      supabase.from('menu_items').select('*').order('category').order('id'),
      supabase.from('shop_settings').select('*').eq('id', 1).single(),
    ]).then(([items, s]) => {
      if (!alive) return;
      setData({
        items: (items.data ?? []) as MenuItem[],
        settings: (s.data as ShopSettings) ?? FALLBACK_SETTINGS,
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!data) return null;
  return <POSTerminal items={data.items} settings={data.settings} />;
}
