const { jsPDF } = require('jspdf');
const fs = require('fs');
const path = require('path');

// Inicializar documento PDF (A4 Portrait)
const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
});

// Configuración de márgenes y dimensiones
const MARGIN_LEFT = 20;
const MARGIN_RIGHT = 20;
const CONTENT_WIDTH = 210 - MARGIN_LEFT - MARGIN_RIGHT; // 170mm
const PAGE_HEIGHT = 297;
const MARGIN_BOTTOM = 22;
const MAX_Y = PAGE_HEIGHT - MARGIN_BOTTOM;

let y = 0;

// === FUNCIONES DE DISEÑO Y MAQUETACIÓN ===

function checkSpace(heightNeeded) {
    if (y + heightNeeded > MAX_Y) {
        doc.addPage();
        y = 25; // Reiniciar y para dejar espacio para el encabezado en páginas subsiguientes
    }
}

function writeTitle(text) {
    checkSpace(20);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(41, 128, 185); // Azul Primario (#2980b9)
    doc.text(text, MARGIN_LEFT, y);
    y += 8;
}

function writeSubtitle(text) {
    checkSpace(14);
    y += 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(44, 62, 80); // Gris Oscuro / Slate (#2c3e50)
    doc.text(text, MARGIN_LEFT, y);
    y += 6;
}

function writeParagraph(text, isBold = false) {
    doc.setFont('helvetica', isBold ? 'bold' : 'normal');
    doc.setFontSize(10);
    doc.setTextColor(50, 50, 50); // Carbón (#323232)
    const lines = doc.splitTextToSize(text, CONTENT_WIDTH);
    const lineHeight = 5.2;
    const heightNeeded = lines.length * lineHeight;
    
    checkSpace(heightNeeded + 3);
    lines.forEach(line => {
        doc.text(line, MARGIN_LEFT, y);
        y += lineHeight;
    });
    y += 1.5; // Espacio post-párrafo
}

function writeBullet(text, isBold = false) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(50, 50, 50);
    
    const bulletSymbol = '•  ';
    const lines = doc.splitTextToSize(text, CONTENT_WIDTH - 8);
    const lineHeight = 5.2;
    const heightNeeded = lines.length * lineHeight;
    
    checkSpace(heightNeeded + 2);
    
    // Dibujar símbolo
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(41, 128, 185);
    doc.text(bulletSymbol, MARGIN_LEFT + 2, y);
    
    // Dibujar texto
    doc.setFont('helvetica', isBold ? 'bold' : 'normal');
    doc.setTextColor(50, 50, 50);
    lines.forEach((line, index) => {
        doc.text(line, MARGIN_LEFT + 6, y);
        y += lineHeight;
    });
    y += 1.2;
}

function writeCodeBlock(codeText) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(44, 62, 80);
    
    const rawLines = codeText.split('\n');
    let codeLines = [];
    rawLines.forEach(rawLine => {
        const split = doc.splitTextToSize(rawLine, CONTENT_WIDTH - 8);
        codeLines.push(...split);
    });
    
    const lineHeight = 4.2;
    const padding = 3;
    const boxHeight = codeLines.length * lineHeight + (padding * 2);
    
    // Si la caja de código completa no entra en la página actual, la mandamos a una nueva página
    if (y + boxHeight > MAX_Y) {
        doc.addPage();
        y = 25;
    }
    
    // Dibujar fondo gris de la caja
    doc.setFillColor(245, 247, 248);
    doc.setDrawColor(220, 224, 226);
    doc.rect(MARGIN_LEFT, y, CONTENT_WIDTH, boxHeight, 'FD');
    
    y += padding + 3;
    doc.setTextColor(44, 62, 80);
    codeLines.forEach(line => {
        doc.text(line, MARGIN_LEFT + 4, y);
        y += lineHeight;
    });
    y += padding + 2; // Margen inferior
}

function addVisualSeparator() {
    checkSpace(6);
    doc.setDrawColor(230, 233, 235);
    doc.line(MARGIN_LEFT, y + 2, MARGIN_LEFT + CONTENT_WIDTH, y + 2);
    y += 5;
}

// === GENERACIÓN DEL CONTENIDO DEL MANUAL ===

