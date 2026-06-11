const express = require('express');
const cors = require('cors');
require('dotenv').config();
const multer = require('multer');
const xlsx = require('xlsx');
const upload = multer({ storage: multer.memoryStorage() });
const db = require('./db');
const reportService = require('./reportService');

// === IMPORTACIÓN DE NODEMAILER ===
const nodemailer = require('nodemailer');

// === IMPORTACIÓN PARA PDF ===
const { jsPDF } = require('jspdf');
const { default: autoTable } = require('jspdf-autotable');

const app = express();
app.use(express.json());
app.use(cors());

const PORT = process.env.PORT || 3000;

// ==========================================
// CONFIGURACION DE NODEMAILER (CORREOS)
// ==========================================
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER || 'tucorreo@gmail.com',
        pass: process.env.EMAIL_PASS || 'tu_contraseña'
    }
});

let testAccount = null;
let testTransporter = null;

async function sendMailHelper(mailOptions) {
    const isPlaceholder = !process.env.EMAIL_USER ||
        process.env.EMAIL_USER === 'tu_correo_remitente@gmail.com' ||
        process.env.EMAIL_USER.includes('tucorreo@gmail.com') ||
        !process.env.EMAIL_PASS ||
        process.env.EMAIL_PASS === 'tu_contrasena_de_aplicacion_gmail' ||
        process.env.EMAIL_PASS.includes('tu_contraseña');

    if (isPlaceholder) {
        if (!testTransporter) {
            console.log("=== CONFIGURANDO ETHEREAL MAIL PARA PRUEBAS (CREDENCIALES .ENV POR DEFECTO) ===");
            try {
                testAccount = await nodemailer.createTestAccount();
                testTransporter = nodemailer.createTransport({
                    host: testAccount.smtp.host,
                    port: testAccount.smtp.port,
                    secure: testAccount.smtp.secure,
                    auth: {
                        user: testAccount.user,
                        pass: testAccount.pass
                    }
                });
                console.log(`Cuenta de prueba Ethereal creada: ${testAccount.user}`);
            } catch (err) {
                console.error("Error al crear cuenta de prueba Ethereal:", err);
                throw new Error("No se pudo configurar el correo de prueba ni el remitente real.");
            }
        }

        const options = {
            ...mailOptions,
            from: `"Sistema de Asistencia Mariscal Cáceres (Prueba)" <${testAccount.user}>`
        };
        const info = await testTransporter.sendMail(options);
        const previewUrl = nodemailer.getTestMessageUrl(info);
        console.log(`[TEST EMAIL] Preview URL: ${previewUrl}`);
        return { success: true, isTest: true, previewUrl };
    } else {
        try {
            const info = await transporter.sendMail(mailOptions);
            return { success: true, isTest: false };
        } catch (error) {
            console.error("Error al enviar correo con credenciales reales:", error);
            if (error.code === 'EAUTH' || error.message.includes('535') || error.message.includes('Invalid login')) {
                throw new Error("SMTP_AUTH_FAILED: Error de autenticación SMTP. Por favor, genere una contraseña de aplicación en Gmail para su cuenta y colóquela en el archivo .env.");
            }
            throw error;
        }
    }
}

// ==========================================
// 1. RUTA DE LOGIN UNIFICADA
// ==========================================
app.post('/api/login', async (req, res) => {
    try {
        const dniRecibido = req.body.dni || req.body.usuario;
        const contrasenaRecibida = req.body.contrasena;

        const result = await db.query(
            'SELECT id as id_usuario, dni, nombres, apellidos, rol FROM usuarios WHERE dni = $1 AND password = $2',
            [dniRecibido, contrasenaRecibida]
        );

        if (result.rows.length > 0) {
            res.json({ ok: true, usuario: result.rows[0] });
        } else {
            res.status(401).json({ ok: false, mensaje: 'Credenciales incorrectas' });
        }
    } catch (error) {
        console.error("Error en login:", error);
        res.status(500).send('Error en el servidor al intentar iniciar sesion');
    }
});

// ==========================================
// 2. RUTA: CLASE ACTUAL DEL DOCENTE (SOLO INFORMATIVO - NO BLOQUEA)
// ==========================================
app.get('/api/asistencia/clase-actual/:dni', async (req, res) => {
    try {
        const { dni } = req.params;
        const horaNavegador = req.query.horaLocal;

        if (!horaNavegador) {
            return res.status(400).json({ mensaje: "Falta la hora local del dispositivo." });
        }

        const queryHorario = `
            SELECT h.id as id_horario, m.nombre as curso, s.grado, s.seccion, h.aula, h.hora_inicio, h.hora_fin
            FROM horarios h
            JOIN materias m ON h.id_materia = m.id
            JOIN secciones s ON h.id_seccion = s.id
            JOIN usuarios u ON h.id_docente = u.id
            WHERE u.dni = $1 
            AND h.dia_semana = EXTRACT(ISODOW FROM CURRENT_DATE)
            AND $2::time BETWEEN h.hora_inicio AND h.hora_fin; 
        `;

        const resultHorario = await db.query(queryHorario, [dni, horaNavegador]);

        if (resultHorario.rows.length === 0) {
            return res.json({
                activa: false,
                mensaje: "No estás en tu horario programado, pero puedes registrar asistencia administrativa."
            });
        }

        const claseActual = resultHorario.rows[0];

        const queryAlumnos = `
            SELECT e.id as id_estudiante, e.nro_orden, e.dni, e.apellidos, e.nombres, e.correo_tutor, e.nombre_tutor,
                   a.estado
            FROM estudiantes e
            LEFT JOIN asistencia a ON e.id = a.id_estudiante 
                                  AND a.fecha = CURRENT_DATE
                                  AND a.id_horario IN (
                                      SELECT id FROM horarios 
                                      WHERE id_seccion = (SELECT id_seccion FROM horarios WHERE id = $1)
                                        AND id_materia = (SELECT id_materia FROM horarios WHERE id = $1)
                                  )
            WHERE e.id_seccion = (SELECT id_seccion FROM horarios WHERE id = $1)
            ORDER BY e.nro_orden ASC;
        `;
        const resultAlumnos = await db.query(queryAlumnos, [claseActual.id_horario]);

        res.json({ activa: true, horario: claseActual, alumnos: resultAlumnos.rows });

    } catch (error) {
        console.error("Error al obtener la clase actual:", error);
        res.status(500).json({ mensaje: 'Error interno del servidor' });
    }
});

