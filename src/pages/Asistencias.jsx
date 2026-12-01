import React, { useEffect, useState, useMemo } from "react";
import { sercoApi } from "@/api/sercoClient";
import { ChevronLeft, ChevronRight, Check, X, Calendar, UserCheck, Palmtree, Search, Download, QrCode, Layers, CheckSquare, Square, Building2, Eye } from "lucide-react";
import QRCode from "qrcode";
import { generateQRAttendanceCardsSheet } from "@/lib/qrAsistenciaTemplate";
import {
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { useSedeScope } from "@/hooks/useSedeScope";
import { usePermissions } from "@/lib/PermissionsContext";
import { useAuth } from "@/lib/AuthContext";
import AccessRestricted from "@/components/AccessRestricted";
import { toast } from "@/components/ui/use-toast";
import { formatUserDisplayName } from "@/lib/userNameFormatting";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";

const estadosConfig = {
  asistió: { label: "A", name: "Asistió", color: "bg-green-500 hover:bg-green-600 text-white font-bold shadow-sm" },
  retraso: { label: "R", name: "Retraso", color: "bg-orange-500 hover:bg-orange-600 text-white font-bold shadow-sm" },
  falta: { label: "F", name: "Falta", color: "bg-red-500 hover:bg-red-600 text-white font-bold shadow-sm" },
  descanso: { label: "D", name: "Descanso", color: "bg-slate-400 hover:bg-slate-500 text-white font-bold shadow-sm" },
  extra: { label: "E", name: "Turno Extra", color: "bg-purple-500 hover:bg-purple-600 text-white font-bold shadow-sm" },
  descanso_laborado: { label: "DL", name: "Descanso Lab.", color: "bg-sky-500 hover:bg-sky-600 text-white font-bold shadow-sm" },
  descanso_extra: { label: "DLE", name: "Descanso Lab. + Extra", color: "bg-indigo-500 hover:bg-indigo-600 text-white font-bold shadow-sm" },
  vacaciones: { label: "V", name: "Vacaciones", color: "bg-teal-500 hover:bg-teal-600 text-white font-bold shadow-sm" },
  justificada: { label: "J", name: "Justificada", color: "bg-amber-500 hover:bg-amber-600 text-white font-bold shadow-sm" },
  festivo: { label: "F", name: "Festivo", color: "bg-yellow-500 hover:bg-yellow-600 text-white font-bold shadow-sm" },
};

export const getAttendanceCellState = (employee, dateStr) => {
  const baja = employee?.fecha_baja;
  const reingreso = employee?.fecha_reingreso;

  if (!baja || (reingreso && reingreso < baja) || dateStr < baja) return "active";
  if (reingreso && dateStr >= reingreso) return "active";
  if (dateStr === baja) return "leave-day";
  return "leave-period";
};

export const evaluateCellStatus = (employee, dateStr, existingRecord, cellState) => {
  if (existingRecord?.festivo) return "festivo";
  if (existingRecord?.estado) return existingRecord.estado;
  if (cellState !== "active") return null;

  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, "0");
  const dd = String(today.getDate()).padStart(2, "0");
  const todayDateStr = `${yyyy}-${mm}-${dd}`;

  // Fechas pasadas sin registro -> se vuelve Falta
  if (dateStr < todayDateStr) {
    return "falta";
  }

  // Fechas futuras -> casilla en blanco
  if (dateStr > todayDateStr) {
    return null;
  }

  // Día de hoy:
  // Inicialmente casilla en blanco; si vence la hora límite del turno sin registro -> se vuelve Falta
  const hours = today.getHours();
  const minutes = today.getMinutes();
  const totalMinutes = hours * 60 + minutes;
  const morningLimit = 7 * 60 + 15; // 07:15 AM
  const eveningLimit = 19 * 60 + 15; // 19:15 PM
  const turno = (employee?.turno || "").toLowerCase();

  if (turno.includes("matutino")) {
    return totalMinutes > morningLimit ? "falta" : null;
  } else if (turno.includes("vespertino")) {
    return totalMinutes > eveningLimit ? "falta" : null;
  } else {
    // Cubredescansos u otro turno:
    if (hours < 13) {
      return totalMinutes > morningLimit ? "falta" : null;
    } else {
      return totalMinutes > eveningLimit ? "falta" : null;
    }
  }
};