console.log("Iniciando la construcción de las páginas del PDF...");

// ==========================================
// PÁGINA 1: PORTADA
// ==========================================
// Rectángulo decorativo superior (Azul Primario)
doc.setFillColor(41, 128, 185);
doc.rect(0, 0, 210, 65, 'F');

// Rectángulo decorativo intermedio (Gris Oscuro)
doc.setFillColor(44, 62, 80);
doc.rect(0, 65, 210, 10, 'F');

// Texto en la cabecera de la portada (Blanco)
doc.setFont('helvetica', 'bold');
doc.setFontSize(22);
doc.setTextColor(255, 255, 255);
doc.text("SISTEMA DE ASISTENCIA", 20, 32);
doc.setFontSize(14);
doc.setFont('helvetica', 'normal');
doc.text("I.E. MARISCAL CÁCERES - AYACUCHO", 20, 43);

// Título Principal del documento
y = 110;
doc.setFont('helvetica', 'bold');
doc.setFontSize(24);
doc.setTextColor(44, 62, 80);
doc.text("MANUAL DE INSTALACIÓN Y", 20, y);
doc.text("FUNCIONAMIENTO", 20, y + 10);

y = 135;
doc.setDrawColor(41, 128, 185);
doc.setLineWidth(1.5);
doc.line(20, y, 90, y); // Línea decorativa gruesa de acento
doc.setLineWidth(0.2);  // Resetear grosor de línea

// Descripción breve
y = 150;
doc.setFont('helvetica', 'normal');
doc.setFontSize(11);
doc.setTextColor(80, 80, 80);
doc.text("Guía integral para la puesta en marcha del servidor (Backend),", 20, y);
doc.text("configuración de base de datos PostgreSQL, inicio de la interfaz", 20, y + 6);
doc.text("de usuario (Frontend Angular) y manual de operación del software.", 20, y + 12);

// Cuadro de Metadata inferior
y = 210;
doc.setFillColor(248, 249, 250);
doc.setDrawColor(230, 233, 235);
doc.rect(20, y, 170, 50, 'FD');

doc.setFont('helvetica', 'bold');
doc.setFontSize(9.5);
doc.setTextColor(44, 62, 80);
doc.text("INFORMACIÓN DEL PROYECTO", 26, y + 8);

doc.setFont('helvetica', 'normal');
doc.setFontSize(9);
doc.setTextColor(70, 70, 70);

doc.setFont('helvetica', 'bold');
doc.text("Destinatario:", 26, y + 16);
doc.setFont('helvetica', 'normal');
doc.text("Administradores y Personal Docente de la Institución", 55, y + 16);

doc.setFont('helvetica', 'bold');
doc.text("Tecnologías:", 26, y + 23);
doc.setFont('helvetica', 'normal');
doc.text("Node.js (Express), PostgreSQL, Angular, Nodemailer, ExcelJS", 55, y + 23);

doc.setFont('helvetica', 'bold');
doc.text("Autoría:", 26, y + 30);
doc.setFont('helvetica', 'normal');
doc.text("Antigravity Coding Assistant & Equipo del Sistema", 55, y + 30);

doc.setFont('helvetica', 'bold');
doc.text("Fecha:", 26, y + 37);
doc.setFont('helvetica', 'normal');
doc.text("Junio 2026 (Versión 1.0)", 55, y + 37);

doc.setFont('helvetica', 'bold');
doc.text("Estado:", 26, y + 44);
doc.setFont('helvetica', 'normal');
doc.text("Documentación Técnica Oficial de Despliegue", 55, y + 44);


// ==========================================
// PÁGINA 2: ÍNDICE Y ARQUITECTURA
// ==========================================
doc.addPage();
y = 25;

writeTitle("ÍNDICE DE CONTENIDOS");

