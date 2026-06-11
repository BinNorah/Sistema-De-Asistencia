import { Component, inject, OnInit, signal, ViewEncapsulation } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ReportesService } from '../../services/reportes.service';

@Component({
  selector: 'app-panel-asistencia',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './panel-asistencia.component.html',
  styleUrl: './panel-asistencia.component.css',
  encapsulation: ViewEncapsulation.None
})
export class PanelAsistenciaComponent implements OnInit {
  docente: any = null;
  vistaDocente: 'cursos' | 'reportes' = 'cursos';

  cambiarVistaDocente(vista: 'cursos' | 'reportes') {
    this.vistaDocente = vista;
    if (vista === 'cursos') {
      this.volverACursos();
    }
  }

  getFechaLocal(date: Date = new Date()): string {
    const anio = date.getFullYear();
    const mes = String(date.getMonth() + 1).padStart(2, '0');
    const dia = String(date.getDate()).padStart(2, '0');
    return `${anio}-${mes}-${dia}`;
  }

  getHoraLocal(): string {
    const date = new Date();
    const horas = String(date.getHours()).padStart(2, '0');
    const minutos = String(date.getMinutes()).padStart(2, '0');
    const segundos = String(date.getSeconds()).padStart(2, '0');
    return `${horas}:${minutos}:${segundos}`;
  }

  fechaHoy: string = this.getFechaLocal();

  reporteSeleccionadoId: string = '';
  reporteFecha: string = this.getFechaLocal();
  tipoReporte: 'diario' | 'personalizado' | 'semanal' | 'mensual' | 'anual' | 'record' = 'diario';
  reporteFechaInicio: string = this.getFechaLocal();
  reporteFechaFin: string = this.getFechaLocal();
  reporteAlumnos = signal<any[]>([]);
  reporteAlumnoSeleccionadoId: string = '';
  enviandoResumen = signal(false);

  misCursos = signal<any[]>([]);
  cursoActivo: any = null;
  listaAlumnos = signal<any[]>([]);
  asistenciaHoy = signal<any[]>([]);

  estadoBloqueo = signal<'cargando' | 'permitido' | 'bloqueado'>('cargando');
  mensajeBloqueo = signal<string>('');

  asistenciaLocal = signal<Map<number, { estado: string; comentario: string }>>(new Map());
  guardandoMasivo = signal(false);

  fechaSeleccionada = signal(new Date());
  mesActual = signal(new Date().getMonth());
  anioActual = signal(new Date().getFullYear());
  diasCalendario = signal<any[]>([]);
  mostrarCalendario = signal(false);

  meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  http = inject(HttpClient);
  reportesService = inject(ReportesService);
  router = inject(Router);

  ngOnInit() {
    const sesion = localStorage.getItem('docenteMariscal');
    if (!sesion) {
      this.router.navigate(['/']);
      return;
    }
    this.docente = JSON.parse(sesion);
    this.cargarMisCursos();
    this.generarCalendario();
  }

  cargarMisCursos() {
    const url = 'http://localhost:3000/api/secciones/profesor/' + (this.docente.id || this.docente.id_usuario);
    this.http.get(url).subscribe({
      next: (c: any) => this.misCursos.set(c),
      error: (err) => console.error('Error al cargar cursos:', err)
    });
  }

  abrirCurso(curso: any) {
    this.cursoActivo = curso;
    this.asistenciaLocal.set(new Map());
    this.listaAlumnos.set([]); // Limpiar lista antes de cargar
    this.asistenciaHoy.set([]);
    this.fechaHoy = this.getFechaLocal(); // Resetear fecha a hoy
    this.fechaSeleccionada.set(new Date());
    this.verificarHorarioActual(curso);
  }