// ==========================================
// 2.1. RUTAS PARA EL PANEL DEL DOCENTE
// ==========================================
app.get('/api/secciones/profesor/:id_docente', async (req, res) => {
    try {
        const { id_docente } = req.params;
        const query = `
            SELECT DISTINCT ON (h.id_materia, h.id_seccion)
                h.id as id_horario,
                m.nombre as curso,
                s.grado,
                s.seccion as letra,
                h.aula,
                h.id_seccion,
                h.hora_inicio,
                h.hora_fin
            FROM horarios h
            JOIN materias m ON h.id_materia = m.id
            JOIN secciones s ON h.id_seccion = s.id
            WHERE h.id_docente = $1
            ORDER BY h.id_materia, h.id_seccion, h.id;
        `;
        const result = await db.query(query, [id_docente]);
        res.json(result.rows);
    } catch (error) {
        console.error("Error al obtener secciones del profesor:", error);
        res.status(500).send("Error interno del servidor");
    }
});

app.get('/api/estudiantes/:id_seccion', async (req, res) => {
    try {
        const { id_seccion } = req.params;
        const query = `
            SELECT id as id_estudiante, nro_orden, dni as dni_estudiante, nombres, apellidos, nombre_tutor, apellido_tutor, correo_tutor, telefono_apoderado, codigo_estudiante
            FROM estudiantes
            WHERE id_seccion = $1
            ORDER BY nro_orden ASC;
        `;
        const result = await db.query(query, [id_seccion]);
        res.json(result.rows);
    } catch (error) {
        console.error("Error al obtener estudiantes:", error);
        res.status(500).send("Error interno del servidor");
    }
});

// Endpoint para obtener un estudiante específico
app.get('/api/estudiantes/:id_seccion/:id_estudiante', async (req, res) => {
    try {
        const { id_seccion, id_estudiante } = req.params;
        const query = `
            SELECT id as id_estudiante, nro_orden, dni as dni_estudiante, nombres, apellidos, nombre_tutor, apellido_tutor, correo_tutor, telefono_apoderado, codigo_estudiante
            FROM estudiantes
            WHERE id_seccion = $1 AND id = $2
            ORDER BY nro_orden ASC;
        `;
        const result = await db.query(query, [id_seccion, id_estudiante]);
        res.json(result.rows);
    } catch (error) {
        console.error("Error al obtener estudiante:", error);
        res.status(500).send("Error interno del servidor");
    }
});

// Registrar un estudiante manualmente
app.post('/api/estudiantes', async (req, res) => {
    try {
        const { nro_orden, dni, nombres, apellidos, nombre_tutor, apellido_tutor, correo_tutor, telefono_apoderado, codigo_estudiante, id_seccion } = req.body;
        const codigo = codigo_estudiante || `EST-${Math.floor(100000 + Math.random() * 900000)}`;

        await db.query(`
            INSERT INTO estudiantes (nro_orden, dni, nombres, apellidos, nombre_tutor, apellido_tutor, correo_tutor, telefono_apoderado, codigo_estudiante, id_seccion)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        `, [nro_orden || 1, dni, nombres, apellidos, nombre_tutor || null, apellido_tutor || null, correo_tutor || null, telefono_apoderado || null, codigo, id_seccion]);

        res.json({ ok: true, mensaje: 'Estudiante registrado con éxito' });
    } catch (error) {
        console.error("Error al registrar estudiante:", error);
        res.status(500).send("Error al registrar estudiante: Posible DNI duplicado");
    }
});

// Actualizar un estudiante
app.put('/api/estudiantes/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { nro_orden, dni, nombres, apellidos, nombre_tutor, apellido_tutor, correo_tutor, telefono_apoderado, codigo_estudiante } = req.body;

        await db.query(`
            UPDATE estudiantes
            SET nro_orden = $1, dni = $2, nombres = $3, apellidos = $4, nombre_tutor = $5, apellido_tutor = $6, correo_tutor = $7, telefono_apoderado = $8, codigo_estudiante = $9
            WHERE id = $10
        `, [nro_orden || 1, dni, nombres, apellidos, nombre_tutor || null, apellido_tutor || null, correo_tutor || null, telefono_apoderado || null, codigo_estudiante, id]);

        res.json({ ok: true, mensaje: 'Estudiante actualizado con éxito' });
    } catch (error) {
        console.error("Error al actualizar estudiante:", error);
        res.status(500).send("Error al actualizar estudiante");
    }
});

// Eliminar un estudiante individualmente
app.delete('/api/estudiantes/:id', async (req, res) => {
    try {
        const { id } = req.params;
        // Eliminar primero sus asistencias asociadas para evitar conflictos de llave foránea
        await db.query('DELETE FROM asistencia WHERE id_estudiante = $1', [id]);
        await db.query('DELETE FROM estudiantes WHERE id = $1', [id]);
        res.json({ ok: true });
    } catch (error) {
        console.error("Error al eliminar estudiante:", error);
        res.status(500).send("Error al eliminar estudiante");
    }
});

app.get('/api/asistencia/:id_seccion/:id_horario/:fecha', async (req, res) => {
    try {
        const { id_seccion, id_horario, fecha } = req.params;
        const query = `
            SELECT a.id, a.id_estudiante, a.id_horario, a.fecha, a.estado, a.comentario
            FROM asistencia a
            JOIN horarios h ON a.id_horario = h.id
            WHERE h.id_seccion = $1 
              AND h.id_materia = (SELECT id_materia FROM horarios WHERE id = $2)
              AND a.fecha = $3;
        `;
        const result = await db.query(query, [id_seccion, id_horario, fecha]);
        res.json(result.rows);
    } catch (error) {
        console.error("Error al obtener asistencia:", error);
        res.status(500).send("Error interno del servidor");
    }
});

