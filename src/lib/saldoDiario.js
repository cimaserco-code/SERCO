import { supabase } from "@/lib/supabaseClient";

const STORAGE_KEY = "serco_reportes_saldo_diario";
const TABLE_NAME = "reportes_saldo_diario";

const isValidUuid = (val) =>
  typeof val === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

export function getLocalReportesSaldoDiario() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn("Error leyendo reportes de saldo diario locales:", err);
    return [];
  }
}

export function saveLocalReportesSaldoDiario(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list || []));
    window.dispatchEvent(new CustomEvent("serco_saldo_diario_updated", { detail: list }));
    window.dispatchEvent(new CustomEvent("serco_egresos_updated"));
  } catch (err) {
    console.warn("Error guardando reportes de saldo diario locales:", err);
  }
}

export function buildSaldoDiarioId(fecha, sedeId) {
  const cleanDate = String(fecha || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const cleanSede = sedeId ? String(sedeId).trim() : "general";
  return `saldo-${cleanDate}-${cleanSede}`;
}

function normalizeReporte(row) {
  if (!row) return null;
  const movimientosManuales = Array.isArray(row.movimientos_manuales)
    ? row.movimientos_manuales
    : [];
  const movimientosSnapshot = Array.isArray(row.movimientos_snapshot)
    ? row.movimientos_snapshot
    : [];

  return {
    ...row,
    id: row.id || buildSaldoDiarioId(row.fecha, row.sede_id),
    fecha: String(row.fecha || "").slice(0, 10),
    mes: row.mes || String(row.fecha || "").slice(0, 7),
    sede_id: row.sede_id || null,
    sede_nombre: row.sede_nombre || "General",
    saldo_inicial: Number(row.saldo_inicial) || 0,
    total_ingresos: Number(row.total_ingresos) || 0,
    total_egresos: Number(row.total_egresos) || 0,
    saldo_calculado: Number(row.saldo_calculado) || 0,
    saldo_final:
      row.saldo_final !== null && row.saldo_final !== undefined && row.saldo_final !== ""
        ? Number(row.saldo_final)
        : null,
    diferencia: Number(row.diferencia) || 0,
    estado: row.estado || "abierto",
    movimientos_manuales: movimientosManuales,
    movimientos_snapshot: movimientosSnapshot,
  };
}

function sortByDateDesc(list) {
  return [...list].sort((a, b) => {
    const cmp = String(b.fecha || "").localeCompare(String(a.fecha || ""));
    if (cmp !== 0) return cmp;
    return String(b.updated_at || b.created_at || "").localeCompare(
      String(a.updated_at || a.created_at || "")
    );
  });
}

function mergeReportes(remoteList = [], localList = []) {
  const map = new Map();
  (localList || []).forEach((item) => {
    const norm = normalizeReporte(item);
    if (norm) map.set(norm.id, norm);
  });
  (remoteList || []).forEach((item) => {
    const norm = normalizeReporte(item);
    if (!norm) return;
    const existing = map.get(norm.id);
    if (!existing) {
      map.set(norm.id, norm);
    } else {
      const remoteTs = new Date(norm.updated_at || norm.created_at || 0).getTime();
      const localTs = new Date(existing.updated_at || existing.created_at || 0).getTime();
      map.set(norm.id, remoteTs >= localTs ? norm : existing);
    }
  });
  return sortByDateDesc(Array.from(map.values()));
}

/**
 * Obtiene los reportes de saldo diario desde Supabase (con respaldo localStorage)
 * filtrando opcionalmente por mes y por sedeFilter ({ sede_id } o { sede_id: { $in: [...] } }).
 */
export async function fetchReportesSaldoDiario({ mes = null, sedeFilter = null } = {}) {
  const localAll = getLocalReportesSaldoDiario();
  let remoteData = [];

  try {
    if (supabase) {
      let query = supabase
        .from(TABLE_NAME)
        .select("*")
        .order("fecha", { ascending: false });

      if (mes) {
        query = query.eq("mes", mes);
      }
      if (sedeFilter?.sede_id) {
        if (typeof sedeFilter.sede_id === "string") {
          query = query.eq("sede_id", sedeFilter.sede_id);
        } else if (Array.isArray(sedeFilter.sede_id?.$in) && sedeFilter.sede_id.$in.length > 0) {
          query = query.in("sede_id", sedeFilter.sede_id.$in);
        }
      }

      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        remoteData = data;
      }
    }
  } catch (err) {
    console.warn("No se pudo consultar reportes_saldo_diario en Supabase, usando respaldo local:", err);
  }

  // Filtrar locales con el mismo criterio
  const filteredLocal = localAll.filter((item) => {
    if (mes && item.mes !== mes) return false;
    if (sedeFilter?.sede_id) {
      if (typeof sedeFilter.sede_id === "string") {
        if (item.sede_id !== sedeFilter.sede_id) return false;
      } else if (Array.isArray(sedeFilter.sede_id?.$in) && sedeFilter.sede_id.$in.length > 0) {
        if (!sedeFilter.sede_id.$in.includes(item.sede_id)) return false;
      }
    }
    return true;
  });

  const merged = mergeReportes(remoteData, filteredLocal);

  // Mantener caché local sincronizado con registros remotos
  if (remoteData.length > 0) {
    const allMerged = mergeReportes(remoteData, localAll);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(allMerged));
    } catch {
      // ignore storage quota errors
    }
  }

  return merged;
}

