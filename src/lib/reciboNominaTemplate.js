import { jsPDF } from "jspdf";

const MONTH_NAMES_UPPER = [
  "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
  "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"
];

/**
 * Carga la imagen del logo SERCO para usarla como marca de agua.
 */
function loadWatermarkImage(src = "/gafete/logo_serco.png") {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "Anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (src !== "/favicon.png") {
        const fallback = new Image();
        fallback.crossOrigin = "Anonymous";
        fallback.onload = () => resolve(fallback);
        fallback.onerror = () => resolve(null);
        fallback.src = "/favicon.png";
      } else {
        resolve(null);
      }
    };
    img.src = src;
  });
}

function formatMoney(value) {
  const num = Number(value) || 0;
  return `$${num.toLocaleString("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatOptionalMoney(value) {
  const num = Number(value) || 0;
  if (Math.abs(num) < 0.005) return "$";
  return formatMoney(num);
}

/**
 * Construye el texto oficial del periodo para recibos de nómina.
 * En esquema quincenal (días de pago 03 y 18):
 *  - 1ra Quincena (pago 03): Del 19 de [MES ANTERIOR] al 03 de [MES ACTUAL] [AÑO]
 *  - 2da Quincena (pago 18): Del 04 de [MES ACTUAL] al 18 de [MES ACTUAL] [AÑO]
 */
export function buildPeriodoPagoTexto({
  periodType = "quincenal",
  periodSub = "1",
  startDay,
  endDay,
  monthIndex,
  year,
  customText,
}) {
  if (customText && customText.trim()) return customText.trim();
  const mes = MONTH_NAMES_UPPER[monthIndex] || "";

  if (periodType === "quincenal") {
    if (String(periodSub) === "1") {
      const prevMonthIndex = monthIndex === 0 ? 11 : monthIndex - 1;
      const prevMes = MONTH_NAMES_UPPER[prevMonthIndex] || "";
      if (monthIndex === 0) {
        return `Del 19 de ${prevMes} ${year - 1} al 03 de ${mes} ${year}`;
      }
      return `Del 19 de ${prevMes} al 03 de ${mes} ${year}`;
    }
    return `Del 04 de ${mes} al 18 de ${mes} ${year}`;
  }

  const d1 = String(startDay || 1).padStart(2, "0");
  const d2 = String(endDay || 15).padStart(2, "0");
  return `Del ${d1} de ${mes} al ${d2} de ${mes} ${year}`;
}

function drawCheckbox(doc, x, y, size, checked) {
  doc.setDrawColor(35, 35, 35);
  doc.setLineWidth(0.32);
  doc.rect(x, y, size, size);

  if (checked) {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.45);
    doc.line(x + size * 0.2, y + size * 0.55, x + size * 0.44, y + size * 0.8);
    doc.line(x + size * 0.44, y + size * 0.8, x + size * 0.84, y + size * 0.22);
    doc.setLineWidth(0.25);
  }
}

function drawUnderlinedField(doc, { label, value, x, y, labelWidth, totalWidth, centerValue = true }) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(20, 20, 20);
  doc.text(label, x, y);

  const lineStartX = x + labelWidth;
  const lineEndX = x + totalWidth;
  const lineWidth = Math.max(10, lineEndX - lineStartX);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(20, 20, 20);

  const safeVal = String(value || "").trim();
  if (safeVal) {
    const fitted = doc.splitTextToSize(safeVal, lineWidth - 2)[0] || safeVal;
    if (centerValue) {
      doc.text(fitted, lineStartX + lineWidth / 2, y, { align: "center" });
    } else {
      doc.text(fitted, lineStartX + 1.5, y);
    }
  }

  doc.setDrawColor(60, 60, 60);
  doc.setLineWidth(0.25);
  doc.line(lineStartX, y + 1.3, lineEndX, y + 1.3);
}

/**
 * Dibuja una hoja completa del Recibo de Nómina + Autorización de Retención a Salario
 */
function renderReciboPage(doc, calc, options = {}, watermarkImg = null) {
  const pageWidth = doc.internal.pageSize.getWidth(); // 215.9 mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 279.4 mm
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 187.9 mm

  // ── 0. Marca de agua SERCO centrada ──
  if (watermarkImg) {
    try {
      doc.saveGraphicsState();
      doc.setGState(new doc.GState({ opacity: 0.08 }));
      const wmSize = 142;
      const wmX = (pageWidth - wmSize) / 2;
      const wmY = (pageHeight - wmSize) / 2;
      doc.addImage(watermarkImg, "PNG", wmX, wmY, wmSize, wmSize, undefined, "FAST");
      doc.restoreGraphicsState();
    } catch (err) {
      console.warn("No se pudo dibujar la marca de agua del recibo:", err);
    }
  }

  const periodType = options.periodType || "quincenal";
  const periodTitleSuffix =
    periodType === "semanal"
      ? "SEMANAL"
      : periodType === "mensual"
      ? "MENSUAL"
      : "QUINCENAL";
  const sueldoBaseLabel =
    periodType === "semanal"
      ? "Sueldo semanal"
      : periodType === "mensual"
      ? "Sueldo mensual"
      : "Sueldo quincenal";

  const periodoTexto = buildPeriodoPagoTexto({
    periodType,
    periodSub: options.periodSub || "1",
    startDay: options.startDay,
    endDay: options.endDay,
    monthIndex: options.monthIndex,
    year: options.year,
    customText: options.periodoTexto,
  });

  const nombreUpper = String(calc.nombre || "").toUpperCase();
  const puestoUpper = String(calc.puesto || "GUARDIA").toUpperCase();
  const servicioUpper = String(calc.servicio || "SIN ASIGNAR").toUpperCase();
  const tipoPagoUpper = String(calc.formaPago || "TRANSFERENCIA").toUpperCase();

  // ═══════════════════════════════════════════════════════════════════════════
  // MITAD SUPERIOR: FORMATO DE NÓMINA
  // ═══════════════════════════════════════════════════════════════════════════
  let y = 16;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`FORMATO DE NÓMINA ${periodTitleSuffix}`, pageWidth / 2, y, { align: "center" });

  // Datos generales del recibo
  y += 9;
  const colGap = 5;
  const leftBlockW = contentWidth * 0.60;
  const rightBlockW = contentWidth - leftBlockW - colGap;
  const rightBlockX = marginX + leftBlockW + colGap;

  drawUnderlinedField(doc, {
    label: "Periodo de pago:",
    value: periodoTexto,
    x: marginX,
    y,
    labelWidth: 28,
    totalWidth: leftBlockW,
    centerValue: true,
  });
  drawUnderlinedField(doc, {
    label: "Tipo de pago",
    value: tipoPagoUpper,
    x: rightBlockX,
    y,
    labelWidth: 22,
    totalWidth: rightBlockW,
    centerValue: true,
  });

  y += 7;
  drawUnderlinedField(doc, {
    label: "Nombre",
    value: nombreUpper,
    x: marginX,
    y,
    labelWidth: 16,
    totalWidth: contentWidth,
    centerValue: true,
  });

  y += 7;
  drawUnderlinedField(doc, {
    label: "Puesto",
    value: puestoUpper,
    x: marginX,
    y,
    labelWidth: 16,
    totalWidth: leftBlockW,
    centerValue: true,
  });
  drawUnderlinedField(doc, {
    label: "Servicio",
    value: servicioUpper,
    x: rightBlockX,
    y,
    labelWidth: 16,
    totalWidth: rightBlockW,
    centerValue: true,
  });

  // ── Tabla PERCEPCIONES | RETENCIONES ──
  y += 9;
  const halfGap = 6;
  const halfW = (contentWidth - halfGap) / 2; // ~90.95 mm
  const leftX = marginX;
  const rightX = marginX + halfW + halfGap;

  // Sub-columnas de cada mitad
  const colConceptW = 47;
  const colQtyW = 21;
  const colImpW = halfW - colConceptW - colQtyW;

  // Encabezados de bloque: PERCEPCIONES / RETENCIONES
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text("PERCEPCIONES", leftX + halfW / 2, y, { align: "center" });
  doc.text("RETENCIONES", rightX + halfW / 2, y, { align: "center" });

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(leftX, y + 1.5, leftX + halfW, y + 1.5);
  doc.line(rightX, y + 1.5, rightX + halfW, y + 1.5);

  // Encabezados de columnas
  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);

  // Izquierda
  doc.text("Concepto", leftX + colConceptW / 2, y, { align: "center" });
  doc.text("Cantidad", leftX + colConceptW + colQtyW, y, { align: "right" });
  doc.text("Importe", leftX + halfW, y, { align: "right" });

  // Derecha
  doc.text("Concepto", rightX + colConceptW / 2, y, { align: "center" });
  doc.text("Cantidad", rightX + colConceptW + colQtyW, y, { align: "right" });
  doc.text("Importe", rightX + halfW, y, { align: "right" });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(leftX, y + 1.4, leftX + halfW, y + 1.4);
  doc.line(rightX, y + 1.4, rightX + halfW, y + 1.4);

  // Construir filas de Percepciones (respetando exactamente el formato del documento)
  const percepcionesRows = [
    {
      concepto: sueldoBaseLabel,
      cantidad: "",
      importe: Number(calc.sueldoPeriodoBase ?? calc.sueldoQuincenal ?? 0),
      forceMoney: true,
    },
    {
      concepto: "Horas extras",
      cantidad: calc.fechaHoraExtra || "",
      importe: Number(calc.horasExtras || 0),
    },
    {
      concepto: "Turnos extras",
      cantidad:
        calc.fechaExtra ||
        (Number(calc.turnosExtraCount || 0) > 0 ? String(calc.turnosExtraCount) : ""),
      importe: Number(calc.turnosExtra || 0),
    },
    {
      concepto: "Comidas por horas extras",
      cantidad: "",
      importe: Number(calc.comidasHorasExtra || 0),
    },
    {
      concepto: "Bono por encargo",
      cantidad: "",
      importe: Number(calc.bonoEncargo || 0),
    },
    {
      concepto: "Comisión",
      cantidad: "",
      importe: Number(calc.comision || 0),
    },
    {
      concepto: "Prima Vacacional",
      cantidad: "",
      importe: Number(calc.primaVacacional || 0),
    },
  ];

  // Si existen Ajuste Quincenal o Festivos con valor, incluirlos para que la suma cuadre al centavo
  if (Math.abs(Number(calc.ajusteQuincenal || 0)) >= 0.005) {
    percepcionesRows.push({
      concepto: "Ajuste quincenal",
      cantidad: "",
      importe: Number(calc.ajusteQuincenal),
    });
  }
  if (Number(calc.festivos || 0) >= 0.005) {
    percepcionesRows.push({
      concepto: "Festivos",
      cantidad: "",
      importe: Number(calc.festivos),
    });
  }

  // Construir filas de Retenciones (Faltas y Préstamo fijos + otros conceptos con importe > 0)
  const retencionesRows = [
    {
      concepto: "Faltas",
      cantidad:
        Number(calc.faltasCount || 0) > 0
          ? String(calc.faltasCount)
          : calc.fechaFalta || "",
      importe: Number(calc.faltas || 0),
    },
    {
      concepto: "Préstamo",
      cantidad: "",
      importe: Number(calc.prestamoPersonal || 0),
    },
  ];

  const extraDeducciones = [
    { concepto: "Retardos", cantidad: calc.fechaHoraRetardo || "", importe: Number(calc.retardos || 0) },
    { concepto: "Adelanto de nómina", cantidad: "", importe: Number(calc.adelantoNomina || 0) },
    { concepto: "Uniforme", cantidad: "", importe: Number(calc.uniforme || 0) },
    { concepto: "Botas de seguridad", cantidad: "", importe: Number(calc.botasSeguridad || 0) },
    { concepto: "Reparación de equipo", cantidad: "", importe: Number(calc.reparacionEquipo || 0) },
    { concepto: "Reposición de equipo", cantidad: "", importe: Number(calc.reposicionEquipo || 0) },
    { concepto: "Sanción administrativa", cantidad: "", importe: Number(calc.sancionAdministrativa || 0) },
    {
      concepto: "Otros descuentos",
      cantidad: "",
      importe: Number(calc.otroDescuento || 0) + Number(calc.descuentos || 0),
    },
  ].filter((d) => d.importe >= 0.005);

  extraDeducciones.forEach((d) => retencionesRows.push(d));

  const maxDetailRows = Math.max(percepcionesRows.length, retencionesRows.length);
  const rowStep = maxDetailRows > 8 ? 4.8 : 5.3;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.3);
  doc.setTextColor(25, 25, 25);

  y += 5;
  for (let i = 0; i < maxDetailRows; i++) {
    const pRow = percepcionesRows[i];
    if (pRow) {
      doc.text(pRow.concepto, leftX, y);
      if (pRow.cantidad) {
        const qtyStr = doc.splitTextToSize(String(pRow.cantidad), colQtyW - 1)[0];
        doc.text(qtyStr, leftX + colConceptW + colQtyW, y, { align: "right" });
      }
      const impStr = pRow.forceMoney ? formatMoney(pRow.importe) : formatOptionalMoney(pRow.importe);
      doc.text(impStr, leftX + halfW, y, { align: "right" });
    }

    const rRow = retencionesRows[i];
    if (rRow) {
      doc.text(rRow.concepto, rightX, y);
      if (rRow.cantidad) {
        const qtyStr = doc.splitTextToSize(String(rRow.cantidad), colQtyW - 1)[0];
        doc.text(qtyStr, rightX + colConceptW + colQtyW, y, { align: "right" });
      }
      doc.text(formatOptionalMoney(rRow.importe), rightX + halfW, y, { align: "right" });
    }

    y += rowStep;
  }

  // Totales de Percepciones y Retenciones
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.3);
  doc.line(leftX, y - 3.3, leftX + halfW, y - 3.3);
  doc.line(rightX, y - 3.3, rightX + halfW, y - 3.3);

  y += 1.2;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.8);
  doc.setTextColor(15, 23, 42);

  doc.text("Total de percepciones", leftX, y);
  doc.text(formatMoney(calc.totalPercepciones), leftX + halfW, y, { align: "right" });

  doc.text("Total de retenciones", rightX, y);
  doc.text(formatMoney(calc.totalDeducciones), rightX + halfW, y, { align: "right" });

  // TOTAL NETO A PAGAR
  y += 7;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text("TOTAL NETO A PAGAR", rightX, y);
  doc.text(formatMoney(calc.totalAPagar), rightX + halfW, y, { align: "right" });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.line(rightX, y + 1.5, rightX + halfW, y + 1.5);

  // Firma del empleado (sección superior)
  y += 8.5;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(20, 20, 20);
  doc.text("Firma del empleado:", marginX, y);
  doc.setDrawColor(60, 60, 60);
  doc.setLineWidth(0.28);
  doc.line(marginX + 34, y + 1.2, marginX + contentWidth, y + 1.2);

  // Observaciones
  y += 7.5;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("Observaciones:", marginX, y);

  const obsText = String(calc.observaciones || "").trim();
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.3);
  if (obsText) {
    const obsLines = doc.splitTextToSize(obsText, contentWidth - 26).slice(0, 2);
    doc.text(obsLines, marginX + 26, y);
    if (obsLines.length > 1) {
      y += 4;
    }
  } else {
    doc.setDrawColor(180, 180, 180);
    doc.setLineWidth(0.2);
    doc.line(marginX + 26, y + 1.2, marginX + contentWidth, y + 1.2);
  }

  // ── Separador visual entre Recibo y Autorización de Retención ──
  const dividerY = Math.max(y + 6.5, 137);
  doc.setDrawColor(180, 190, 205);
  doc.setLineWidth(0.25);
  doc.setLineDashPattern([2, 2], 0);
  doc.line(marginX, dividerY, marginX + contentWidth, dividerY);
  doc.setLineDashPattern([], 0);

  // ═══════════════════════════════════════════════════════════════════════════
  // MITAD INFERIOR: AUTORIZACIÓN DE RETENCIÓN A SALARIO
  // ═══════════════════════════════════════════════════════════════════════════
  let y2 = dividerY + 8;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text("AUTORIZACIÓN DE RETENCIÓN A SALARIO", pageWidth / 2, y2, { align: "center" });

  // Datos del trabajador (mitad inferior)
  y2 += 8.5;
  drawUnderlinedField(doc, {
    label: "Periodo de trabajo:",
    value: periodoTexto,
    x: marginX,
    y: y2,
    labelWidth: 31,
    totalWidth: leftBlockW,
    centerValue: false,
  });
  drawUnderlinedField(doc, {
    label: "Servicio:",
    value: servicioUpper,
    x: rightBlockX,
    y: y2,
    labelWidth: 16,
    totalWidth: rightBlockW,
    centerValue: false,
  });

  y2 += 7;
  drawUnderlinedField(doc, {
    label: "Nombre:",
    value: nombreUpper,
    x: marginX,
    y: y2,
    labelWidth: 16,
    totalWidth: leftBlockW,
    centerValue: false,
  });
  drawUnderlinedField(doc, {
    label: "Puesto:",
    value: puestoUpper,
    x: rightBlockX,
    y: y2,
    labelWidth: 15,
    totalWidth: rightBlockW,
    centerValue: false,
  });

  // MOTIVO DE LA RETENCIÓN
  y2 += 9;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text("MOTIVO DE LA RETENCIÓN", marginX, y2);

  y2 += 4.8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.3);
  doc.setTextColor(50, 50, 50);
  doc.text("Marque la opción correspondiente:", marginX, y2);

  // Encabezados de tabla de retenciones (2 columnas)
  y2 += 6;
  const retLeftW = 86;
  const retGap = 10;
  const retRightX = marginX + retLeftW + retGap;
  const retRightW = contentWidth - retLeftW - retGap;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text("Concepto", marginX, y2);
  doc.text("Importe", marginX + retLeftW, y2, { align: "right" });

  doc.text("Concepto", retRightX, y2);
  doc.text("Importe", retRightX + retRightW, y2, { align: "right" });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(marginX, y2 + 1.4, marginX + retLeftW, y2 + 1.4);
  doc.line(retRightX, y2 + 1.4, retRightX + retRightW, y2 + 1.4);

  const retLeftItems = [
    { label: "Retardo", amount: Number(calc.retardos || 0) },
    { label: "Préstamo personal", amount: Number(calc.prestamoPersonal || 0) },
    { label: "Adelanto de nómina", amount: Number(calc.adelantoNomina || 0) },
    { label: "Uniforme", amount: Number(calc.uniforme || 0) },
  ];

  const retRightItems = [
    { label: "Botas de seguridad", amount: Number(calc.botasSeguridad || 0) },
    { label: "Reparación de equipo de trabajo", amount: Number(calc.reparacionEquipo || 0) },
    { label: "Reposición de equipo de trabajo", amount: Number(calc.reposicionEquipo || 0) },
    { label: "Sanción administrativa*", amount: Number(calc.sancionAdministrativa || 0) },
  ];

  const otrosDescuentosAutorizados =
    Number(calc.otroDescuento || 0) + Number(calc.descuentos || 0);
  if (otrosDescuentosAutorizados >= 0.005) {
    retLeftItems.push({ label: "Otro descuento", amount: otrosDescuentosAutorizados });
  }

  const totalRetencionesAutorizadas =
    retLeftItems.reduce((acc, item) => acc + item.amount, 0) +
    retRightItems.reduce((acc, item) => acc + item.amount, 0);

  y2 += 5.5;
  const checkRows = Math.max(retLeftItems.length, retRightItems.length);
  const checkBoxSize = 3.1;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.4);
  doc.setTextColor(25, 25, 25);

  for (let i = 0; i < checkRows; i++) {
    const lItem = retLeftItems[i];
    if (lItem) {
      const checked = lItem.amount >= 0.005;
      drawCheckbox(doc, marginX, y2 - 2.7, checkBoxSize, checked);
      doc.text(lItem.label, marginX + checkBoxSize + 2.2, y2);
      doc.text(checked ? formatMoney(lItem.amount) : "$", marginX + retLeftW, y2, { align: "right" });
    }

    const rItem = retRightItems[i];
    if (rItem) {
      const checked = rItem.amount >= 0.005;
      drawCheckbox(doc, retRightX, y2 - 2.7, checkBoxSize, checked);
      doc.text(rItem.label, retRightX + checkBoxSize + 2.2, y2);
      doc.text(checked ? formatMoney(rItem.amount) : "$", retRightX + retRightW, y2, { align: "right" });
    }

    y2 += 5.8;
  }

  // Total de retenciones (Autorización)
  y2 += 2.5;
  drawUnderlinedField(doc, {
    label: "Total de retenciones",
    value: totalRetencionesAutorizadas >= 0.005 ? formatMoney(totalRetencionesAutorizadas) : "$0.00",
    x: marginX,
    y: y2,
    labelWidth: 36,
    totalWidth: retLeftW,
    centerValue: true,
  });

  // DECLARACIÓN DEL COLABORADOR
  y2 += 10;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text("DECLARACIÓN DEL COLABORADOR", marginX, y2);

  y2 += 5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.4);
  doc.setTextColor(35, 35, 35);
  const declaracion =
    "Declaro que conozco el motivo del descuento anteriormente señalado y autorizo expresamente que el importe indicado sea retenido de mi salario conforme a las condiciones descritas en este documento. Asimismo, manifiesto haber recibido la información correspondiente respecto al origen del adeudo o concepto del descuento.";
  const decLines = doc.splitTextToSize(declaracion, contentWidth);
  doc.text(declaracion, marginX, y2, { align: "justify", maxWidth: contentWidth });

  // Firmas al pie del formato
  y2 += decLines.length * 4.2 + 12;
  const maxFooterY = pageHeight - 16;
  const nombreY = Math.min(y2, maxFooterY - 9);
  const firmaY = nombreY + 9;

  drawUnderlinedField(doc, {
    label: "Nombre:",
    value: nombreUpper,
    x: marginX,
    y: nombreY,
    labelWidth: 16,
    totalWidth: contentWidth * 0.72,
    centerValue: false,
  });

  drawUnderlinedField(doc, {
    label: "Firma:",
    value: "",
    x: marginX,
    y: firmaY,
    labelWidth: 16,
    totalWidth: contentWidth * 0.72,
    centerValue: false,
  });
}

/**
 * Genera el PDF del recibo de nómina para uno o varios colaboradores.
 * @param {Array<Object>} payrollItems Lista de objetos `calc` producidos por calculatePayroll()
 * @param {Object} options { periodType, startDay, endDay, monthIndex, year, periodKey, periodoTexto, returnDoc }
 */
export async function generateRecibosNominaPDF(payrollItems = [], options = {}) {
  if (!payrollItems || payrollItems.length === 0) {
    throw new Error("No hay colaboradores para generar recibos de nómina.");
  }

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "letter",
  });

  const watermarkImg = await loadWatermarkImage("/gafete/logo_serco.png");

  payrollItems.forEach((calc, idx) => {
    if (idx > 0) {
      doc.addPage("letter", "portrait");
    }
    renderReciboPage(doc, calc, options, watermarkImg);
  });

  const safePeriod = String(options.periodKey || new Date().toISOString().slice(0, 10)).replace(/[^a-zA-Z0-9_-]/g, "_");
  const filename =
    payrollItems.length === 1
      ? `Recibo_Nomina_${String(payrollItems[0]?.nombre || "Empleado").replace(/\s+/g, "_")}_${safePeriod}.pdf`
      : `Recibos_Nomina_SERCO_${safePeriod}_${payrollItems.length}_empleados.pdf`;

  if (options.returnDoc) {
    const blobUrl = doc.output("bloburl");
    return { doc, blobUrl, filename };
  }

  doc.save(filename);
  return { doc, filename };
}
