'use client';

/* Analítica del cotizador: envía eventos a /api/cotizador/evento (Supabase)
   y, si está disponible, a Google Analytics 4. Nunca lanza errores. */

import { supabase } from '@/lib/supabase';

const SESSION_KEY = 'kalarti_cot_session';

export function getSessionId() {
  if (typeof window === 'undefined') return null;
  try {
    let id = window.localStorage.getItem(SESSION_KEY);
    if (!id) {
      id = (window.crypto?.randomUUID?.() || `s-${Date.now()}-${Math.random().toString(36).slice(2)}`);
      window.localStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

export async function registrarEvento(tipo, datos = {}) {
  if (typeof window === 'undefined') return;
  try {
    let token = null;
    try {
      const { data } = (await supabase?.auth.getSession()) || {};
      token = data?.session?.access_token || null;
    } catch { /* sin sesión */ }

    fetch('/api/cotizador/evento', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ tipo, session_id: getSessionId(), ...datos }),
    }).catch(() => {});

    if (typeof window.gtag === 'function') {
      window.gtag('event', `cotizador_${String(tipo).toLowerCase()}`, {
        apu_id: datos.apu_id,
        search_term: datos.termino,
        value: datos.total,
        currency: 'COP',
      });
    }
  } catch { /* analítica nunca bloquea */ }
}
