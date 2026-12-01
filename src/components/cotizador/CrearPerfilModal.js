'use client';

/* Modal flotante sencillo que se muestra ANTES de descargar la versión gratuita.
   Recomienda crear perfil (cuenta CLIENTE) o, como mínimo, deja nombre + correo
   para saber quién exporta la versión gratuita. */

import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { registrarEvento } from '@/lib/cotizador/eventos';

export const CONTACTO_KEY = 'kalarti_cot_contacto';

export default function CrearPerfilModal({ isOpen, onCancel, onContinue, municipio }) {
  const { register } = useAuth();
  const [f, setF] = useState({ nombre: '', email: '', telefono: '', password: '' });
  const [crearCuenta, setCrearCuenta] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  if (!isOpen) return null;
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setMsg('');
    const nombre = f.nombre.trim();
    const email = f.email.trim().toLowerCase();
    const telefono = f.telefono.trim();
    if (!nombre || !/^\S+@\S+\.\S+$/.test(email)) {
      setMsg('Escribe tu nombre y un correo válido.');
      return;
    }
    if (crearCuenta && f.password.length < 6) {
      setMsg('La contraseña debe tener al menos 6 caracteres (o desmarca "Crear mi cuenta").');
      return;
    }
    setBusy(true);
    try {
      let cuentaCreada = false;
      if (crearCuenta && register) {
        const res = await register(email, f.password, { nombre, telefono, ciudad: municipio, role: 'CLIENTE' });
        if (res?.error) {
          // Si ya existe la cuenta, continuar con la descarga igualmente
          if (!/registered|existe|already/i.test(res.error.message || '')) throw res.error;
        } else {
          cuentaCreada = true;
        }
      }
      const contacto = { nombre, email, telefono };
      try { window.localStorage.setItem(CONTACTO_KEY, JSON.stringify(contacto)); } catch { /* */ }
      registrarEvento('PERFIL_CREADO', { email, municipio, meta: { nombre, telefono, cuenta: cuentaCreada } });
      onContinue(contacto);
    } catch (err) {
      setMsg(err?.message || 'No se pudo crear la cuenta. Puedes continuar sin cuenta.');
    } finally {
      setBusy(false);
    }
  };

  const input = {
    width: '100%', padding: '10px 12px', borderRadius: 8, background: 'rgba(15,23,42,0.8)',
    border: '1px solid rgba(255,255,255,0.15)', color: 'white', fontSize: 14, outline: 'none', boxSizing: 'border-box',
  };

  return (
    <div className="cot-modal-backdrop" onClick={onCancel}>
      <div className="cot-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <h3 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>Antes de descargar</h3>
          <button onClick={onCancel} aria-label="Cerrar" style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: 20, cursor: 'pointer' }}>✕</button>
        </div>
        <p style={{ fontSize: 13, color: '#94a3b8', margin: '0 0 14px' }}>
          Crea tu perfil gratis para guardar tus presupuestos y verlos luego en <strong>Mi Perfil</strong>.
        </p>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input style={input} placeholder="Nombre completo" value={f.nombre} onChange={set('nombre')} required />
          <input style={input} type="email" placeholder="Correo electrónico" value={f.email} onChange={set('email')} required />
          <input style={input} type="tel" placeholder="WhatsApp (opcional)" value={f.telefono} onChange={set('telefono')} />

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#cbd5e1', cursor: 'pointer' }}>
            <input type="checkbox" checked={crearCuenta} onChange={(e) => setCrearCuenta(e.target.checked)} />
            Crear mi cuenta (recomendado)
          </label>
          {crearCuenta && (
            <input style={input} type="password" placeholder="Contraseña (mín. 6 caracteres)" value={f.password} onChange={set('password')} />
          )}

          {msg && <div style={{ fontSize: 12, color: '#fca5a5' }}>{msg}</div>}

          <button type="submit" className="btn-action-primary" disabled={busy} style={{ padding: '11px 14px', fontSize: 14 }}>
            {busy ? 'Procesando…' : crearCuenta ? 'Crear perfil y descargar' : 'Descargar resumen gratis'}
          </button>
          <div style={{ fontSize: 11, color: '#64748b', textAlign: 'center' }}>
            Tratamiento de datos conforme a la Ley 1581 de 2012. <a href="/privacidad" target="_blank" rel="noreferrer" style={{ color: '#94a3b8' }}>Política de privacidad</a>
          </div>
        </form>
      </div>
    </div>
  );
}
