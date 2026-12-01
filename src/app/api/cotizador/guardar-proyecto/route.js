import { NextResponse } from 'next/server';
import { getUserFromRequest, rateLimit, clientIp } from '@/lib/server/supabase-server';

/* Guarda un presupuesto del Cotizador como proyecto del ERP (respeta RLS: actúa como el usuario).
   - Usuario con plan activo (o staff)  → estado PLANEACION  → aparece en ERP › Proyectos.
   - Cliente sin plan                   → estado COTIZACION  → aparece en ERP › Proyectos › Cotizaciones. */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request) {
  try {
    if (!rateLimit(`cot-save:${clientIp(request)}`, 20, 10 * 60 * 1000)) {
      return NextResponse.json({ error: 'Demasiadas solicitudes, intenta más tarde.' }, { status: 429 });
    }
    const auth = await getUserFromRequest(request);
    if (!auth) return NextResponse.json({ error: 'Inicia sesión para guardar el proyecto.' }, { status: 401 });
    const { client, user } = auth;

    const body = await request.json().catch(() => ({}));
    const nombre = String(body.nombre || 'Proyecto del Cotizador').slice(0, 160);
    const ubicacion = String(body.ubicacion || '').slice(0, 160);
    const fechaInicio = /^\d{4}-\d{2}-\d{2}$/.test(body.fechaInicio || '') ? body.fechaInicio : null;
    const items = (Array.isArray(body.items) ? body.items : [])
      .filter((it) => UUID_RE.test(String(it.apu_id || '')))
      .slice(0, 500);
    if (items.length === 0) return NextResponse.json({ error: 'El presupuesto no tiene ítems.' }, { status: 400 });

    // ¿Plan activo o staff?
    let conPlan = false;
    try {
      const { data: staff } = await client.rpc('es_staff_kalarti');
      conPlan = staff === true;
    } catch { /* */ }
    if (!conPlan) {
      const { data: susc } = await client.from('suscripciones').select('estado, vence').eq('user_id', user.id).maybeSingle();
      conPlan = !!susc && String(susc.estado).toLowerCase() === 'activa' && new Date(susc.vence) > new Date();
    }

    const d = new Date();
    const codigo = `COT-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${Math.floor(1000 + Math.random() * 9000)}`;
    const base = {
      codigo,
      nombre,
      cliente: user.user_metadata?.nombre || user.email,
      ubicacion,
      fecha_inicio: fechaInicio,
      fecha_fin: /^\d{4}-\d{2}-\d{2}$/.test(body.fechaFin || '') ? body.fechaFin : null,
      notas: [body.intencion ? `Intención: ${body.intencion}` : null, body.mensaje || null, `Total estimado cotizador: ${Math.round(Number(body.total) || 0)}`]
        .filter(Boolean).join('\n'),
      user_id: user.id,
      creado_por: user.email,
      plataforma_origen: 'cotizador',
      aiu_admin: 10, aiu_imprev: 5, aiu_utilidad: 5, aiu_iva: 19,
    };

    let estado = conPlan ? 'PLANEACION' : 'COTIZACION';
    let { data: proyecto, error } = await client.from('proyectos').insert({ ...base, estado }).select().single();
    if (error && error.code === '23514' && estado === 'COTIZACION') {
      // La migración fase25 aún no se ejecuta: guardar como PLANEACION marcando el origen gratuito
      estado = 'PLANEACION';
      ({ data: proyecto, error } = await client
        .from('proyectos')
        .insert({ ...base, estado, plataforma_origen: 'cotizador_free' })
        .select()
        .single());
    }
    if (error) throw error;

    const filas = items.map((it, i) => ({
      proyecto_id: proyecto.id,
      apu_id: it.apu_id,
      cantidad: Math.max(0, Number(it.cantidad) || 0),
      capitulo: it.capitulo ? String(it.capitulo).slice(0, 120) : null,
      descripcion: it.nombre ? String(it.nombre).slice(0, 300) : null,
      orden: i + 1,
      fecha_inicio: /^\d{4}-\d{2}-\d{2}$/.test(it.fecha_inicio || '') ? it.fecha_inicio : null,
      fecha_fin: /^\d{4}-\d{2}-\d{2}$/.test(it.fecha_fin || '') ? it.fecha_fin : null,
      user_id: user.id,
    }));
    const { error: errItems } = await client.from('presupuesto_items').insert(filas);
    if (errItems) {
      console.warn('[guardar-proyecto] items:', errItems.message);
      return NextResponse.json({ ok: true, proyectoId: proyecto.id, estado, advertencia: 'Proyecto creado, pero algunos ítems no se guardaron.' });
    }

    return NextResponse.json({ ok: true, proyectoId: proyecto.id, codigo, estado });
  } catch (e) {
    console.error('[cotizador/guardar-proyecto]', e);
    return NextResponse.json({ error: e?.message || 'No se pudo guardar el proyecto.' }, { status: 500 });
  }
}
