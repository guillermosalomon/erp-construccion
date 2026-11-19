import { PRODUCTOS, PLAN_FEATURES, formatMoney, APU_COUNT_LABEL } from '@/lib/cotizador/config';

export { PRODUCTOS, PLAN_FEATURES, formatMoney, APU_COUNT_LABEL };

/* Fuente única de precios de planes: src/lib/cotizador/config.js (PRODUCTOS).
   Todas las páginas de afiliación (registro, planes, cotizador, Mercado Pago)
   deben leer el precio con precioCopPlan() — PRODUCTOS[x].precio es un objeto { COP, USD }. */

export const MAPA_TIPO_PRODUCTO_MP = {
  export: 'EXPORTAR_EXCEL',
  mensual: 'PLAN_SUSCRIPCION_MENSUAL',
  semestral: 'PLAN_SUSCRIPCION_SEMESTRAL',
  anual: 'PLAN_SUSCRIPCION_ANUAL',
};

/** Precio COP de un plan, tolerando número u objeto { COP, USD } */
export function precioCopPlan(plan) {
  if (!plan) return 0;
  const p = plan.precio;
  if (p && typeof p === 'object') return Number(p.COP) || 0;
  return Number(p) || 0;
}

/** Normaliza ids antiguos de plan (erp_pro_mensual, plan_anual…) a mensual | semestral | anual */
export function normalizarPlan(valor) {
  const v = String(valor || '').toLowerCase();
  if (v.includes('anual')) return 'anual';
  if (v.includes('semestral') || v.includes('semestre')) return 'semestral';
  if (v.includes('free') || v.includes('gratis')) return 'cotizador_free';
  return 'mensual';
}

/** % de ahorro frente a pagar el plan mensual durante los mismos meses */
function ahorroVsMensual(key, meses) {
  const mensual = precioCopPlan(PRODUCTOS.mensual);
  const plan = precioCopPlan(PRODUCTOS[key]);
  if (!mensual || !plan) return 0;
  return Math.round((1 - plan / (mensual * meses)) * 100);
}

export const PLANES_CONSTRUCTORAS = [
  {
    key: 'mensual',
    ...PRODUCTOS.mensual,
    tipoProductoMP: MAPA_TIPO_PRODUCTO_MP.mensual,
    badge: 'Ideal para obra puntual',
    beneficios: [
      ...(PLAN_FEATURES.mensual || []),
      'Acceso al directorio de la Red de Profesionales y Cuadrillas Kalarti',
      'Desbloqueo de contacto directo de profesionales verificados',
    ],
  },
  {
    key: 'semestral',
    ...PRODUCTOS.semestral,
    tipoProductoMP: MAPA_TIPO_PRODUCTO_MP.semestral,
    badge: `Ahorra ${ahorroVsMensual('semestral', 6)}%`,
    beneficios: [
      ...(PLAN_FEATURES.semestral || []),
      'Contratación en 1 clic desde Equipo y Roles del proyecto',
      'Publicación de convocatorias de obra y licitaciones',
      'Subcontratación de cuadrillas con capacidad ociosa',
    ],
  },
  {
    key: 'anual',
    ...PRODUCTOS.anual,
    tipoProductoMP: MAPA_TIPO_PRODUCTO_MP.anual,
    badge: `⭐ Más Popular · Ahorra ${ahorroVsMensual('anual', 12)}%`,
    destacado: true,
    beneficios: [
      ...(PLAN_FEATURES.anual || []),
      'Edición completa de APUs y rendimientos propios',
      'Publicación ilimitada de convocatorias y licitaciones',
      'Oferta y subcontratación B2B de cuadrillas entre constructoras',
      'Soporte prioritario BIM 5D y NSR-10',
    ],
  },
];
