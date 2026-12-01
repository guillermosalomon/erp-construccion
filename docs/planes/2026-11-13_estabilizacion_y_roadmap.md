# Plan: estabilización y hoja de ruta (noviembre 2026)

## ▶ Registro de ejecución (para retomar si se acaban los créditos)

Regla: al terminar cada etapa → `eslint` + `npm run build` → commit → **detenerse**. Para continuar, basta con decir *"continúa con la siguiente etapa"*. El agente lee esta tabla y `git log`.

| Etapa | Contenido | Estado |
|---|---|---|
| 0 | RLS de tiendas, POS y personal | ✅ Resuelto (el usuario actualizó Supabase y ya responde; verificado el 13-nov) |
| 1 | **Precios en $0 en /registro** (afiliaciones) + textos de afiliación + coherencia de precios + seguridad de la exportación | ✅ 14-nov (commit "etapa 1") |
| 2 | Cotizador: cantidad 0, reordenar, eventos/analítica, modal de perfil antes de exportar, guardar proyecto → ERP | ✅ 30-nov (commit "etapa 2") · **Requiere ejecutar `migration-fase25-cotizador-analitica.sql` en Supabase** |
| 3 | Menú "Iniciar sesión / Mi perfil" + estructura completa de **Mi Perfil** + suscripciones (renovar/cancelar) + eliminar usuario (solo ADMIN) | ⏳ |
| 4 | Bonos de descuento (1 canje por correo, configurable) | ⏳ |
| 5 | APU: override por proyecto / catálogo / nuevo · Gantt automático · buscadores de logística | ⏳ |
| 6 | Inmobiliarias (revisión) · Excel → BD del ERP (importar, plantilla descargable, carga por organización) · categorías separadas · documentación | ⏳ |

### Decisiones confirmadas por el usuario (13-nov)
- Precios correctos: Export $19.900 · Mensual $39.900 · Semestral $99.900 · Anual $179.900.
- **Bug de afiliaciones**: `/registro?tipo=…` muestra $0 porque `registro/page.js` usa `pl.precio` como número, pero desde la unificación de planes `precio` es un objeto `{COP, USD}` (`formatMoney(objeto)` → $0). Se corrige en la Etapa 1.
- Bonos: 1 canje por correo, configurable. Eliminar usuarios: solo ADMIN. Mi Perfil → `/mi-portal`.
- **Excel maestro: NO se sobrescribe.** Es la fuente para poblar la BD del ERP (catálogo Kalarti). Los suscriptores **no** editan la BD compartida: descargan la plantilla desde el ERP y la cargan en su propia organización (catálogo privado por tenant). Ver Etapa 6.
- Personal: por ahora no hay personal cargado, así que es normal que `personal_proyecto` tenga 0 filas.

> Archivo con nombre propio (`plan_estabilizacion_y_roadmap_nov2026.md`) para que **no sobrescriba** planes anteriores. Al aprobarlo se copia a `erp-construccion/docs/planes/`, dentro del repositorio.

---

## 0. Diagnóstico: qué se rompió y por qué

Revisé el historial de git, las otras conversaciones de la carpeta (incluida la de hoy, `22caa97a…`, que generó el Excel maestro) y probé la base de datos **con una sesión iniciada real** (cuenta de scripts de `.env.local`). Esto encontré:

| Síntoma | Causa real (comprobada) | Gravedad |
|---|---|---|
| No aparecen las tiendas / puntos de venta Kalarti en el ERP | Con sesión iniciada, `mk_tiendas`, `mk_puntos_venta`, `mk_ofertas` y `personal` devuelven el error **`42P17 infinite recursion detected in policy for relation "personal"`**. La política `personal_select` (de `migration-fase22-ecosistema-talento.sql`) consulta `postulaciones_profesionales`, y la política `post_select` de esa tabla consulta `personal`: **un ciclo**. | 🔴 Crítica |
| No aparecen en el Marketplace web | Es el mismo error: en el navegador tienes la sesión abierta y el cliente de Supabase envía tu token. Los visitantes anónimos **sí** ven las 1.552 ofertas (lo comprobé). | 🔴 Crítica |
| "El cotizador sigue calculando" | El cotizador lee el catálogo **en el servidor sin sesión** (`crearClienteLectura`), así que no pasa por el ciclo. Los datos **no se perdieron**: 2 tiendas, 2 sedes y 1.653 ofertas siguen intactas. | — |
| Personal / Equipo de obra vacío en el ERP | Mismo ciclo en `personal`. `personal_proyecto` devuelve 0 filas (hay que verificar si es real o un efecto colateral). | 🔴 |
| "Se desconfiguraron los costos de los planes" | En git **los precios del código no cambiaron**: Export $19.900 · Mensual $39.900 · Semestral $99.900 · Anual $179.900. Sí hay **incoherencias**: la insignia del semestral dice "Ahorra 16 %" y las características dicen "Ahorra 58 %"; el respaldo del servidor de Mercado Pago usa $49.900 para el mensual mientras el código usa $39.900. Además el ERP no tiene dónde editarlos. | 🟠 |
| 🚨 **Encontrado durante la revisión** | `POST /api/cotizador/export` entrega la versión **completa (de pago)** si alguien envía `tipo:'completo'`, **sin verificar pago ni suscripción**. | 🔴 Seguridad / ingresos |
| Cotizador: un APU con cantidad 0 desaparece | `src/app/cotizador/page.js` línea 187: `.filter(it => it.cantidad > 0)`. | 🟡 |
| Los proyectos guardados en el cotizador no llegan al ERP | `SaveProjectModal` solo registra una *solicitud* (`/api/cotizador/solicitud`); no crea `proyectos` ni `presupuesto_items`. | 🟠 |
| La sesión con Gemini sobrescribió planes y walkthroughs | El agente reutiliza los nombres `implementation_plan.md` y `walkthrough.md` en cada conversación, y esos archivos no forman parte del repositorio. | Proceso |

> [!NOTE]
> La conversación con Gemini de hoy **no modificó código del ERP**: solo generó `BD_MAESTRA_ERP_KALARTI_2026.xlsx` y `scripts/bd-excel/` (siguen sin commit). El ciclo de RLS viene de la migración `fase22` que se ejecutó en Supabase.

---

## 1. Cómo manejarlo de ahora en adelante (buenas prácticas)

1. **Un commit al cerrar cada sesión de IA**, sin importar el modelo: `git add -A; git commit -m "sesion: <tema>"`. Si algo se rompe, `git log` y `git revert <hash>` lo deshacen en segundos.
2. **Una rama por tema** (`git checkout -b fix/rls-tiendas`). Vercel genera automáticamente una **URL de vista previa** por rama; solo se pasa a `main` (producción) cuando se ha probado.
3. **Los planes y walkthroughs viven en el repositorio**: `docs/planes/AAAA-MM-DD_<tema>.md` y `docs/walkthroughs/…`. Al terminar cada sesión, pídele a la IA: *"copia el plan y el walkthrough a docs/ con fecha"*. Así ninguna conversación sobrescribe a otra.
4. **No uses dos modelos sobre los mismos archivos a la vez.** Reparto recomendado: **Opus** para lógica, base de datos, seguridad y migraciones; **Gemini** para textos, colores y maquetación. Antes de cambiar de modelo, haz un commit.
5. **Migraciones SQL numeradas y registradas.** Cada `migration-faseNN-*.sql` termina con un `INSERT INTO _migraciones(nombre)`, y antes de ejecutarlas se corre `scripts/rls-smoke-test.mjs` (lo creamos en este plan). Ese script habría detectado el ciclo el mismo día.
6. **Parámetros de negocio en la base de datos, no en el código** (precios de planes, comisiones, teléfonos). Así un cambio de diseño nunca los "desconfigura". Este plan lo aplica a los planes.
7. **`CHANGELOG.md`**: una línea por cambio en producción.
8. **Antes de desplegar**: `npm run build` + `node scripts/rls-smoke-test.mjs`.

---