const ind = [
    { num: "1.", name: "Arquitectura General y Componentes", pag: "Pág. 2" },
    { num: "2.", name: "Requisitos de Software del Sistema", pag: "Pág. 3" },
    { num: "3.", name: "Estructura del Esquema de Base de Datos (SQL)", pag: "Pág. 3" },
    { num: "4.", name: "Configuración del Servidor y Archivo .env", pag: "Pág. 4" },
    { num: "5.", name: "Proceso para Levantar el Servidor (Backend)", pag: "Pág. 5" },
    { num: "6.", name: "Proceso para Levantar el Cliente (Frontend)", pag: "Pág. 5" },
    { num: "7.", name: "Secuencia de Arranque Rápido Integrado (Iniciar.bat)", pag: "Pág. 6" },
    { num: "8.", name: "Manual de Operación del Administrador", pag: "Pág. 6" },
    { num: "9.", name: "Manual de Operación del Personal Docente", pag: "Pág. 7" },
    { num: "10.", name: "Sistema de Alertas y Resúmenes por Correo Electrónico", pag: "Pág. 8" },
    { num: "11.", name: "Referencia Detallada de los Endpoints de la API", pag: "Pág. 8" }
];

ind.forEach(item => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(41, 128, 185);
    doc.text(item.num, MARGIN_LEFT, y);
    doc.setTextColor(50, 50, 50);
    doc.setFont('helvetica', 'normal');
    doc.text(item.name, MARGIN_LEFT + 7, y);
    
    // Línea de puntos decorativa
    doc.setFontSize(8);
    doc.setTextColor(180, 180, 180);
    doc.text(".......................................................................................................................................................", MARGIN_LEFT + 8 + doc.getTextWidth(item.name), y);
    
    doc.setFontSize(9.5);
    doc.setTextColor(100, 100, 100);
    doc.text(item.pag, MARGIN_LEFT + CONTENT_WIDTH, y, { align: 'right' });
    y += 7.5;
});

addVisualSeparator();

writeTitle("1. ARQUITECTURA GENERAL Y COMPONENTES");
writeParagraph("El Sistema de Asistencia de la I.E. Mariscal Cáceres está diseñado bajo un modelo Cliente-Servidor desacoplado que garantiza rendimiento, seguridad e independencia en el mantenimiento de las capas de software:");

writeBullet("Servidor (Backend Node.js / Express): Responsable de la lógica de negocio, las conexiones y transacciones con la base de datos PostgreSQL, la autenticación de usuarios, la generación de reportes y las integraciones de correo electrónico mediante SMTP.");

writeBullet("Cliente (Frontend Angular): Una interfaz responsiva (SPA - Single Page Application) estructurada modularmente. Permite una interacción dinámica del docente al tomar asistencia y del administrador para gestionar los parámetros del colegio.");

writeBullet("Base de Datos (PostgreSQL): Motor relacional robusto que asegura la integridad de los datos escolares mediante llaves foráneas y restricciones lógicas, optimizando consultas concurrentes.");


// ==========================================
// PÁGINA 3: REQUISITOS E INSTALACIÓN SQL
// ==========================================
doc.addPage();
y = 25;

writeTitle("2. REQUISITOS DE SOFTWARE DEL SISTEMA");
writeParagraph("Para instalar y levantar el sistema correctamente en un entorno local o de producción, el equipo de TI debe cerciorarse de contar con las siguientes herramientas preinstaladas:");

writeBullet("Node.js LTS (Versión recomendada: 16.x o superior) con npm integrado.");
writeBullet("PostgreSQL (Versión recomendada: 13.x o superior) con el cliente pgAdmin o terminal psql.");
writeBullet("Angular CLI (Instalable globalmente mediante npm: npm install -g @angular/cli).");
writeBullet("Conexión a Internet (Requerida solo para la instalación inicial de dependencias y para el envío de correos SMTP en tiempo real).");

addVisualSeparator();

writeTitle("3. ESTRUCTURA DE LA BASE DE DATOS (SQL)");
writeParagraph("Para levantar la base de datos, primero cree la base de datos en PostgreSQL con el nombre 'mariscal_db' y luego ejecute las siguientes instrucciones DDL (Data Definition Language) para crear la estructura de tablas:");

