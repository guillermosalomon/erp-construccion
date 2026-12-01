'use client';

/* Analítica del Cotizador (solo staff Kalarti — la RLS de cotizador_eventos lo garantiza).
   - APU más agregados al presupuesto
   - Términos más buscados (y los que no encontraron resultados → APU por crear)
   - Quién exporta la versión gratuita / completa y quién guarda proyectos */

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

const fmtCOP = (v) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(Number(v) || 0);
const fmtFecha = (d) => (d ? new Date(d).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—');

const ETIQUETA = {
  EXPORT_GRATIS: { txt: 'Exportó gratis', color: '#0891b2' },
  EXPORT_COMPLETO: { txt: 'Exportó completo', color: '#16a34a' },
  GUARDAR: { txt: 'Guardó proyecto', color: '#7c3aed' },
  PERFIL_CREADO: { txt: 'Creó perfil', color: '#d97706' },
};

export default function AnaliticaCotizadorView() {
  const [apus, setApus] = useState([]);
  const [terminos, setTerminos] = useState([]);
  const [exportes, setExportes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [soloSinResultados, setSoloSinResultados] = useState(false);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [a, t, e] = await Promise.all([
          supabase.from('v_cot_apu_mas_agregados').select('*').limit(50),
          supabase.from('v_cot_terminos_buscados').select('*').limit(100),
          supabase.from('v_cot_exportaciones').select('*').limit(200),
        ]);
        if (!vivo) return;
        const err = a.error || t.error || e.error;
        if (err) {
          setError(/does not exist|schema cache/i.test(err.message)
            ? 'Falta ejecutar en Supabase la migración migration-fase25-cotizador-analitica.sql.'
            : err.message);
        }
        setApus(a.data || []);
        setTerminos(t.data || []);
        setExportes(e.data || []);
      } finally {
        if (vivo) setLoading(false);
      }
    })();
    return () => { vivo = false; };
  }, []);

  const kpi = (tipo) => exportes.filter((x) => x.tipo === tipo).length;
  const gratis = kpi('EXPORT_GRATIS');
  const completos = kpi('EXPORT_COMPLETO');
  const conversion = gratis + completos > 0 ? Math.round((completos / (gratis + completos)) * 100) : 0;
  const terminosVista = soloSinResultados ? terminos.filter((t) => t.sin_resultados) : terminos;

  if (loading) return <div className="card" style={{ padding: 24, color: 'var(--color-text-secondary)' }}>Cargando analítica…</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {error && (
        <div className="card" style={{ padding: 14, border: '1px solid #f59e0b', background: '#fffbeb', color: '#92400e', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
        {[
          { l: 'Exportaciones gratis', v: gratis, c: '#0891b2' },
          { l: 'Exportaciones completas', v: completos, c: '#16a34a' },
          { l: 'Conversión a pago', v: `${conversion}%`, c: '#2563eb' },
          { l: 'Proyectos guardados', v: kpi('GUARDAR'), c: '#7c3aed' },
          { l: 'Perfiles creados', v: kpi('PERFIL_CREADO'), c: '#d97706' },
        ].map((k) => (
          <div key={k.l} className="card" style={{ padding: '12px 14px' }}>
            <div style={{ fontSize: 11, color: 'var(--color-text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>{k.l}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: k.c }}>{k.v}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 16 }}>
        {/* APU más agregados */}
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="card-header"><h3>🧱 APU más agregados</h3></div>
          <table className="table" style={{ margin: 0, fontSize: 12 }}>
            <thead><tr><th>#</th><th>APU</th><th>Capítulo</th><th style={{ textAlign: 'right' }}>Veces</th><th style={{ textAlign: 'right' }}>Usuarios</th></tr></thead>
            <tbody>
              {apus.length === 0 ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--color-text-secondary)', padding: 20 }}>Sin datos todavía</td></tr>
              ) : apus.map((a, i) => (
                <tr key={a.apu_id}>
                  <td>{i + 1}</td>
                  <td style={{ fontWeight: 600 }}>{a.nombre || a.apu_id}</td>
                  <td style={{ color: 'var(--color-text-secondary)' }}>{a.capitulo || '—'}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{a.veces}</td>
                  <td style={{ textAlign: 'right' }}>{a.usuarios}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Términos buscados */}
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3>🔎 Términos más buscados</h3>
            <label style={{ fontSize: 12, display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={soloSinResultados} onChange={(e) => setSoloSinResultados(e.target.checked)} />
              Solo sin resultados (APU por crear)
            </label>
          </div>
          <table className="table" style={{ margin: 0, fontSize: 12 }}>
            <thead><tr><th>Término</th><th style={{ textAlign: 'right' }}>Veces</th><th>Resultados</th><th>Última vez</th></tr></thead>
            <tbody>
              {terminosVista.length === 0 ? (
                <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--color-text-secondary)', padding: 20 }}>Sin datos todavía</td></tr>
              ) : terminosVista.map((t) => (
                <tr key={t.termino}>
                  <td style={{ fontWeight: 600 }}>{t.termino}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{t.veces}</td>
                  <td>
                    {t.sin_resultados
                      ? <span style={{ color: '#dc2626', fontWeight: 700 }}>0 · crear APU</span>
                      : <span style={{ color: 'var(--color-text-secondary)' }}>≥ {t.min_resultados ?? '—'}</span>}
                  </td>
                  <td style={{ color: 'var(--color-text-secondary)' }}>{fmtFecha(t.ultima_vez)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quién exporta / guarda */}
      <div className="card" style={{ overflow: 'hidden' }}>
        <div className="card-header"><h3>📥 Exportaciones, perfiles y proyectos guardados</h3></div>
        <table className="table" style={{ margin: 0, fontSize: 12 }}>
          <thead><tr><th>Fecha</th><th>Acción</th><th>Correo</th><th>Proyecto</th><th>Municipio</th><th style={{ textAlign: 'right' }}>Ítems</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
          <tbody>
            {exportes.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: 'center', color: 'var(--color-text-secondary)', padding: 20 }}>Sin datos todavía</td></tr>
            ) : exportes.map((x) => {
              const et = ETIQUETA[x.tipo] || { txt: x.tipo, color: '#64748b' };
              return (
                <tr key={x.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtFecha(x.created_at)}</td>
                  <td><span style={{ fontSize: 11, fontWeight: 700, color: et.color }}>{et.txt}</span></td>
                  <td>{x.email ? <a href={`mailto:${x.email}`}>{x.email}</a> : <span style={{ color: 'var(--color-text-secondary)' }}>Anónimo</span>}</td>
                  <td>{x.proyecto || '—'}</td>
                  <td style={{ color: 'var(--color-text-secondary)' }}>{x.municipio || '—'}</td>
                  <td style={{ textAlign: 'right' }}>{x.items ?? '—'}</td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{x.total ? fmtCOP(x.total) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
