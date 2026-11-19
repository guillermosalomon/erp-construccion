/**
 * Autorización para descargar el Excel COMPLETO del cotizador (producto de pago $19.900).
 * Se concede si se cumple cualquiera de estas condiciones (todas verificadas en el servidor):
 *   1. El usuario es staff/admin de Kalarti.
 *   2. El usuario tiene una suscripción ACTIVA y vigente (planes ERP) → descarga gratis.
 *   3. Se presenta un payment_id de Mercado Pago APROBADO para el producto de exportación.
 */
import { getUserFromRequest } from './supabase-server';

const PRODUCTOS_EXPORT = new Set(['EXPORTAR_EXCEL', 'export']);
const PRODUCTOS_PLAN = new Set([
  'PLAN_SUSCRIPCION_MENSUAL', 'PLAN_SUSCRIPCION_SEMESTRAL', 'PLAN_SUSCRIPCION_ANUAL',
  'mensual', 'semestral', 'anual',
]);

// Pagos ya usados para descargar (evita compartir un mismo payment_id indefinidamente).
// En memoria por instancia: un pago permite unas pocas descargas del mismo proyecto.
const usosPago = new Map();
const MAX_DESCARGAS_POR_PAGO = 5;

async function verificarPagoMercadoPago(paymentId) {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token || !paymentId || !/^\d{5,20}$/.test(String(paymentId))) return false;
  try {
    const res = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const pago = await res.json();
    if (pago.status !== 'approved') return false;
    const tipo = pago.metadata?.tipo_producto || '';
    // Un plan pagado también habilita la descarga completa
    if (!PRODUCTOS_EXPORT.has(tipo) && !PRODUCTOS_PLAN.has(tipo)) return false;
    const usos = usosPago.get(paymentId) || 0;
    if (usos >= MAX_DESCARGAS_POR_PAGO) return false;
    usosPago.set(paymentId, usos + 1);
    return true;
  } catch {
    return false;
  }
}

/**
 * @returns {Promise<{ ok: boolean, motivo: string }>}
 */
export async function puedeExportarCompleto(request, { paymentId } = {}) {
  const auth = await getUserFromRequest(request);
  if (auth) {
    try {
      const { data: esAdmin } = await auth.client.rpc('es_staff_kalarti');
      if (esAdmin === true) return { ok: true, motivo: 'staff' };
    } catch { /* función no disponible */ }

    try {
      const { data: susc } = await auth.client
        .from('suscripciones')
        .select('estado, vence')
        .eq('user_id', auth.user.id)
        .maybeSingle();
      if (susc && String(susc.estado).toLowerCase() === 'activa' && new Date(susc.vence) > new Date()) {
        return { ok: true, motivo: 'suscripcion' };
      }
    } catch { /* sin suscripción */ }
  }

  if (paymentId && (await verificarPagoMercadoPago(paymentId))) {
    return { ok: true, motivo: 'pago' };
  }

  return { ok: false, motivo: auth ? 'sin_plan' : 'sin_sesion' };
}