// ==========================================
// 2.2. ENDPOINT PARA PDF (MEJORADO - SOLO DÍAS CON REGISTROS)
// ==========================================
app.get('/api/reportes/pdf', async (req, res) => {
    try {
        const { id_seccion, id_horario, fecha_inicio, fecha_fin, id_estudiante } = req.query;

        console.log('Generando PDF con:', { id_seccion, id_horario, fecha_inicio, fecha_fin, id_estudiante });

        if (!id_seccion || !id_horario || !fecha_inicio || !fecha_fin) {
            return res.status(400).send('Faltan parámetros obligatorios');
        }

        // Obtener datos del curso
        const cursoResult = await db.query(`
            SELECT m.nombre as curso, s.grado, s.seccion as letra
            FROM horarios h
            JOIN materias m ON h.id_materia = m.id
            JOIN secciones s ON h.id_seccion = s.id
            WHERE h.id = $1
        `, [id_horario]);

        const cursoInfo = cursoResult.rows[0] || { curso: 'N/A', grado: '', letra: '' };

        // Obtener estudiantes
        let queryEstudiantes = `
            SELECT id as id_estudiante, nro_orden, dni as dni_estudiante, nombres, apellidos
            FROM estudiantes
            WHERE id_seccion = $1
        `;
        let paramsEstudiantes = [id_seccion];

        if (id_estudiante && id_estudiante !== 'undefined' && id_estudiante !== '') {
            queryEstudiantes += ` AND id = $2`;
            paramsEstudiantes.push(id_estudiante);
        }
        queryEstudiantes += ` ORDER BY nro_orden ASC`;

        const estudiantesRes = await db.query(queryEstudiantes, paramsEstudiantes);
        const alumnos = estudiantesRes.rows;

        if (alumnos.length === 0) {
            return res.status(404).send("No se encontraron estudiantes");
        }

        // Obtener asistencias en el rango
        const asistenciasRes = await db.query(`
            SELECT a.id_estudiante, a.fecha, a.estado
            FROM asistencia a
            JOIN horarios h ON a.id_horario = h.id
            WHERE h.id_seccion = $1 
              AND h.id_materia = (SELECT id_materia FROM horarios WHERE id = $2)
              AND a.fecha BETWEEN $3 AND $4
            ORDER BY a.fecha ASC
        `, [id_seccion, id_horario, fecha_inicio, fecha_fin]);

        const asistencias = asistenciasRes.rows;

        // Obtener SOLO las fechas que tienen registros de asistencia
        const fechasSet = new Set();
        asistencias.forEach(a => {
            if (a.fecha) {
                const fStr = a.fecha instanceof Date ? a.fecha.toISOString().split('T')[0] : String(a.fecha).split('T')[0];
                fechasSet.add(fStr);
            }
        });

        const fechasOrdenadas = Array.from(fechasSet).sort();

        // Si no hay registros, mostrar mensaje
        if (fechasOrdenadas.length === 0) {
            const doc = new jsPDF();
            doc.setFontSize(16);
            doc.text("Reporte de Asistencia", 14, 20);
            doc.setFontSize(12);
            doc.text(`Curso: ${cursoInfo.curso} | Aula: ${cursoInfo.grado}° "${cursoInfo.letra}"`, 14, 35);
            doc.text(`Período: ${fecha_inicio} al ${fecha_fin}`, 14, 42);
            doc.setTextColor(255, 0, 0);
            doc.text("No se encontraron registros de asistencia en el período seleccionado.", 14, 60);

            const pdfBuffer = doc.output('arraybuffer');
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename=Sin_Registros_${fecha_inicio}_${fecha_fin}.pdf`);
            return res.send(Buffer.from(pdfBuffer));
        }

        // Crear PDF
        const doc = new jsPDF({ orientation: 'landscape' });
        const esIndividual = alumnos.length === 1;

        // Título según el rango
        let titulo = '';
        const diasRango = fechasOrdenadas.length;
        if (diasRango <= 7) titulo = 'Reporte Semanal de Asistencia';
        else if (diasRango <= 31) titulo = 'Reporte Mensual de Asistencia';
        else titulo = 'Reporte de Asistencia por Período';

        if (esIndividual) titulo = 'Reporte Individual de Asistencia';

        doc.setFontSize(18);
        doc.text(titulo, 14, 20);
        doc.setFontSize(11);
        doc.text(`Institución Educativa Mariscal Cáceres`, 14, 28);
        doc.text(`Curso: ${cursoInfo.curso} | Aula: ${cursoInfo.grado}° "${cursoInfo.letra}"`, 14, 35);

        // Mostrar el rango de fechas real (con registros)
        const fechaInicioReal = fechasOrdenadas[0];
        const fechaFinReal = fechasOrdenadas[fechasOrdenadas.length - 1];
        doc.text(`Período con registros: ${fechaInicioReal} al ${fechaFinReal} (${diasRango} días)`, 14, 42);

        if (esIndividual && alumnos[0]) {
            doc.text(`Estudiante: ${alumnos[0].apellidos}, ${alumnos[0].nombres}`, 14, 49);
        }

        // Formatear fechas para mostrar de forma más legible (DD/MM)
        const fechasFormateadas = fechasOrdenadas.map(f => {
            const partes = f.split('-');
            return `${partes[2]}/${partes[1]}`;
        });

        // Construir tabla con datos
        const body = alumnos.map(alumno => {
            const row = [`${alumno.apellidos}, ${alumno.nombres}`];
            let presentes = 0, tardanzas = 0, faltas = 0;

            fechasOrdenadas.forEach(fecha => {
                const registro = asistencias.find(a => {
                    const aFecha = a.fecha instanceof Date ? a.fecha.toISOString().split('T')[0] : String(a.fecha).split('T')[0];
                    return a.id_estudiante === alumno.id_estudiante && aFecha === fecha;
                });

                if (registro) {
                    let estadoMostrar = '';
                    if (registro.estado === 'Presente') {
                        estadoMostrar = 'P';
                        presentes++;
                    } else if (registro.estado === 'Tardanza') {
                        estadoMostrar = 'T';
                        tardanzas++;
                    } else if (registro.estado === 'Falta') {
                        estadoMostrar = 'F';
                        faltas++;
                    }
                    row.push(estadoMostrar);
                } else {
                    row.push('-');
                    faltas++;
                }
            });

            const totalDias = presentes + tardanzas + faltas;
            const porcentaje = totalDias > 0 ? Math.round(((presentes + tardanzas * 0.5) / totalDias) * 100) : 0;

            row.push(presentes.toString());
            row.push(tardanzas.toString());
            row.push(faltas.toString());
            row.push(`${porcentaje}%`);

            return row;
        });

        const headers = ['Estudiante', ...fechasFormateadas, 'P', 'T', 'F', '%'];

        // Determinar tamaño de fuente según cantidad de columnas
        let fontSize = 8;
        if (fechasOrdenadas.length > 30) fontSize = 6;
        if (fechasOrdenadas.length > 50) fontSize = 5;

        autoTable(doc, {
            startY: esIndividual ? 56 : 50,
            head: [headers],
            body: body,
            theme: 'striped',
            headStyles: { fillColor: [41, 128, 185], fontSize: fontSize },
            bodyStyles: { fontSize: fontSize },
            styles: { cellPadding: 1.5, fontSize: fontSize, halign: 'center' },
            columnStyles: {
                0: { cellWidth: 35, halign: 'left' }
            }
        });

        // Agregar leyenda al final
        const finalY = doc.lastAutoTable.finalY + 10;
        doc.setFontSize(8);
        doc.setTextColor(100, 100, 100);
        doc.text("Leyenda: P = Presente | T = Tardanza | F = Falta | - = Sin registro", 14, finalY);
        doc.text(`Generado el: ${new Date().toLocaleDateString('es-PE')}`, 14, finalY + 6);

        const nombreArchivo = esIndividual && alumnos[0]
            ? `Reporte_${alumnos[0].apellidos.replace(/\s/g, '_')}_${fechaInicioReal}_${fechaFinReal}.pdf`
            : `Reporte_${cursoInfo.curso}_${fechaInicioReal}_${fechaFinReal}.pdf`;

        const pdfBuffer = doc.output('arraybuffer');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=${encodeURIComponent(nombreArchivo)}`);
        res.send(Buffer.from(pdfBuffer));

    } catch (error) {
        console.error("Error al generar PDF:", error);
        res.status(500).send(`Error al generar PDF: ${error.message}`);
    }
});

