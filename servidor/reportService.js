const ExcelJS = require('exceljs');
const db = require('./db');

async function createMonthlyAttendanceExcel({ id_seccion, id_horario, year, month, id_estudiante }) {
    // month: 1-12
    if (!year) year = new Date().getFullYear();
    if (!month) month = new Date().getMonth() + 1;

    const pad = n => (n < 10 ? '0' + n : '' + n);
    const startDate = `${year}-${pad(month)}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    const endDate = `${year}-${pad(month)}-${pad(lastDay)}`;

    // Obtener estudiantes
    let queryAlumnos = `
        SELECT id as id_estudiante, nro_orden, dni as dni_estudiante, nombres, apellidos
        FROM estudiantes
        WHERE id_seccion = $1
    `;
    const paramsAlumnos = [id_seccion];
    if (id_estudiante && id_estudiante !== 'undefined' && id_estudiante !== '') {
        queryAlumnos += ` AND id = $2`;
        paramsAlumnos.push(id_estudiante);
    }
    queryAlumnos += ` ORDER BY nro_orden ASC`;
    const resAlumnos = await db.query(queryAlumnos, paramsAlumnos);
    const alumnos = resAlumnos.rows;

    // Obtener asistencias en el mes
    const queryAsistencia = `
        SELECT a.id_estudiante, a.fecha, a.estado
        FROM asistencia a
        JOIN horarios h ON a.id_horario = h.id
        WHERE h.id_seccion = $1 
          AND h.id_materia = (SELECT id_materia FROM horarios WHERE id = $2)
          AND a.fecha BETWEEN $3 AND $4
    `;
    const resAsistencia = await db.query(queryAsistencia, [id_seccion, id_horario, startDate, endDate]);
    const asistencias = resAsistencia.rows;

    // Generar lista de fechas del mes
    const fechas = [];
    for (let d = 1; d <= lastDay; d++) {
        const dia = pad(d);
        fechas.push(`${year}-${pad(month)}-${dia}`);
    }

    // Crear workbook
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Asistencia');

    // Encabezado
    const header = ['Estudiante', ...fechas.map(f => {
        const parts = f.split('-');
        return `${parts[2]}/${parts[1]}`;
    }), 'P', 'T', 'F', '%'];
    sheet.addRow(header);

    // Rellenar filas por alumno
    for (const a of alumnos) {
        const row = [];
        row.push(`${a.apellidos}, ${a.nombres}`);

        let presentes = 0, tardanzas = 0, faltas = 0;

        for (const f of fechas) {
            const registro = asistencias.find(as => {
                const aFecha = as.fecha instanceof Date ? as.fecha.toISOString().split('T')[0] : String(as.fecha).split('T')[0];
                return as.id_estudiante === a.id_estudiante && aFecha === f;
            });
            if (registro) {
                const val = registro.estado === 'Presente' ? 'P' : (registro.estado === 'Tardanza' ? 'T' : 'F');
                row.push(val);
                if (registro.estado === 'Presente') presentes++;
                if (registro.estado === 'Tardanza') tardanzas++;
                if (registro.estado === 'Falta') faltas++;
            } else {
                row.push('-');
                faltas++;
            }
        }

        const totalDias = presentes + tardanzas + faltas;
        const porcentaje = totalDias > 0 ? Math.round(((presentes + tardanzas * 0.5) / totalDias) * 100) + '%' : '0%';

        row.push(presentes);
        row.push(tardanzas);
        row.push(faltas);
        row.push(porcentaje);

        sheet.addRow(row);
    }

    // Ajustes de estilo básicos
    sheet.columns.forEach((col, idx) => {
        if (idx === 0) col.width = 30;
        else col.width = 12;
    });

    // Generar buffer
    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `Reporte_Asistencia_${year}_${pad(month)}.xlsx`;
    return { buffer, filename };
}

async function createIndividualAttendanceExcel({ tipo, curso, aula, docente, estudianteNombre, dni, periodoEvaluado, asistencias }) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Asistencia');
    const fechaGenerado = new Date().toLocaleDateString('es-PE');

    // ============================================================
    // ESTILOS
    // ============================================================
    const estiloEncabezadoPrincipal = {
        font: { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF003D7A' } },
        alignment: { horizontal: 'left', vertical: 'center' }
    };

    const estiloEncabezadoColumna = {
        font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF003D7A' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: {
            top: { style: 'thin', color: { argb: 'FF000000' } },
            left: { style: 'thin', color: { argb: 'FF000000' } },
            bottom: { style: 'thin', color: { argb: 'FF000000' } },
            right: { style: 'thin', color: { argb: 'FF000000' } }
        }
    };

    const estiloDatoPar = {
        font: { name: 'Calibri', size: 10 },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: {
            top: { style: 'thin', color: { argb: 'FFD0D0D0' } },
            left: { style: 'thin', color: { argb: 'FFD0D0D0' } },
            bottom: { style: 'thin', color: { argb: 'FFD0D0D0' } },
            right: { style: 'thin', color: { argb: 'FFD0D0D0' } }
        }
    };

    const estiloDatoImpar = {
        font: { name: 'Calibri', size: 10 },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: {
            top: { style: 'thin', color: { argb: 'FFD0D0D0' } },
            left: { style: 'thin', color: { argb: 'FFD0D0D0' } },
            bottom: { style: 'thin', color: { argb: 'FFD0D0D0' } },
            right: { style: 'thin', color: { argb: 'FFD0D0D0' } }
        }
    };

    const estiloResumen = {
        font: { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: {
            top: { style: 'thin', color: { argb: 'FF000000' } },
            left: { style: 'thin', color: { argb: 'FF000000' } },
            bottom: { style: 'thin', color: { argb: 'FF000000' } },
            right: { style: 'thin', color: { argb: 'FF000000' } }
        }
    };

    const estiloInfoHeader = {
        font: { name: 'Calibri', size: 10, bold: true },
        fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0F8' } }
    };

    // ============================================================
    // ENCABEZADO PRINCIPAL
    // ============================================================
    const row1 = sheet.addRow(['INSTITUCIÓN EDUCATIVA MARISCAL CÁCERES']);
    row1.getCell(1).style = estiloEncabezadoPrincipal;
    sheet.mergeCells('A1:E1');

    const row2 = sheet.addRow([`Reporte de Asistencia: ${tipo}`]);
    row2.getCell(1).style = { font: { name: 'Calibri', size: 12, bold: true }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0F8' } } };
    sheet.mergeCells('A2:E2');

    const row3 = sheet.addRow([`Curso: ${curso}`, `Aula: ${aula}`, `Docente: ${docente}`, `Generado: ${fechaGenerado}`]);
    row3.eachCell((cell) => { cell.style = estiloInfoHeader; });

    const row4 = sheet.addRow([`Estudiante: ${estudianteNombre}`, `DNI: ${dni}`, `Periodo Evaluado: ${periodoEvaluado}`]);
    row4.eachCell((cell) => { cell.style = estiloInfoHeader; });

    sheet.addRow([]);

    // ============================================================
    // ENCABEZADOS DE COLUMNAS
    // ============================================================
    const headerRow = sheet.addRow(['Nro', 'Fecha', 'Día', 'Estado', 'Justificación / Comentario']);
    headerRow.eachCell((cell) => {
        cell.style = estiloEncabezadoColumna;
    });

    // ============================================================
    // DATOS CON ESTILOS ALTERNADOS
    // ============================================================
    let presente = 0;
    let tardanza = 0;
    let falta = 0;

    asistencias.forEach((registro, index) => {
        const fechaObj = registro.fecha instanceof Date ? registro.fecha : new Date(registro.fecha);
        let diaCalculado = !isNaN(fechaObj.getTime()) ? fechaObj.toLocaleDateString('es-ES', { weekday: 'long' }) : '';
        diaCalculado = diaCalculado.charAt(0).toUpperCase() + diaCalculado.slice(1);
        const dia = registro.dia || diaCalculado;
        const fecha = registro.fecha instanceof Date ? registro.fecha.toLocaleDateString('es-PE') : registro.fecha;

        const row = sheet.addRow([
            index + 1,
            fecha,
            dia,
            registro.estado,
            registro.comentario || ''
        ]);

        // Aplicar estilos alternados
        const estiloActual = index % 2 === 0 ? estiloDatoPar : estiloDatoImpar;
        row.eachCell((cell) => {
            cell.style = { ...estiloActual };
        });

        // Color especial para la columna Estado
        const celdaEstado = row.getCell(4);
        if (registro.estado === 'Presente') {
            celdaEstado.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } };
            celdaEstado.font = { ...celdaEstado.font, color: { argb: 'FF006100' } };
        } else if (registro.estado === 'Tardanza') {
            celdaEstado.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } };
            celdaEstado.font = { ...celdaEstado.font, color: { argb: 'FF9C6500' } };
        } else if (registro.estado === 'Falta') {
            celdaEstado.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } };
            celdaEstado.font = { ...celdaEstado.font, color: { argb: 'FF9C0006' } };
        }

        if (registro.estado === 'Presente') presente++;
        if (registro.estado === 'Tardanza') tardanza++;
        if (registro.estado === 'Falta') falta++;
    });

    // ============================================================
    // RESUMEN CON PORCENTAJE
    // ============================================================
    sheet.addRow([]);
    const total = presente + tardanza + falta;
    const porcentajeNum = total > 0 ? Math.round(((presente + tardanza * 0.5) / total) * 100) : 0;
    const porcentaje = `${porcentajeNum}%`;

    const resumenRow = sheet.addRow([
        'RESUMEN DEL MES:',
        `Total Presentes: ${presente}`,
        `Total Tardanzas: ${tardanza}`,
        `Total Faltas: ${falta}`,
        `% Asistencia: ${porcentaje}`
    ]);

    resumenRow.eachCell((cell) => {
        cell.style = estiloResumen;
    });

    // Colorear el porcentaje en función del valor
    const celdaPorcentaje = resumenRow.getCell(5);
    if (porcentajeNum >= 75) {
        celdaPorcentaje.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00B050' } };
    } else {
        celdaPorcentaje.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF0000' } };
    }

    // ============================================================
    // CONFIGURACIÓN DE COLUMNAS
    // ============================================================
    sheet.columns = [
        { width: 8 },
        { width: 14 },
        { width: 16 },
        { width: 14 },
        { width: 60 }
    ];

    sheet.views = [{ state: 'frozen', ySplit: 6 }];

    return workbook.xlsx.writeBuffer();
}

module.exports = { createMonthlyAttendanceExcel, createIndividualAttendanceExcel };
