import { NextResponse } from 'next/server';
import { getUserFromRequest, getUserClient, rateLimit, clientIp } from '@/lib/server/supabase-server';

/* Registro de eventos del cotizador (analítica propia, consultable desde el ERP).
   Tolerante a fallos: nunca rompe la experiencia del usuario. */

const TIPOS = new Set(['BUSQUEDA', 'AGREGAR_APU', 'EXPORT_GRATIS', 'EXPORT_COMPLETO', 'GUARDAR', 'PERFIL_CREADO']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const corto = (v, n) => (v == null ? null : String(v).slice(0, n));

export async function POST(request) {
  try {
    if (!rateLimit(`cot-evt:${clientIp(request)}`, 240, 10 * 60 * 1000)) {
      return NextResponse.json({ ok: false, error: 'rate_limit' }, { status: 429 });
    }
    const body = await request.json().catch(() => ({}));
    const tipo = String(body.tipo || '').toUpperCase();
    if (!TIPOS.has(tipo)) return NextResponse.json({ ok: false, error: 'tipo' }, { status: 400 });

    const auth = await getUserFromRequest(request);
    const client = auth?.client || getUserClient(null);

    const fila = {
      tipo,
      apu_id: UUID_RE.test(String(body.apu_id || '')) ? body.apu_id : null,
      termino: corto(body.termino, 120),
      resultados: Number.isFinite(Number(body.resultados)) ? Math.trunc(Number(body.resultados)) : null,
      user_id: auth?.user?.id || null,
      email: corto(auth?.user?.email || body.email, 160),
      session_id: corto(body.session_id, 64),
      municipio: corto(body.municipio, 80),
      total: Number.isFinite(Number(body.total)) ? Number(body.total) : null,
      meta: body.meta && typeof body.meta === 'object' ? body.meta : {},
    };

    const { error } = await client.from('cotizador_eventos').insert(fila);
    if (error) {
      console.warn('[cotizador_eventos]', error.message);
      return NextResponse.json({ ok: false }, { status: 200 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.warn('[cotizador/evento]', e?.message);
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