  verificarHorarioActual(curso: any) {
    this.estadoBloqueo.set('cargando');
    const horaActual = this.getHoraLocal();
    const url = `http://localhost:3000/api/asistencia/clase-actual/${this.docente.dni}?horaLocal=${horaActual}`;

    // Timeout de seguridad: si la API tarda más de 5s, desbloquear igual
    const timeoutSeguridad = setTimeout(() => {
      if (this.estadoBloqueo() === 'cargando') {
        console.warn('Timeout verificando horario, desbloqueando de todos modos.');
        this.estadoBloqueo.set('permitido');
        this.mensajeBloqueo.set('⚠️ No se pudo verificar el horario. Puedes registrar asistencia de todos modos.');
        if (this.listaAlumnos().length === 0) this.cargarEstudiantes(curso.id_seccion);
      }
    }, 5000);

    this.http.get<any>(url).subscribe({
      next: (resp) => {
        clearTimeout(timeoutSeguridad);
        // Mantenemos el id_horario original del curso de misCursos para evitar inconsistencias en el calendario
        // this.cursoActivo.id_horario = resp.horario?.id_horario || curso.id_horario;

        if (!resp.activa) {
          this.mensajeBloqueo.set('⚠️ No estás en tu horario programado, pero puedes registrar asistencia administrativa.');
        } else {
          this.mensajeBloqueo.set('');
        }

        // Siempre permitir — nunca dejar en 'cargando'
        this.estadoBloqueo.set('permitido');
        this.cargarEstudiantes(curso.id_seccion);
      },
      error: (err) => {
        clearTimeout(timeoutSeguridad);
        console.error('Error al verificar horario:', err);
        this.estadoBloqueo.set('permitido');
        this.mensajeBloqueo.set('⚠️ No se pudo verificar el horario. Puedes registrar asistencia de todos modos.');
        this.cargarEstudiantes(curso.id_seccion);
      }
    });
  }

  forzarModoAsistencia() {
    this.estadoBloqueo.set('permitido');
    if (this.cursoActivo && this.listaAlumnos().length === 0) {
      this.cargarEstudiantes(this.cursoActivo.id_seccion);
    }
  }

  cargarEstudiantes(id_seccion: number) {
    this.http.get<any[]>('http://localhost:3000/api/estudiantes/' + id_seccion)
      .subscribe({
        next: (alumnos) => {
          const alumnosPreparados = alumnos.map(a => ({ ...a, comentario_temp: '' }));
          this.listaAlumnos.set(alumnosPreparados);
          this.generarCalendario();
          this.cargarAsistenciaFecha(this.fechaHoy);
        },
        error: (err) => console.error('Error al cargar alumnos:', err)
      });
  }

  volverACursos() {
    // Limpiar completamente el estado
    this.cursoActivo = null;
    this.listaAlumnos.set([]);
    this.asistenciaHoy.set([]);
    this.asistenciaLocal.set(new Map());
    this.estadoBloqueo.set('cargando');
    this.mostrarCalendario.set(false);
    this.fechaHoy = this.getFechaLocal();
    this.fechaSeleccionada.set(new Date());
  }

  yaEstaGuardadoEnBD(idEstudiante: number): boolean {
    const dbRecord = this.asistenciaHoy().find((a: any) => a.id_estudiante === idEstudiante);
    return !!dbRecord && !!dbRecord.estado;
  }

  esFinDeSemana(fechaStr: string): boolean {
    const partes = fechaStr.split('-');
    const fecha = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
    const dia = fecha.getDay();
    return dia === 0 || dia === 6; // 0=domingo, 6=sábado
  }

  marcarAsistenciaLocal(alumno: any, estado: 'Presente' | 'Tardanza' | 'Falta') {
    // VALIDACIÓN: No permitir marcar asistencia en fines de semana
    if (this.esFinDeSemana(this.fechaHoy)) {
      alert('⚠️ No se puede registrar asistencia los fines de semana (sábados y domingos).');
      return;
    }

    if (this.yaEstaGuardadoEnBD(alumno.id_estudiante)) return;

    const mapa = new Map(this.asistenciaLocal());
    const existing = mapa.get(alumno.id_estudiante);
    mapa.set(alumno.id_estudiante, {
      estado: estado,
      comentario: existing?.comentario || alumno.comentario_temp || ''
    });
    this.asistenciaLocal.set(mapa);
  }

  actualizarComentarioLocal(alumno: any) {
    if (this.yaEstaGuardadoEnBD(alumno.id_estudiante)) return;

    const mapa = new Map(this.asistenciaLocal());
    const existing = mapa.get(alumno.id_estudiante);
    if (existing) {
      mapa.set(alumno.id_estudiante, {
        estado: existing.estado,
        comentario: alumno.comentario_temp || ''
      });
      this.asistenciaLocal.set(mapa);
    }
  }