## User Review Required

> [!CAUTION]
> **Fase 0 requiere que ejecutes un SQL en Supabase** (`migration-fase24-fix-rls-recursion.sql`). Sin eso, ningún cambio de código hace aparecer las tiendas para los usuarios con sesión iniciada. Es idempotente y solo reemplaza políticas.

> [!WARNING]
> **La exportación completa empezará a exigir pago o suscripción en el servidor.** Hoy cualquiera puede descargarla gratis llamando la API directamente. Después de este cambio solo la reciben: pago aprobado por proyecto, suscripción activa (ERP) o staff de Kalarti.

> [!IMPORTANT]
> El alcance es grande (≈ 4–6 sesiones). Propongo ejecutarlo **por fases, con un commit y una verificación por fase**, en este orden de prioridad. Puedes aprobar todo o solo las primeras fases.

## Open Questions

> [!IMPORTANT]
> 1. **Precios de los planes:** ¿cuáles son los correctos? Los actuales en código son Export $19.900 / Mensual $39.900 / Semestral $99.900 / Anual $179.900. Si recuerdas otros valores, indícalos. En cualquier caso quedarán **editables desde el ERP** (`global_config.PLANES_PRECIOS`).
> 2. **Bonos:** ¿un correo puede canjear el mismo bono más de una vez? Propuesta: no, por defecto **1 canje por correo**, configurable.
> 3. **Eliminar usuario:** ¿se habilita también para el rol GERENCIA o **solo ADMIN** (como pediste)? Propuesta: solo ADMIN.
> 4. **Excel maestro:** ¿regenero `BD_MAESTRA_ERP_KALARTI_2026.xlsx` en las dos rutas (`erp-construccion/` y `public/`) y también en `D:\DPTO. ARQUITECTURA\0000 presupuestos`? Propuesta: sí, en las tres, igual que el pipeline actual.
> 5. **"Editar perfil (hoja de vida)" en el menú público:** ¿lleva a `/mi-portal` (portal del profesional, que ya existe)? Propuesta: sí.

---

## Proposed Changes

### Fase 0 — Urgente: restablecer tiendas, POS, Marketplace y Personal

#### [NEW] `migration-fase24-fix-rls-recursion.sql`
Rompe el ciclo con funciones `SECURITY DEFINER`, que no evalúan RLS (la práctica recomendada por Supabase):

```sql
-- IDs de fichas de personal del usuario actual (sin pasar por RLS de personal)
CREATE OR REPLACE FUNCTION public.mis_personal_ids()
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM personal WHERE profile_id = auth.uid() OR user_id = auth.uid();
$$;

-- Personal postulado a convocatorias de mis organizaciones (sin pasar por RLS de postulaciones)
CREATE OR REPLACE FUNCTION public.personal_postulado_a_mis_ofertas()
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT pp.personal_id FROM postulaciones_profesionales pp
  JOIN convocatorias_ofertas co ON co.id = pp.oferta_id
  WHERE co.organizacion_id IN (SELECT public.mis_organizaciones()) OR co.user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.personal_en_proyectos_visibles()
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT personal_id FROM personal_proyecto
  WHERE organizacion_id IN (SELECT public.mis_organizaciones()) OR public.is_kalarti_admin();
$$;

DROP POLICY IF EXISTS personal_select ON personal;
CREATE POLICY personal_select ON personal FOR SELECT TO authenticated USING (
  profile_id = auth.uid() OR user_id = auth.uid()
  OR organizacion_id IN (SELECT public.mis_organizaciones())
  OR public.is_kalarti_admin()
  OR disponible_red_talento = true
  OR id IN (SELECT public.personal_en_proyectos_visibles())
  OR id IN (SELECT public.personal_postulado_a_mis_ofertas())
);

-- post_select / post_insert: reemplazar "SELECT id FROM personal …" por mis_personal_ids()
DROP POLICY IF EXISTS post_select ON postulaciones_profesionales;
CREATE POLICY post_select ON postulaciones_profesionales FOR SELECT TO authenticated USING (
  user_id = auth.uid()
  OR personal_id IN (SELECT public.mis_personal_ids())
  OR oferta_id IN (SELECT id FROM convocatorias_ofertas
                   WHERE organizacion_id IN (SELECT public.mis_organizaciones()) OR user_id = auth.uid())
  OR public.is_kalarti_admin()
);
-- (igual para post_insert)

-- Diagnóstico: lista las políticas mk_* que aún referencian personal, para limpiarlas
-- SELECT tablename, policyname, qual FROM pg_policies
--  WHERE schemaname='public' AND (qual ILIKE '%personal%' OR with_check ILIKE '%personal%');

-- Marketplace: lectura pública explícita y estable
DROP POLICY IF EXISTS mk_tiendas_read ON mk_tiendas;   CREATE POLICY mk_tiendas_read ON mk_tiendas FOR SELECT USING (true);
DROP POLICY IF EXISTS mk_pv_read ON mk_puntos_venta;   CREATE POLICY mk_pv_read ON mk_puntos_venta FOR SELECT USING (true);
DROP POLICY IF EXISTS mk_ofertas_read ON mk_ofertas;   CREATE POLICY mk_ofertas_read ON mk_ofertas FOR SELECT USING (publicado_marketplace = true OR user_id = auth.uid() OR public.es_staff_kalarti());

CREATE TABLE IF NOT EXISTS _migraciones (nombre TEXT PRIMARY KEY, ejecutada_at TIMESTAMPTZ DEFAULT now());
INSERT INTO _migraciones(nombre) VALUES ('fase24-fix-rls-recursion') ON CONFLICT DO NOTHING;
```