const sqlSchema = `CREATE DATABASE mariscal_db;

-- 1. Tabla de Usuarios (Administradores y Docentes)
CREATE TABLE usuarios (
    id SERIAL PRIMARY KEY,
    dni VARCHAR(20) UNIQUE NOT NULL,
    password VARCHAR(100) NOT NULL,
    nombres VARCHAR(100) NOT NULL,
    apellidos VARCHAR(100) NOT NULL,
    rol VARCHAR(20) NOT NULL CHECK (rol IN ('admin', 'docente'))
);

-- 2. Tabla de Secciones (Grado y Letra)
CREATE TABLE secciones (
    id SERIAL PRIMARY KEY,
    grado INTEGER NOT NULL,
    seccion VARCHAR(10) NOT NULL
);

-- 3. Tabla de Materias (Asignaturas del Colegio)
CREATE TABLE materias (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) UNIQUE NOT NULL
);

-- 4. Tabla de Estudiantes
CREATE TABLE estudiantes (
    id SERIAL PRIMARY KEY,
    nro_orden INTEGER,
    dni VARCHAR(20) UNIQUE NOT NULL,
    nombres VARCHAR(100) NOT NULL,
    apellidos VARCHAR(100) NOT NULL,
    nombre_tutor VARCHAR(100),
    apellido_tutor VARCHAR(100),
    correo_tutor VARCHAR(100),
    telefono_apoderado VARCHAR(20),
    codigo_estudiante VARCHAR(50) UNIQUE,
    id_seccion INTEGER REFERENCES secciones(id) ON DELETE SET NULL
);

-- 5. Tabla de Horarios y Asignaciones de Clases
CREATE TABLE horarios (
    id SERIAL PRIMARY KEY,
    id_materia INTEGER REFERENCES materias(id) ON DELETE CASCADE,
    id_docente INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
    id_seccion INTEGER REFERENCES secciones(id) ON DELETE CASCADE,
    hora_inicio TIME NOT NULL,
    hora_fin TIME NOT NULL,
    dia_semana INTEGER NOT NULL CHECK (dia_semana BETWEEN 1 AND 7),
    aula VARCHAR(100)
);

-- 6. Tabla de Registro de Asistencia
CREATE TABLE asistencia (
    id SERIAL PRIMARY KEY,
    id_estudiante INTEGER REFERENCES estudiantes(id) ON DELETE CASCADE,
    id_horario INTEGER REFERENCES horarios(id) ON DELETE CASCADE,
    fecha DATE NOT NULL,
    estado VARCHAR(20) NOT NULL CHECK (estado IN ('Presente', 'Tardanza', 'Falta')),
    comentario TEXT,
    CONSTRAINT unique_asistencia UNIQUE (id_estudiante, id_horario, fecha)
);`;

writeCodeBlock(sqlSchema);


// ==========================================
// PÁGINA 4: ARCHIVO DE CONFIGURACIÓN ENV
// ==========================================
doc.addPage();
y = 25;

writeTitle("4. CONFIGURACIÓN DEL SERVIDOR Y ARCHIVO .ENV");
writeParagraph("El servidor de Express utiliza variables de entorno para manejar las credenciales sensitivas de conexión de datos y del servidor SMTP. Esto previene la filtración de contraseñas críticas en el repositorio de código.");

writeParagraph("Cree un archivo llamado '.env' dentro del directorio 'servidor' y defina las siguientes variables. A continuación, se detalla el propósito de cada una:");

writeBullet("DB_USER: El nombre del usuario administrador de PostgreSQL (típicamente 'postgres').");
writeBullet("DB_PASSWORD: La contraseña de acceso configurada al instalar el motor PostgreSQL.");
writeBullet("DB_HOST: La dirección de red donde corre PostgreSQL ('localhost' si se ejecuta localmente).");
writeBullet("DB_PORT: El puerto por defecto del motor relacional (por defecto es 5432).");
writeBullet("DB_NAME: El nombre de la base de datos creada anteriormente ('mariscal_db').");
writeBullet("PORT: Puerto local donde escuchará el servidor Express (por defecto 3000).");
writeBullet("EMAIL_USER: Correo electrónico emisor de alertas de inasistencia (preferentemente Gmail).");
writeBullet("EMAIL_PASS: Contraseña de aplicación de 16 caracteres generada en la seguridad de tu cuenta Google (Nota: NO es la contraseña tradicional de tu correo, sino una de aplicación para evadir el bloqueo de seguridad SMTP de Google).");

writeSubtitle("Ejemplo de configuración del archivo servidor/.env:");

