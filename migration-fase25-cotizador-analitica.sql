-- ============================================================================
-- FASE 25 — Analítica del Cotizador + Proyectos guardados desde el Cotizador
-- Ejecutar en Supabase → SQL Editor. Idempotente.
--
-- 1. cotizador_eventos: búsquedas, APU agregados, exportaciones (gratis/pago) y guardados.
--    Inserción pública (anon/authenticated); lectura SOLO staff Kalarti.
-- 2. Vistas de analítica (security_invoker → respetan la RLS de la tabla).
-- 3. proyectos.estado admite 'COTIZACION' (proyectos de clientes sin plan) y 'EN_EJECUCION'.
-- ============================================================================

-- ─── 1. Tabla de eventos ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.cotizador_eventos (
  id          BIGSERIAL PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  tipo        TEXT NOT NULL CHECK (tipo IN ('BUSQUEDA','AGREGAR_APU','EXPORT_GRATIS','EXPORT_COMPLETO','GUARDAR','PERFIL_CREADO')),
  apu_id      UUID,
  termino     TEXT,
  resultados  INT,
  user_id     UUID,
  email       TEXT,
  session_id  TEXT,
  municipio   TEXT,
  total       NUMERIC(16,2),
  meta        JSONB DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_cot_eventos_tipo_fecha ON public.cotizador_eventos(tipo, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cot_eventos_apu ON public.cotizador_eventos(apu_id) WHERE apu_id IS NOT NULL;

ALTER TABLE public.cotizador_eventos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cot_eventos_insert ON public.cotizador_eventos;
DROP POLICY IF EXISTS cot_eventos_select ON public.cotizador_eventos;
CREATE POLICY cot_eventos_insert ON public.cotizador_eventos
  FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY cot_eventos_select ON public.cotizador_eventos
  FOR SELECT TO authenticated USING (public.es_staff_kalarti());

-- ─── 2. Vistas de analítica ────────────────────────────────────────────────
CREATE OR REPLACE VIEW public.v_cot_apu_mas_agregados WITH (security_invoker = true) AS
SELECT e.apu_id, a.nombre, a.categoria_apu AS capitulo, count(*)::INT AS veces,
       count(DISTINCT coalesce(e.email, e.session_id))::INT AS usuarios,
       max(e.created_at) AS ultima_vez
FROM public.cotizador_eventos e
LEFT JOIN public.apu a ON a.id = e.apu_id
WHERE e.tipo = 'AGREGAR_APU' AND e.apu_id IS NOT NULL
GROUP BY e.apu_id, a.nombre, a.categoria_apu
ORDER BY veces DESC;

CREATE OR REPLACE VIEW public.v_cot_terminos_buscados WITH (security_invoker = true) AS
SELECT lower(trim(termino)) AS termino, count(*)::INT AS veces,
       min(resultados)::INT AS min_resultados,
       bool_or(coalesce(resultados, 1) = 0) AS sin_resultados,
       max(created_at) AS ultima_vez
FROM public.cotizador_eventos
WHERE tipo = 'BUSQUEDA' AND coalesce(trim(termino), '') <> ''
GROUP BY lower(trim(termino))
ORDER BY veces DESC;

CREATE OR REPLACE VIEW public.v_cot_exportaciones WITH (security_invoker = true) AS
SELECT id, created_at, tipo, email, user_id, municipio, total,
       meta->>'proyecto' AS proyecto, (meta->>'items')::INT AS items
FROM public.cotizador_eventos
WHERE tipo IN ('EXPORT_GRATIS','EXPORT_COMPLETO','GUARDAR','PERFIL_CREADO')
ORDER BY created_at DESC;

-- ─── 3. Estado COTIZACION en proyectos ─────────────────────────────────────
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname FROM pg_constraint c
    WHERE c.conrelid = 'public.proyectos'::regclass AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%estado%'
  LOOP
    EXECUTE format('ALTER TABLE public.proyectos DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;
ALTER TABLE public.proyectos
  ADD CONSTRAINT proyectos_estado_check
  CHECK (estado IN ('COTIZACION','PLANEACION','EJECUCION','EN_EJECUCION','FINALIZADO','CANCELADO')) NOT VALID;

-- ─── 4. Registro de migraciones ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public._migraciones (nombre TEXT PRIMARY KEY, ejecutada_at TIMESTAMPTZ DEFAULT now());
INSERT INTO public._migraciones(nombre) VALUES ('fase25-cotizador-analitica') ON CONFLICT DO NOTHING;
