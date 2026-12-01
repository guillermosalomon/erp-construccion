'use client';

import { useState, useEffect, useMemo, useRef, useTransition } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import {
  detectCurrency,
  saveCurrency,
  formatMoney,
  DRAFT_KEY,
  AIU,
  UBICACIONES_COTIZADOR,
} from '@/lib/cotizador/config';
import { calcularPresupuesto, agruparPorCapitulo, calcularCronograma } from '@/lib/cotizador/engine';
import ItemPickerModal from '@/components/cotizador/ItemPickerModal';
import MiniGanttView from '@/components/cotizador/MiniGanttView';
import SaveProjectModal from '@/components/cotizador/SaveProjectModal';
import PlansAndPayModal from '@/components/cotizador/PlansAndPayModal';
import CrearPerfilModal, { CONTACTO_KEY } from '@/components/cotizador/CrearPerfilModal';
import { registrarEvento } from '@/lib/cotizador/eventos';
import './cotizador.css';

export default function CotizadorPage() {
  const { user } = useAuth();

  // Estados principales
  const [currency, setCurrency] = useState('COP');
  const [activeTab, setActiveTab] = useState('items'); // 'items' | 'resumen' | 'gantt'
  const [catalogo, setCatalogo] = useState([]);
  const [cuadrillas, setCuadrillas] = useState([]);
  const [loadingCat, setLoadingCat] = useState(true);

  // Proyecto actual
  const [proyectoNombre, setProyectoNombre] = useState('Mi Proyecto de Construcción');
  const [ubicacion, setUbicacion] = useState('Pasto (Nariño) - Sede Principal');
  const [fechaInicio, setFechaInicio] = useState(() => new Date().toISOString().split('T')[0]);
  const [numCuadrillas, setNumCuadrillas] = useState(1);
  const [items, setItems] = useState([]); // [{ apu_id, cantidad }]

  // Modales
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isSaveOpen, setIsSaveOpen] = useState(false);
  const [isPayOpen, setIsPayOpen] = useState(false);
  const [notification, setNotification] = useState(null);
  const [pagoAprobado, setPagoAprobado] = useState(false);
  const descargaAutoPagoRef = useRef(false);
  const paymentIdRef = useRef(null);

  // Detectar retorno de Mercado Pago (?pago=success|failure|pending)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const estadoPago = params.get('pago');
      const tipoProd = params.get('tipo') || 'EXPORTAR_EXCEL';
      if (estadoPago === 'success') {
        setPagoAprobado(true);
        // Mercado Pago agrega payment_id / collection_id al back_url; el servidor lo verifica
        const pid = params.get('payment_id') || params.get('collection_id');
        if (pid) paymentIdRef.current = pid;
        if (tipoProd === 'EXPORTAR_EXCEL' || tipoProd === 'export') {
          descargaAutoPagoRef.current = true;
          setNotification('✅ ¡Pago aprobado en Mercado Pago! Descargando tu Presupuesto Excel Completo...');
        } else {
          setNotification('✅ ¡Suscripción activada con éxito en Mercado Pago!');
        }
        window.history.replaceState({}, '', window.location.pathname);
        setTimeout(() => setNotification(null), 9000);
      } else if (estadoPago === 'pending') {
        setNotification('⏳ Tu pago en Mercado Pago está pendiente de confirmación (PSE / Efecty).');
        window.history.replaceState({}, '', window.location.pathname);
        setTimeout(() => setNotification(null), 8000);
      } else if (estadoPago === 'failure') {
        setNotification('⚠️ El pago no fue completado. Puedes intentarlo nuevamente cuando quieras.');
        window.history.replaceState({}, '', window.location.pathname);
        setTimeout(() => setNotification(null), 7000);
      }
    } catch (_) {}
  }, []);

  // Detección inicial de moneda y carga de borrador
  useEffect(() => {
    setCurrency(detectCurrency());

    // Cargar borrador de localStorage si existe
    try {
      const saved = window.localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.nombre) setProyectoNombre(parsed.nombre);
        if (parsed.fechaInicio) setFechaInicio(parsed.fechaInicio);
        if (parsed.numCuadrillas) setNumCuadrillas(parsed.numCuadrillas);
        if (Array.isArray(parsed.items) && parsed.items.length > 0) setItems(parsed.items);
      }
    } catch (e) {
      console.warn('Error leyendo borrador:', e);
    }
  }, []);

  // Cargar catálogo desde la API pública (precios del POS de la zona seleccionada)
  const primeraCargaCat = useRef(true);
  useEffect(() => {
    const primera = primeraCargaCat.current;
    primeraCargaCat.current = false;
    fetch(`/api/cotizador/catalogo?municipio=${encodeURIComponent(ubicacion)}`)
      .then(res => res.json())
      .then(data => {
        if (data.catalogo) setCatalogo(data.catalogo);
        if (data.cuadrillas) setCuadrillas(data.cuadrillas);
        setLoadingCat(false);

        // Descartar ítems del borrador que ya no están publicados en el catálogo
        if (Array.isArray(data.catalogo) && data.catalogo.length > 0) {
          const ids = new Set(data.catalogo.map(c => c.id));
          setItems(prev => prev.filter(it => ids.has(it.apu_id)));
        }

        // Si no hay ítems y es primera vez, precargar una plantilla básica de bienvenida
        try {
          const hasDraft = window.localStorage.getItem(DRAFT_KEY);
          if (primera && !hasDraft && data.catalogo?.length > 5) {
            const defaults = data.catalogo.slice(0, 4).map(c => ({ apu_id: c.id, cantidad: 10 }));
            setItems(defaults);
          }
        } catch (_) {}
      })
      .catch(err => {
        console.error('Error cargando catálogo:', err);
        setLoadingCat(false);
      });
  }, [ubicacion]);

  // Persistir en localStorage en cada cambio
  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify({
        nombre: proyectoNombre,
        fechaInicio,
        numCuadrillas,
        items,
        updatedAt: Date.now(),
      }));
    } catch (_) {}
  }, [proyectoNombre, fechaInicio, numCuadrillas, items]);

  const handleCurrencyChange = (newCur) => {
    setCurrency(newCur);
    saveCurrency(newCur);
  };

  // Mapa rápido de catálogo
  const catalogoMap = useMemo(() => {
    const map = new Map();
    catalogo.forEach(c => map.set(c.id, c));
    return map;
  }, [catalogo]);

  // Cálculos reactivos
  const totals = useMemo(() => {
    return calcularPresupuesto(items, catalogoMap);
  }, [items, catalogoMap]);

  const capitulos = useMemo(() => {
    return agruparPorCapitulo(items, catalogoMap);
  }, [items, catalogoMap]);

  const cronograma = useMemo(() => {
    return calcularCronograma(items, catalogoMap, {
      fechaInicio,
      numCuadrillas,
      cuadrillas,
    });
  }, [items, catalogoMap, fechaInicio, numCuadrillas, cuadrillas]);

  // Modificación de ítems
  const handleAddItem = (apuId) => {
    setItems(prev => {
      const idx = prev.findIndex(it => it.apu_id === apuId);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx].cantidad = (Number(copy[idx].cantidad) || 0) + 1;
        return copy;
      }
      return [...prev, { apu_id: apuId, cantidad: 1 }];
    });
  };

  const handleUpdateQty = (apuId, deltaOrVal, isAbsolute = false) => {
    // La cantidad puede quedar en 0: el ítem permanece en la lista (no suma costo ni duración)
    setItems(prev => prev.map(it => {
      if (it.apu_id !== apuId) return it;
      if (isAbsolute && deltaOrVal === '') return { ...it, cantidad: '' };
      const newQty = isAbsolute ? Number(deltaOrVal) : (Number(it.cantidad) || 0) + deltaOrVal;
      return { ...it, cantidad: Math.max(0, isNaN(newQty) ? 0 : newQty) };
    }));
  };

  const handleRemoveItem = (apuId) => {
    setItems(prev => prev.filter(it => it.apu_id !== apuId));
  };

  /* ─── Reordenar ítems (dentro de su capítulo) ─── */
  // Mueve `apuId` a la posición de `targetApuId` en el arreglo global (el capítulo conserva el orden relativo)
  const moverItem = (apuId, targetApuId) => {
    if (!apuId || !targetApuId || apuId === targetApuId) return;
    setItems(prev => {
      const from = prev.findIndex(it => it.apu_id === apuId);
      const to = prev.findIndex(it => it.apu_id === targetApuId);
      if (from < 0 || to < 0) return prev;
      const copy = [...prev];
      const [movido] = copy.splice(from, 1);
      copy.splice(to, 0, movido);
      return copy;
    });
  };

  // Cambiar el número de ítem (posición 1..n dentro del capítulo)
  const moverAPosicion = (apuId, capItems, nuevaPos) => {
    const n = capItems.length;
    const pos = Math.min(n, Math.max(1, Math.round(Number(nuevaPos) || 1)));
    const destino = capItems[pos - 1];
    if (destino) moverItem(apuId, destino.apu_id);
  };

  // Arrastre con mouse o dedo (pointer events, sin librerías)
  const [arrastrando, setArrastrando] = useState(null); // { apuId, capitulo }
  const [sobreItem, setSobreItem] = useState(null);
  const iniciarArrastre = (e, apuId, capitulo) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setArrastrando({ apuId, capitulo });
  };
  const moverArrastre = (e) => {
    if (!arrastrando) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-apu-id]');
    if (el && el.dataset.capitulo === arrastrando.capitulo) setSobreItem(el.dataset.apuId);
  };
  const soltarArrastre = () => {
    if (arrastrando && sobreItem) moverItem(arrastrando.apuId, sobreItem);
    setArrastrando(null);
    setSobreItem(null);
  };

  // Exportación real (el modal de perfil se muestra antes para la versión gratuita sin sesión)
  const ejecutarExportacion = async (tipo = 'completo', contacto = null) => {
    const itemsConCantidad = items.filter(it => Number(it.cantidad) > 0);
    try {
      let token = null;
      try {
        const { data } = (await supabase?.auth.getSession()) || {};
        token = data?.session?.access_token || null;
      } catch { /* sin sesión */ }
      const res = await fetch('/api/cotizador/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          tipo,
          paymentId: paymentIdRef.current,
          proyectoNombre,
          ubicacion,
          items: itemsConCantidad,
          // Solo los APUs usados en el presupuesto (el servidor recalcula con el motor único)
          catalogoMap: Object.fromEntries(itemsConCantidad.filter(it => catalogoMap.has(it.apu_id)).map(it => [it.apu_id, catalogoMap.get(it.apu_id)])),
          fechaInicio,
          duracionDias: cronograma.duracionDias,
          cronograma,
          clienteNombre: contacto?.nombre || user?.user_metadata?.nombre || undefined,
        }),
      });

      if (res.status === 402) {
        throw Object.assign(new Error('REQUIERE_PAGO'), { code: 402 });
      }
      if (!res.ok) throw new Error('Error al exportar');

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const filePrefix = tipo === 'gratuito' ? 'Kalarti_Presupuesto_Resumen' : 'Kalarti_Presupuesto_Completo';
      a.download = `${filePrefix}_${proyectoNombre.replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();

      registrarEvento(tipo === 'gratuito' ? 'EXPORT_GRATIS' : 'EXPORT_COMPLETO', {
        email: contacto?.email || user?.email || null,
        municipio: ubicacion,
        total: Math.round(totals.total),
        meta: { proyecto: proyectoNombre, items: itemsConCantidad.length, telefono: contacto?.telefono || null },
      });
    } catch (e) {
      console.error(e);
      if (e?.code === 402) {
        // Re-lanzar para que el modal de pago ofrezca Mercado Pago
        throw e;
      }
      alert('Hubo un problema generando el archivo Excel.');
    }
  };

  // Punto de entrada usado por el modal de planes: la versión gratuita sin sesión pide un perfil breve
  const [perfilPendiente, setPerfilPendiente] = useState(null); // { resolve, reject }
  const handleExportExcelDirect = async (tipo = 'completo') => {
    if (tipo === 'gratuito' && !user) {
      let contactoGuardado = null;
      try { contactoGuardado = JSON.parse(window.localStorage.getItem(CONTACTO_KEY) || 'null'); } catch { /* */ }
      if (!contactoGuardado?.email) {
        const contacto = await new Promise((resolve) => setPerfilPendiente({ resolve }));
        setPerfilPendiente(null);
        if (!contacto) return; // canceló
        contactoGuardado = contacto;
      }
      return ejecutarExportacion('gratuito', contactoGuardado);
    }
    return ejecutarExportacion(tipo);
  };

  // Si regresó de Mercado Pago con pago aprobado de Excel, disparar descarga apenas cargue el catálogo
  useEffect(() => {
    if (descargaAutoPagoRef.current && !loadingCat && catalogoMap.size > 0 && items.length > 0) {
      descargaAutoPagoRef.current = false;
      handleExportExcelDirect('completo').catch(() => {
        setNotification('⚠️ No pudimos verificar el pago todavía. Intenta descargar de nuevo en unos segundos desde "Exportar".');
      });
    }
  }, [loadingCat, catalogoMap, items]);

  return (
    <div className="cot-container">
      {/* Navegación superior compacta */}
      <nav className="cot-nav">
        <Link href="/" className="cot-brand">
          <img src="/icon.png" alt="Kalarti" style={{ width: 28, height: 28, borderRadius: 6 }} />
          <span>KALARTI</span>
          <span style={{ fontSize: 11, background: '#10b981', color: 'white', padding: '2px 8px', borderRadius: 12, fontWeight: 700 }}>
            Cotizador
          </span>
        </Link>

        {/* Selector de Moneda */}
        <div className="cot-currency-toggle">
          <button
            className={`cot-currency-btn ${currency === 'COP' ? 'active' : ''}`}
            onClick={() => handleCurrencyChange('COP')}
          >
            COP ($)
          </button>
          <button
            className={`cot-currency-btn ${currency === 'USD' ? 'active' : ''}`}
            onClick={() => handleCurrencyChange('USD')}
          >
            USD ($)
          </button>
        </div>
      </nav>

      {/* Tabs Móvil / Desktop */}
      <div className="cot-tabs">
        <button
          className={`cot-tab ${activeTab === 'items' ? 'active' : ''}`}
          onClick={() => setActiveTab('items')}
        >
          🧮 Ítems ({items.length})
        </button>
        <button
          className={`cot-tab ${activeTab === 'resumen' ? 'active' : ''}`}
          onClick={() => setActiveTab('resumen')}
        >
          📋 Resumen & AIU
        </button>
        <button
          className={`cot-tab ${activeTab === 'gantt' ? 'active' : ''}`}
          onClick={() => setActiveTab('gantt')}
        >
          📅 Cronograma ({cronograma.duracionDias}d)
        </button>
      </div>

      {/* Notificación temporal */}
      {notification && (
        <div style={{ background: '#10b981', color: '#0f172a', padding: '10px 16px', textAlign: 'center', fontWeight: 700, fontSize: 13 }}>
          {notification}
        </div>
      )}

      {/* Contenido principal según Tab */}
      <main className="cot-main">
        {/* Datos básicos del proyecto */}
        <div className="calc-card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={{ fontSize: 11, color: '#94a3b8', display: 'block', marginBottom: 4 }}>Nombre de tu Proyecto</label>
            <input
              type="text"
              value={proyectoNombre}
              onChange={e => setProyectoNombre(e.target.value)}
              style={{
                width: '100%',
                background: 'none',
                border: 'none',
                color: 'white',
                fontSize: 16,
                fontWeight: 800,
                outline: 'none',
                borderBottom: '1px dashed rgba(255,255,255,0.2)',
                paddingBottom: 4,
              }}
            />
          </div>

          <div>
            <label style={{ fontSize: 11, color: '#94a3b8', display: 'block', marginBottom: 4 }}>📍 Ubicación del Proyecto</label>
            <select
              value={ubicacion}
              onChange={e => setUbicacion(e.target.value)}
              style={{
                background: 'rgba(15, 23, 42, 0.8)',
                border: '1px solid rgba(255,255,255,0.15)',
                color: 'white',
                borderRadius: 8,
                padding: '6px 10px',
                fontSize: 13,
                outline: 'none',
              }}
            >
              {UBICACIONES_COTIZADOR.map(u => (
                <option key={u.id} value={u.nombre} style={{ background: '#0f172a', color: 'white' }}>
                  {u.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: 11, color: '#94a3b8', display: 'block', marginBottom: 4 }}>Fecha de Inicio de Obra</label>
            <input
              type="date"
              value={fechaInicio}
              onChange={e => setFechaInicio(e.target.value)}
              style={{
                background: 'rgba(15, 23, 42, 0.8)',
                border: '1px solid rgba(255,255,255,0.15)',
                color: 'white',
                borderRadius: 8,
                padding: '6px 10px',
                fontSize: 13,
                outline: 'none',
              }}
            />
          </div>
        </div>

        {/* TAB 1: ÍTEMS / CALCULADORA */}
        {activeTab === 'items' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div style={{ fontSize: 13, color: '#94a3b8' }}>
                Agrega actividades para calcular costo y duración automáticamente:
              </div>
              <button
                onClick={() => setIsPickerOpen(true)}
                className="btn-action-primary"
                style={{ padding: '8px 14px', fontSize: 13 }}
              >
                + Agregar Ítem
              </button>
            </div>

            {loadingCat ? (
              <div style={{ textAlign: 'center', padding: 40, color: '#94a3b8' }}>
                Cargando base de datos de APUs Kalarti...
              </div>
            ) : items.length === 0 ? (
              <div className="calc-card" style={{ textAlign: 'center', padding: 40 }}>
                <div style={{ fontSize: 36, marginBottom: 10 }}>🏗️</div>
                <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>Tu presupuesto está vacío</h3>
                <p style={{ fontSize: 13, color: '#94a3b8', marginBottom: 16 }}>
                  Empieza agregando actividades de obra para ver precios y cronograma.
                </p>
                <button
                  onClick={() => setIsPickerOpen(true)}
                  className="btn-action-primary"
                >
                  + Seleccionar actividades de obra
                </button>
              </div>
            ) : (
              capitulos.map(cap => (
                <div key={cap.capitulo} style={{ marginBottom: 18 }}>
                  {/* Encabezado de Capítulo */}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 12px',
                    background: 'rgba(255, 255, 255, 0.04)',
                    borderRadius: 10,
                    marginBottom: 8,
                  }}>
                    <span style={{ fontSize: 13, fontWeight: 800, color: '#fbbf24' }}>
                      📁 {cap.numero}. {cap.capitulo}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#cbd5e1' }}>
                      {formatMoney(cap.subtotal, currency)}
                    </span>
                  </div>

                  {/* Lista de Ítems */}
                  {cap.items.map((it, posIdx) => {
                    const apu = it.apu || {};
                    const esArrastrado = arrastrando?.apuId === it.apu_id;
                    const esDestino = sobreItem === it.apu_id && !esArrastrado;
                    return (
                      <div
                        key={it.apu_id}
                        className="item-card"
                        data-apu-id={it.apu_id}
                        data-capitulo={cap.capitulo}
                        style={{
                          opacity: esArrastrado ? 0.55 : (Number(it.cantidad) > 0 ? 1 : 0.7),
                          outline: esDestino ? '2px dashed #10b981' : 'none',
                        }}
                      >
                        {/* Asa de arrastre (mouse y táctil) */}
                        <button
                          type="button"
                          aria-label="Arrastrar para reordenar"
                          title="Arrastra para reordenar"
                          onPointerDown={(e) => iniciarArrastre(e, it.apu_id, cap.capitulo)}
                          onPointerMove={moverArrastre}
                          onPointerUp={soltarArrastre}
                          onPointerCancel={soltarArrastre}
                          style={{ touchAction: 'none', cursor: 'grab', background: 'none', border: 'none', color: '#64748b', fontSize: 18, padding: '0 6px 0 0', lineHeight: 1, alignSelf: 'center' }}
                        >
                          ⋮⋮
                        </button>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                            <span style={{ fontSize: 10, background: 'rgba(255, 255, 255, 0.08)', padding: '2px 4px', borderRadius: 4, color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                              {cap.numero}.
                              <input
                                key={`${it.apu_id}-${posIdx}`}
                                type="number"
                                min={1}
                                max={cap.items.length}
                                defaultValue={posIdx + 1}
                                title="Cambia el número para mover el ítem"
                                aria-label="Número de ítem"
                                onBlur={(e) => { if (Number(e.target.value) !== posIdx + 1) moverAPosicion(it.apu_id, cap.items, e.target.value); }}
                                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                style={{ width: 30, background: 'transparent', border: 'none', color: '#cbd5e1', fontSize: 10, padding: 0, outline: 'none' }}
                              />
                            </span>
                            {Number(it.cantidad) > 0 ? null : (
                              <span style={{ fontSize: 10, color: '#fbbf24' }}>Cantidad en 0</span>
                            )}
                            <span style={{ fontSize: 10, color: apu.cuadrilla_color || '#3b82f6', fontWeight: 600 }}>
                              👷 {apu.cuadrilla_nombre || 'Cuadrilla'}
                            </span>
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 700, color: 'white' }} title={apu.descripcion || undefined}>
                            {apu.nombre}
                          </div>
                          <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                            {formatMoney(apu.precio_unitario, currency)} / {apu.unidad}
                          </div>
                        </div>

                        {/* Controles de Cantidad Móvil */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
                          <div className="qty-stepper">
                            <button
                              className="qty-btn"
                              onClick={() => handleUpdateQty(it.apu_id, -1)}
                            >
                              −
                            </button>
                            <input
                              type="number"
                              className="qty-input"
                              value={it.cantidad}
                              inputMode="decimal"
                              onChange={e => handleUpdateQty(it.apu_id, e.target.value, true)}
                            />
                            <button
                              className="qty-btn"
                              onClick={() => handleUpdateQty(it.apu_id, 1)}
                            >
                              +
                            </button>
                          </div>

                          <div style={{ minWidth: 100, textAlign: 'right' }}>
                            <div style={{ fontSize: 14, fontWeight: 800, color: '#10b981' }}>
                              {formatMoney(it.valor, currency)}
                            </div>
                            <button
                              onClick={() => handleRemoveItem(it.apu_id)}
                              style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: 11, cursor: 'pointer', marginTop: 2 }}
                            >
                              Eliminar
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 2: RESUMEN Y AIU */}
        {activeTab === 'resumen' && (
          <div className="calc-card">
            <h3 style={{ fontSize: 18, fontWeight: 800, marginBottom: 16 }}>📋 Resumen Financiero de Obra</h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 8, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <span style={{ color: '#cbd5e1' }}>Costo Directo (Materiales, Equipos y Cuadrillas):</span>
                <span style={{ fontWeight: 800 }}>{formatMoney(totals.costoDirecto, currency)}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8' }}>
                <span>Administración ({AIU.admin}%):</span>
                <span>{formatMoney(totals.admin, currency)}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8' }}>
                <span>Imprevistos ({AIU.imprev}%):</span>
                <span>{formatMoney(totals.imprev, currency)}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8' }}>
                <span>Utilidad ({AIU.utilidad}%):</span>
                <span>{formatMoney(totals.utilidad, currency)}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#94a3b8', paddingBottom: 8, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <span>IVA sobre Utilidad ({AIU.ivaSobreUtilidad}%):</span>
                <span>{formatMoney(totals.iva, currency)}</span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8 }}>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 900, color: '#10b981' }}>TOTAL PRESUPUESTADO</div>
                  <div style={{ fontSize: 11, color: '#94a3b8' }}>Valores con AIU legal de construcción</div>
                </div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#10b981' }}>
                  {formatMoney(totals.total, currency)}
                </div>
              </div>
            </div>

            <div style={{ marginTop: 24, padding: 14, background: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.2)', borderRadius: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#fbbf24', marginBottom: 4 }}>
                ℹ️ Nota Técnica Kalarti
              </div>
              <p style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 1.5, margin: 0 }}>
                Este presupuesto integra precios de mercado actualizados en Colombia para obra civil, bioconstrucción y acabados. Los costos indirectos (AIU) corresponden a la normativa estándar para contratación y ejecución.
              </p>
            </div>
          </div>
        )}

        {/* TAB 3: GANTT */}
        {activeTab === 'gantt' && (
          <MiniGanttView
            cronograma={cronograma}
            numCuadrillas={numCuadrillas}
            setNumCuadrillas={setNumCuadrillas}
          />
        )}
      </main>

      {/* BARRA INFERIOR FIJA MÓVIL (TOTALIZADOR Y ACCIONES) */}
      <footer className="cot-bottom-bar">
        <div>
          <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600 }}>Total Estimado:</div>
          <div style={{ fontSize: 18, fontWeight: 900, color: '#10b981' }}>
            {formatMoney(totals.total, currency, { compact: false })}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={() => setIsSaveOpen(true)}
            className="btn-action-primary"
            style={{ padding: '10px 16px', fontSize: 13 }}
          >
            💾 Guardar
          </button>

          <button
            onClick={() => setIsPayOpen(true)}
            className="btn-action-secondary"
            style={{ padding: '10px 14px', fontSize: 13 }}
          >
            📊 Exportar / Planes
          </button>
        </div>
      </footer>

      {/* Modales */}
      <ItemPickerModal
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        catalogo={catalogo}
        onAddItem={handleAddItem}
        municipio={ubicacion}
      />

      <SaveProjectModal
        isOpen={isSaveOpen}
        onClose={() => setIsSaveOpen(false)}
        proyectoData={{
          nombre: proyectoNombre,
          ubicacion: ubicacion,
          total: totals.total,
          items,
          duracionDias: cronograma.duracionDias,
          fechaInicio,
          fechaFin: cronograma.fechaFin,
          // Ítems en el orden visible (capítulo + posición) con fechas del cronograma
          itemsDetalle: capitulos.flatMap(cap => cap.items.map(it => {
            const tarea = (cronograma.tareas || []).find(t => t.apu_id === it.apu_id);
            return {
              apu_id: it.apu_id,
              cantidad: Number(it.cantidad) || 0,
              capitulo: cap.capitulo,
              nombre: it.apu?.nombre,
              fecha_inicio: tarea?.fecha_inicio || null,
              fecha_fin: tarea?.fecha_fin || null,
            };
          })),
        }}
        onSuccess={({ nombre, erp }) => {
          const destino = erp?.estado === 'COTIZACION' ? ' Quedó en tus Cotizaciones.' : erp?.ok ? ' Ya está en tus Proyectos del ERP.' : '';
          setNotification(`¡Listo ${nombre}! Tu presupuesto ha sido guardado exitosamente.${destino}`);
          setTimeout(() => setNotification(null), 7000);
        }}
      />

      <PlansAndPayModal
        isOpen={isPayOpen}
        onClose={() => setIsPayOpen(false)}
        currency={currency}
        proyectoNombre={proyectoNombre}
        ubicacion={ubicacion}
        userEmail={user?.email}
        userId={user?.id}
        pagoAprobado={pagoAprobado}
        onExportExcel={handleExportExcelDirect}
      />

      <CrearPerfilModal
        isOpen={!!perfilPendiente}
        onCancel={() => perfilPendiente?.resolve(null)}
        onContinue={(contacto) => perfilPendiente?.resolve(contacto)}
        municipio={ubicacion}
      />
    </div>
  );
}