const envExample = `DB_USER=postgres
DB_PASSWORD=mariscal2026
DB_HOST=localhost
DB_PORT=5432
DB_NAME=mariscal_db
PORT=3000

# CONFIGURACION DE CORREO ENVIADOR (SMTP GMAIL)
EMAIL_USER=tu_correo_remitente@gmail.com
EMAIL_PASS=tu_contrasena_de_aplicacion_gmail`;

writeCodeBlock(envExample);

writeSubtitle("Nota de Pruebas de Correo Integrada:");
writeParagraph("Si el servidor arranca y detecta valores por defecto o correos de marcador de posición (placeholder) en el archivo .env, activará automáticamente el servicio de pruebas 'Ethereal Mail'. Esto permite simular el envío exitoso de correos y creará una URL de previsualización imprimible en la consola del servidor para probar las alertas sin requerir credenciales reales.");


// ==========================================
// PÁGINA 5: PROCESO PARA LEVANTAR AMBOS
// ==========================================
doc.addPage();
y = 25;

writeTitle("5. PROCESO PARA LEVANTAR EL SERVIDOR (BACKEND)");
writeParagraph("Para desplegar e iniciar los servicios backend del servidor por primera vez, siga los pasos que se detallan a continuación desde su terminal de comandos:");

writeBullet("1. Abrir la línea de comandos (cmd / PowerShell / Terminal) e ingresar a la carpeta del servidor:");
writeCodeBlock("cd servidor");

writeBullet("2. Instalar las dependencias de Node.js especificadas en el archivo package.json:");
writeCodeBlock("npm install");
writeParagraph("Este comando descargará e instalará express, pg (PostgreSQL Client), nodemailer, jspdf, exceljs y nodemon en el directorio local node_modules.");

writeBullet("3. Iniciar el servidor en modo de desarrollo (con recarga automática ante cambios de código):");
writeCodeBlock("npm run dev");
writeParagraph("Este script ejecutará nodemon. Alternativamente, puede iniciar en modo de producción simple usando 'npm start' (que ejecuta 'node index.js').");

writeParagraph("Si todo está configurado correctamente, verá en consola la confirmación de la conexión con la base de datos:");
writeCodeBlock("Conexión exitosa a la base de datos: mariscal_db\nServidor corriendo en puerto 3000");

addVisualSeparator();

writeTitle("6. PROCESO PARA LEVANTAR EL CLIENTE (FRONTEND)");
writeParagraph("La interfaz visual de Angular debe ser iniciada de manera paralela para comunicarse con la API del backend. Siga estas instrucciones:");

writeBullet("1. Abra una nueva pestaña o ventana de la terminal de comandos e ingrese a la carpeta del cliente:");
writeCodeBlock("cd cliente");

writeBullet("2. Instalar las dependencias locales del framework Angular y de la UI:");
writeCodeBlock("npm install");

writeBullet("3. Iniciar el servidor local de desarrollo de Angular:");
writeCodeBlock("ng serve --open");
writeParagraph("El flag '--open' abre de manera automática el navegador por defecto apuntando a la dirección local: http://localhost:4200.");


// ==========================================
// PÁGINA 6: INICIAR.BAT Y MANUAL ADMINISTRADOR
// ==========================================
doc.addPage();
y = 25;

writeTitle("7. ARRANQUE INTEGRADO RÁPIDO (INICIAR.BAT)");
writeParagraph("Para evitar la apertura manual de múltiples terminales y simplificar el flujo de trabajo de los administradores y usuarios no técnicos, se incluye el script de lote 'Iniciar.bat' en el directorio raíz del proyecto.");

writeParagraph("Haga doble clic en 'Iniciar.bat'. El archivo de scripts ejecutará secuencialmente:");
writeBullet("Una ventana del símbolo del sistema que ingresa al directorio 'servidor' y arranca el backend con Node.");
writeBullet("Una segunda ventana que ingresa al directorio 'cliente' y compila/sirve la aplicación Angular, abriendo el navegador automáticamente.");

addVisualSeparator();