#### [NEW] `scripts/rls-smoke-test.mjs`
Inicia sesión con `ERP_SCRIPT_EMAIL` y consulta ~30 tablas. Si alguna devuelve error (`42P17`, `42501`…), falla y lista la tabla. Se ejecuta antes y después de cada migración.

---

### Fase 1 — Precios de planes, seguridad de exportación y textos

#### [MODIFY] `src/lib/cotizador/config.js`, `src/lib/planes.js`
- Corregir la insignia del semestral ("Ahorra 16 %" → el porcentaje calculado) y unificar el respaldo de $49.900.
- Nueva función `obtenerPrecios()`: lee `global_config.PLANES_PRECIOS` (JSON) y, si no existe, usa los valores del código.

#### [MODIFY] `src/app/api/pagos/mercadopago/preference/route.js`, `api/pagos/checkout/route.js`
Precios tomados de `obtenerPrecios()` en el servidor (una sola fuente de verdad).

#### [MODIFY] `src/components/SuscripcionesView.js`
Nuevo panel **"Precios de planes"** (solo ADMIN) para editar valores COP/USD sin tocar código.

#### [MODIFY] `src/app/api/cotizador/export/route.js` (seguridad)
```js
const autorizado = await puedeExportarCompleto({ token, referenciaPago });
// ✓ staff Kalarti  ✓ suscripción ACTIVA y vigente  ✓ pago_plataforma aprobado con esa referencia
if (tipo === 'completo' && !autorizado) return NextResponse.json({ error: 'Requiere pago o plan activo' }, { status: 402 });
```
Con esto se cumple el punto 2: **quien tenga un plan ERP activo descarga la versión completa gratis**.

#### [MODIFY] `src/app/registro/page.js`
Texto responsivo: *"Selecciona tu perfil para configurar tu cuenta y herramientas a la medida desde el primer minuto."* (era el texto anterior, recuperado de git).

---

### Fase 2 — Cotizador: analítica, perfil antes de exportar y paso al ERP