// Endpoint para Excel (mantenido)
app.get('/api/reportes/excel', async (req, res) => {
    try {
        const { id_seccion, id_horario, fecha_inicio, fecha_fin, id_estudiante } = req.query;

        let queryAlumnos = `
            SELECT id as id_estudiante, nro_orden, dni as dni_estudiante, nombres, apellidos, nombre_tutor, apellido_tutor, correo_tutor, codigo_estudiante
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

        const queryAsistencia = `
            SELECT a.id_estudiante, a.fecha, a.estado
            FROM asistencia a
            JOIN horarios h ON a.id_horario = h.id
            WHERE h.id_seccion = $1 
              AND h.id_materia = (SELECT id_materia FROM horarios WHERE id = $2)
              AND a.fecha BETWEEN $3 AND $4
        `;
        const resAsistencia = await db.query(queryAsistencia, [id_seccion, id_horario, fecha_inicio, fecha_fin]);
        const asistencias = resAsistencia.rows;

        const fechasSet = new Set();
        asistencias.forEach(a => {
            if (a.fecha) {
                const fStr = new Date(a.fecha).toISOString().split('T')[0];
                fechasSet.add(fStr);
            }
        });
        const fechasOrdenadas = Array.from(fechasSet).sort();

        const dataExcel = alumnos.map(a => {
            const row = {
                'Nro': a.nro_orden,
                'DNI': a.dni_estudiante,
                'Apellidos y Nombres': `${a.apellidos}, ${a.nombres}`,
                'Nombre del Tutor': a.nombre_tutor || 'S/N',
                'Apellido del Tutor': a.apellido_tutor || 'S/A',
                'Correo del Tutor': a.correo_tutor || 'S/C'
            };

            let presentes = 0, tardanzas = 0, faltas = 0;

            fechasOrdenadas.forEach(f => {
                const registro = asistencias.find(as =>
                    as.id_estudiante === a.id_estudiante &&
                    new Date(as.fecha).toISOString().split('T')[0] === f
                );
                if (registro) {
                    row[f] = registro.estado === 'Presente' ? 'P' : (registro.estado === 'Tardanza' ? 'T' : 'F');
                    if (registro.estado === 'Presente') presentes++;
                    if (registro.estado === 'Tardanza') tardanzas++;
                    if (registro.estado === 'Falta') faltas++;
                } else {
                    row[f] = '-';
                }
            });

            row['Total Presentes'] = presentes;
            row['Total Tardanzas'] = tardanzas;
            row['Total Faltas'] = faltas;

            const totalDias = presentes + tardanzas + faltas;
            row['% Asistencia'] = totalDias > 0 ? Math.round(((presentes + tardanzas * 0.5) / totalDias) * 100) + '%' : '0%';

            return row;
        });

        const worksheet = xlsx.utils.json_to_sheet(dataExcel);
        const workbook = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(workbook, worksheet, 'Asistencia');

        const buffer = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename=Reporte_Asistencia_${fecha_inicio}_al_${fecha_fin}.xlsx`);
        res.send(buffer);

    } catch (error) {
        console.error("Error al exportar Excel:", error);
        res.status(500).send("Error al exportar Excel");
    }
});