writeTitle("8. MANUAL DE OPERACIÓN DEL ADMINISTRADOR");
writeParagraph("El perfil de Administrador cuenta con privilegios totales de configuración estructural del colegio. Para acceder, inicie sesión en el sistema utilizando la cuenta de DNI y contraseña administrativa asignada en la tabla 'usuarios'.");

writeSubtitle("Principales Funcionalidades del Módulo Administrador:");

writeBullet("Panel Dashboard: Muestra estadísticas en tiempo real sobre la asistencia del día actual, totalizando el conteo de estudiantes Presentes, Tardanzas y Faltas.", true);

writeBullet("Gestión de Docentes: Permite registrar nuevos profesores especificando su DNI (que servirá como usuario de acceso), nombres, apellidos y clave de seguridad. Admite también la edición y eliminación de personal educativo.", true);

writeBullet("Estructura de Secciones: Permite dar de alta grados y secciones (ejemplo: 1° de secundaria, sección 'A'). Al eliminar una sección, por integridad referencial en cascada se quitan sus horarios y registros dependientes.", true);

writeBullet("Asignación de Cursos y Horarios: El administrador puede vincular a un docente registrado con una materia (curso) y una sección en particular. Esto mapea dinámicamente las clases del profesor.", true);

writeBullet("Carga Masiva desde Excel: En lugar de matricular a los estudiantes manualmente uno por uno, el administrador puede subir un archivo Excel. El sistema analizará las columnas de DNI, Nombres, Apellidos y datos del apoderado, agregando los registros a la sección en segundos sin duplicados.", true);


// ==========================================
// PÁGINA 7: MANUAL DEL DOCENTE
// ==========================================
doc.addPage();
y = 25;

writeTitle("9. MANUAL DE OPERACIÓN DEL PERSONAL DOCENTE");
writeParagraph("El perfil Docente está ideado para su uso en el aula escolar diaria. Al ingresar sus credenciales (DNI y Contraseña), el docente accede a su panel de control personalizado.");

writeSubtitle("Flujo de Trabajo del Docente en el Aula:");

writeBullet("Detección de Clase Actual: El sistema lee la hora local del dispositivo y consulta la base de datos para mostrar qué clase tiene asignada el docente en el día de la semana actual. Si no está en su horario programado, se le informa pero no se le bloquea.", true);

writeBullet("Toma de Asistencia Rápida: Se carga la lista completa de alumnos ordenados por número de orden. El docente solo debe seleccionar el estado de cada estudiante ('Presente', 'Tardanza' o 'Falta') y puede colocar opcionalmente una justificación o comentario.", true);

writeBullet("Guardado Seguro (Evita Conflictos): Al hacer clic en 'Guardar', el sistema envía las asistencias a la API. Utiliza una sentencia SQL 'ON CONFLICT DO UPDATE' lo que permite modificar el estado de asistencia las veces que sea necesario sin generar registros duplicados ni errores de llave única.", true);

writeBullet("Alertas al Apoderado en Tiempo Real: El sistema detecta inmediatamente si el estado marcado es 'Falta' o 'Tardanza' y envía una notificación automatizada por correo electrónico al tutor indicando el curso, la hora y el nombre del estudiante.", true);

writeBullet("Matrícula Manual: Permite agregar nuevos alumnos tardíos directamente a la lista sin requerir intervención del administrador.", true);

writeBullet("Generación de Reportes PDF y Excel: El docente puede exportar el historial de asistencia filtrando por rango de fechas y estudiante (individual) o sección completa. El reporte se descarga instantáneamente en formato de reporte oficial o matriz mensual.", true);

writeBullet("Envío de Resumen Semanal: Permite al docente compilar la asistencia de los últimos 7 días y enviarla en bloque de forma individual a los correos de todos los tutores matriculados con un solo clic.", true);


// ==========================================
// PÁGINA 8: ALERTAS DE CORREO Y ENDPOINTS API
// ==========================================
doc.addPage();
y = 25;

writeTitle("10. SISTEMA DE ALERTAS Y CORREO ELECTRÓNICO");
writeParagraph("La comunicación activa con los padres es crucial para reducir la deserción escolar y controlar la puntualidad. El sistema utiliza nodemailer y transportes SMTP para despachar correos HTML estilizados.");