export default function Asistencias() {
  const { user } = useAuth();
  const { canView, can } = usePermissions();
  const { sedeFilter, activeSedeId, availableSedes } = useSedeScope();
  const [employees, setEmployees] = useState([]);
  const [sedes, setSedes] = useState([]);
  const sedeNombre = (sedeId) => sedes.find((s) => s.id === sedeId)?.nombre || "—";
  const [servicios, setServicios] = useState([]);
  const [asistencias, setAsistencias] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentMonth, setCurrentMonth] = useState(() => {
    const today = new Date();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    return `${today.getFullYear()}-${mm}`;
  });
  const [selectedEmpSummary, setSelectedEmpSummary] = useState(null);

  // Estados para Generador de QR
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrPrintMode, setQrPrintMode] = useState("todos"); // "todos" | "seleccion"
  const [selectedQrServiceIds, setSelectedQrServiceIds] = useState(["oficina"]);
  const [qrSearchTerm, setQrSearchTerm] = useState("");
  const [qrPreviewServiceId, setQrPreviewServiceId] = useState("oficina");
  const [selectedQrServiceId, setSelectedQrServiceId] = useState("oficina");
  const [qrDownloading, setQrDownloading] = useState(false);
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState(null);

  // Modo marcado rápido (Pincel): cuando está activo, hacer clic en una casilla aplica directamente este estado
  const [selectedStampState, setSelectedStampState] = useState(null); // null (modo menú por celda) | key de estadosConfig | "limpiar"

  // Single active cell state for fast floating picker
  const [activeCell, setActiveCell] = useState(null); // { employeeId, employeeName, day, currentVal, rect }
  const [secondaryAttendanceStates, setSecondaryAttendanceStates] = useState({});

  // Vacaciones Modal State
  const [vacacionesModalOpen, setVacacionesModalOpen] = useState(false);
  const [vacacionesForm, setVacacionesForm] = useState({
    empleado_id: "",
    fecha_inicio: "",
    fecha_fin: "",
  });
  const [vacacionesSaving, setVacacionesSaving] = useState(false);
  const [empSearch, setEmpSearch] = useState("");
  const [attendanceSearch, setAttendanceSearch] = useState("");

  const isEmployeeVisibleInMonth = (employee) => {
    const baja = employee?.fecha_baja;
    if (!baja) return true;

    const monthStart = `${currentMonth}-01`;
    const daysInSelectedMonth = new Date(year, month + 1, 0).getDate();
    const monthEnd = `${currentMonth}-${String(daysInSelectedMonth).padStart(2, "0")}`;
    const reingreso = employee?.fecha_reingreso;

    const hasValidReingreso = reingreso && reingreso >= baja;

    return baja > monthEnd ||
      (baja >= monthStart && baja <= monthEnd) ||
      (hasValidReingreso && reingreso <= monthEnd);
  };

  // Index asistencias by `employeeId_YYYY-MM-DD` for O(1) instant lookups
  const asistenciasMap = useMemo(() => {
    const map = new Map();
    for (const a of asistencias) {
      if (a.empleado_id && a.fecha) {
        map.set(`${a.empleado_id}_${a.fecha}`, a);
      }
    }
    return map;
  }, [asistencias]);

  useEffect(() => {
    loadData();

    const unsubEmp = sercoApi.entities.Empleado?.subscribe?.(() => {
      loadData();
    });
    const unsubAsist = sercoApi.entities.Asistencia?.subscribe?.(() => {
      loadData();
    });
    const unsubServ = sercoApi.entities.Servicio?.subscribe?.(() => {
      loadData();
    });
    return () => {
      unsubEmp?.();
      unsubAsist?.();
      unsubServ?.();
    };
  }, [sedeFilter, currentMonth]);

  // Close active cell popover on Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") setActiveCell(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  async function loadData() {
    setLoading(true);
    setActiveCell(null);
    try {
      const [yearStr, monthStr] = currentMonth.split("-");
      const y = parseInt(yearStr);
      const m = parseInt(monthStr) - 1;
      const daysInM = new Date(y, m + 1, 0).getDate();
      const startDate = `${currentMonth}-01`;
      const endDate = `${currentMonth}-${String(daysInM).padStart(2, '0')}`;

      const filterObj = {
        ...sedeFilter,
        fecha: {
          '$gte': startDate,
          '$lte': endDate
        }
      };

      const [emps, asists, seds, servs, asigs] = await Promise.all([
        sercoApi.entities.Empleado.filter(sedeFilter).catch(() => []),
        sercoApi.entities.Asistencia.filter(filterObj).catch(() => []),
        sercoApi.entities.Sede.list().catch(() => []),
        sercoApi.entities.Servicio.filter(sedeFilter).catch(() => []),
        sercoApi.entities.AsignacionTurno.filter(sedeFilter).catch(() => [])
      ]);

      const turnoByEmp = new Map();
      (asigs || []).forEach((a) => {
        if (a.empleado_id) turnoByEmp.set(a.empleado_id, a.turno);
        if (a.empleado_nombre) turnoByEmp.set(a.empleado_nombre.trim().toLowerCase(), a.turno);
      });

      const suspendedServiceNames = new Set(
        (servs || [])
          .filter((s) => (s.estado || "").toLowerCase() === "suspendido")
          .map((s) => (s.nombre || "").trim().toLowerCase())
      );

      const enrichedEmps = (emps || []).map((e) => {
        const rawService = (e.servicio_ubicacion || "").trim();
        const isSuspended = suspendedServiceNames.has(rawService.toLowerCase());
        return {
          ...e,
          servicio_ubicacion: isSuspended ? "" : e.servicio_ubicacion,
          turno: turnoByEmp.get(e.id) || turnoByEmp.get((e.nombre_completo || "").trim().toLowerCase()) || "matutino",
        };
      });

      setEmployees(enrichedEmps);
      setSedes(seds || []);
      setServicios((servs || []).filter((s) => (s.estado || "activo").toLowerCase() !== "suspendido"));
      setAsistencias(asists || []);

      // Sincronización en segundo plano de faltas no registradas vencidas para nóminas y reportes
      setTimeout(async () => {
        try {
          const today = new Date();
          const yyyy = today.getFullYear();
          const mm = String(today.getMonth() + 1).padStart(2, '0');
          const dd = String(today.getDate()).padStart(2, '0');
          const todayMonthStr = `${yyyy}-${mm}`;
          const todayDateStr = `${yyyy}-${mm}-${dd}`;

          if (currentMonth !== todayMonthStr) return;

          const existingKeys = new Set(
            (asists || []).map((a) => `${a.empleado_id}_${a.fecha}`)
          );

          const missingFaltas = [];
          (enrichedEmps || []).forEach((emp) => {
            const cellState = getAttendanceCellState(emp, todayDateStr);
            if (cellState !== "active") return;
            const key = `${emp.id}_${todayDateStr}`;
            if (existingKeys.has(key)) return;

            const computed = evaluateCellStatus(emp, todayDateStr, null, cellState);
            if (computed === "falta") {
              missingFaltas.push({
                empleado_id: emp.id,
                fecha: todayDateStr,
                estado: "falta",
                sede_id: emp.sede_id || null,
              });
            }
          });

          if (missingFaltas.length > 0) {
            for (const f of missingFaltas) {
              await sercoApi.entities.Asistencia.upsert(f, "empleado_id,fecha").catch(() => {});
            }
          }
        } catch (err) {
          console.warn("Sync diferido de faltas:", err);
        }
      }, 1500);
    } catch (e) {
      console.error("Error al cargar datos de asistencias:", e);
    } finally {
      setLoading(false);
    }
  }

  // Lista unificada de servicios disponibles para códigos QR (incluye Oficina Central)
  const availableQrServices = useMemo(() => {
    const oficinaItem = {
      id: "oficina",
      nombre: "Oficina (Oficinas Centrales)",
      shortName: "Oficina",
      sede_nombre: activeSedeId ? sedeNombre(activeSedeId) : "Oficinas Centrales SERCO",
      isOficina: true,
    };
    const sItems = (servicios || []).map((s) => ({
      ...s,
      shortName: s.nombre,
      sede_nombre: s.sede_nombre || sedeNombre(s.sede_id) || "SERCO Seguridad Privada",
    }));
    return [oficinaItem, ...sItems];
  }, [servicios, activeSedeId, sedes]);

  // Previsualización interactiva de QR en el modal
  useEffect(() => {
    if (!qrModalOpen) return;
    let servToPreview = availableQrServices.find((s) => s.id === qrPreviewServiceId);
    if (!servToPreview) {
      if (qrPrintMode === "seleccion" && selectedQrServiceIds.length > 0) {
        servToPreview = availableQrServices.find((s) => selectedQrServiceIds.includes(s.id));
      }
    }
    if (!servToPreview) {
      servToPreview = availableQrServices[0];
    }
    if (!servToPreview) {
      setPreviewQrDataUrl(null);
      return;
    }
    const servName = servToPreview.shortName || servToPreview.nombre;
    const qrUrl = `${window.location.origin}/registro-asistencia?servicio_id=${encodeURIComponent(servToPreview.id)}&servicio_nombre=${encodeURIComponent(servName)}`;
    QRCode.toDataURL(qrUrl, { margin: 1, width: 250, color: { dark: "#0f172a", light: "#ffffff" } })
      .then((url) => setPreviewQrDataUrl(url))
      .catch(() => setPreviewQrDataUrl(null));
  }, [qrModalOpen, qrPreviewServiceId, selectedQrServiceIds, qrPrintMode, availableQrServices]);

  // Selección individual o múltiple de servicios
  const handleToggleSelectQrService = (id) => {
    setSelectedQrServiceIds((prev) => {
      const exists = prev.includes(id);
      return exists ? prev.filter((item) => item !== id) : [...prev, id];
    });
    setQrPreviewServiceId(id);
  };

  const handleSelectAllQrServices = () => {
    setSelectedQrServiceIds(availableQrServices.map((s) => s.id));
  };

  const handleDeselectAllQrServices = () => {
    setSelectedQrServiceIds([]);
  };

  const handleSelectOnlyOficina = () => {
    setSelectedQrServiceIds(["oficina"]);
    setQrPreviewServiceId("oficina");
  };

  // Descarga del PDF de tarjetas QR en tamaño carta (4 por hoja)
  const handleDownloadQrCards = async () => {
    try {
      setQrDownloading(true);
      let targetServices = [];
      if (qrPrintMode === "todos") {
        targetServices = availableQrServices;
      } else {
        targetServices = availableQrServices.filter((s) => selectedQrServiceIds.includes(s.id));
      }

      if (targetServices.length === 0) {
        toast({
          title: "Sin servicios seleccionados",
          description: "Por favor selecciona al menos un servicio para imprimir sus tarjetas QR.",
          variant: "destructive",
        });
        return;
      }

      const servicesWithSedes = targetServices.map((s) => ({
        id: s.id,
        nombre: s.shortName || s.nombre,
        sede_nombre: s.sede_nombre,
      }));

      const doc = await generateQRAttendanceCardsSheet(servicesWithSedes, window.location.origin);
      const filename = qrPrintMode === "todos"
        ? `tarjetas_asistencia_qr_todos_${new Date().toISOString().slice(0, 10)}.pdf`
        : targetServices.length === 1
        ? `tarjetas_asistencia_qr_${(targetServices[0]?.shortName || targetServices[0]?.nombre || "servicio").replace(/[^a-zA-Z0-9]/g, "_")}.pdf`
        : `tarjetas_asistencia_qr_${targetServices.length}_servicios_${new Date().toISOString().slice(0, 10)}.pdf`;

      doc.save(filename);
      toast({
        title: "PDF Generado con Éxito",
        description: qrPrintMode === "todos"
          ? `Se descargaron las tarjetas de todos los servicios (${targetServices.length}) incluyendo Oficina.`
          : targetServices.length === 1
          ? `Se descargó la hoja con 4 tarjetas de "${targetServices[0]?.shortName || targetServices[0]?.nombre}".`
          : `Se descargó el PDF con las tarjetas de los ${targetServices.length} servicios seleccionados.`,
      });
      setQrModalOpen(false);
    } catch (err) {
      console.error("Error al generar tarjetas QR:", err);
      toast({
        title: "Error al generar PDF",
        description: err.message || "Ocurrió un error inesperado al generar las tarjetas QR.",
        variant: "destructive",
      });
    } finally {
      setQrDownloading(false);
    }
  };

  const [yearStr, monthStr] = currentMonth.split("-");
  const year = parseInt(yearStr);
  const month = parseInt(monthStr) - 1; // 0-indexed

  // Days in month calculation
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysArray = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  // Month names
  const monthNames = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ];

  function handleMonthChange(direction) {
    let newYear = year;
    let newMonth = month + direction;
    if (newMonth < 0) {
      newMonth = 11;
      newYear -= 1;
    } else if (newMonth > 11) {
      newMonth = 0;
      newYear += 1;
    }
    const mm = String(newMonth + 1).padStart(2, '0');
    setCurrentMonth(`${newYear}-${mm}`);
  }

  // Set specific attendance status with Optimistic UI updates
  const handleSetEstado = async (employeeId, day, estado) => {
    if (estado === "festivo") {
      await handleToggleFestivo(employeeId, day);
      return;
    }

    const employee = employees.find((emp) => emp.id === employeeId);
    const dateStr = `${currentMonth}-${String(day).padStart(2, '0')}`;
    if (getAttendanceCellState(employee, dateStr) !== "active") return;

    if (!can("asistencias", "edit")) {
      toast({
        title: "Sin permisos",
        description: "No tienes permiso para editar asistencias.",
        variant: "destructive"
      });
      return;
    }
    const key = `${employeeId}_${dateStr}`;
    const previous = asistenciasMap.get(key);

    // Optimistic UI state update (Instantaneous feedback)
    setAsistencias((prev) => {
      if (estado === null && !previous?.festivo) {
        return prev.filter((a) => !(a.empleado_id === employeeId && a.fecha === dateStr));
      }
      const existing = prev.find((a) => a.empleado_id === employeeId && a.fecha === dateStr);
      if (existing) {
        return prev.map((a) => (a.id === existing.id ? { ...a, estado, festivo: false } : a));
      } else {
        const emp = employees.find((e) => e.id === employeeId);
        return [
          ...prev,
          {
            id: `temp-${Date.now()}`,
            empleado_id: employeeId,
            fecha: dateStr,
            estado,
            festivo: false,
            sede_id: emp?.sede_id || null,
          },
        ];
      }
    });

    try {
      const emp = employees.find((e) => e.id === employeeId);
      if (estado === null && !previous?.festivo) {
        if (previous?.id && !String(previous.id).startsWith("temp-")) {
          await sercoApi.entities.Asistencia.delete(previous.id);
        }
      } else if (previous?.id && !String(previous.id).startsWith("temp-")) {
        const updatePayload = { 
          estado,
          sede_id: emp?.sede_id || null 
        };
        if (previous.festivo !== undefined) updatePayload.festivo = false;
        await sercoApi.entities.Asistencia.update(previous.id, updatePayload);
      } else {
        const created = await sercoApi.entities.Asistencia.upsert({
          empleado_id: employeeId,
          fecha: dateStr,
          estado,
          sede_id: emp?.sede_id || null
        }, 'empleado_id,fecha');
        
        // Update temporary ID with real DB ID
        if (created?.id) {
          setAsistencias((prev) =>
            prev.map((a) =>
              a.empleado_id === employeeId && a.fecha === dateStr ? { ...a, id: created.id } : a
            )
          );
        }
      }
    } catch (e) {
      console.error("Error al guardar asistencia:", e);
      // Revert optimistic update
      setAsistencias((prev) => {
        if (!previous) {
          return prev.filter((a) => !(a.empleado_id === employeeId && a.fecha === dateStr));
        }
        return prev.map((a) => (a.empleado_id === employeeId && a.fecha === dateStr ? previous : a));
      });
      toast({
        title: "Error al actualizar asistencia",
        description: e.message || "Ocurrió un error inesperado al guardar la asistencia.",
        variant: "destructive"
      });
    }
  };

  const handleToggleFestivo = async (employeeId, day) => {
    const employee = employees.find((emp) => emp.id === employeeId);
    const dateStr = `${currentMonth}-${String(day).padStart(2, '0')}`;
    if (getAttendanceCellState(employee, dateStr) !== "active") return;

    if (!can("asistencias", "edit")) {
      toast({
        title: "Sin permisos",
        description: "No tienes permiso para editar asistencias.",
        variant: "destructive"
      });
      return;
    }

    const key = `${employeeId}_${dateStr}`;
    const previous = asistenciasMap.get(key);
    const festivo = !Boolean(previous?.festivo);

    setAsistencias((prev) => {
      const existing = prev.find((a) => a.empleado_id === employeeId && a.fecha === dateStr);
      if (existing) {
        return prev.map((a) => (a.id === existing.id ? { ...a, estado: festivo ? null : existing.estado, festivo } : a));
      }
      return [
        ...prev,
        {
          id: `temp-${Date.now()}`,
          empleado_id: employeeId,
          fecha: dateStr,
          estado: null,
          festivo,
          sede_id: employee?.sede_id || null,
        },
      ];
    });

    try {
      if (previous?.id && !String(previous.id).startsWith("temp-")) {
        const updated = await sercoApi.entities.Asistencia.update(previous.id, {
          estado: festivo ? null : previous.estado,
          festivo,
          sede_id: employee?.sede_id || null,
        });
        if (updated?.id) {
          setAsistencias((prev) => prev.map((a) => a.id === previous.id ? { ...a, ...updated } : a));
        }
      } else {
        const created = await sercoApi.entities.Asistencia.upsert({
          empleado_id: employeeId,
          fecha: dateStr,
          estado: previous?.estado || null,
          festivo,
          sede_id: employee?.sede_id || null,
        }, 'empleado_id,fecha');
        if (created?.id) {
          setAsistencias((prev) => prev.map((a) =>
            a.empleado_id === employeeId && a.fecha === dateStr ? { ...a, ...created } : a
          ));
        }
      }
    } catch (e) {
      console.error("Error al actualizar festivo de asistencia:", e);
      setAsistencias((prev) => {
        if (!previous) return prev.filter((a) => !(a.empleado_id === employeeId && a.fecha === dateStr));
        return prev.map((a) => (a.empleado_id === employeeId && a.fecha === dateStr ? previous : a));
      });
      toast({
        title: "Error al actualizar festivo",
        description: e.message || "Ocurrió un error inesperado al guardar el festivo.",
        variant: "destructive"
      });
    }
  };

  const handleSetSecondaryEstado = (employeeId, day, estado) => {
    const employee = employees.find((emp) => emp.id === employeeId);
    const dateStr = `${currentMonth}-${String(day).padStart(2, '0')}`;
    if (getAttendanceCellState(employee, dateStr) !== "active") return;

    const key = `${employeeId}_${dateStr}`;
    setSecondaryAttendanceStates((prev) => {
      const next = { ...prev };
      if (estado === null) {
        delete next[key];
      } else {
        next[key] = estado;
      }
      return next;
    });
  };

  // Assign vacation range
  const handleSaveVacaciones = async () => {
    if (!vacacionesForm.empleado_id || !vacacionesForm.fecha_inicio || !vacacionesForm.fecha_fin) {
      toast({
        title: "Campos incompletos",
        description: "Por favor selecciona el empleado y el rango de fechas.",
        variant: "destructive"
      });
      return;
    }

    const start = new Date(vacacionesForm.fecha_inicio + "T00:00:00");
    const end = new Date(vacacionesForm.fecha_fin + "T00:00:00");
    if (end < start) {
      toast({
        title: "Fechas inválidas",
        description: "La fecha de fin no puede ser anterior a la fecha de inicio.",
        variant: "destructive"
      });
      return;
    }

    setVacacionesSaving(true);
    const emp = employees.find(e => e.id === vacacionesForm.empleado_id);
    
    try {
      const datesToAssign = [];
      const current = new Date(start);
      while (current <= end) {
        const yyyy = current.getFullYear();
        const mm = String(current.getMonth() + 1).padStart(2, '0');
        const dd = String(current.getDate()).padStart(2, '0');
        datesToAssign.push(`${yyyy}-${mm}-${dd}`);
        current.setDate(current.getDate() + 1);
      }

      // Upsert all days
      for (const dateStr of datesToAssign) {
        await sercoApi.entities.Asistencia.upsert({
          empleado_id: vacacionesForm.empleado_id,
          fecha: dateStr,
          estado: "vacaciones",
          sede_id: emp?.sede_id || null
        }, 'empleado_id,fecha');
      }

      toast({
        title: "Vacaciones asignadas",
        description: `Se registraron ${datesToAssign.length} día(s) de vacaciones para ${formatUserDisplayName(emp?.nombre_completo, user?.role) || "el empleado"}.`,
      });

      setVacacionesModalOpen(false);
      setVacacionesForm({ empleado_id: "", fecha_inicio: "", fecha_fin: "" });
      setEmpSearch("");
      await loadData();
    } catch (err) {
      console.error("Error al programar vacaciones:", err);
      toast({
        title: "Error al guardar vacaciones",
        description: err.message || "Ocurrió un error inesperado al guardar.",
        variant: "destructive"
      });
    } finally {
      setVacacionesSaving(false);
    }
  };

  const vacationDaysCount = useMemo(() => {
    if (!vacacionesForm.fecha_inicio || !vacacionesForm.fecha_fin) return 0;
    const start = new Date(vacacionesForm.fecha_inicio + "T00:00:00");
    const end = new Date(vacacionesForm.fecha_fin + "T00:00:00");
    if (end < start) return 0;
    const diffTime = end.getTime() - start.getTime();
    return Math.round(diffTime / (1000 * 60 * 60 * 24)) + 1;
  }, [vacacionesForm.fecha_inicio, vacacionesForm.fecha_fin]);

  // Day of week calculation
  const getDayOfWeek = (dayNum) => {
    try {
      const date = new Date(year, month, dayNum);
      const days = ["D", "L", "M", "M", "J", "V", "S"];
      return days[date.getDay()];
    } catch {
      return "";
    }
  };

  // Check if day is today
  const today = new Date();
  const isToday = (dayNum) => {
    return today.getFullYear() === year &&
           today.getMonth() === month &&
           today.getDate() === dayNum;
  };

  const visibleEmployees = useMemo(
    () => employees.filter(isEmployeeVisibleInMonth),
    [employees, currentMonth]
  );

  const filteredEmployees = useMemo(() => {
    const search = attendanceSearch.trim().toLowerCase();
    if (!search) return visibleEmployees;

    return visibleEmployees.filter((emp) =>
      (emp.nombre_completo || "").toLowerCase().includes(search) ||
      (emp.servicio_ubicacion || "").toLowerCase().includes(search)
    );
  }, [visibleEmployees, attendanceSearch]);

  if (!canView("asistencias")) return <AccessRestricted />;

  // Group employees by servicio_ubicacion
  const groupedEmployees = filteredEmployees.reduce((groups, emp) => {
    const serviceName = emp.servicio_ubicacion || "Sin Servicio Asignado";
    if (!groups[serviceName]) {
      groups[serviceName] = [];
    }
    groups[serviceName].push(emp);
    return groups;
  }, {});

  const selectedVacationEmp = employees.find(e => e.id === vacacionesForm.empleado_id);
  const exportToExcel = () => {
    if (!employees || employees.length === 0) {
      toast({
        title: "Sin datos",
        description: "No hay empleados para exportar en este período.",
        variant: "destructive",
      });
      return;
    }

    const dayHeaders = daysArray.map((day) => `${day} (${getDayOfWeek(day)})`);
    const headers = [
      "Empleado",
      "Servicio / Ubicación",
      "Puesto",
      "Sede",
      ...dayHeaders,
      "Total Asistió (A)",
      "Total Retrasos (R)",
      "Total Faltas (F)",
      "Total Descansos (D)",
      "Total Extras (E)",
      "Total Desc. Lab (DL)",
      "Total Desc. Extra (DLE)",
      "Total Vacaciones (V)",
      "Total Justificadas (J)",
    ];

    const rows = employees.map((emp) => {
      let countA = 0;
      let countR = 0;
      let countF = 0;
      let countD = 0;
      let countE = 0;
      let countDL = 0;
      let countDLE = 0;
      let countV = 0;
      let countJ = 0;

      const dayCells = daysArray.map((day) => {
        const dateStr = `${currentMonth}-${String(day).padStart(2, "0")}`;
        const record = asistenciasMap.get(`${emp.id}_${dateStr}`);
        const cellState = getAttendanceCellState(emp, dateStr);
        const estado = evaluateCellStatus(emp, dateStr, record, cellState);

        if (estado === "asistió") countA++;
        else if (estado === "retraso") countR++;
        else if (estado === "falta") countF++;
        else if (estado === "descanso") countD++;
        else if (estado === "extra") countE++;
        else if (estado === "descanso_laborado") countDL++;
        else if (estado === "descanso_extra") countDLE++;
        else if (estado === "vacaciones") countV++;
        else if (estado === "justificada") countJ++;

        return record?.festivo
          ? estadosConfig.festivo.label
          : (estado ? estadosConfig[estado]?.label || estado : "");
      });

      return [
        emp.nombre_completo || "",
        emp.servicio_ubicacion || "Sin Asignar",
        emp.puesto || "",
        sedeNombre(emp.sede_id),
        ...dayCells,
        countA,
        countR,
        countF,
        countD,
        countE,
        countDL,
        countDLE,
        countV,
        countJ,
      ];
    });

    const csvContent = "\uFEFF" + [
      headers.join(","),
      ...rows.map((row) => row.map((val) => `"${String(val ?? "").replace(/"/g, '""')}"`).join(","))
    ].join("\r\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `asistencias_${currentMonth}_${new Date().toISOString().slice(0, 10)}.csv`);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-heading font-bold">Control de Asistencias</h2>
          <p className="text-sm text-muted-foreground mt-1">Registra y visualiza la asistencia diaria de los guardias</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Asignar Vacaciones Button */}
          {can("asistencias", "edit") && (
            <Button
              onClick={() => {
                setVacacionesForm({
                  empleado_id: visibleEmployees[0]?.id || "",
                  fecha_inicio: `${currentMonth}-01`,
                  fecha_fin: `${currentMonth}-06`,
                });
                setEmpSearch("");
                setVacacionesModalOpen(true);
              }}
              className="bg-teal-600 hover:bg-teal-700 text-white font-medium text-xs sm:text-sm h-9 shadow-sm"
            >
              <Palmtree className="w-4 h-4 mr-1.5" /> Asignar Vacaciones
            </Button>
          )}

          {/* Exportar Excel Button */}
          <Button
            variant="outline"
            onClick={exportToExcel}
            className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-700 dark:text-emerald-300 dark:hover:bg-emerald-950 font-medium text-xs sm:text-sm h-9 shadow-sm"
          >
            <Download className="w-4 h-4 mr-1.5 text-emerald-600" /> Exportar Excel
          </Button>

          {/* Generar QR Button */}
          <Button
            variant="outline"
            onClick={() => {
              setSelectedQrServiceId("oficina");
              setQrModalOpen(true);
            }}
            className="border-indigo-300 text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:text-indigo-300 dark:hover:bg-indigo-950 font-medium text-xs sm:text-sm h-9 shadow-sm"
          >
            <QrCode className="w-4 h-4 mr-1.5 text-indigo-600" /> Generar QR
          </Button>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-muted-foreground" />
            <Input
              placeholder="Buscar por nombre o servicio..."
              value={attendanceSearch}
              onChange={(e) => setAttendanceSearch(e.target.value)}
              className="pl-8 h-9 text-xs"
              aria-label="Buscar asistencia por nombre o servicio"
            />
          </div>

          {/* Month Selector Carousel */}
          <div className="flex items-center gap-2 bg-card border rounded-lg p-1 self-start sm:self-auto shadow-sm">
            <Button variant="ghost" size="icon" onClick={() => handleMonthChange(-1)} className="h-8 w-8">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <div className="px-3 py-1 font-semibold text-sm min-w-[120px] text-center">
              {monthNames[month]} {year}
            </div>
            <Button variant="ghost" size="icon" onClick={() => handleMonthChange(1)} className="h-8 w-8">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Selector Rápido de Asistencia / Modo Pincel */}
      <Card className="border-primary/20 bg-card shadow-xs">
        <CardContent className="p-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="text-xs font-bold text-foreground mr-1 flex items-center gap-1">
                ✏️ Seleccionar letra:
              </span>

              {/* Botón Modo Menú / Manual */}
              <button
                type="button"
                onClick={() => setSelectedStampState(null)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all ${
                  selectedStampState === null
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
                    : "bg-muted/50 hover:bg-muted text-muted-foreground border-border"
                }`}
                title="Abrir menú flotante al hacer clic en cada casilla"
              >
                🖱️ Menú por casilla
              </button>

              {/* Botones de cada estado para estampar con un clic */}
              {Object.entries(estadosConfig).map(([key, cfg]) => {
                const isActive = selectedStampState === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedStampState(isActive ? null : key)}
                    className={`flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs font-bold transition-all select-none cursor-pointer ${
                      isActive
                        ? `${cfg.color} ring-2 ring-foreground ring-offset-2 scale-105 shadow-md`
                        : "bg-background hover:bg-muted text-foreground border-border/80 opacity-90 hover:opacity-100"
                    }`}
                    title={`Seleccionar "${cfg.name}" para aplicar con un clic`}
                  >
                    <span className={`w-5 h-5 flex items-center justify-center rounded text-[11px] font-black ${cfg.color}`}>
                      {cfg.label}
                    </span>
                    <span className="hidden sm:inline font-medium text-[11px]">{cfg.name}</span>
                  </button>
                );
              })}

              {/* Botón para Limpiar celda */}
              <button
                type="button"
                onClick={() => setSelectedStampState(selectedStampState === "limpiar" ? null : "limpiar")}
                className={`flex items-center gap-1 px-2 py-1 rounded-md border text-xs font-bold transition-all ${
                  selectedStampState === "limpiar"
                    ? "bg-destructive text-destructive-foreground ring-2 ring-destructive ring-offset-2 scale-105 shadow-md"
                    : "bg-background hover:bg-destructive/10 text-muted-foreground hover:text-destructive border-dashed border-border"
                }`}
                title="Seleccionar para limpiar casillas con un clic"
              >
                <span>-</span>
                <span className="hidden sm:inline text-[11px]">Borrar</span>
              </button>
            </div>

            {/* Mensaje de estado activo */}
            <div className="text-[11px] text-muted-foreground font-medium self-end md:self-center">
              {selectedStampState ? (
                <span className="inline-flex items-center gap-1.5 text-primary font-bold bg-primary/10 px-2 py-0.5 rounded-full border border-primary/20">
                  <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                  Modo rápido activo: Haz clic en las casillas para poner{" "}
                  {selectedStampState === "limpiar"
                    ? "Borrar"
                    : `"${estadosConfig[selectedStampState]?.label} - ${estadosConfig[selectedStampState]?.name}"`}
                </span>
              ) : (
                <span className="italic text-muted-foreground">
                  * Haz clic en una letra para activar el modo rápido y estamparla directo en la tabla.
                </span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Fast Spreadsheet Grid */}
      <div className="rounded-lg border bg-card overflow-hidden shadow-sm relative">
        <div className="overflow-x-auto max-w-full">
          <Table className="min-w-[800px]">
            <TableHeader className="bg-slate-50 dark:bg-slate-900 border-b">
              <TableRow>
                <TableHead className="sticky left-0 bg-slate-50 dark:bg-slate-900 z-10 min-w-[200px] border-r font-bold">
                  Empleado ({filteredEmployees.length})
                </TableHead>
                {daysArray.map((day) => {
                  const todayFlag = isToday(day);
                  return (
                    <TableHead 
                      key={day} 
                      className={`text-center font-bold px-1 py-1 min-w-[36px] text-xs ${
                        todayFlag ? "bg-primary/15 text-primary border-x border-primary/30" : ""
                      }`}
                    >
                      <div className="text-[10px] opacity-75 uppercase">{getDayOfWeek(day)}</div>
                      <div className={`text-xs ${todayFlag ? "font-black" : ""}`}>{day}</div>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={daysInMonth + 2} className="text-center text-muted-foreground py-16">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                      <span className="text-sm">Cargando asistencias...</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : filteredEmployees.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={daysInMonth + 1} className="text-center text-muted-foreground py-12">
                    {attendanceSearch.trim()
                      ? "No se encontraron empleados para la búsqueda."
                      : "No hay empleados disponibles en la sede y mes seleccionados."}
                  </TableCell>
                </TableRow>
              ) : (
                Object.entries(groupedEmployees).map(([serviceName, groupEmps]) => (
                  <React.Fragment key={serviceName}>
                    {/* Service Group Header Row */}
                    <TableRow className="bg-slate-200/80 dark:bg-slate-800/80 border-b select-none hover:bg-slate-200/80">
                      <TableCell 
                        className="sticky left-0 bg-slate-200/95 dark:bg-slate-800/95 py-2 px-4 text-xs sm:text-sm text-foreground font-bold z-10 border-r border-b text-left min-w-[200px]"
                      >
                        {serviceName} ({groupEmps.length})
                      </TableCell>
                      <TableCell 
                        colSpan={daysInMonth} 
                        className="bg-slate-200/80 dark:bg-slate-800/80 border-b"
                      />
                    </TableRow>
                    {groupEmps.map((emp) => (
                      <TableRow key={emp.id} className={`hover:bg-muted/40 transition-colors ${emp.fecha_baja ? "opacity-90" : ""}`}>
                        <TableCell className="sticky left-0 bg-card z-10 border-r font-medium py-1.5 min-w-[200px]">
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => setSelectedEmpSummary(emp)}
                              className="text-primary hover:underline text-left font-semibold text-xs sm:text-sm focus:outline-none truncate block max-w-[190px]"
                              title="Ver resumen mensual de asistencia"
                            >
                              {formatUserDisplayName(emp.nombre_completo, user?.role)}
                            </button>
                          </div>
                        </TableCell>
                        {daysArray.map((day) => {
                          const dateStr = `${currentMonth}-${String(day).padStart(2, '0')}`;
                          const asig = asistenciasMap.get(`${emp.id}_${dateStr}`);
                          const todayFlag = isToday(day);
                          const cellState = getAttendanceCellState(emp, dateStr);

                          if (cellState !== "active") {
                            return (
                              <TableCell key={day} className={`p-0.5 text-center min-w-[36px] ${cellState === "leave-day" ? "bg-destructive/5" : "bg-muted/30"}`}>
                                {cellState === "leave-day" && (
                                  <span className="text-[9px] font-bold text-destructive">Baja</span>
                                )}
                              </TableCell>
                            );
                          }

                          const currentVal = evaluateCellStatus(emp, dateStr, asig, cellState);
                          const cfg = currentVal ? estadosConfig[currentVal] : null;

                          return (
                            <TableCell 
                              key={day} 
                              className={`p-0.5 text-center min-w-[36px] ${
                                todayFlag ? "bg-primary/5 border-x border-primary/10" : ""
                              }`}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  if (selectedStampState) {
                                    // Modo Marcado Rápido (Pincel): estampa directamente sin abrir menú
                                    const targetState = selectedStampState === "limpiar" ? null : selectedStampState;
                                    if (selectedStampState === "festivo") {
                                      handleToggleFestivo(emp.id, day);
                                    } else {
                                      handleSetEstado(emp.id, day, targetState);
                                    }
                                  } else {
                                    // Modo tradicional: abre menú flotante
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    setActiveCell({
                                      employeeId: emp.id,
                                      employeeName: formatUserDisplayName(emp.nombre_completo, user?.role),
                                      day,
                                      currentVal,
                                      rect: {
                                        top: rect.top,
                                        bottom: rect.bottom,
                                        left: rect.left,
                                        right: rect.right
                                      }
                                    });
                                  }
                                }}
                                className={`w-7 h-7 sm:w-8 sm:h-8 mx-auto p-0 rounded flex items-center justify-center border transition-all cursor-pointer select-none text-[11px] font-bold ${
                                  selectedStampState ? "hover:scale-110 hover:ring-2 hover:ring-primary" : ""
                                } ${
                                  cfg 
                                    ? cfg.color 
                                    : "bg-background text-muted-foreground/40 border-border/60 hover:bg-muted hover:text-foreground"
                                }`}
                                title={
                                  selectedStampState
                                    ? `Clic para aplicar "${selectedStampState === 'limpiar' ? 'Borrar' : estadosConfig[selectedStampState]?.name}"`
                                    : `${formatUserDisplayName(emp.nombre_completo, user?.role)} - Día ${day}: ${currentVal ? estadosConfig[currentVal]?.name : "Sin registro"}`
                                }
                              >
                                <span className="relative">
                                  {cfg ? cfg.label : "-"}
                                  {asig?.festivo && (
                                    <span className="absolute -right-2 -top-2 rounded-full bg-amber-500 px-1 text-[8px] leading-3 text-white shadow-sm" title="Día festivo">
                                      F
                                    </span>
                                  )}
                                </span>
                              </button>
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </React.Fragment>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Fast Single Floating Status Picker Modal */}
      {activeCell && (
        <>
          {/* Backdrop to close on click outside */}
          <div 
            className="fixed inset-0 z-40" 
            onClick={() => setActiveCell(null)} 
          />

          {/* Floating Context Card */}
          <div
            className="fixed z-50 bg-popover text-popover-foreground border rounded-xl shadow-2xl p-3 animate-in fade-in-0 zoom-in-95 w-[260px]"
            style={{
              top: Math.max(16, Math.min(window.innerHeight - 240, activeCell.rect.bottom + 6)),
              left: Math.max(16, Math.min(window.innerWidth - 276, activeCell.rect.left - 90)),
            }}
          >
            <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b text-xs font-semibold">
              <div className="truncate pr-1">
                <span className="text-foreground font-bold">{activeCell.employeeName}</span>
                <span className="text-muted-foreground block text-[10px]">Día {activeCell.day} de {monthNames[month]}</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveCell(null)}
                className="text-muted-foreground hover:text-foreground rounded p-1 hover:bg-muted transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {Object.entries(estadosConfig).map(([key, cfg]) => {
                const isSelected = activeCell.currentVal === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      if (key === "festivo") {
                        handleToggleFestivo(activeCell.employeeId, activeCell.day);
                      } else if (activeCell.isSecondary) {
                        handleSetSecondaryEstado(activeCell.employeeId, activeCell.day, key);
                      } else {
                        handleSetEstado(activeCell.employeeId, activeCell.day, key);
                      }
                      setActiveCell(null);
                    }}
                    className={`flex flex-col items-center justify-center p-2 rounded-lg transition-transform hover:scale-105 ${cfg.color} ${
                      isSelected ? "ring-2 ring-foreground ring-offset-1 shadow-md scale-105" : ""
                    }`}
                    title={cfg.name}
                  >
                    <span className="text-xs font-black">{cfg.label}</span>
                    <span className="text-[8px] font-normal opacity-90 truncate max-w-[45px] text-center leading-none mt-0.5">
                      {cfg.name.split(" ")[0]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 pt-2 border-t flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (activeCell.isSecondary) {
                    handleSetSecondaryEstado(activeCell.employeeId, activeCell.day, null);
                  } else {
                    handleSetEstado(activeCell.employeeId, activeCell.day, null);
                  }
                  setActiveCell(null);
                }}
                className="w-full text-xs py-1.5 rounded-md border border-dashed text-muted-foreground hover:bg-destructive/10 hover:text-destructive hover:border-destructive/30 transition-colors font-medium text-center"
              >
                - Limpiar celda
              </button>
            </div>
          </div>
        </>
      )}

      {/* Modal: Asignar Periodo de Vacaciones */}
      <Dialog open={vacacionesModalOpen} onOpenChange={setVacacionesModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold text-teal-700 dark:text-teal-400">
              <Palmtree className="w-5 h-5 text-teal-600" />
              Asignar Periodo de Vacaciones
            </DialogTitle>
            <DialogDescription>
              Programa los días de vacaciones para un empleado y se reflejarán automáticamente en el calendario de asistencias.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Empleado Selector */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Seleccionar Empleado</Label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-3 text-muted-foreground" />
                <Input
                  placeholder="Buscar empleado por nombre o servicio..."
                  value={empSearch}
                  onChange={(e) => setEmpSearch(e.target.value)}
                  className="pl-8 text-xs h-9"
                />
              </div>

              <div className="border rounded-lg max-h-40 overflow-y-auto divide-y bg-background mt-1">
                {(() => {
                  const filtered = visibleEmployees.filter((emp) =>
                    (emp.nombre_completo || "").toLowerCase().includes(empSearch.toLowerCase()) ||
                    (emp.servicio_ubicacion || "").toLowerCase().includes(empSearch.toLowerCase()) ||
                    (emp.puesto || "").toLowerCase().includes(empSearch.toLowerCase())
                  );
                  if (filtered.length === 0) {
                    return (
                      <p className="text-xs text-muted-foreground p-3 text-center">
                        No se encontraron empleados activos
                      </p>
                    );
                  }
                  return filtered.map((emp) => {
                    const isSelected = vacacionesForm.empleado_id === emp.id;
                    return (
                      <div
                        key={emp.id}
                        onClick={() => setVacacionesForm({ ...vacacionesForm, empleado_id: emp.id })}
                        className={`p-2 text-xs cursor-pointer transition-colors hover:bg-muted flex items-center justify-between ${
                          isSelected ? "bg-teal-500/10 font-semibold text-teal-800 dark:text-teal-300" : ""
                        }`}
                      >
                        <div className="space-y-0.5 truncate pr-2">
                                                    <div className="truncate">{formatUserDisplayName(emp.nombre_completo, user?.role)}</div>
                          <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                            {emp.servicio_ubicacion && (
                              <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5">
                                {emp.servicio_ubicacion}
                              </Badge>
                            )}
                            {emp.puesto && <span>{emp.puesto}</span>}
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-teal-600 shrink-0" />}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            {/* Date Range Selectors */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Fecha de Inicio</Label>
                <Input
                  type="date"
                  value={vacacionesForm.fecha_inicio}
                  onChange={(e) => setVacacionesForm({ ...vacacionesForm, fecha_inicio: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Fecha de Fin</Label>
                <Input
                  type="date"
                  value={vacacionesForm.fecha_fin}
                  onChange={(e) => setVacacionesForm({ ...vacacionesForm, fecha_fin: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {/* Vacation Summary Badge */}
            {selectedVacationEmp && vacacionesForm.fecha_inicio && vacacionesForm.fecha_fin && (
              <div className="p-3 bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 rounded-lg text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-medium">Empleado:</span>
                  <span className="font-bold text-teal-800 dark:text-teal-200 truncate max-w-[180px]">
                                      {formatUserDisplayName(selectedVacationEmp.nombre_completo, user?.role)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-medium">Días a programar:</span>
                  <Badge className="bg-teal-600 text-white font-bold text-xs">
                    {vacationDaysCount} día(s)
                  </Badge>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setVacacionesModalOpen(false)}
              disabled={vacacionesSaving}
            >
              Cancelar
            </Button>
            <Button
              onClick={handleSaveVacaciones}
              disabled={vacacionesSaving || !vacacionesForm.empleado_id || vacationDaysCount === 0}
              className="bg-teal-600 hover:bg-teal-700 text-white"
            >
              {vacacionesSaving ? "Guardando..." : "Programar Vacaciones"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Generador de Códigos QR */}
      <Dialog open={qrModalOpen} onOpenChange={setQrModalOpen}>
        <DialogContent className="max-w-lg w-[95vw] max-h-[90vh] flex flex-col gap-0 p-0 overflow-hidden">
          <DialogHeader className="px-6 pt-6 pb-3 pr-10 border-b shrink-0">
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <QrCode className="w-5 h-5 text-indigo-600" />
              Generar Códigos QR de Asistencia
            </DialogTitle>
            <DialogDescription className="text-xs">
              Genera una hoja tamaño carta con 4 tarjetas para recortar (2x2), con logotipo de SERCO, nombre del servicio y código QR para registro móvil.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 px-6 py-4 overflow-y-auto flex-1 min-h-0 overscroll-contain">
            {/* Selector de Modo: Todos vs Selección Personalizada */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Modalidad de Impresión:
              </Label>
              <div className="grid grid-cols-2 gap-2 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border">
                <button
                  type="button"
                  onClick={() => setQrPrintMode("todos")}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                    qrPrintMode === "todos"
                      ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm border border-slate-200 dark:border-slate-700"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Layers className="w-4 h-4 shrink-0" />
                  <span>Todos ({availableQrServices.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQrPrintMode("seleccion");
                    if (selectedQrServiceIds.length === 0) {
                      setSelectedQrServiceIds(availableQrServices.map((s) => s.id));
                    }
                  }}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                    qrPrintMode === "seleccion"
                      ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-sm border border-slate-200 dark:border-slate-700"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <CheckSquare className="w-4 h-4 shrink-0" />
                  <span>Selección ({selectedQrServiceIds.length})</span>
                </button>
              </div>
            </div>

            {/* Contenido según el modo */}
            {qrPrintMode === "todos" ? (
              <div className="bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-900/60 rounded-xl p-3 text-xs text-indigo-900 dark:text-indigo-200 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  Impresión Masiva Completa
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Se incluirán <strong>todos los {availableQrServices.length} servicios</strong> activos más las <strong>Oficinas Centrales SERCO</strong>, organizados en hojas tamaño carta con 4 tarjetas por hoja listas para recortar.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 bg-slate-50 dark:bg-slate-900/60 border rounded-xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Marca qué servicios sí deseas imprimir:
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSelectAllQrServices}
                      className="h-6 px-2 text-[10px] font-medium"
                    >
                      Marcar todos
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDeselectAllQrServices}
                      className="h-6 px-2 text-[10px] font-medium"
                    >
                      Desmarcar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSelectOnlyOficina}
                      className="h-6 px-2 text-[10px] font-medium"
                    >
                      🏢 Solo Oficina
                    </Button>
                  </div>
                </div>

                {/* Buscador de servicios */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-muted-foreground" />
                  <Input
                    placeholder="Filtrar por nombre de servicio..."
                    value={qrSearchTerm}
                    onChange={(e) => setQrSearchTerm(e.target.value)}
                    className="pl-8 h-7 text-xs bg-white dark:bg-slate-950"
                  />
                </div>

                {/* Lista de Checkboxes scrollable */}
                <div className="max-h-44 overflow-y-auto border rounded-lg divide-y bg-white dark:bg-slate-950">
                  {availableQrServices
                    .filter((s) => {
                      if (!qrSearchTerm) return true;
                      const term = qrSearchTerm.toLowerCase();
                      return (
                        s.nombre.toLowerCase().includes(term) ||
                        (s.shortName && s.shortName.toLowerCase().includes(term)) ||
                        (s.sede_nombre && s.sede_nombre.toLowerCase().includes(term))
                      );
                    })
                    .map((s) => {
                      const isSelected = selectedQrServiceIds.includes(s.id);
                      return (
                        <div
                          key={s.id}
                          onClick={() => handleToggleSelectQrService(s.id)}
                          className={`flex items-center justify-between px-3 py-1.5 cursor-pointer text-xs transition-colors select-none ${
                            isSelected
                              ? "bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-200"
                              : "hover:bg-slate-50 dark:hover:bg-slate-900"
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 pr-2">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {}} // Manejado por div onClick
                              className="h-3.5 w-3.5 rounded text-indigo-600 focus:ring-indigo-500 pointer-events-none"
                            />
                            <div className="truncate">
                              <span className="font-semibold text-slate-900 dark:text-slate-100 mr-1.5">
                                {s.isOficina ? "🏢 " : "🛡️ "}
                                {s.shortName || s.nombre}
                              </span>
                              {s.sede_nombre && (
                                <span className="text-[10px] text-muted-foreground">
                                  ({s.sede_nombre})
                                </span>
                              )}
                            </div>
                          </div>

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              setQrPreviewServiceId(s.id);
                            }}
                            title="Previsualizar esta tarjeta"
                            className="h-6 w-6 text-muted-foreground hover:text-indigo-600 shrink-0"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      );
                    })}
                </div>

                <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
                  <span>
                    Seleccionados: <strong>{selectedQrServiceIds.length}</strong> de {availableQrServices.length}
                  </span>
                  <span>
                    {selectedQrServiceIds.length === 1
                      ? "Se generará 1 hoja carta con 4 tarjetas idénticas."
                      : selectedQrServiceIds.length > 1
                      ? `Se generarán tarjetas para ${selectedQrServiceIds.length} servicios.`
                      : "Ningún servicio marcado."}
                  </span>
                </div>
              </div>
            )}

            {/* Vista Previa de la Tarjeta */}
            <div className="border rounded-xl p-3 bg-slate-50 dark:bg-slate-900/50 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                <span>
                  Vista Previa (
                  {availableQrServices.find((s) => s.id === qrPreviewServiceId)?.shortName || "Oficina"}
                  ):
                </span>
                <Badge variant="outline" className="text-[10px] text-indigo-600 border-indigo-200">
                  Formato Carta (4 Tarjetas)
                </Badge>
              </div>

              <div className="bg-white dark:bg-slate-950 border rounded-lg p-3 shadow-sm max-w-[260px] mx-auto text-center space-y-2">
                <div className="bg-slate-900 text-white rounded p-2 flex items-center justify-center gap-2">
                  <img src="/gafete/logo_serco.png" alt="SERCO" className="h-6 w-6 object-contain" onError={(e) => { e.currentTarget.src = "/favicon.png"; }} />
                  <div className="text-left">
                    <div className="text-[10px] font-bold leading-tight">SERCO SEGURIDAD</div>
                    <div className="text-[8px] text-amber-400 font-semibold leading-tight">ASISTENCIA OPERATIVA</div>
                  </div>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded p-1.5 bg-slate-50 dark:bg-slate-900">
                  <span className="text-[8px] text-muted-foreground uppercase font-bold block">Puesto / Servicio:</span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase line-clamp-2">
                    {availableQrServices.find((s) => s.id === qrPreviewServiceId)?.shortName ||
                      availableQrServices.find((s) => s.id === qrPreviewServiceId)?.nombre ||
                      "OFICINA"}
                  </span>
                </div>

                <div className="bg-sky-100 text-sky-800 text-[10px] font-bold py-0.5 rounded">
                  REGISTRO DE ASISTENCIA
                </div>

                <div className="w-28 h-28 mx-auto bg-white border rounded flex items-center justify-center p-1">
                  {previewQrDataUrl ? (
                    <img src={previewQrDataUrl} alt="QR Preview" className="w-full h-full object-contain" />
                  ) : (
                    <QrCode className="w-16 h-16 text-slate-300" />
                  )}
                </div>

                <div className="text-[8px] text-slate-500 font-medium leading-tight">
                  Escanea con la cámara de tu celular al iniciar turno
                </div>
              </div>
            </div>
          </div>

          <DialogFooter className="px-6 py-4 border-t shrink-0 gap-2 sm:gap-0 bg-background">
            <Button variant="ghost" onClick={() => setQrModalOpen(false)}>
              Cerrar
            </Button>
            <Button
              onClick={handleDownloadQrCards}
              disabled={
                qrDownloading ||
                availableQrServices.length === 0 ||
                (qrPrintMode === "seleccion" && selectedQrServiceIds.length === 0)
              }
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-xs sm:text-sm"
            >
              {qrDownloading ? (
                <>Generando PDF...</>
              ) : (
                <>
                  <Download className="w-4 h-4 mr-1.5" />
                  {qrPrintMode === "todos"
                    ? `Descargar Todos (${availableQrServices.length})`
                    : selectedQrServiceIds.length === 1
                    ? "Descargar 1 Hoja (4 Tarjetas)"
                    : `Descargar Selección (${selectedQrServiceIds.length})`}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Summary Modal */}
      {selectedEmpSummary && (
        <EmployeeSummaryDialog
          employee={selectedEmpSummary}
          currentMonth={currentMonth}
          monthName={monthNames[month]}
          year={year}
          asistencias={asistencias}
          onClose={() => setSelectedEmpSummary(null)}
        />
      )}
    </div>
  );
}