  guardarAsistenciaMasiva() {
    const mapa = this.asistenciaLocal();
    if (mapa.size === 0) {
      alert('No ha marcado ninguna asistencia nueva todavía.');
      return;
    }

    this.guardandoMasivo.set(true);
    const registros: any[] = [];

    mapa.forEach((datos, idEstudiante) => {
      registros.push({
        id_estudiante: idEstudiante,
        id_horario: this.cursoActivo.id_horario,
        estado: datos.estado,
        fecha: this.fechaHoy,
        comentario: datos.comentario || ''
      });
    });

    const peticiones = registros.map(payload =>
      this.http.post('http://localhost:3000/api/asistencia', payload).toPromise()
    );

    Promise.all(peticiones)
      .then(() => {
        this.guardandoMasivo.set(false);

        // Recargar la asistencia para la fecha actual
        this.cargarAsistenciaFecha(this.fechaHoy);
        this.asistenciaLocal.set(new Map());

        setTimeout(() => {
          alert(`¡Asistencia guardada exitosamente!`);
        }, 100);
      })
      .catch(() => {
        this.guardandoMasivo.set(false);
        alert('Hubo un error al guardar la asistencia. Intente nuevamente.');
      });
  }

  enviandoAlertas = signal(false);

  tieneFaltasOTardanzasHoy(): boolean {
    return this.asistenciaHoy().some((a: any) => a.estado === 'Falta' || a.estado === 'Tardanza');
  }

  enviarAlertasPadres() {
    const faltasOTardanzas = this.asistenciaHoy().filter((a: any) => a.estado === 'Falta' || a.estado === 'Tardanza');
    if (faltasOTardanzas.length === 0) {
      alert('No hay alumnos con faltas o tardanzas registradas para notificar hoy.');
      return;
    }

    if (!confirm(`¿Está seguro de enviar las notificaciones de inasistencia/tardanza por correo a los apoderados?`)) {
      return;
    }

    this.enviandoAlertas.set(true);
    const peticiones: Promise<any>[] = [];

    faltasOTardanzas.forEach(r => {
      const alumno = this.listaAlumnos().find(a => a.id_estudiante === r.id_estudiante);
      if (alumno && alumno.correo_tutor) {
        const payloadCorreo = {
          correo_tutor: alumno.correo_tutor,
          nombreAlumno: alumno.nombres + ' ' + alumno.apellidos,
          nombreTutor: (alumno.nombre_tutor || '') + ' ' + (alumno.apellido_tutor || ''),
          estado: r.estado,
          curso: this.cursoActivo.curso,
          fecha: this.fechaHoy
        };
        peticiones.push(this.http.post('http://localhost:3000/api/notificar-correo', payloadCorreo).toPromise());
      }
    });

    if (peticiones.length === 0) {
      this.enviandoAlertas.set(false);
      alert('No se encontraron alumnos con correos de tutor registrados para notificar.');
      return;
    }

    Promise.all(peticiones)
      .then((responses: any[]) => {
        this.enviandoAlertas.set(false);
        const testResponses = responses.filter(res => res && res.isTest && res.previewUrl);
        if (testResponses.length > 0) {
          const urls = testResponses.map(r => `${r.correo_tutor || 'Tutor'}: ${r.previewUrl}`).join('\n');
          alert(`¡Modo de Prueba Activo!\nLos correos se generaron usando Ethereal Mail. Vista previa:\n\n${urls}`);
          if (testResponses[0].previewUrl) {
            window.open(testResponses[0].previewUrl, '_blank');
          }
        } else {
          alert(`¡Alertas enviadas exitosamente a los apoderados! (${peticiones.length} correos)`);
        }
      })
      .catch((err) => {
        this.enviandoAlertas.set(false);
        console.error('Error al enviar correos:', err);
        let errorMsg = 'Error al enviar alertas. Verifique la configuración del servidor de correos.';
        if (err && err.error && err.error.mensaje) {
          errorMsg = err.error.mensaje;
        } else if (err && err.mensaje) {
          errorMsg = err.mensaje;
        }
        alert(errorMsg);
      });
  }