// Endpoint: Excel mensual con filas=estudiantes y columnas=fechas del mes
app.get('/api/reportes/excel-mensual', async (req, res) => {
    try {
        const { id_seccion, id_horario, year, month, id_estudiante } = req.query;

        if (!id_seccion || !id_horario) return res.status(400).send('Faltan parámetros id_seccion o id_horario');

        const yearNum = year ? parseInt(year, 10) : undefined;
        const monthNum = month ? parseInt(month, 10) : undefined;

        const { buffer, filename } = await reportService.createMonthlyAttendanceExcel({
            id_seccion,
            id_horario,
            year: yearNum,
            month: monthNum,
            id_estudiante
        });

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename=${encodeURIComponent(filename)}`);
        res.send(buffer);
    } catch (error) {
        console.error('Error al generar Excel mensual:', error);
        res.status(500).send('Error al generar Excel mensual');
    }
});

app.get('/api/reportes/descargar', async (req, res) => {
    try {
        const { tipo, id_seccion, id_horario, fecha_inicio, fecha_fin, id_estudiante } = req.query;

        if (!tipo || !id_seccion || !id_horario) {
            return res.status(400).send('Faltan parámetros: tipo, id_seccion, id_horario');
        }

        if (tipo === 'Diario' || tipo === 'Semanal') {
            return res.status(400).send('Los reportes Diario y Semanal se generan en el cliente (PDF)');
        }

        console.log('📥 Reportes/Descargar - Parámetros:', { tipo, id_seccion, id_horario, fecha_inicio, fecha_fin, id_estudiante });

        // ============================================================
        // 1. Obtener información del curso (para el encabezado Excel)
        // ============================================================
        try {
            const cursoRes = await db.query(`
                SELECT h.id_seccion, h.id, m.nombre as curso, s.grado, s.seccion,
                       u.nombres as docente_nombres, u.apellidos as docente_apellidos
                FROM horarios h
                JOIN materias m ON h.id_materia = m.id
                JOIN secciones s ON h.id_seccion = s.id
                LEFT JOIN usuarios u ON h.id_docente = u.id
                WHERE h.id_seccion = $1 AND h.id = $2
            `, [id_seccion, id_horario]);

            if (cursoRes.rows.length === 0) {
                return res.status(404).send('Curso/Horario no encontrado');
            }

            const cursoInfo = cursoRes.rows[0];
            const aula = `${cursoInfo.grado} "${cursoInfo.seccion}"`;
            const docenteNombre = (cursoInfo.docente_nombres || 'Sin nombre') + ' ' + (cursoInfo.docente_apellidos || '');

            console.log('Curso encontrado:', { curso: cursoInfo.curso, aula, docente: docenteNombre });

            // ============================================================
            // 2. Obtener estudiantes (específico o todos de la sección)
            // ============================================================
            let estudiantesRes;
            if (id_estudiante && id_estudiante !== 'undefined') {
                estudiantesRes = await db.query(`
                    SELECT id as id_estudiante, nombres, apellidos, dni as dni_estudiante, codigo_estudiante
                    FROM estudiantes
                    WHERE id_seccion = $1 AND id = $2
                `, [id_seccion, id_estudiante]);
            } else {
                estudiantesRes = await db.query(`
                    SELECT id as id_estudiante, nombres, apellidos, dni as dni_estudiante, codigo_estudiante
                    FROM estudiantes
                    WHERE id_seccion = $1
                    ORDER BY nro_orden ASC
                `, [id_seccion]);
            }

            const estudiantes = estudiantesRes.rows;
            if (estudiantes.length === 0) {
                return res.status(404).send('No se encontraron estudiantes');
            }

            console.log(`${estudiantes.length} estudiante(s) encontrado(s)`);

            // ============================================================
            // 3. Obtener asistencias filtrando por fechas Y SOLO DEL HORARIO
            // ============================================================
            let asistenciasRes;
            const params = [id_horario];  // Parámetro 1: id_horario
            let whereClause = `WHERE a.id_horario = $1`;  // Filtro por horario específico

            if (fecha_inicio && fecha_fin) {
                params.push(fecha_inicio, fecha_fin);
                whereClause += ` AND a.fecha BETWEEN $${params.length - 1} AND $${params.length}`;
            }

            // Filtrar por estudiante específico si se proporciona
            if (id_estudiante && id_estudiante !== 'undefined') {
                params.push(id_estudiante);
                whereClause += ` AND a.id_estudiante = $${params.length}`;
            }

            asistenciasRes = await db.query(`
                SELECT a.id_estudiante, a.fecha, a.estado, a.comentario
                FROM asistencia a
                ${whereClause}
                ORDER BY a.fecha ASC
            `, params);

            const asistencias = asistenciasRes.rows;

            console.log(`${asistencias.length} registro(s) de asistencia encontrado(s)`);

            // ============================================================
            // 4. Transformar datos al formato esperado por createIndividualAttendanceExcel
            // ============================================================
            const asistenciasTransformadas = asistencias.map(a => {
                const fechaObj = a.fecha instanceof Date ? a.fecha : new Date(a.fecha);
                const fecha = !isNaN(fechaObj.getTime())
                    ? fechaObj.toLocaleDateString('es-PE')
                    : String(a.fecha);
                let dia = !isNaN(fechaObj.getTime())
                    ? fechaObj.toLocaleDateString('es-ES', { weekday: 'long' })
                    : '';
                // Capitalizar el día: lunes -> Lunes
                if (dia) {
                    dia = dia.charAt(0).toUpperCase() + dia.slice(1);
                }

                return {
                    fecha,
                    dia,
                    estado: a.estado,
                    comentario: a.comentario || ''
                };
            });

            // Formatear período como: "Junio 01-06-26 - 30-06-26"
            let reportePeriodo = 'Sin especificar';
            if (fecha_inicio && fecha_fin) {
                const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
                    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
                const [año1, mes1, día1] = fecha_inicio.split('-');
                const [año2, mes2, día2] = fecha_fin.split('-');
                const nombreMes = meses[parseInt(mes1) - 1];
                const año1Corto = año1.slice(-2);
                const año2Corto = año2.slice(-2);
                reportePeriodo = `${nombreMes} ${día1}-${mes1}-${año1Corto} - ${día2}-${mes2}-${año2Corto}`;
            }

            const estudianteInfo = estudiantes[0];

            // ============================================================
            // 5. Generar Excel
            // ============================================================
            console.log('Generando Excel...');
            const buffer = await reportService.createIndividualAttendanceExcel({
                tipo: tipo,
                curso: cursoInfo.curso,
                aula: aula,
                docente: docenteNombre,
                estudianteNombre: `${estudianteInfo.apellidos}, ${estudianteInfo.nombres}`,
                dni: estudianteInfo.dni_estudiante || 'S/D',
                periodoEvaluado: reportePeriodo,
                asistencias: asistenciasTransformadas
            });

            console.log('Excel generado exitosamente');

            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="Reporte_Asistencia_${tipo.replace(/\s+/g, '_')}.xlsx"`);
            res.send(buffer);
        } catch (dbError) {
            console.error('Error en consulta BD o generación Excel:', dbError);
            res.status(500).send('Error en consulta BD: ' + (dbError.message || 'Desconocido'));
        }
    } catch (error) {
        console.error('Error general en /api/reportes/descargar:', error);
        res.status(500).send('Error al descargar reporte: ' + (error.message || 'Desconocido'));
    }
});

app.get('/api/reportes/record-academico', async (req, res) => {
    try {
        const { id_seccion, id_horario } = req.query;

        const query = `
            SELECT e.id as id_estudiante, e.nro_orden, e.dni as dni_estudiante, e.nombres, e.apellidos,
                   e.nombre_tutor, e.apellido_tutor, e.correo_tutor,
                   COUNT(a.id) as total_clases,
                   SUM(CASE WHEN a.estado = 'Presente' THEN 1 ELSE 0 END) as presentes,
                   SUM(CASE WHEN a.estado = 'Tardanza' THEN 1 ELSE 0 END) as tardanzas
            FROM estudiantes e
            JOIN asistencia a ON e.id = a.id_estudiante
            JOIN horarios h ON a.id_horario = h.id
            WHERE e.id_seccion = $1 
              AND h.id_seccion = $1
              AND h.id_materia = (SELECT id_materia FROM horarios WHERE id = $2)
            GROUP BY e.id, e.nro_orden, e.dni, e.nombres, e.apellidos, e.nombre_tutor, e.apellido_tutor, e.correo_tutor
            HAVING SUM(CASE WHEN a.estado = 'Falta' THEN 1 ELSE 0 END) = 0
            ORDER BY e.nro_orden ASC;
        `;
        const result = await db.query(query, [id_seccion, id_horario]);
        res.json(result.rows);
    } catch (e) {
        console.error(e);
        res.status(500).send("Error al generar récord académico");
    }
});