writeParagraph("Existen dos flujos automatizados de comunicación en el backend:");
writeBullet("Notificación por Falta/Tardanza: Al presionar guardar asistencia y detectar una irregularidad de llegada, el backend despacha un correo urgente personalizado.");
writeBullet("Envío de Resumen Semanal: Construye un reporte estadístico de asistencia (con porcentajes e historial de cada día) y lo despacha de forma amigable.");

addVisualSeparator();

writeTitle("11. REFERENCIA DE ENDPOINTS DE LA API (REST)");
writeParagraph("El backend expone una interfaz REST para la comunicación con el cliente Angular. A continuación se detallan las rutas más relevantes definidades en index.js:");

writeBullet("POST /api/login: Autentica al usuario (dni/usuario y password). Retorna datos del perfil y rol.", true);
writeBullet("GET /api/asistencia/clase-actual/:dni: Busca y retorna la materia, grado, sección y lista de alumnos correspondientes al docente en base a la hora y día actual.", true);
writeBullet("GET /api/secciones/profesor/:id_docente: Lista los cursos y secciones asignadas a un docente.", true);
writeBullet("POST /api/asistencia: Guarda o actualiza un registro de asistencia (Falta/Tardanza/Presente) y su comentario.", true);
writeBullet("POST /api/notificar-correo: Despacha la notificación individual al apoderado mediante el servidor SMTP.", true);
writeBullet("POST /api/reportes/enviar-resumen-semanal: Genera y envía por correo el informe consolidado de la última semana a los padres de familia.", true);
writeBullet("GET /api/reportes/pdf: Genera el PDF de asistencia en formato apaisado (landscape) con el historial de fechas ordenadas.", true);
writeBullet("GET /api/reportes/descargar: Sirve la descarga de reportes Excel estilizados usando la biblioteca ExcelJS.", true);
writeBullet("POST /api/importar-excel: Recibe e interpreta archivos binarios de Excel para poblar la tabla estudiantes de una sección.", true);
writeBullet("GET /api/admin/dashboard: Retorna conteos globales del estado diario de asistencia para uso administrativo.", true);


// ============================================================
// DOS PASOS PARA APLICAR ENCABEZADOS Y PIES DE PÁGINA DINÁMICOS
// ============================================================
console.log("Aplicando formato de pie y cabecera a las páginas...");
const totalPages = doc.internal.getNumberOfPages();

for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    
    // Omitir cabecera y pie en la página de portada (Pág. 1)
    if (i === 1) continue;
    
    // Dibujar Cabecera
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(130, 130, 130);
    doc.text("Manual de Instalación y Funcionamiento - Sistema de Asistencia", MARGIN_LEFT, 12);
    doc.text("I.E. Mariscal Cáceres", MARGIN_LEFT + CONTENT_WIDTH, 12, { align: 'right' });
    
    // Línea de división de cabecera
    doc.setDrawColor(210, 215, 218);
    doc.setLineWidth(0.2);
    doc.line(MARGIN_LEFT, 14, MARGIN_LEFT + CONTENT_WIDTH, 14);
    
    // Dibujar Pie de Página
    doc.setDrawColor(210, 215, 218);
    doc.line(MARGIN_LEFT, 280, MARGIN_LEFT + CONTENT_WIDTH, 280);
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(130, 130, 130);
    doc.text("CONFIDENCIAL - USO INTERNO EXCLUSIVO", MARGIN_LEFT, 285);
    doc.text(`Página ${i} de ${totalPages}`, MARGIN_LEFT + CONTENT_WIDTH, 285, { align: 'right' });
}

// === GUARDAR EL ARCHIVO PDF EN EL DISCO ===
const outputFilename = "Documentacion_Sistema_Asistencia.pdf";
const rootPath = path.resolve(__dirname, '..');
const outputPath = path.join(rootPath, outputFilename);

console.log(`Guardando el archivo PDF en: ${outputPath}`);

try {
    const pdfBuffer = doc.output('arraybuffer');
    fs.writeFileSync(outputPath, Buffer.from(pdfBuffer));
    console.log("¡Archivo PDF generado y guardado exitosamente!");
} catch (error) {
    console.error("Error al guardar el archivo PDF:", error);
    process.exit(1);
}