#### [NEW] `migration-fase25-cotizador-analitica-bonos.sql` (incluye también la Fase 4)
```sql
CREATE TABLE cotizador_eventos (
  id BIGSERIAL PRIMARY KEY, created_at TIMESTAMPTZ DEFAULT now(),
  tipo TEXT NOT NULL,          -- BUSQUEDA | AGREGAR_APU | EXPORT_GRATIS | EXPORT_COMPLETO | GUARDAR
  apu_id UUID, termino TEXT, user_id UUID, email TEXT, session_id TEXT, municipio TEXT, meta JSONB
);
-- inserción anónima permitida; lectura solo para staff
CREATE VIEW v_apu_mas_buscados AS SELECT apu_id, count(*) veces FROM cotizador_eventos WHERE tipo='AGREGAR_APU' GROUP BY 1 ORDER BY 2 DESC;
CREATE VIEW v_terminos_mas_buscados AS …;
CREATE VIEW v_exportaciones AS …;   -- quién exporta la versión gratuita (correo, fecha, total)
```
**Buena práctica recomendada:** registrar eventos propios en Supabase (consultables desde el ERP) y enviar los mismos eventos a GA4 (`gtag('event', …)`, que ya está instalado) para ver los embudos de conversión.

#### [NEW] `src/app/api/cotizador/evento/route.js`
Endpoint ligero y tolerante a fallos. Envía eventos al buscar (con espera de 800 ms), agregar un APU, exportar y guardar.

#### [NEW] `src/components/cotizador/CrearPerfilModal.js`
Modal flotante sencillo **antes de exportar la versión gratuita**: nombre, correo y WhatsApp → crea la cuenta CLIENTE (o *"continuar sin cuenta"* con el correo obligatorio). El correo queda en `cotizador_eventos`, así sabes quién exporta.

#### [NEW] Panel `AnaliticaCotizadorView.js` (ERP → Suscripciones & Cotizador)
Top APU agregados, términos buscados sin resultado (para crear nuevos APU), exportaciones gratuitas vs. pagadas y conversión.

#### [MODIFY] `src/app/cotizador/page.js`
- Mantener los ítems con cantidad 0 (eliminar el `.filter`). El cronograma y los totales ya ignoran las cantidades en 0.
- **Reordenar**: arrastrar con el mouse (HTML5 drag) o con el dedo (`pointer events`, sin librerías nuevas), o editar el número de ítem (input `#` que mueve la fila a esa posición).

#### [MODIFY] `SaveProjectModal.js` + [NEW] `src/app/api/cotizador/guardar-proyecto/route.js`
Crea `proyectos` (`plataforma_origen='cotizador'`, `estado='COTIZACION'`, `user_id` del cliente) y sus `presupuesto_items`.
- Usuario con plan ERP → aparece en **Proyectos**.
- Cliente gratuito → aparece en **Proyectos › Cotizaciones** (nueva pestaña con filtro `estado='COTIZACION'` en `ProjectHubView`, visible para el staff).

#### Explicación: cómo funciona el cronograma del cotizador (para la tabla en Excel)
`calcularCronograma` (`src/lib/cotizador/engine.js`):
1. Cada APU tiene una `cuadrilla_codigo`; cada cuadrilla tiene un **`orden` de fase** (1 Preliminares → 2 Estructura/Guadua → 3 Mampostería/Hidro/Eléctrica → …).
2. **Fases en serie (fin → inicio)**: la fase 2 empieza cuando termina la última cuadrilla de la fase 1.
3. **Cuadrillas de la misma fase en paralelo**; dentro de una cuadrilla, los ítems van uno tras otro.
4. Duración = `cantidad / (rendimiento_dia × nº cuadrillas)`, en días hábiles de lunes a sábado.

**Columnas que debes mantener en el Excel** (`08_UNITARIOS_MAESTRO`): `rendimiento_dia`, `cuadrilla_codigo`. En `03_CUADRILLAS`: `orden_fase` y `categorias`. Opcional, pero recomendado: `predecesor_capitulo` para dependencias más finas.

---

### Fase 3 — Menú público, administración de suscripciones y usuarios

#### [MODIFY] `src/app/page.js` (menú superior y footer)
"Acceso al ERP" se reemplaza por **"Iniciar sesión"** (o el avatar si ya hay sesión), con un menú desplegable: **Mi perfil / Hoja de vida** (`/mi-portal`), **Ir al ERP** (si tiene plan o rol) y **Cerrar sesión**.