  get contadorPendientes(): number {
    const yaGuardadosEnBD = this.asistenciaHoy().filter(a => !!a.estado).length;
    return this.listaAlumnos().length - (this.asistenciaLocal().size + yaGuardadosEnBD);
  }

  get contadorMarcados(): number {
    const yaGuardadosEnBD = this.asistenciaHoy().filter(a => !!a.estado).length;
    return this.asistenciaLocal().size + yaGuardadosEnBD;
  }

  getEstadoAlumno(idEstudiante: number): string {
    const local = this.asistenciaLocal().get(idEstudiante);
    if (local) return local.estado;
    const encontrado = this.asistenciaHoy().find((a: any) => a.id_estudiante === idEstudiante);
    return encontrado ? encontrado.estado : '';
  }

  tieneCambioPendiente(idEstudiante: number): boolean {
    return this.asistenciaLocal().has(idEstudiante);
  }

  notificarApoderado(alumno: any, estado: string) {
    const payloadCorreo = {
      correo: alumno.correo_tutor || '',
      nombreAlumno: alumno.nombres + ' ' + alumno.apellidos,
      nombreTutor: (alumno.nombre_tutor || '') + ' ' + (alumno.apellido_tutor || ''),
      estado: estado,
      curso: this.cursoActivo.curso,
      fecha: this.fechaHoy
    };
    this.http.post('http://localhost:3000/api/notificar-correo', payloadCorreo).subscribe({
      next: () => console.log('Notificación de correo enviada.'),
      error: (err) => console.error('Error al enviar correo:', err)
    });
  }

  generarCalendario() {
    const primerDia = new Date(this.anioActual(), this.mesActual(), 1);
    const ultimoDia = new Date(this.anioActual(), this.mesActual() + 1, 0);
    const dias: any[] = [];

    for (let i = 0; i < primerDia.getDay(); i++) {
      dias.push({ vacio: true });
    }

    for (let d = 1; d <= ultimoDia.getDate(); d++) {
      const fecha = new Date(this.anioActual(), this.mesActual(), d);
      const fechaStr = this.getFechaLocal(fecha);
      const hoy = this.getFechaLocal(new Date());
      dias.push({
        dia: d,
        fecha: fechaStr,
        esHoy: fechaStr === hoy,
        esSeleccionado: fechaStr === this.getFechaLocal(this.fechaSeleccionada())
      });
    }

    this.diasCalendario.set(dias);
  }

  cambiarMes(delta: number) {
    let nuevoMes = this.mesActual() + delta;
    let nuevoAnio = this.anioActual();
    if (nuevoMes < 0) { nuevoMes = 11; nuevoAnio--; }
    if (nuevoMes > 11) { nuevoMes = 0; nuevoAnio++; }
    this.mesActual.set(nuevoMes);
    this.anioActual.set(nuevoAnio);
    this.generarCalendario();
  }

  private mapTipoBackend(tipo: string): string {
    if (tipo === 'diario') return 'Diario';
    if (tipo === 'semanal') return 'Semanal';
    if (tipo === 'mensual') return 'Mensual';
    if (tipo === 'anual') return 'Anual';
    if (tipo === 'personalizado') return 'Rango de fechas';
    return 'Mensual';
  }

  private saveBlobAsExcel(blob: Blob, filename: string) {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  seleccionarFecha(fechaStr: string) {
    const partes = fechaStr.split('-');
    const nuevaFecha = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));