app.post('/api/reportes/enviar-resumen-semanal', async (req, res) => {
    try {
        const { id_seccion, id_horario } = req.body;

        const resAlumnos = await db.query(`
            SELECT id as id_estudiante, nombres, apellidos, nombre_tutor, apellido_tutor, correo_tutor
            FROM estudiantes
            WHERE id_seccion = $1
        `, [id_seccion]);
        const alumnos = resAlumnos.rows;

        const resAsistencias = await db.query(`
            SELECT a.id_estudiante, a.fecha, a.estado
            FROM asistencia a
            JOIN horarios h ON a.id_horario = h.id
            WHERE h.id_seccion = $1 
              AND h.id_materia = (SELECT id_materia FROM horarios WHERE id = $2)
              AND a.fecha >= CURRENT_DATE - INTERVAL '7 days'
        `, [id_seccion, id_horario]);
        const asistencias = resAsistencias.rows;

        const resCurso = await db.query(`
            SELECT m.nombre as curso, s.grado, s.seccion
            FROM horarios h
            JOIN materias m ON h.id_materia = m.id
            JOIN secciones s ON h.id_seccion = s.id
            WHERE h.id = $1
        `, [id_horario]);
        const cursoInfo = resCurso.rows[0] || { curso: 'Clase', grado: '', seccion: '' };

        let correosEnviados = 0;
        let testPreviews = [];

        for (let a of alumnos) {
            if (!a.correo_tutor) continue;

            const asistenciasAlumno = asistencias.filter(as => as.id_estudiante === a.id_estudiante);
            if (asistenciasAlumno.length === 0) continue;

            let presentes = 0, tardanzas = 0, faltas = 0;
            let detalleHtml = '<ul>';

            asistenciasAlumno.forEach(as => {
                const fStr = new Date(as.fecha).toLocaleDateString('es-PE');
                detalleHtml += `<li><b>${fStr}</b>: ${as.estado}</li>`;
                if (as.estado === 'Presente') presentes++;
                if (as.estado === 'Tardanza') tardanzas++;
                if (as.estado === 'Falta') faltas++;
            });
            detalleHtml += '</ul>';

            const asunto = `Resumen Semanal de Asistencia - ${a.nombres} ${a.apellidos}`;
            const mensajeHtml = `
                <h3>Colegio Mariscal Cáceres</h3>
                <p>Estimado/a apoderado <b>${a.nombre_tutor} ${a.apellido_tutor}</b>,</p>
                <p>Le enviamos el resumen de asistencia de su hijo/a <b>${a.nombres} ${a.apellidos}</b> en el curso de <b>${cursoInfo.curso}</b> (${cursoInfo.grado} "${cursoInfo.seccion}") de los últimos 7 días:</p>
                
                <p><b>Resumen Estadístico:</b></p>
                <ul>
                    <li>Presentes: <span style="color:green;">${presentes}</span></li>
                    <li>Tardanzas: <span style="color:orange;">${tardanzas}</span></li>
                    <li>Faltas: <span style="color:red;">${faltas}</span></li>
                </ul>

                <p><b>Detalle de Asistencia:</b></p>
                ${detalleHtml}

                <br>
                <p><i>Este correo ha sido generado automáticamente por el sistema de asistencia del colegio.</i></p>
            `;

            try {
                const result = await sendMailHelper({
                    from: '"Sistema de Asistencia Mariscal Cáceres" <' + process.env.EMAIL_USER + '>',
                    to: a.correo_tutor,
                    subject: asunto,
                    html: mensajeHtml
                });
                correosEnviados++;
                if (result.isTest && result.previewUrl) {
                    testPreviews.push({ correo: a.correo_tutor, url: result.previewUrl });
                }
            } catch (err) {
                console.error(`Error enviando resumen semanal a ${a.correo_tutor}:`, err);
            }
        }

        res.json({
            ok: true,
            mensaje: `Resúmenes semanales enviados: ${correosEnviados} correos`,
            isTest: testPreviews.length > 0,
            previews: testPreviews
        });
    } catch (e) {
        console.error("Error al enviar resumen semanal:", e);
        res.status(500).send("Error interno al enviar resumen semanal");
    }
});

// ==========================================
// 3. RUTAS DE ASISTENCIA
// ==========================================
app.post('/api/asistencia', async (req, res) => {
    try {
        const { id_estudiante, id_horario, estado, fecha, comentario } = req.body;

        // VALIDACIÓN: No permitir asistencia en fines de semana
        const fechaObj = new Date(fecha);
        const diaSemana = fechaObj.getDay(); // 0=domingo, 6=sábado
        if (diaSemana === 0 || diaSemana === 6) {
            return res.status(400).send('No se puede registrar asistencia los fines de semana (sábados y domingos).');
        }

        await db.query(`
            INSERT INTO asistencia (id_estudiante, id_horario, estado, fecha, comentario) 
            VALUES ($1, $2, $3, $4, $5) 
            ON CONFLICT (id_estudiante, id_horario, fecha) 
            DO UPDATE SET estado = EXCLUDED.estado, comentario = EXCLUDED.comentario
        `, [id_estudiante, id_horario, estado, fecha, comentario || null]);

        res.json({ ok: true });
    } catch (e) {
        console.error("Error al registrar asistencia:", e);
        res.status(500).send('Error al registrar asistencia');
    }
});

app.post('/api/notificar-correo', async (req, res) => {
    const correo_tutor = req.body.correo_tutor || req.body.correo;
    const nombre_tutor = req.body.nombre_tutor || req.body.nombreTutor;
    const { nombreAlumno, estado, curso } = req.body;

    if (!correo_tutor) return res.status(400).send('No hay correo del apoderado');

    let asunto = '', mensajeHtml = '';

    if (estado === 'Falta') {
        asunto = `Alerta de Inasistencia - ${nombreAlumno}`;
        mensajeHtml = `<h3>Colegio Mariscal Cáceres</h3>
                       <p>Estimado/a <b>${nombre_tutor}</b>,</p>
                       <p>Se le informa que el estudiante <b>${nombreAlumno}</b> ha registrado una <b style="color:red;">FALTA</b> el día de hoy en el curso de ${curso}.</p>`;
    } else if (estado === 'Tardanza') {
        asunto = `Alerta de Tardanza - ${nombreAlumno}`;
        mensajeHtml = `<h3>Colegio Mariscal Cáceres</h3>
                       <p>Estimado/a <b>${nombre_tutor}</b>,</p>
                       <p>El estudiante <b>${nombreAlumno}</b> ha llegado con <b style="color:orange;">TARDANZA</b> a la clase de ${curso}.</p>`;
    }

    try {
        const result = await sendMailHelper({
            from: '"Sistema de Asistencia Mariscal Cáceres" <' + process.env.EMAIL_USER + '>',
            to: correo_tutor,
            subject: asunto,
            html: mensajeHtml
        });
        res.json({ ok: true, ...result });
    } catch (error) {
        console.error('Error enviando correo:', error);
        if (error.message.startsWith('SMTP_AUTH_FAILED')) {
            res.status(400).json({ ok: false, error: 'SMTP_AUTH_FAILED', mensaje: error.message.replace('SMTP_AUTH_FAILED: ', '') });
        } else {
            res.status(500).json({ ok: false, mensaje: 'Error al enviar el correo: ' + error.message });
        }
    }
});