/**
 * Crea o actualiza un reporte de saldo diario (Inicio de turno, movimientos o Final de turno).
 */
export async function upsertReporteSaldoDiario(reporte) {
  const nowIso = new Date().toISOString();
  const normalized = normalizeReporte({
    ...reporte,
    created_at: reporte.created_at || nowIso,
    updated_at: nowIso,
  });

  const localAll = getLocalReportesSaldoDiario();
  const idx = localAll.findIndex((r) => r.id === normalized.id);
  const nextList =
    idx >= 0
      ? localAll.map((r, i) => (i === idx ? normalized : r))
      : [normalized, ...localAll];

  saveLocalReportesSaldoDiario(sortByDateDesc(nextList));

  let syncedRemote = false;
  try {
    if (supabase) {
      const payload = {
        ...normalized,
        sede_id: isValidUuid(normalized.sede_id) ? normalized.sede_id.trim() : null,
      };
      const { error } = await supabase.from(TABLE_NAME).upsert(payload, { onConflict: "id" });
      if (!error) {
        syncedRemote = true;
      } else {
        console.warn("Supabase upsert reportes_saldo_diario falló (guardado localmente):", error.message);
      }
    }
  } catch (err) {
    console.warn("Error sincronizando reportes_saldo_diario:", err);
  }

  return { record: normalized, syncedRemote };
}

/**
 * Elimina un reporte de saldo diario.
 */
export async function deleteReporteSaldoDiario(id) {
  if (!id) return;
  const localAll = getLocalReportesSaldoDiario().filter((r) => r.id !== id);
  saveLocalReportesSaldoDiario(localAll);

  try {
    if (supabase) {
      await supabase.from(TABLE_NAME).delete().eq("id", id);
    }
  } catch (err) {
    console.warn("Error eliminando reporte de saldo diario en Supabase:", err);
  }
}

/**
 * Construye la lista unificada de movimientos de un día específico a partir de:
 * - Egresos generales de esa fecha
 * - Recargas celulares de esa fecha
 * - Mantenimientos de esa fecha
 * - Gasolina de esa fecha
 * - Movimientos manuales (ingresos o salidas) capturados en la pestaña Saldo
 */
