-- ==============================================================================
-- Migración: Tabla para Reportes de Saldo Diario (Inicio y Final de Turno)
-- Permite registrar el saldo de dinero al inicio del día, reflejar movimientos
-- (egresos, recargas, mantenimiento, gasolina y movimientos de caja) y guardar
-- el cierre al final del turno para consulta ejecutiva (CEO) en Overview.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.reportes_saldo_diario (
  id text PRIMARY KEY,
  fecha text NOT NULL,
  mes text NOT NULL,
  sede_id uuid REFERENCES public.sedes(id) ON DELETE SET NULL,
  sede_nombre text,
  saldo_inicial numeric NOT NULL DEFAULT 0,
  hora_inicio timestamptz,
  usuario_inicio text,
  notas_inicio text,
  total_ingresos numeric NOT NULL DEFAULT 0,
  total_egresos numeric NOT NULL DEFAULT 0,
  saldo_calculado numeric NOT NULL DEFAULT 0,
  saldo_final numeric,
  diferencia numeric DEFAULT 0,
  hora_cierre timestamptz,
  usuario_cierre text,
  notas_cierre text,
  estado text NOT NULL DEFAULT 'abierto',
  movimientos_manuales jsonb NOT NULL DEFAULT '[]'::jsonb,
  movimientos_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reportes_saldo_diario_fecha_idx
  ON public.reportes_saldo_diario (fecha DESC);

CREATE INDEX IF NOT EXISTS reportes_saldo_diario_mes_idx
  ON public.reportes_saldo_diario (mes);

CREATE INDEX IF NOT EXISTS reportes_saldo_diario_sede_idx
  ON public.reportes_saldo_diario (sede_id);

CREATE INDEX IF NOT EXISTS reportes_saldo_diario_estado_idx
  ON public.reportes_saldo_diario (estado);

ALTER TABLE public.reportes_saldo_diario ENABLE ROW LEVEL SECURITY;

GRANT ALL ON public.reportes_saldo_diario TO anon, authenticated;

DROP POLICY IF EXISTS "reportes_saldo_diario_full_access" ON public.reportes_saldo_diario;
CREATE POLICY "reportes_saldo_diario_full_access"
  ON public.reportes_saldo_diario
  FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);