// ==========================================
// 4. RUTAS DEL ADMINISTRADOR
// ==========================================
app.get('/api/admin/docentes', async (req, res) => {
    try {
        const profes = await db.query(
            "SELECT id as id_docente, dni, password as contrasena, nombres, apellidos FROM usuarios WHERE rol = 'docente' ORDER BY apellidos ASC"
        );
        res.json(profes.rows);
    } catch (e) { res.status(500).send('Error al listar profesores'); }
});

app.post('/api/admin/docentes', async (req, res) => {
    try {
        const { dni, contrasena, nombres, apellidos } = req.body;
        await db.query(
            "INSERT INTO usuarios (dni, password, nombres, apellidos, rol) VALUES ($1, $2, $3, $4, 'docente')",
            [dni, contrasena, nombres, apellidos]
        );
        res.json({ mensaje: 'Profesor registrado con exito' });
    } catch (e) { res.status(500).send('Error: Posible DNI duplicado'); }
});

app.get('/api/secciones', async (req, res) => {
    try {
        const r = await db.query('SELECT id as id_seccion, grado, seccion as letra FROM secciones');
        res.json(r.rows);
    } catch (e) { res.status(500).send('Error'); }
});

app.get('/api/admin/dashboard', async (req, res) => {
    try {
        const hoy = new Date().toLocaleDateString('sv-SE');
        const totalHoy = await db.query(
            `SELECT estado, COUNT(*) as total FROM asistencia WHERE fecha = $1 GROUP BY estado`, [hoy]
        );
        const faltasHoy = totalHoy.rows.find(r => r.estado === 'Falta');
        const tardanzasHoy = totalHoy.rows.find(r => r.estado === 'Tardanza');
        const presentesHoy = totalHoy.rows.find(r => r.estado === 'Presente');

        res.json({
            hoy: {
                presentes: presentesHoy ? parseInt(presentesHoy.total) : 0,
                tardanzas: tardanzasHoy ? parseInt(tardanzasHoy.total) : 0,
                faltas: faltasHoy ? parseInt(faltasHoy.total) : 0,
                total: totalHoy.rows.reduce((sum, r) => sum + parseInt(r.total), 0)
            },
            seccionesFaltas: [], alumnosFaltas: [], actividad: []
        });
    } catch (e) {
        console.error("Error en dashboard:", e);
        res.status(500).send('Error al cargar dashboard');
    }
});

app.get('/api/admin/horarios/:id_seccion', async (req, res) => {
    try {
        const { id_seccion } = req.params;
        const query = `
            SELECT DISTINCT ON (h.id_materia) h.id as id_horario, m.nombre as curso, u.nombres, u.apellidos, h.id_docente
            FROM horarios h
            JOIN materias m ON h.id_materia = m.id
            JOIN usuarios u ON h.id_docente = u.id
            WHERE h.id_seccion = $1;
        `;
        const result = await db.query(query, [id_seccion]);
        res.json(result.rows);
    } catch (error) {
        console.error("Error al obtener asignaciones:", error);
        res.status(500).send("Error al obtener asignaciones");
    }
});

app.post('/api/asignar-salon', async (req, res) => {
    try {
        const { id_usuario, id_seccion, curso } = req.body;

        let resMateria = await db.query('SELECT id FROM materias WHERE LOWER(nombre) = LOWER($1)', [curso.trim()]);
        let id_materia;
        if (resMateria.rows.length > 0) {
            id_materia = resMateria.rows[0].id;
        } else {
            const insertMat = await db.query('INSERT INTO materias (nombre) VALUES ($1) RETURNING id', [curso.trim()]);
            id_materia = insertMat.rows[0].id;
        }

        const resExist = await db.query('SELECT id FROM horarios WHERE id_seccion = $1 AND id_materia = $2', [id_seccion, id_materia]);
        if (resExist.rows.length === 0) {
            for (let dia = 1; dia <= 5; dia++) {
                await db.query(
                    'INSERT INTO horarios (id_materia, id_docente, id_seccion, hora_inicio, hora_fin, dia_semana, aula) VALUES ($1, $2, $3, $4, $5, $6, $7)',
                    [id_materia, id_usuario, id_seccion, '07:00:00', '18:00:00', dia, 'Aula General']
                );
            }
        } else {
            await db.query('UPDATE horarios SET id_docente = $1 WHERE id_seccion = $2 AND id_materia = $3', [id_usuario, id_seccion, id_materia]);
        }
        res.json({ ok: true, mensaje: 'Curso asignado con éxito' });
    } catch (error) {
        console.error("Error al asignar curso:", error);
        res.status(500).send("Error al asignar curso");
    }
});

app.delete('/api/asignar-salon/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const resHor = await db.query('SELECT id_seccion, id_materia FROM horarios WHERE id = $1', [id]);
        if (resHor.rows.length > 0) {
            const { id_seccion, id_materia } = resHor.rows[0];
            await db.query('DELETE FROM horarios WHERE id_seccion = $1 AND id_materia = $2', [id_seccion, id_materia]);
        }
        res.json({ ok: true });
    } catch (error) {
        console.error("Error al quitar asignación:", error);
        res.status(500).send("Error al quitar asignación");
    }
});

app.delete('/api/admin/docentes/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await db.query('DELETE FROM horarios WHERE id_docente = $1', [id]);
        await db.query('DELETE FROM usuarios WHERE id = $1', [id]);
        res.json({ ok: true });
    } catch (error) {
        console.error("Error al eliminar docente:", error);
        res.status(500).send("Error al eliminar docente");
    }
});

app.post('/api/secciones', async (req, res) => {
    try {
        const { grado, letra } = req.body;
        const result = await db.query('INSERT INTO secciones (grado, seccion) VALUES ($1, $2) RETURNING id', [grado, letra]);
        res.json({ ok: true, id_seccion: result.rows[0].id });
    } catch (error) {
        console.error("Error al crear sección:", error);
        res.status(500).send("Error al crear sección");
    }
});