export function buildDailyMovimientos({
  fecha,
  sedeId = null,
  egresos = [],
  recargas = [],
  saldosCelular = [],
  mantenimientos = [],
  gasolinas = [],
  movimientosManuales = [],
}) {
  const cleanDate = String(fecha || "").slice(0, 10);
  const matchesSede = (recordSedeId) => {
    if (!sedeId || sedeId === "all") return true;
    return !recordSedeId || recordSedeId === sedeId;
  };

  const list = [];

  // 1. Egresos generales del día
  (egresos || []).forEach((item) => {
    if (String(item.fecha || "").slice(0, 10) !== cleanDate) return;
    if (!matchesSede(item.sede_id)) return;
    const monto = Number(item.monto) || 0;
    if (monto <= 0) return;
    list.push({
      id: `egreso-${item.id}`,
      origen: "Egreso",
      tipo: "egreso",
      concepto: item.concepto || "Egreso general",
      descripcion: item.descripcion || "",
      monto,
      fecha: cleanDate,
      hora: item.created_at || item.created_date || null,
      automatico: true,
    });
  });

  // 2. Recargas celulares del día
  const saldoById = new Map((saldosCelular || []).map((s) => [s.id, s]));
  (recargas || []).forEach((r) => {
    if (String(r.fecha || "").slice(0, 10) !== cleanDate) return;
    const parentSaldo = saldoById.get(r.saldo_id);
    if (!matchesSede(parentSaldo?.sede_id || r.sede_id)) return;
    const monto = Number(r.monto) || 0;
    if (monto <= 0) return;
    list.push({
      id: `recarga-${r.id || `${r.saldo_id}-${r.fecha}-${monto}`}`,
      origen: "Celular",
      tipo: "egreso",
      concepto: `Recarga ${parentSaldo?.numero_telefono || ""}`.trim(),
      descripcion: parentSaldo?.nombre || parentSaldo?.responsable || "",
      monto,
      fecha: cleanDate,
      hora: r.created_at || null,
      automatico: true,
    });
  });

  // 3. Mantenimientos del día
  (mantenimientos || []).forEach((m) => {
    if (String(m.fecha || "").slice(0, 10) !== cleanDate) return;
    if (!matchesSede(m.sede_id)) return;
    const monto = Number(m.monto) || 0;
    if (monto <= 0) return;
    list.push({
      id: `mant-${m.id}`,
      origen: "Mantenimiento",
      tipo: "egreso",
      concepto: m.tipo_mantenimiento || "Mantenimiento vehicular",
      descripcion: [m.vehiculo, m.taller, m.descripcion].filter(Boolean).join(" · "),
      monto,
      fecha: cleanDate,
      hora: m.created_at || null,
      automatico: true,
    });
  });

  // 4. Gasolina del día
  (gasolinas || []).forEach((g) => {
    if (String(g.fecha || "").slice(0, 10) !== cleanDate) return;
    if (!matchesSede(g.sede_id)) return;
    const monto = Number(g.monto) || 0;
    if (monto <= 0) return;
    list.push({
      id: `gas-${g.id}`,
      origen: "Gasolina",
      tipo: "egreso",
      concepto: `Gasolina ${g.vehiculo || ""}`.trim(),
      descripcion: [g.gasolinera, g.litros ? `${g.litros} L` : ""].filter(Boolean).join(" · "),
      monto,
      fecha: cleanDate,
      hora: g.created_at || null,
      automatico: true,
    });
  });

  // 5. Movimientos manuales de caja (ingresos / salidas directas)
  (movimientosManuales || []).forEach((mv) => {
    const monto = Number(mv.monto) || 0;
    if (monto <= 0) return;
    list.push({
      id: mv.id,
      origen: mv.tipo === "ingreso" ? "Ingreso Caja" : "Salida Caja",
      tipo: mv.tipo === "ingreso" ? "ingreso" : "egreso",
      concepto: mv.concepto || (mv.tipo === "ingreso" ? "Ingreso a caja" : "Salida de caja"),
      descripcion: mv.descripcion || "",
      monto,
      fecha: cleanDate,
      hora: mv.hora || null,
      usuario: mv.usuario || "",
      automatico: false,
    });
  });

  const totalIngresos = list
    .filter((m) => m.tipo === "ingreso")
    .reduce((acc, m) => acc + m.monto, 0);
  const totalEgresos = list
    .filter((m) => m.tipo === "egreso")
    .reduce((acc, m) => acc + m.monto, 0);

  return {
    movimientos: list,
    totalIngresos,
    totalEgresos,
  };
}