#### [MODIFY] `src/app/mi-portal/page.js` — estructura completa de **Mi Perfil**
Pestañas según los roles del usuario (se muestran solo las que aplican):

| Pestaña | Contenido | Quién |
|---|---|---|
| Resumen | Estado de verificación, plan activo y vencimiento, accesos rápidos (Cotizador, ERP, Marketplace) | Todos |
| Datos y Hoja de Vida | Datos personales, profesión, cargos, documentos (HV, CC, TP, ARL, alturas), portafolio | Todos / Profesional |
| Mis Planes y Pagos | Suscripción vigente, días restantes, renovar, historial de `pagos_plataforma`, facturas/comprobantes, bonos usados | Todos |
| Mis Presupuestos | Proyectos guardados desde el cotizador (`plataforma_origen='cotizador'`): abrir en el cotizador, duplicar, descargar Excel (completo gratis si tiene plan), estado (Cotización / En ERP / Contratado) | Todos |
| Mis Descargas | Historial de exportaciones (gratis / pagadas) | Todos |
| Postulaciones | Convocatorias aplicadas y su estado | Profesional |
| Mis Inmuebles y Leads | Inmuebles publicados, modalidad, leads | Propietario / Inmobiliaria |
| Mi Comercio | Atajo al POS, tiendas, sedes y estado de afiliación | Comercio |
| Seguridad | Cambiar contraseña, cerrar sesión en todos los dispositivos, solicitar eliminación de datos (Ley 1581) | Todos |

#### [MODIFY] `SuscripcionesView.js`
Por fila: **Aprobar / Renovar vigencia** (selector de días: 30/90/180/365/personalizado; suma a partir de la mayor fecha entre hoy y la vigencia actual) y **Cancelar suscripción** (`estado='CANCELADA'`, `vigencia_hasta=now()`), con confirmación. Cada acción queda en `meta.historial`.

#### [NEW] `src/app/api/admin/usuarios/eliminar/route.js` + [MODIFY] `UsuariosView.js`
- Verifica en el servidor que quien llama sea ADMIN (`is_kalarti_admin` con su token).
- Revisa el historial: `proyectos`, `inventario_transacciones`, `mk_pedidos`, `pagos_plataforma`, `presupuesto_items`.
- **Con historial** → borrado lógico (`profiles.activo=false`, `personal.activo=false`) + bloqueo en Auth (`ban_duration`).
- **Sin historial** → `auth.admin.deleteUser()` (en cascada sobre profiles).

> [!WARNING]
> Necesita **`SUPABASE_SERVICE_ROLE_KEY`** en Vercel y en `.env.local` (hoy no existe). Es la vía oficial para administrar usuarios. Solo se usa en el servidor y nunca se expone al navegador.

---

### Fase 4 — Bonos de descuento

Tablas incluidas en `migration-fase25`:
```sql
CREATE TABLE bonos_descuento (
  id UUID PK DEFAULT gen_random_uuid(), codigo TEXT UNIQUE NOT NULL,
  tipo_descuento TEXT CHECK (tipo_descuento IN ('PORCENTAJE','MONTO')), valor NUMERIC NOT NULL,
  aplica_a TEXT[] DEFAULT '{}',   -- EXPORTAR_EXCEL, PLAN_*, MARKETPLACE, AFILIACION_*  (vacío = todos)
  email_restringido TEXT, usos_maximos INT, usos_por_email INT DEFAULT 1, usos_actuales INT DEFAULT 0,
  monto_minimo NUMERIC DEFAULT 0, vigente_desde TIMESTAMPTZ DEFAULT now(), vigente_hasta TIMESTAMPTZ,
  activo BOOLEAN DEFAULT true, creado_por UUID, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE bonos_canjes (id UUID PK, bono_id UUID REFERENCES bonos_descuento, email TEXT, user_id UUID,
  tipo_producto TEXT, monto_base NUMERIC, descuento NUMERIC, monto_final NUMERIC, referencia_pago TEXT,
  estado TEXT DEFAULT 'RESERVADO', created_at TIMESTAMPTZ DEFAULT now());
-- RLS: solo staff lee/escribe; la validación pasa por el endpoint del servidor
```
- **[NEW] `BonosAdminView.js`** (Finanzas/Suscripciones): crear bonos (incluye generación en lote: "crear 50 códigos únicos"), listar con usos y desactivar.
- **[NEW] `POST /api/pagos/validar-bono`** `{codigo, tipoProducto, userEmail, montoBase}` → valida vigencia, tope, correo y producto, y devuelve `{descuento, total}`.
- **[MODIFY]** `PlansAndPayModal.js` y `marketplace/checkout`: campo *"¿Tienes un cupón?"* con botón **Aplicar**. La preferencia de Mercado Pago **recalcula el descuento en el servidor**; el canje pasa a `CONFIRMADO` cuando el webhook aprueba el pago.