app.put('/api/secciones/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { grado, letra } = req.body;
        await db.query('UPDATE secciones SET grado = $1, seccion = $2 WHERE id = $3', [grado, letra, id]);
        res.json({ ok: true });
    } catch (error) {
        console.error("Error al actualizar sección:", error);
        res.status(500).send("Error al actualizar sección");
    }
});

app.delete('/api/secciones/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await db.query('DELETE FROM horarios WHERE id_seccion = $1', [id]);
        await db.query('DELETE FROM estudiantes WHERE id_seccion = $1', [id]);
        await db.query('DELETE FROM secciones WHERE id = $1', [id]);
        res.json({ ok: true });
    } catch (error) {
        console.error("Error al eliminar sección:", error);
        res.status(500).send("Error al eliminar sección");
    }
});

app.delete('/api/estudiantes/seccion/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await db.query('DELETE FROM estudiantes WHERE id_seccion = $1', [id]);
        res.json({ ok: true });
    } catch (error) {
        console.error("Error al vaciar sección:", error);
        res.status(500).send("Error al vaciar sección");
    }
});

app.post('/api/importar-excel', upload.single('archivo'), async (req, res) => {
    try {
        const { id_seccion } = req.body;
        if (!req.file) return res.status(400).send('No se subió ningún archivo');

        const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const rows = xlsx.utils.sheet_to_json(sheet);

        for (let row of rows) {
            const nro_orden = row['N°'] || row['N° Orden'] || row['Nro'] || row['Nro Orden'] || row['nro_orden'] || row['nro'] || row['nº'] || 0;
            const dni = String(row['DNI'] || row['dni'] || row['Dni'] || '').trim();
            const nombres = String(row['Nombres'] || row['nombres'] || row['Nombre'] || '').trim();
            const apellidos = String(row['Apellidos'] || row['apellidos'] || row['Apellido'] || '').trim();

            const nombre_tutor = String(
                row['Nombres Tutor'] ||
                row['nombres_tutor'] ||
                row['Nombre Tutor'] ||
                row['nombre_tutor'] ||
                row['Tutor Nombre'] ||
                row['Tutor Nombres'] ||
                row['Tutor'] ||
                row['Apoderado'] ||
                row['Nombre Apoderado'] ||
                row['Nombres Apoderado'] ||
                row['Nombre del Tutor'] ||
                row['Nombres del Tutor'] ||
                row['nombre_apoderado'] ||
                row['nombres_apoderado'] ||
                ''
            ).trim();

            const apellido_tutor = String(
                row['Apellidos Tutor'] ||
                row['apellidos_tutor'] ||
                row['Apellido Tutor'] ||
                row['apellido_tutor'] ||
                row['Tutor Apellido'] ||
                row['Tutor Apellidos'] ||
                row['Apellido Apoderado'] ||
                row['Apellidos Apoderado'] ||
                row['Apellido del Tutor'] ||
                row['Apellidos del Tutor'] ||
                row['apellido_apoderado'] ||
                row['apellidos_apoderado'] ||
                ''
            ).trim();

            const correo_tutor = String(
                row['Correo Tutor'] ||
                row['correo_tutor'] ||
                row['Tutor Correo'] ||
                row['Correo Apoderado'] ||
                row['Email Tutor'] ||
                row['Email Apoderado'] ||
                row['Correo del Tutor'] ||
                row['correo_apoderado'] ||
                row['Correo Institucional'] ||
                row['correo_institucional'] ||
                ''
            ).trim();

            const telefono_apoderado = String(
                row['Telefono Tutor'] ||
                row['telefono_tutor'] ||
                row['Teléfono Tutor'] ||
                row['teléfono_tutor'] ||
                row['Telefono Apoderado'] ||
                row['telefono_apoderado'] ||
                row['Teléfono Apoderado'] ||
                row['Telefono'] ||
                row['Teléfono'] ||
                row['Tutor Telefono'] ||
                row['Tutor Teléfono'] ||
                row['Celular'] ||
                row['Celular Apoderado'] ||
                row['Telefono del Apoderado'] ||
                row['Teléfono del Apoderado'] ||
                ''
            ).trim();

            const codigo_estudiante = String(
                row['Codigo'] ||
                row['Código'] ||
                row['codigo_estudiante'] ||
                row['codigo'] ||
                row['Código Estudiante'] ||
                row['Codigo Estudiante'] ||
                `EST-${Math.floor(100000 + Math.random() * 900000)}`
            ).trim();

            if (!nombres || !apellidos || !dni) continue;

            const default_nombre_tutor = 'Apoderado de ' + nombres;
            const default_apellido_tutor = apellidos;

            await db.query(`
                INSERT INTO estudiantes (nro_orden, dni, nombres, apellidos, nombre_tutor, apellido_tutor, correo_tutor, telefono_apoderado, codigo_estudiante, id_seccion)
                VALUES ($1, $2, $3, $4, COALESCE($5, $11), COALESCE($6, $12), $7, $8, $9, $10)
                ON CONFLICT (dni) DO UPDATE SET 
                    nro_orden = EXCLUDED.nro_orden,
                    nombres = EXCLUDED.nombres,
                    apellidos = EXCLUDED.apellidos,
                    nombre_tutor = COALESCE($5, NULLIF(estudiantes.nombre_tutor, ''), $11),
                    apellido_tutor = COALESCE($6, NULLIF(estudiantes.apellido_tutor, ''), $12),
                    correo_tutor = COALESCE($7, NULLIF(estudiantes.correo_tutor, '')),
                    telefono_apoderado = COALESCE($8, estudiantes.telefono_apoderado),
                    codigo_estudiante = COALESCE(estudiantes.codigo_estudiante, EXCLUDED.codigo_estudiante),
                    id_seccion = EXCLUDED.id_seccion
            `, [
                nro_orden,
                dni,
                nombres,
                apellidos,
                nombre_tutor || null,
                apellido_tutor || null,
                correo_tutor || null,
                telefono_apoderado || null,
                codigo_estudiante,
                id_seccion,
                default_nombre_tutor,
                default_apellido_tutor
            ]);
        }

        res.json({ ok: true, mensaje: 'Estudiantes importados con éxito' });
    } catch (error) {
        console.error("Error al importar estudiantes:", error);
        res.status(500).send("Error al importar estudiantes");
    }
});

app.listen(PORT, () => console.log('Servidor corriendo en puerto ' + PORT));