// Attendance summary modal helper
const EmployeeSummaryDialog = ({ employee, currentMonth, monthName, year, asistencias, onClose }) => {
  const { user } = useAuth();

  const asistenciasMap = useMemo(() => {
    const map = new Map();
    (asistencias || []).forEach((a) => {
      if (a.empleado_id === employee.id && a.fecha) {
        map.set(`${a.empleado_id}_${a.fecha}`, a);
      }
    });
    return map;
  }, [asistencias, employee.id]);

  const [yStr, mStr] = currentMonth.split("-");
  const daysInMonth = new Date(parseInt(yStr, 10), parseInt(mStr, 10), 0).getDate();
  const daysArray = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  let totalA = 0;
  let totalR = 0;
  let totalF = 0;
  let totalD = 0;
  let totalE = 0;
  let totalDL = 0;
  let totalDLE = 0;
  let totalV = 0;
  let totalJ = 0;

  daysArray.forEach((day) => {
    const dateStr = `${currentMonth}-${String(day).padStart(2, "0")}`;
    const record = asistenciasMap.get(`${employee.id}_${dateStr}`);
    const cellState = getAttendanceCellState(employee, dateStr);
    const estado = evaluateCellStatus(employee, dateStr, record, cellState);

    if (estado === "asistió") totalA++;
    else if (estado === "retraso") totalR++;
    else if (estado === "falta") totalF++;
    else if (estado === "descanso") totalD++;
    else if (estado === "extra") totalE++;
    else if (estado === "descanso_laborado") totalDL++;
    else if (estado === "descanso_extra") totalDLE++;
    else if (estado === "vacaciones") totalV++;
    else if (estado === "justificada") totalJ++;
  });

  const divisor = totalA + totalR + totalF + totalDL + totalDLE;
  const punctuality = divisor > 0 ? Math.round(((totalA + totalR + totalDL + totalDLE) / divisor) * 100) : 100;

  return (
    <Dialog open={!!employee} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-primary" />
            Resumen: {formatUserDisplayName(employee.nombre_completo, user?.role)}
          </DialogTitle>
          <DialogDescription>
            Detalles de asistencia correspondientes a {monthName} de {year}
          </DialogDescription>
        </DialogHeader>

        {/* KPIs Section */}
        <div className="grid grid-cols-3 gap-3 my-2">
          <Card className="bg-primary/5 border-primary/20">
            <CardContent className="p-3 text-center">
              <div className="text-2xl font-black text-primary">{punctuality}%</div>
              <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider mt-0.5">Asistencia</p>
            </CardContent>
          </Card>
          <Card className="bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-900/50">
            <CardContent className="p-3 text-center">
              <div className="text-2xl font-black text-green-600">{totalA}</div>
              <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider mt-0.5">Asistió</p>
            </CardContent>
          </Card>
          <Card className="bg-orange-50 dark:bg-orange-950/20 border-orange-200 dark:border-orange-900/50">
            <CardContent className="p-3 text-center">
              <div className="text-2xl font-black text-orange-600">{totalR}</div>
              <p className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider mt-0.5">Retrasos (R)</p>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-2 gap-3 mb-2">
          <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-md border text-xs">
            <span className="text-muted-foreground">Faltas:</span>
            <span className="font-bold text-red-500">{totalF}</span>
          </div>
          <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-md border text-xs">
            <span className="text-muted-foreground">Turnos Extras (E):</span>
            <span className="font-bold text-purple-600">{totalE}</span>
          </div>
          <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-md border text-xs">
            <span className="text-muted-foreground">Descansos:</span>
            <span className="font-bold text-slate-500">{totalD}</span>
          </div>
          <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-md border text-xs">
            <span className="text-muted-foreground">Descanso Laborado (DL):</span>
            <span className="font-bold text-sky-600">{totalDL}</span>
          </div>
          <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-md border text-xs">
            <span className="text-muted-foreground">Descanso Lab. + Extra (DLE):</span>
            <span className="font-bold text-indigo-600">{totalDLE}</span>
          </div>
          <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-md border text-xs">
            <span className="text-muted-foreground">Vacaciones (V):</span>
            <span className="font-bold text-teal-600">{totalV}</span>
          </div>
          <div className="flex justify-between items-center bg-slate-50 dark:bg-slate-900 px-3 py-2 rounded-md border text-xs col-span-2">
            <span className="text-muted-foreground">Justificaciones (J):</span>
            <span className="font-bold text-amber-600">{totalJ}</span>
          </div>
        </div>

        <DialogFooter className="mt-4">
          <Button onClick={() => onClose()} className="w-full sm:w-auto">Cerrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
