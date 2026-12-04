import React, { useEffect, useMemo, useState } from "react";
import {
  Wallet,
  PlayCircle,
  CheckCircle2,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  Calendar,
  Clock,
  Trash2,
  Eye,
  FileCheck2,
  AlertCircle,
  Lock,
  Edit3,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import {
  buildDailyMovimientos,
  buildSaldoDiarioId,
  deleteReporteSaldoDiario,
  fetchReportesSaldoDiario,
  upsertReporteSaldoDiario,
} from "@/lib/saldoDiario";

function formatMoney(val) {
  const num = Number(val) || 0;
  return `$${num.toLocaleString("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatTimeShort(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleTimeString("es-MX", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function formatDateLong(dateStr) {
  if (!dateStr) return "—";
  try {
    return new Date(`${dateStr}T12:00:00`).toLocaleDateString("es-MX", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

function getDefaultDateForMonth(monthStr) {
  const today = new Date().toISOString().slice(0, 10);
  if (today.startsWith(monthStr)) return today;
  return `${monthStr}-01`;
}

export default function SaldoDiarioTab({
  currentMonth,
  sedes = [],
  defaultSedeId = "",
  sedeFilter = {},
  egresos = [],
  recargas = [],
  saldosCelular = [],
  mantenimientos = [],
  gasolinas = [],
  canCreate = false,
  canEdit = false,
  canDelete = false,
}) {
  const { user } = useAuth();
  const { toast } = useToast();

  const currentUserName =
    user?.full_name || user?.nombre || user?.name || user?.email || "Usuario";

  const [selectedDate, setSelectedDate] = useState(() =>
    getDefaultDateForMonth(currentMonth)
  );
  const [selectedSedeId, setSelectedSedeId] = useState(
    () => defaultSedeId || "general"
  );
  const [reportes, setReportes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Modales
  const [inicioModalOpen, setInicioModalOpen] = useState(false);
  const [inicioForm, setInicioForm] = useState({ saldo_inicial: "", notas_inicio: "" });

  const [cierreModalOpen, setCierreModalOpen] = useState(false);
  const [cierreForm, setCierreForm] = useState({ saldo_final: "", notas_cierre: "" });

  const [movModalOpen, setMovModalOpen] = useState(false);
  const [movForm, setMovForm] = useState({
    tipo: "egreso",
    concepto: "",
    descripcion: "",
    monto: "",
  });

  const [detailReport, setDetailReport] = useState(null);
  const [deleteReportId, setDeleteReportId] = useState(null);

  // Sincronizar fecha al cambiar de mes
  useEffect(() => {
    setSelectedDate((prev) =>
      prev && prev.startsWith(currentMonth)
        ? prev
        : getDefaultDateForMonth(currentMonth)
    );
  }, [currentMonth]);

  // Sincronizar sede cuando cambia defaultSedeId
  useEffect(() => {
    if (defaultSedeId) {
      setSelectedSedeId(defaultSedeId);
    }
  }, [defaultSedeId]);

  async function loadReportes() {
    setLoading(true);
    try {
      const data = await fetchReportesSaldoDiario({
        mes: currentMonth,
        sedeFilter,
      });
      setReportes(data || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReportes();
  }, [currentMonth, sedeFilter]);

  const effectiveSedeId =
    selectedSedeId && selectedSedeId !== "general" ? selectedSedeId : null;

  const getSedeNombre = (sedeId) => {
    if (!sedeId) return "General";
    return sedes.find((s) => s.id === sedeId)?.nombre || "General";
  };

  // Reporte activo del día y sede seleccionados
  const activeReportId = buildSaldoDiarioId(selectedDate, effectiveSedeId);
  const activeReport = useMemo(() => {
    return (
      reportes.find((r) => r.id === activeReportId) ||
      reportes.find(
        (r) =>
          r.fecha === selectedDate &&
          (r.sede_id || null) === (effectiveSedeId || null)
      ) ||
      null
    );
  }, [reportes, activeReportId, selectedDate, effectiveSedeId]);

  const isClosed = activeReport?.estado === "cerrado";

  // Movimientos del día reflejados en vivo
  const dailySummary = useMemo(() => {
    return buildDailyMovimientos({
      fecha: selectedDate,
      sedeId: effectiveSedeId,
      egresos,
      recargas,
      saldosCelular,
      mantenimientos,
      gasolinas,
      movimientosManuales: activeReport?.movimientos_manuales || [],
    });
  }, [
    selectedDate,
    effectiveSedeId,
    egresos,
    recargas,
    saldosCelular,
    mantenimientos,
    gasolinas,
    activeReport?.movimientos_manuales,
  ]);

  const saldoInicial = activeReport ? Number(activeReport.saldo_inicial) || 0 : 0;
  const saldoCalculado =
    saldoInicial + dailySummary.totalIngresos - dailySummary.totalEgresos;

  // Movimientos con saldo acumulado paso a paso
  const movimientosConSaldo = useMemo(() => {
    let running = saldoInicial;
    return dailySummary.movimientos.map((m) => {
      running = m.tipo === "ingreso" ? running + m.monto : running - m.monto;
      return { ...m, saldoDespues: running };
    });
  }, [dailySummary.movimientos, saldoInicial]);

  // ── Abrir / editar Inicio de Turno ──
  function openInicioModal() {
    setInicioForm({
      saldo_inicial:
        activeReport !== null ? String(activeReport.saldo_inicial ?? "") : "",
      notas_inicio: activeReport?.notas_inicio || "",
    });
    setInicioModalOpen(true);
  }

  async function handleSaveInicio() {
    const montoInicial = Number(inicioForm.saldo_inicial);
    if (inicioForm.saldo_inicial === "" || !Number.isFinite(montoInicial) || montoInicial < 0) {
      toast({
        title: "Saldo inicial inválido",
        description: "Ingresa una cantidad válida mayor o igual a 0.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const nuevoCalculado =
        montoInicial + dailySummary.totalIngresos - dailySummary.totalEgresos;

      const payload = {
        ...(activeReport || {}),
        id: activeReport?.id || activeReportId,
        fecha: selectedDate,
        mes: selectedDate.slice(0, 7),
        sede_id: effectiveSedeId,
        sede_nombre: getSedeNombre(effectiveSedeId),
        saldo_inicial: montoInicial,
        hora_inicio: activeReport?.hora_inicio || nowIso,
        usuario_inicio: activeReport?.usuario_inicio || currentUserName,
        notas_inicio: inicioForm.notas_inicio.trim(),
        total_ingresos: dailySummary.totalIngresos,
        total_egresos: dailySummary.totalEgresos,
        saldo_calculado: nuevoCalculado,
        estado: activeReport?.estado === "cerrado" ? "cerrado" : "abierto",
        movimientos_manuales: activeReport?.movimientos_manuales || [],
        movimientos_snapshot: dailySummary.movimientos,
      };

      const { syncedRemote } = await upsertReporteSaldoDiario(payload);
      setInicioModalOpen(false);
      await loadReportes();
      toast({
        title: activeReport ? "Inicio de turno actualizado" : "Inicio de turno registrado",
        description: syncedRemote
          ? `Saldo inicial de ${formatMoney(montoInicial)} guardado y visible en Overview.`
          : `Saldo inicial de ${formatMoney(montoInicial)} guardado localmente (ejecuta la migración SQL para sincronizar en la nube).`,
      });
    } finally {
      setSaving(false);
    }
  }

  // ── Agregar movimiento manual en caja ──
  function openMovModal() {
    if (!activeReport) {
      toast({
        title: "Registra primero el inicio de turno",
        description: "Captura el saldo inicial del día antes de registrar movimientos manuales.",
        variant: "destructive",
      });
      return;
    }
    setMovForm({ tipo: "egreso", concepto: "", descripcion: "", monto: "" });
    setMovModalOpen(true);
  }

  async function handleSaveMovimiento() {
    const monto = Number(movForm.monto);
    const concepto = movForm.concepto.trim();
    if (!concepto || movForm.monto === "" || !Number.isFinite(monto) || monto <= 0) {
      toast({
        title: "Datos incompletos",
        description: "Ingresa un concepto y un monto mayor a 0.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      const nuevoMov = {
        id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tipo: movForm.tipo === "ingreso" ? "ingreso" : "egreso",
        concepto,
        descripcion: movForm.descripcion.trim(),
        monto,
        hora: new Date().toISOString(),
        usuario: currentUserName,
      };

      const updatedManuales = [...(activeReport.movimientos_manuales || []), nuevoMov];
      const recalc = buildDailyMovimientos({
        fecha: selectedDate,
        sedeId: effectiveSedeId,
        egresos,
        recargas,
        saldosCelular,
        mantenimientos,
        gasolinas,
        movimientosManuales: updatedManuales,
      });

      const nuevoCalculado =
        (Number(activeReport.saldo_inicial) || 0) +
        recalc.totalIngresos -
        recalc.totalEgresos;

      await upsertReporteSaldoDiario({
        ...activeReport,
        total_ingresos: recalc.totalIngresos,
        total_egresos: recalc.totalEgresos,
        saldo_calculado: nuevoCalculado,
        movimientos_manuales: updatedManuales,
        movimientos_snapshot: recalc.movimientos,
      });

      setMovModalOpen(false);
      await loadReportes();
      toast({
        title: movForm.tipo === "ingreso" ? "Ingreso registrado" : "Salida registrada",
        description: `${concepto}: ${formatMoney(monto)} reflejado en el saldo del día.`,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteManualMovimiento(movId) {
    if (!activeReport) return;
    const updatedManuales = (activeReport.movimientos_manuales || []).filter(
      (m) => m.id !== movId
    );
    const recalc = buildDailyMovimientos({
      fecha: selectedDate,
      sedeId: effectiveSedeId,
      egresos,
      recargas,
      saldosCelular,
      mantenimientos,
      gasolinas,
      movimientosManuales: updatedManuales,
    });
    const nuevoCalculado =
      (Number(activeReport.saldo_inicial) || 0) +
      recalc.totalIngresos -
      recalc.totalEgresos;

    await upsertReporteSaldoDiario({
      ...activeReport,
      total_ingresos: recalc.totalIngresos,
      total_egresos: recalc.totalEgresos,
      saldo_calculado: nuevoCalculado,
      movimientos_manuales: updatedManuales,
      movimientos_snapshot: recalc.movimientos,
    });
    await loadReportes();
    toast({ title: "Movimiento eliminado del saldo" });
  }

  // ── Guardar Final de Turno (Cierre del Día) ──
  function openCierreModal() {
    if (!activeReport) {
      toast({
        title: "Falta inicio de turno",
        description: "Primero debes registrar el saldo inicial con el que comenzó el día.",
        variant: "destructive",
      });
      return;
    }
    setCierreForm({
      saldo_final:
        activeReport.saldo_final !== null && activeReport.saldo_final !== undefined
          ? String(activeReport.saldo_final)
          : String(Math.round(saldoCalculado * 100) / 100),
      notas_cierre: activeReport.notas_cierre || "",
    });
    setCierreModalOpen(true);
  }

  async function handleSaveCierre() {
    const montoFinal = Number(cierreForm.saldo_final);
    if (cierreForm.saldo_final === "" || !Number.isFinite(montoFinal)) {
      toast({
        title: "Saldo final inválido",
        description: "Ingresa el saldo real con el que se cierra el turno.",
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      const diferencia = Math.round((montoFinal - saldoCalculado) * 100) / 100;
      const nowIso = new Date().toISOString();

      const payload = {
        ...activeReport,
        total_ingresos: dailySummary.totalIngresos,
        total_egresos: dailySummary.totalEgresos,
        saldo_calculado: Math.round(saldoCalculado * 100) / 100,
        saldo_final: Math.round(montoFinal * 100) / 100,
        diferencia,
        hora_cierre: nowIso,
        usuario_cierre: currentUserName,
        notas_cierre: cierreForm.notas_cierre.trim(),
        estado: "cerrado",
        movimientos_snapshot: movimientosConSaldo,
      };

      const { syncedRemote } = await upsertReporteSaldoDiario(payload);
      setCierreModalOpen(false);
      await loadReportes();
      toast({
        title: "Final de turno guardado",
        description: syncedRemote
          ? `Reporte diario cerrado con ${formatMoney(montoFinal)} y enviado a Overview.`
          : `Reporte diario cerrado localmente con ${formatMoney(montoFinal)}.`,
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteReport() {
    if (!deleteReportId) return;
    await deleteReporteSaldoDiario(deleteReportId);
    setDeleteReportId(null);
    await loadReportes();
    toast({ title: "Reporte de saldo eliminado" });
  }

  return (
    <div className="space-y-5">
      {/* Barra de Fecha, Sede y Acciones de Turno */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-muted/40 border rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-primary" />
            <Label htmlFor="saldo-fecha" className="text-xs font-semibold text-muted-foreground">
              Día del turno:
            </Label>
            <Input
              id="saldo-fecha"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="h-9 w-40 bg-background text-sm"
            />
          </div>

          {!defaultSedeId && sedes.length > 0 && (
            <div className="flex items-center gap-2">
              <Label className="text-xs font-semibold text-muted-foreground">Sede:</Label>
              <Select value={selectedSedeId} onValueChange={setSelectedSedeId}>
                <SelectTrigger className="h-9 w-44 bg-background text-xs">
                  <SelectValue placeholder="General" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="general">General (Todas)</SelectItem>
                  {sedes.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {activeReport ? (
            <Badge
              variant="outline"
              className={
                isClosed
                  ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300"
              }
            >
              {isClosed ? "Final de Turno Cerrado" : "Turno Abierto (En Curso)"}
            </Badge>
          ) : (
            <Badge variant="outline" className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Sin Inicio de Turno
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(canCreate || canEdit) && (
            <>
              <Button
                type="button"
                variant={activeReport ? "outline" : "default"}
                size="sm"
                onClick={openInicioModal}
                className="gap-1.5"
              >
                {activeReport ? (
                  <>
                    <Edit3 className="w-3.5 h-3.5" /> Editar Inicio
                  </>
                ) : (
                  <>
                    <PlayCircle className="w-4 h-4" /> Registrar Inicio de Turno
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!activeReport}
                onClick={openMovModal}
                className="gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Movimiento Caja
              </Button>

              <Button
                type="button"
                size="sm"
                disabled={!activeReport}
                onClick={openCierreModal}
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <CheckCircle2 className="w-4 h-4" />
                {isClosed ? "Actualizar Final de Turno" : "Guardar Final de Turno"}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Tarjetas KPI del Día */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-l-4 border-l-blue-500">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Saldo Inicial (Inicio de Turno)</span>
              <PlayCircle className="w-4 h-4 text-blue-500" />
            </div>
            <div className="text-2xl font-bold mt-1 text-foreground">
              {activeReport ? formatMoney(saldoInicial) : "—"}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {activeReport
                ? `${formatTimeShort(activeReport.hora_inicio)} · ${activeReport.usuario_inicio || "—"}`
                : "Registra con cuánto dinero inicia el día"}
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-rose-500">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Movimientos del Día</span>
              <ArrowDownRight className="w-4 h-4 text-rose-500" />
            </div>
            <div className="flex items-baseline gap-3 mt-1">
              <span className="text-xl font-bold text-rose-600">
                -{formatMoney(dailySummary.totalEgresos)}
              </span>
              {dailySummary.totalIngresos > 0 && (
                <span className="text-xs font-semibold text-emerald-600">
                  +{formatMoney(dailySummary.totalIngresos)}
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {dailySummary.movimientos.length} movimiento(s) reflejados hoy
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-indigo-500">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Saldo Actual / Calculado</span>
              <Wallet className="w-4 h-4 text-indigo-500" />
            </div>
            <div
              className={`text-2xl font-bold mt-1 ${
                saldoCalculado < 0 ? "text-rose-600" : "text-indigo-700 dark:text-indigo-400"
              }`}
            >
              {activeReport ? formatMoney(saldoCalculado) : "—"}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              Inicial + Entradas − Salidas del día
            </p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-emerald-500">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>Saldo Final (Final de Turno)</span>
              {isClosed ? (
                <Lock className="w-4 h-4 text-emerald-600" />
              ) : (
                <Clock className="w-4 h-4 text-amber-500" />
              )}
            </div>
            <div className="text-2xl font-bold mt-1 text-emerald-700 dark:text-emerald-400">
              {isClosed ? formatMoney(activeReport.saldo_final) : "Pendiente"}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {isClosed ? (
                <>
                  {formatTimeShort(activeReport.hora_cierre)} ·{" "}
                  {Math.abs(activeReport.diferencia || 0) < 0.01 ? (
                    <span className="text-emerald-600 font-semibold">Cuadrado</span>
                  ) : (
                    <span className="text-amber-600 font-semibold">
                      Dif: {activeReport.diferencia > 0 ? "+" : ""}
                      {formatMoney(activeReport.diferencia)}
                    </span>
                  )}
                </>
              ) : (
                "Guarda al terminar el día para enviar a Overview"
              )}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabla 1: Movimientos reflejados en el Saldo del día */}
      <Card>
        <CardHeader className="py-3.5 px-4 border-b flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold">
              Movimientos Reflejados — {formatDateLong(selectedDate)}
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Incluye automáticamente egresos generales, recargas celulares, gasolina y mantenimientos de esta fecha, más movimientos de caja.
            </p>
          </div>
          <Badge variant="secondary" className="text-xs">
            {movimientosConSaldo.length} mov.
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Origen</TableHead>
                  <TableHead>Concepto</TableHead>
                  <TableHead>Detalle</TableHead>
                  <TableHead className="text-right">Monto</TableHead>
                  <TableHead className="text-right">Saldo tras mov.</TableHead>
                  <TableHead className="w-12 text-center"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activeReport && (
                  <TableRow className="bg-blue-50/40 dark:bg-blue-950/20">
                    <TableCell>
                      <Badge variant="outline" className="bg-blue-100/80 text-blue-700 border-blue-200 text-[11px]">
                        Inicio Turno
                      </Badge>
                    </TableCell>
                    <TableCell className="font-semibold text-sm">Saldo inicial del día</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {activeReport.notas_inicio || `Registrado por ${activeReport.usuario_inicio || "—"}`}
                    </TableCell>
                    <TableCell className="text-right font-semibold text-blue-700">
                      {formatMoney(saldoInicial)}
                    </TableCell>
                    <TableCell className="text-right font-bold">
                      {formatMoney(saldoInicial)}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                )}

                {movimientosConSaldo.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground py-8 text-xs">
                      No hay movimientos registrados para esta fecha. Los egresos, recargas, gasolina y mantenimientos del día aparecerán aquí automáticamente.
                    </TableCell>
                  </TableRow>
                ) : (
                  movimientosConSaldo.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            m.tipo === "ingreso"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]"
                              : "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 text-[11px]"
                          }
                        >
                          {m.origen}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-medium text-sm">{m.concepto}</TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[260px] truncate">
                        {m.descripcion || "—"}
                      </TableCell>
                      <TableCell
                        className={`text-right font-semibold text-sm ${
                          m.tipo === "ingreso" ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {m.tipo === "ingreso" ? "+" : "-"}
                        {formatMoney(m.monto)}
                      </TableCell>
                      <TableCell className="text-right font-semibold text-sm">
                        {activeReport ? formatMoney(m.saldoDespues) : "—"}
                      </TableCell>
                      <TableCell className="text-center">
                        {!m.automatico && !isClosed && (canEdit || canDelete) && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-rose-600"
                            title="Eliminar movimiento manual"
                            onClick={() => handleDeleteManualMovimiento(m.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Tabla 2: Historial de Reportes Guardados del Mes (Inicio y Final de Turno) */}
      <Card>
        <CardHeader className="py-3.5 px-4 border-b flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-primary" />
              Reportes de Inicio y Final de Turno ({reportes.length})
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Estos reportes se muestran automáticamente al CEO en la pantalla de Overview.
            </p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  {!defaultSedeId && <TableHead>Sede</TableHead>}
                  <TableHead className="text-right">Inicio de Turno</TableHead>
                  <TableHead className="text-right">Entradas / Salidas</TableHead>
                  <TableHead className="text-right">Final de Turno</TableHead>
                  <TableHead className="text-center">Estado</TableHead>
                  <TableHead className="text-center">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={!defaultSedeId ? 7 : 6} className="text-center py-8 text-xs text-muted-foreground">
                      Cargando reportes de saldo...
                    </TableCell>
                  </TableRow>
                ) : reportes.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={!defaultSedeId ? 7 : 6} className="text-center py-8 text-xs text-muted-foreground">
                      Aún no hay reportes de saldo diario guardados en este mes.
                    </TableCell>
                  </TableRow>
                ) : (
                  reportes.map((rep) => (
                    <TableRow
                      key={rep.id}
                      className={
                        rep.id === activeReport?.id
                          ? "bg-primary/5 hover:bg-primary/10"
                          : "hover:bg-muted/40"
                      }
                    >
                      <TableCell className="font-medium text-sm whitespace-nowrap">
                        <div>{formatDateLong(rep.fecha)}</div>
                        <div className="text-[11px] text-muted-foreground">{rep.fecha}</div>
                      </TableCell>
                      {!defaultSedeId && (
                        <TableCell className="text-xs">{rep.sede_nombre || getSedeNombre(rep.sede_id)}</TableCell>
                      )}
                      <TableCell className="text-right">
                        <div className="font-semibold text-sm text-blue-700 dark:text-blue-400">
                          {formatMoney(rep.saldo_inicial)}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {formatTimeShort(rep.hora_inicio)} · {rep.usuario_inicio || "—"}
                        </div>
                      </TableCell>
                      <TableCell className="text-right text-xs">
                        <div className="text-rose-600 font-medium">-{formatMoney(rep.total_egresos)}</div>
                        {rep.total_ingresos > 0 && (
                          <div className="text-emerald-600 font-medium">+{formatMoney(rep.total_ingresos)}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {rep.estado === "cerrado" && rep.saldo_final !== null ? (
                          <>
                            <div className="font-bold text-sm text-emerald-700 dark:text-emerald-400">
                              {formatMoney(rep.saldo_final)}
                            </div>
                            <div className="text-[10px] text-muted-foreground">
                              {formatTimeShort(rep.hora_cierre)} · {rep.usuario_cierre || "—"}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-amber-600 font-medium">Pendiente</span>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge
                          variant="outline"
                          className={
                            rep.estado === "cerrado"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]"
                              : "bg-amber-50 text-amber-700 border-amber-200 text-[11px]"
                          }
                        >
                          {rep.estado === "cerrado" ? "Cerrado" : "Abierto"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => setDetailReport(rep)}
                          >
                            <Eye className="w-3.5 h-3.5 mr-1" /> Ver
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => {
                              setSelectedDate(rep.fecha);
                              setSelectedSedeId(rep.sede_id || "general");
                            }}
                          >
                            Abrir día
                          </Button>
                          {canDelete && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-rose-600"
                              onClick={() => setDeleteReportId(rep.id)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* MODAL: Registrar Inicio de Turno */}
      <Dialog open={inicioModalOpen} onOpenChange={setInicioModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <PlayCircle className="w-5 h-5 text-blue-600" />
              Inicio de Turno — Saldo Inicial
            </DialogTitle>
            <DialogDescription className="text-xs">
              Registra el saldo de dinero con el que inicia el día{" "}
              <strong>{formatDateLong(selectedDate)}</strong> ({getSedeNombre(effectiveSedeId)}).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label>Saldo inicial ($) *</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="Ej: 15000.00"
                value={inicioForm.saldo_inicial}
                onChange={(e) => setInicioForm({ ...inicioForm, saldo_inicial: e.target.value })}
                className="mt-1 text-base font-semibold"
              />
            </div>
            <div>
              <Label>Observaciones de inicio (opcional)</Label>
              <Input
                placeholder="Ej: Efectivo en caja + transferencia disponible"
                value={inicioForm.notas_inicio}
                onChange={(e) => setInicioForm({ ...inicioForm, notas_inicio: e.target.value })}
                className="mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInicioModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveInicio} disabled={saving}>
              {saving ? "Guardando..." : "Guardar Inicio de Turno"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL: Registrar Movimiento Manual en Caja */}
      <Dialog open={movModalOpen} onOpenChange={setMovModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Registrar Movimiento en Saldo</DialogTitle>
            <DialogDescription className="text-xs">
              Agrega una entrada (fondo adicional / depósito) o salida directa del día{" "}
              <strong>{formatDateLong(selectedDate)}</strong>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>Tipo de movimiento</Label>
              <div className="grid grid-cols-2 gap-2 mt-1">
                <Button
                  type="button"
                  variant={movForm.tipo === "ingreso" ? "default" : "outline"}
                  className={
                    movForm.tipo === "ingreso"
                      ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                      : ""
                  }
                  onClick={() => setMovForm({ ...movForm, tipo: "ingreso" })}
                >
                  <ArrowUpRight className="w-4 h-4 mr-1" /> Entrada (+)
                </Button>
                <Button
                  type="button"
                  variant={movForm.tipo === "egreso" ? "default" : "outline"}
                  className={
                    movForm.tipo === "egreso"
                      ? "bg-rose-600 hover:bg-rose-700 text-white"
                      : ""
                  }
                  onClick={() => setMovForm({ ...movForm, tipo: "egreso" })}
                >
                  <ArrowDownRight className="w-4 h-4 mr-1" /> Salida (-)
                </Button>
              </div>
            </div>
            <div>
              <Label>Concepto *</Label>
              <Input
                placeholder="Ej: Reposición de caja chica, viáticos..."
                value={movForm.concepto}
                onChange={(e) => setMovForm({ ...movForm, concepto: e.target.value })}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Monto ($) *</Label>
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={movForm.monto}
                onChange={(e) => setMovForm({ ...movForm, monto: e.target.value })}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Descripción / Nota (opcional)</Label>
              <Input
                placeholder="Detalle adicional..."
                value={movForm.descripcion}
                onChange={(e) => setMovForm({ ...movForm, descripcion: e.target.value })}
                className="mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMovModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveMovimiento} disabled={saving}>
              {saving ? "Guardando..." : "Guardar Movimiento"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL: Guardar Final de Turno (Cierre del Día) */}
      <Dialog open={cierreModalOpen} onOpenChange={setCierreModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              Guardar Final de Turno
            </DialogTitle>
            <DialogDescription className="text-xs">
              Cierre del día <strong>{formatDateLong(selectedDate)}</strong> ({getSedeNombre(effectiveSedeId)}). Este reporte quedará disponible para el CEO en Overview.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="bg-muted/50 border rounded-lg p-3 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Saldo inicial:</span>
                <span className="font-semibold">{formatMoney(saldoInicial)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Entradas del día:</span>
                <span className="font-semibold text-emerald-600">
                  +{formatMoney(dailySummary.totalIngresos)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Salidas / Egresos del día:</span>
                <span className="font-semibold text-rose-600">
                  -{formatMoney(dailySummary.totalEgresos)}
                </span>
              </div>
              <div className="flex justify-between border-t pt-1.5 text-sm">
                <span className="font-bold">Saldo calculado:</span>
                <span className="font-bold text-indigo-700 dark:text-indigo-400">
                  {formatMoney(saldoCalculado)}
                </span>
              </div>
            </div>

            <div>
              <Label>Saldo final real al cierre ($) *</Label>
              <Input
                type="number"
                step="0.01"
                value={cierreForm.saldo_final}
                onChange={(e) => setCierreForm({ ...cierreForm, saldo_final: e.target.value })}
                className="mt-1 text-base font-bold"
              />
              {cierreForm.saldo_final !== "" &&
                Number.isFinite(Number(cierreForm.saldo_final)) &&
                Math.abs(Number(cierreForm.saldo_final) - saldoCalculado) >= 0.01 && (
                  <p className="text-xs text-amber-600 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    Diferencia vs calculado:{" "}
                    {Number(cierreForm.saldo_final) - saldoCalculado > 0 ? "+" : ""}
                    {formatMoney(Number(cierreForm.saldo_final) - saldoCalculado)}
                  </p>
                )}
            </div>

            <div>
              <Label>Observaciones de cierre (opcional)</Label>
              <Input
                placeholder="Ej: Corte cuadrado sin novedades, queda pendiente recibo..."
                value={cierreForm.notas_cierre}
                onChange={(e) => setCierreForm({ ...cierreForm, notas_cierre: e.target.value })}
                className="mt-1"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCierreModalOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleSaveCierre}
              disabled={saving}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {saving ? "Guardando..." : "Confirmar y Guardar Reporte"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL: Ver Detalle de un Reporte Guardado */}
      <Dialog open={!!detailReport} onOpenChange={(open) => !open && setDetailReport(null)}>
        <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col overflow-hidden p-0">
          <DialogHeader className="px-6 pt-6 pb-3 pr-10 border-b shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-primary" />
              Reporte de Saldo Diario — {formatDateLong(detailReport?.fecha)}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Sede: <strong>{detailReport?.sede_nombre || "General"}</strong> · Estado:{" "}
              <strong>{detailReport?.estado === "cerrado" ? "Final de Turno Cerrado" : "Turno Abierto"}</strong>
            </DialogDescription>
          </DialogHeader>

          {detailReport && (
            <div className="px-6 py-4 space-y-4 overflow-y-auto flex-1 min-h-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-lg border p-3 bg-blue-50/40 dark:bg-blue-950/20 space-y-1">
                  <div className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                    INICIO DE TURNO
                  </div>
                  <div className="text-xl font-bold">{formatMoney(detailReport.saldo_inicial)}</div>
                  <div className="text-[11px] text-muted-foreground">
                    Hora: {formatTimeShort(detailReport.hora_inicio)} · Por: {detailReport.usuario_inicio || "—"}
                  </div>
                  {detailReport.notas_inicio && (
                    <div className="text-xs text-muted-foreground pt-1 border-t">
                      {detailReport.notas_inicio}
                    </div>
                  )}
                </div>

                <div className="rounded-lg border p-3 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-1">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    FINAL DE TURNO
                  </div>
                  <div className="text-xl font-bold">
                    {detailReport.estado === "cerrado" && detailReport.saldo_final !== null
                      ? formatMoney(detailReport.saldo_final)
                      : "Pendiente de cierre"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {detailReport.estado === "cerrado"
                      ? `Hora: ${formatTimeShort(detailReport.hora_cierre)} · Por: ${detailReport.usuario_cierre || "—"}`
                      : `Saldo calculado actual: ${formatMoney(detailReport.saldo_calculado)}`}
                  </div>
                  {detailReport.notas_cierre && (
                    <div className="text-xs text-muted-foreground pt-1 border-t">
                      {detailReport.notas_cierre}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center bg-muted/40 rounded-lg p-2.5 text-xs border">
                <div>
                  <span className="text-muted-foreground block">Entradas</span>
                  <span className="font-bold text-emerald-600">+{formatMoney(detailReport.total_ingresos)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Salidas / Egresos</span>
                  <span className="font-bold text-rose-600">-{formatMoney(detailReport.total_egresos)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Diferencia</span>
                  <span className="font-bold">
                    {Math.abs(detailReport.diferencia || 0) < 0.01
                      ? "Cuadrado ($0.00)"
                      : formatMoney(detailReport.diferencia)}
                  </span>
                </div>
              </div>

              <div className="rounded-lg border overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Origen</TableHead>
                      <TableHead>Concepto</TableHead>
                      <TableHead className="text-right">Monto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(detailReport.movimientos_snapshot || []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={3} className="text-center py-4 text-xs text-muted-foreground">
                          Sin movimientos registrados en este corte.
                        </TableCell>
                      </TableRow>
                    ) : (
                      (detailReport.movimientos_snapshot || []).map((m, idx) => (
                        <TableRow key={m.id || idx}>
                          <TableCell className="text-xs">{m.origen}</TableCell>
                          <TableCell className="text-xs">
                            <div className="font-medium">{m.concepto}</div>
                            {m.descripcion && (
                              <div className="text-[11px] text-muted-foreground">{m.descripcion}</div>
                            )}
                          </TableCell>
                          <TableCell
                            className={`text-right text-xs font-semibold ${
                              m.tipo === "ingreso" ? "text-emerald-600" : "text-rose-600"
                            }`}
                          >
                            {m.tipo === "ingreso" ? "+" : "-"}
                            {formatMoney(m.monto)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          <DialogFooter className="px-6 py-3 border-t shrink-0">
            <Button variant="outline" onClick={() => setDetailReport(null)}>
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteReportId}
        onOpenChange={(open) => !open && setDeleteReportId(null)}
        title="Eliminar reporte de saldo"
        description="¿Seguro que deseas eliminar este reporte diario de inicio y final de turno?"
        onConfirm={handleDeleteReport}
      />
    </div>
  );
}