---

### Fase 5 — ERP: APU por proyecto, Gantt automático y buscadores de logística

#### [MODIFY] `APUModal.js` / `PresupuestoView.js`
Al pulsar "Guardar cambios" abre un modal con 3 opciones:
1. **Solo en este proyecto** → guarda `presupuesto_items.apu_override` (JSONB con rendimiento y líneas) sin tocar el catálogo. El motor de costos usa el override cuando existe.
2. **Actualizar en catálogo** → solo ADMIN o un APU de su organización.
3. **Crear como nuevo APU** → clona el APU y su detalle con nuevo código y nombre, y vincula el ítem al nuevo APU.

Requiere `ALTER TABLE presupuesto_items ADD COLUMN apu_override JSONB` (en `fase25`).

> [!NOTE]
> Hoy el modal edita `apu_detalle` en directo con cada cambio (dispatch inmediato). Lo cambiaré a **edición en borrador local** y la persistencia solo ocurrirá al elegir una de las 3 opciones.

#### [MODIFY] `ProgressView.js` + `StoreContext.js` (Gantt ERP)
- Ya existe `predecesor_item_num` con flechas. Se agrega **reprogramación automática fin → inicio** (más un desfase opcional en días): al cambiar una fecha o la duración, los sucesores se desplazan en cascada, saltando domingos con la misma regla del cotizador.
- Fecha **manual con candado** 🔒: si el usuario fija una fecha, no se recalcula. Con el candado abierto, sigue a su predecesora.
- Botón **"Encadenar actividades"**: vuelve dependiente cada ítem del anterior dentro del capítulo, o aplica la lógica de fases por cuadrilla del cotizador.
- Detección de ciclos (A→B→A) con aviso.

#### [MODIFY] `AbastecimientoObraView.js`
Se replica la barra *"Buscar…"* de `BodegaObraView`, filtrando con `useMemo` sobre el estado local (sin consultas a Supabase):
- **Requerimientos por fecha**: material, código y actividad/capítulo.
- **Órdenes de compra y traslados**: número de OC/traslado, proveedor, bodega origen/destino y estado.

---

### Fase 6 — Inmobiliarias (revisión), Excel maestro y documentación

#### Revisión de la estructura de inmobiliarias (`publicar-inmueble`, `InmueblesView`, `fase23`)
Se verifica y, si hace falta, se completa:
- Modalidades `PARTICULAR_3` (3 %) e `INMOBILIARIA_03` (0,3 %) guardadas en el inmueble y **congeladas al publicar** (la comisión pactada no cambia si después cambia la tarifa).
- La inmobiliaria funciona como `organizaciones.tipo='INMOBILIARIA'`. Sus corredores son `organizacion_miembros` con rol `CORREDOR` (reutiliza el multi-tenant, en vez de tablas paralelas).
- Leads asignados a un corredor y aislados por organización; los datos del propietario particular nunca se exponen en `v_inmuebles_publicos`.
- Registro de la comisión al marcar "Vendido" (base para facturación).
- Aceptación de términos contractuales (versión + fecha + IP) en el formulario de publicación (Ley 1581).

Entregaré un informe con lo encontrado antes de modificar.