    this.fechaSeleccionada.set(nuevaFecha);
    this.fechaHoy = fechaStr;
    this.asistenciaLocal.set(new Map()); // Limpiar cambios locales al cambiar de fecha
    this.asistenciaHoy.set([]); // BUG FIX: limpiar datos del día anterior antes de cargar el nuevo
    this.generarCalendario();
    this.mostrarCalendario.set(false);
    this.cargarAsistenciaFecha(fechaStr);
  }

  cargarAsistenciaFecha(fecha: string) {
    if (!this.cursoActivo || !this.cursoActivo.id_seccion || !this.cursoActivo.id_horario) {
      console.warn('No hay curso activo para cargar asistencia');
      return;
    }

    const url = 'http://localhost:3000/api/asistencia/' + this.cursoActivo.id_seccion + '/' + this.cursoActivo.id_horario + '/' + fecha;

    this.http.get<any[]>(url).subscribe({
      next: (data) => {
        this.asistenciaHoy.set(data);
        // Actualizar los comentarios en la lista de alumnos
        const alumnosActualizados = this.listaAlumnos().map(a => {
          const registro = data.find(d => d.id_estudiante === a.id_estudiante);
          return { ...a, comentario_temp: registro && registro.comentario ? registro.comentario : '' };
        });
        this.listaAlumnos.set(alumnosActualizados);
      },
      error: (err) => {
        console.error('Error al cargar asistencia:', err);
        this.asistenciaHoy.set([]);
      }
    });
  }

  generarReporteRapido() {
    if (!this.reporteSeleccionadoId || !this.reporteFecha) {
      alert('Por favor, seleccione un aula y una fecha para generar el reporte.');
      return;
    }

    const cursoElegido = this.misCursos().find(c => c.id_horario == this.reporteSeleccionadoId);
    if (!cursoElegido) return;

    let urlAlumnos = 'http://localhost:3000/api/estudiantes/' + cursoElegido.id_seccion;

    if (this.reporteAlumnoSeleccionadoId) {
      urlAlumnos = `http://localhost:3000/api/estudiantes/${cursoElegido.id_seccion}/${this.reporteAlumnoSeleccionadoId}`;
    }

    this.http.get<any[]>(urlAlumnos).subscribe({
      next: (alumnos) => {
        const urlAsistencia = `http://localhost:3000/api/asistencia/${cursoElegido.id_seccion}/${cursoElegido.id_horario}/${this.reporteFecha}`;

        this.http.get<any[]>(urlAsistencia).subscribe({
          next: (asistencias) => {
            this.crearPDF(cursoElegido, alumnos, asistencias, this.reporteFecha);
          },
          error: () => {
            this.crearPDF(cursoElegido, alumnos, [], this.reporteFecha);
          }
        });
      },
      error: (err) => {
        console.error('Error al cargar alumnos para el reporte:', err);
        alert('Ocurrió un error al intentar obtener los datos del aula.');
      }
    });
  }

  formatearFecha(fecha: string): string {
    if (!fecha) return '';
    const partes = fecha.split('-');
    if (partes.length !== 3) return fecha;
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
  }

  crearPDF(curso: any, alumnos: any[], asistencias: any[], fecha: string) {
    const doc = new jsPDF();
    const nombreCurso = curso.curso;
    const aula = `${curso.grado} "${curso.letra}"`;

    const esIndividual = this.reporteAlumnoSeleccionadoId && alumnos.length === 1;
    const titulo = esIndividual ? 'Reporte Individual de Asistencia' : 'Reporte de Asistencia Diaria';

    doc.setFontSize(18);
    doc.text(titulo, 14, 20);
    doc.setFontSize(11);
    doc.text(`Institución Educativa Mariscal Cáceres`, 14, 28);
    doc.text(`Docente: ${this.docente.nombres} ${this.docente.apellidos}`, 14, 35);
    doc.text(`Curso: ${nombreCurso} | Aula: ${aula} | Fecha: ${this.formatearFecha(fecha)}`, 14, 42);

    if (esIndividual && alumnos[0]) {
      doc.text(`Estudiante: ${alumnos[0].apellidos}, ${alumnos[0].nombres}`, 14, 49);
    }

    const body = alumnos.map((a, index) => {
      const registro = asistencias.find(as => as.id_estudiante === a.id_estudiante);
      let estado = registro ? registro.estado : 'Pendiente';
      let estadoIcono = '';

      if (estado === 'Presente') estadoIcono = 'Presente';
      else if (estado === 'Tardanza') estadoIcono = 'Tardanza';
      else if (estado === 'Falta') estadoIcono = 'Falta';
      else estadoIcono = '○ Pendiente';

      const comentario = registro && registro.comentario ? registro.comentario : '';

      return [
        (index + 1).toString(),
        a.codigo_estudiante || 'S/C',
        a.dni_estudiante || 'Sin DNI',
        `${a.apellidos}, ${a.nombres}`,
        estadoIcono,
        comentario
      ];
    });

    const startY = esIndividual ? 56 : 50;

    autoTable(doc, {
      startY: startY,
      head: [['Nro', 'Código', 'DNI', 'Apellidos y Nombres', 'Estado', 'Comentario']],
      body: body,
      theme: 'striped',
      headStyles: { fillColor: [41, 128, 185] },
      styles: { cellPadding: 3 }
    });

    const nombreArchivo = esIndividual && alumnos[0]
      ? `Asistencia_${alumnos[0].apellidos.replace(/\s/g, '_')}_${fecha}.pdf`
      : `Asistencia_${nombreCurso}_${aula}_${fecha}.pdf`;

    doc.save(nombreArchivo);
  }

  onReporteAulaChange() {
    this.reporteAlumnoSeleccionadoId = '';
    this.reporteAlumnos.set([]);
    if (!this.reporteSeleccionadoId) return;

    const cursoElegido = this.misCursos().find(c => c.id_horario == this.reporteSeleccionadoId);
    if (!cursoElegido) return;

    this.http.get<any[]>('http://localhost:3000/api/estudiantes/' + cursoElegido.id_seccion)
      .subscribe({
        next: (alumnos) => this.reporteAlumnos.set(alumnos),
        error: (err) => console.error('Error al cargar alumnos para reportes:', err)
      });
  }

  obtenerRangoFechas(tipo: string): { inicio: string, fin: string } {
    const fin = new Date();
    const inicio = new Date();

    if (tipo === 'semanal') {
      inicio.setDate(fin.getDate() - 7);
    } else if (tipo === 'mensual') {
      // Reporte MENSUAL = Mes completo (del 1 al último día del mes actual)
      inicio.setDate(1);  // Primer día del mes
      fin.setDate(new Date(fin.getFullYear(), fin.getMonth() + 1, 0).getDate()); // Último día del mes
    } else if (tipo === 'anual') {
      inicio.setMonth(0);
      inicio.setDate(1);
    }

    return {
      inicio: this.getFechaLocal(inicio),
      fin: this.getFechaLocal(fin)
    };
  }

  descargarReporte() {
    if (!this.reporteSeleccionadoId) {
      alert('Por favor, seleccione un aula.');
      return;
    }

    const cursoElegido = this.misCursos().find(c => c.id_horario == this.reporteSeleccionadoId);
    if (!cursoElegido) return;

    // DIARIO: Genera PDF local
    if (this.tipoReporte === 'diario') {
      this.generarReporteRapido();
      return;
    }

    // RECORD: Genera PDF local con cuadro de honor
    if (this.tipoReporte === 'record') {
      this.generarRecordAcademico(cursoElegido);
      return;
    }

    // SEMANAL: Genera PDF local con datos de 7 días
    if (this.tipoReporte === 'semanal') {
      this.generarReporteSemanal(cursoElegido);
      return;
    }

    // MENSUAL/ANUAL/PERSONALIZADO: Descarga Excel desde el backend
    let inicio = this.reporteFechaInicio;
    let fin = this.reporteFechaFin;

    if (this.tipoReporte !== 'personalizado') {
      const rango = this.obtenerRangoFechas(this.tipoReporte);
      inicio = rango.inicio;
      fin = rango.fin;
    }

    const tipoBackend = this.mapTipoBackend(this.tipoReporte);

    this.reportesService.downloadReport(
      tipoBackend,
      String(cursoElegido.id_seccion),
      String(cursoElegido.id_horario),
      inicio,
      fin,
      this.reporteAlumnoSeleccionadoId || undefined
    ).subscribe({
      next: (blob) => {
        const filename = `Reporte_Asistencia_${tipoBackend.replace(/\s+/g, '_')}.xlsx`;
        this.saveBlobAsExcel(blob, filename);
      },
      error: (err) => {
        console.error('Error al descargar el reporte:', err);
        alert('No se pudo descargar el reporte. Revisa la configuración del servidor.');
      }
    });
  }

  private generarReporteSemanal(curso: any) {
    if (!this.reporteSeleccionadoId || !this.reporteFecha) {
      alert('Por favor, seleccione un aula para generar el reporte semanal.');
      return;
    }

    const fechaBase = new Date(this.reporteFecha);
    const fechaInicio = new Date(fechaBase);
    fechaInicio.setDate(fechaBase.getDate() - 7);
    const fechaInicioStr = this.getFechaLocal(fechaInicio);
    const fechaFinStr = this.getFechaLocal(fechaBase);

    const urlAlumnos = 'http://localhost:3000/api/estudiantes/' + curso.id_seccion;
    
    this.http.get<any[]>(urlAlumnos).subscribe({
      next: (alumnos) => {
        const urlAsistencia = `http://localhost:3000/api/asistencia/${curso.id_seccion}/${curso.id_horario}?fecha_inicio=${fechaInicioStr}&fecha_fin=${fechaFinStr}`;
        
        this.http.get<any[]>(urlAsistencia).subscribe({
          next: (asistencias) => {
            this.crearPDFSemanal(curso, alumnos, asistencias, fechaInicioStr, fechaFinStr);
          },
          error: () => {
            this.crearPDFSemanal(curso, alumnos, [], fechaInicioStr, fechaFinStr);
          }
        });
      },
      error: (err) => {
        console.error('Error al cargar alumnos para reporte semanal:', err);
        alert('Ocurrió un error al intentar obtener los datos del aula.');
      }
    });
  }

  private crearPDFSemanal(curso: any, alumnos: any[], asistencias: any[], fechaInicio: string, fechaFin: string) {
    const doc = new jsPDF();
    const nombreCurso = curso.curso;
    const aula = `${curso.grado} "${curso.letra}"`;

    doc.setFontSize(18);
    doc.text('Reporte de Asistencia Semanal', 14, 20);
    doc.setFontSize(11);
    doc.text(`Institución Educativa Mariscal Cáceres`, 14, 28);
    doc.text(`Docente: ${this.docente.nombres} ${this.docente.apellidos}`, 14, 35);
    doc.text(`Curso: ${nombreCurso} | Aula: ${aula}`, 14, 42);
    doc.text(`Período: ${this.formatearFecha(fechaInicio)} - ${this.formatearFecha(fechaFin)}`, 14, 49);

    const body = alumnos.map((a, index) => {
      const registrosAlumno = asistencias.filter(as => as.id_estudiante === a.id_estudiante);
      
      let presentes = 0, tardanzas = 0, faltas = 0, pendientes = 0;
      registrosAlumno.forEach(r => {
        if (r.estado === 'Presente') presentes++;
        else if (r.estado === 'Tardanza') tardanzas++;
        else if (r.estado === 'Falta') faltas++;
        else pendientes++;
      });

      const resumen = `P:${presentes} | T:${tardanzas} | F:${faltas} | Pd:${pendientes}`;

      return [
        (index + 1).toString(),
        a.codigo_estudiante || 'S/C',
        a.dni_estudiante || 'Sin DNI',
        `${a.apellidos}, ${a.nombres}`,
        resumen
      ];
    });

    autoTable(doc, {
      startY: 56,
      head: [['Nro', 'Código', 'DNI', 'Apellidos y Nombres', 'Resumen Semanal']],
      body: body,
      theme: 'striped',
      headStyles: { fillColor: [41, 128, 185] },
      styles: { cellPadding: 3 }
    });

    const nombreArchivo = `Reporte_Semanal_${nombreCurso}_${aula}_${this.reporteFecha}.pdf`;
    doc.save(nombreArchivo);
  }

  generarRecordAcademico(curso: any) {
    const url = `http://localhost:3000/api/reportes/record-academico?id_seccion=${curso.id_seccion}&id_horario=${curso.id_horario}`;
    this.http.get<any[]>(url).subscribe({
      next: (alumnos) => {
        if (alumnos.length === 0) {
          alert('No hay alumnos con asistencia perfecta (0 faltas) en este curso.');
          return;
        }

        const doc = new jsPDF();
        const aula = `${curso.grado} "${curso.letra}"`;

        doc.setFontSize(22);
        doc.setTextColor(41, 128, 185);
        doc.text('CUADRO DE HONOR', 105, 25, { align: 'center' });

        doc.setFontSize(16);
        doc.setTextColor(52, 73, 94);
        doc.text('Récord Académico de Asistencia Perfecta', 105, 35, { align: 'center' });

        doc.setLineWidth(0.5);
        doc.setDrawColor(41, 128, 185);
        doc.line(20, 42, 190, 42);

        doc.setFontSize(11);
        doc.setTextColor(0, 0, 0);
        doc.text(`Institución Educativa Mariscal Cáceres`, 14, 52);
        doc.text(`Docente: ${this.docente.nombres} ${this.docente.apellidos}`, 14, 59);
        doc.text(`Curso: ${curso.curso} | Aula: ${aula}`, 14, 66);
        doc.text(`Fecha de Emisión: ${new Date().toLocaleDateString('es-PE')}`, 14, 73);

        const body = alumnos.map((a, index) => [
          index + 1,
          a.dni_estudiante || 'Sin DNI',
          `${a.apellidos}, ${a.nombres}`,
          a.total_clases,
          a.presentes,
          a.tardanzas,
          '100%'
        ]);

        autoTable(doc, {
          startY: 80,
          head: [['Nro', 'DNI', 'Apellidos y Nombres', 'Clases Totales', 'Asistencias', 'Tardanzas', 'Asistencia']],
          body: body,
          theme: 'striped',
          headStyles: { fillColor: [46, 204, 113] }
        });

        doc.save(`Record_Perfecto_${curso.curso}_${aula}.pdf`);
      },
      error: (err) => {
        console.error('Error al generar record academico:', err);
        alert('Ocurrió un error al obtener la lista de asistencia perfecta.');
      }
    });
  }

  enviarResumenSemanal() {
    if (!this.reporteSeleccionadoId) {
      alert('Por favor, seleccione un aula para enviar los resúmenes.');
      return;
    }

    const cursoElegido = this.misCursos().find(c => c.id_horario == this.reporteSeleccionadoId);
    if (!cursoElegido) return;

    if (!confirm(`¿Está seguro de enviar el resumen semanal de asistencia por correo a los apoderados del salón ${cursoElegido.grado} "${cursoElegido.letra}"?`)) {
      return;
    }

    this.enviandoResumen.set(true);
    const url = 'http://localhost:3000/api/reportes/enviar-resumen-semanal';
    const payload = {
      id_seccion: cursoElegido.id_seccion,
      id_horario: cursoElegido.id_horario
    };

    this.http.post(url, payload).subscribe({
      next: (resp: any) => {
        this.enviandoResumen.set(false);
        if (resp.isTest && resp.previews && resp.previews.length > 0) {
          const urls = resp.previews.map((p: any) => `${p.correo}: ${p.url}`).join('\n');
          alert(`¡Modo de Prueba Activo!\nResúmenes semanales generados en Ethereal Mail. Vistas previas:\n\n${urls}`);
          if (resp.previews[0].url) {
            window.open(resp.previews[0].url, '_blank');
          }
        } else {
          alert(resp.mensaje || 'Resúmenes semanales enviados correctamente.');
        }
      },
      error: (err) => {
        this.enviandoResumen.set(false);
        console.error('Error al enviar resúmenes:', err);
        let errorMsg = 'Ocurrió un error al intentar enviar los resúmenes por correo.';
        if (err && err.error && err.error.mensaje) {
          errorMsg = err.error.mensaje;
        } else if (err && err.mensaje) {
          errorMsg = err.mensaje;
        }
        alert(errorMsg);
      }
    });
  }

  cerrarSesion() {
    localStorage.removeItem('docenteMariscal');
    this.router.navigate(['/']);
  }

  getColorFondo(curso: string): string {
    const nombre = curso.toLowerCase().trim();
    if (nombre.includes('matematica')) return '#2980b9';
    if (nombre.includes('comunicacion')) return '#27ae60';
    if (nombre.includes('ciencia') || nombre.includes('fisica')) return '#e67e22';
    if (nombre.includes('historia') || nombre.includes('geografia')) return '#8e44ad';
    if (nombre.includes('ingles')) return '#c0392b';
    if (nombre.includes('arte') || nombre.includes('musica')) return '#16a085';
    if (nombre.includes('religion')) return '#8e44ad';
    if (nombre.includes('quimica') || nombre.includes('biologia')) return '#e67e22';
    if (nombre.includes('educacion')) return '#e67e22';
    return '#2980b9';
  }
}