#### Excel maestro → base de datos del ERP (revisado según el usuario)
- **[NEW] `scripts/bd-excel/import_to_supabase.mjs`**: lee `BD_MAESTRA_ERP_KALARTI_2026.xlsx` (solo lectura) y hace *upsert* por `codigo` en `categorias` (con `aplica_a = 'INSUMO' | 'APU'`, **listas independientes**), `insumos`, `cargos`, `cargo_detalle`, `apu` y `apu_detalle` del catálogo Kalarti. Incluye modo `--dry-run` con reporte de diferencias.
- **Catálogo por organización**: columnas `organizacion_id` (NULL = catálogo Kalarti público) en `insumos`, `apu` y `apu_detalle`. El suscriptor ve el catálogo Kalarti en solo lectura más el suyo propio, editable.
- **[NEW] ERP → "Descargar plantilla"**: genera el Excel con la misma estructura desde la BD (solo para planes activos).
- **[NEW] ERP → "Cargar mi base de datos"**: el suscriptor sube su Excel, se valida y se importa a su organización. Nunca toca el catálogo Kalarti.
- Categorías: el `CategoriasView` del ERP muestra dos pestañas separadas, **Insumos** y **APU**.

#### (Anterior, descartado) [MODIFY] `scripts/bd-excel/build_bd_excel.mjs` + verificación
Categorías **independientes** en dos hojas nuevas:
- `11_CATEGORIAS_INSUMOS` (las 26 de almacén, con código `CI-xx`).
- `12_CATEGORIAS_APU` (capítulos de obra, con código `CA-xx`, alineados con `01_DISCIPLINAS_CAPITULOS`).

`05_INSUMOS_MAESTRO.categoria` y `08_UNITARIOS_MAESTRO.categoria` pasan a listas desplegables (validación de datos) apuntando a su propia hoja. `verify_bd_excel.mjs` comprueba que no haya categorías huérfanas ni cruzadas. Al final se hace commit de `scripts/bd-excel/` y del Excel.

#### [MODIFY] `DOCUMENTACION_SISTEMA.md`, `README.md` · [NEW] `CHANGELOG.md`, `docs/planes/`, `docs/walkthroughs/`
Manual actualizado: arquitectura, todas las migraciones en orden, RLS, endpoints, flujos (cotizador → ERP, bonos, suscripciones) y la guía de buenas prácticas de la sección 1.

---

## Verification Plan

### Automated Tests
```powershell
cd erp-construccion
node scripts/rls-smoke-test.mjs          # antes de fase24: falla en personal/mk_*; después: 0 errores
npx eslint <archivos modificados>         # 0 errores
npm run build                             # compila las 56+ rutas
node scripts/bd-excel/build_bd_excel.mjs; node scripts/bd-excel/verify_bd_excel.mjs
```
Pruebas puntuales con `node -e`: `/api/cotizador/export` con `tipo:'completo'` sin pago → **402**; con suscripción activa → 200. `/api/pagos/validar-bono` con un bono vencido, otro agotado y otro de un correo ajeno → rechazados.

### Manual Verification
1. Tras ejecutar `fase24` en Supabase: en el ERP con sesión iniciada → Punto de Venta muestra **KALARTI Pasto** y **KALARTI Ricaurte**. En `/marketplace` con sesión iniciada aparecen los productos.
2. En el cotizador: poner un APU en 0 (sigue en la lista), arrastrarlo desde el celular y exportar la versión gratuita (aparece el modal de perfil). Revisar que el evento aparezca en Analítica.
3. Guardar un proyecto desde el cotizador → aparece en ERP › Proyectos › Cotizaciones.
4. Suscripciones: renovar +30 días y cancelar. Usuarios: eliminar un usuario de prueba sin historial (borrado definitivo) y uno con historial (queda inactivo y no puede iniciar sesión).
5. Gantt ERP: mover la fecha de una actividad con sucesoras → se desplazan en cascada; con el candado puesto no se mueven.
6. Cada fase se publica primero en una **URL de vista previa de Vercel** (rama) y después en `main`.
