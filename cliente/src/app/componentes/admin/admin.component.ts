import { Component, inject, OnInit, signal, computed, ViewEncapsulation } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Router } from '@angular/router';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [FormsModule, DatePipe, DecimalPipe],
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.css',
  encapsulation: ViewEncapsulation.None
})
export class AdminComponent implements OnInit {
  vistaActual: 'menu' | 'docentes' | 'matricula' = 'menu';
  todayDate = new Date();
  listaProfesores = signal<any[]>([]);
  docenteEditando: any = null;
  secciones = signal<any[]>([]);
  seccionActiva: any = null;
  seccionSeleccionada: string = '';
  archivoSeleccionado: File | null = null;
  listaAlumnosVista = signal<any[]>([]);

  // Formulario y señales de Estudiante
  mostrarFormEstudiante = signal(false);
  estudianteEditando: any = null;
  formEstNroOrden = signal<number>(1);
  formEstDni = signal<string>('');
  formEstNombres = signal<string>('');
  formEstApellidos = signal<string>('');
  formEstNombreTutor = signal<string>('');
  formEstApellidoTutor = signal<string>('');
  formEstCorreoTutor = signal<string>('');
  formEstTelefonoApoderado = signal<string>('');
  formEstCodigo = signal<string>('');

  // Asignación de Cursos
  profesorParaAsignar = signal<string>('');
  cursoParaAsignar = signal<string>('');
  horariosCargados = signal<any[]>([]);

  seccionEditando: any = null;
  formGrado = signal('');
  formLetra = signal('');
  guardandoSeccion = false;

  datosDashboard = signal<any>(null);

  http = inject(HttpClient);
  router = inject(Router);

  seccionesFiltradas = computed(() => this.secciones());

  // FASE 4: Propiedades calculadas para el gráfico Donut SVG de asistencia
  presentesPct = computed(() => {
    const d = this.datosDashboard();
    if (!d || !d.hoy || d.hoy.total === 0) return 0;
    return (d.hoy.presentes / d.hoy.total) * 100;
  });

  tardanzasPct = computed(() => {
    const d = this.datosDashboard();
    if (!d || !d.hoy || d.hoy.total === 0) return 0;
    return (d.hoy.tardanzas / d.hoy.total) * 100;
  });

  faltasPct = computed(() => {
    const d = this.datosDashboard();
    if (!d || !d.hoy || d.hoy.total === 0) return 0;
    return (d.hoy.faltas / d.hoy.total) * 100;
  });

  presentesDash = computed(() => `${(this.presentesPct() * 3.14159).toFixed(2)} 314.16`);
  tardanzasDash = computed(() => `${(this.tardanzasPct() * 3.14159).toFixed(2)} 314.16`);
  faltasDash = computed(() => `${(this.faltasPct() * 3.14159).toFixed(2)} 314.16`);

  tardanzasOffset = computed(() => `${(-(this.presentesPct() * 3.14159)).toFixed(2)}`);
  faltasOffset = computed(() => `${(-((this.presentesPct() + this.tardanzasPct()) * 3.14159)).toFixed(2)}`);

  // Interactividad del Donut Chart
  segmentoActivo = signal<'presentes' | 'tardanzas' | 'faltas' | null>(null);

  textoCentroDonut = computed(() => {
    const active = this.segmentoActivo();
    const d = this.datosDashboard();
    if (!d || !d.hoy) return '0';
    if (active === 'presentes') return `${Math.round(this.presentesPct())}%`;
    if (active === 'tardanzas') return `${Math.round(this.tardanzasPct())}%`;
    if (active === 'faltas') return `${Math.round(this.faltasPct())}%`;
    return `${d.hoy.total}`;
  });

  subtextoCentroDonut = computed(() => {
    const active = this.segmentoActivo();
    if (active === 'presentes') return 'Presentes';
    if (active === 'tardanzas') return 'Tardanzas';
    if (active === 'faltas') return 'Faltas';
    return 'Registrados';
  });

  ngOnInit() {
    if (!localStorage.getItem('adminMariscal')) {
      this.router.navigate(['/']);
      return;
    }
    const vistaGuardada = sessionStorage.getItem('vistaAdmin');
    if (vistaGuardada === 'docentes' || vistaGuardada === 'matricula') {
      this.vistaActual = vistaGuardada;
    }
    this.cargarListaProfesores();
    this.cargarSecciones();
    this.cargarDashboard();
  }

  cambiarVista(vista: 'menu' | 'docentes' | 'matricula') {
    this.vistaActual = vista;
    if (vista === 'menu') {
      this.volverATarjetas();
      sessionStorage.removeItem('vistaAdmin');
      this.cargarDashboard();
    } else {
      sessionStorage.setItem('vistaAdmin', vista);
    }
  }

  cargarDashboard() {
    this.http.get<any>('http://localhost:3000/api/admin/dashboard').subscribe({
      next: (d) => this.datosDashboard.set(d)
    });
  }

  cargarListaProfesores() {
    this.http.get<any[]>('http://localhost:3000/api/admin/docentes').subscribe({
      next: (d) => this.listaProfesores.set(d)
    });
  }

  guardarProfesor(dni: string, pass: string, nom: string, ape: string) {
    if (!dni || !pass || !nom || !ape) return alert('Completa todos los campos');
    const url = 'http://localhost:3000/api/admin/docentes';
    const body = { dni, contrasena: pass, nombres: nom, apellidos: ape };

    if (this.docenteEditando) {
      this.http.put(`${url}/${this.docenteEditando.id_docente}`, body).subscribe({
        next: () => { this.docenteEditando = null; this.cargarListaProfesores(); }
      });
    } else {
      this.http.post(url, body).subscribe({
        next: () => this.cargarListaProfesores(),
        error: () => alert('Error: Ese DNI ya está registrado.')
      });
    }
  }

  cargarDatosEdicion(profe: any) { this.docenteEditando = profe; }
  cancelarEdicion() { this.docenteEditando = null; }

  // ─── CORRECCIÓN: Manejo de error al eliminar docente con cursos asignados ───
  eliminarProfesor(id: number) {
    if (confirm('¿Seguro que deseas eliminar a este docente?')) {
      this.http.delete(`http://localhost:3000/api/admin/docentes/${id}`).subscribe({
        next: () => this.cargarListaProfesores(),
        error: (err) => {
          // El servidor devuelve 409 (Conflict) o 500 cuando el docente
          // tiene cursos asignados y la BD bloquea el DELETE por FK.
          if (err.status === 409 || err.status === 500) {
            alert(
              'No se puede eliminar este docente porque tiene cursos asignados a un aula.\n\n' +
              'Solución: Ve a "Aulas / Secciones", abre el aula correspondiente y usa el botón "Quitar" ' +
              'para remover todos sus cursos. Luego podrás eliminarlo sin problema.'
            );
          } else {
            alert('Error inesperado al intentar eliminar al docente. Intente nuevamente.');
          }
        }
      });
    }
  }

  cargarSecciones() {
    this.http.get<any[]>('http://localhost:3000/api/secciones').subscribe({
      next: (s) => this.secciones.set(s)
    });
  }

  guardarSeccion() {
    if (this.guardandoSeccion) return;
    if (!this.formGrado() || !this.formLetra()) return alert('Complete el grado y la letra de la sección.');

    this.guardandoSeccion = true;
    const payload = { grado: this.formGrado(), letra: this.formLetra().toUpperCase(), nivel: 'Secundaria' };

    if (this.seccionEditando) {
      this.http.put(`http://localhost:3000/api/secciones/${this.seccionEditando.id_seccion}`, payload).subscribe({
        next: () => { this.cancelarEdicionSeccion(); this.cargarSecciones(); this.guardandoSeccion = false; },
        error: () => { alert('Error al actualizar la sección.'); this.guardandoSeccion = false; }
      });
    } else {
      this.http.post('http://localhost:3000/api/secciones', payload).subscribe({
        next: () => { this.formGrado.set(''); this.formLetra.set(''); this.cargarSecciones(); this.guardandoSeccion = false; },
        error: () => { alert('Error al crear la sección.'); this.guardandoSeccion = false; }
      });
    }
  }

  editarSeccion(s: any) { this.seccionEditando = s; this.formGrado.set(s.grado); this.formLetra.set(s.letra); }
  cancelarEdicionSeccion() { this.seccionEditando = null; this.formGrado.set(''); this.formLetra.set(''); }

  eliminarSeccion(id: number) {
    if (confirm('¿Está seguro de eliminar esta sección? Se perderán los datos asociados.')) {
      this.http.delete(`http://localhost:3000/api/secciones/${id}`).subscribe({ next: () => this.cargarSecciones() });
    }
  }

  abrirSeccion(seccion: any) {
    this.seccionActiva = seccion;
    this.seccionSeleccionada = seccion.id_seccion;
    this.verAlumnosDeSeccion();
    this.cargarAsignacionesDeSeccion();
  }

  volverATarjetas() {
    this.seccionActiva = null;
    this.seccionSeleccionada = '';
    this.listaAlumnosVista.set([]);
    this.archivoSeleccionado = null;
  }

  cargarAsignacionesDeSeccion() {
    this.http.get<any[]>(`http://localhost:3000/api/admin/horarios/${this.seccionSeleccionada}`).subscribe({
      next: (data) => this.horariosCargados.set(data)
    });
  }

  asignarCurso() {
    if (!this.profesorParaAsignar() || !this.cursoParaAsignar()) {
      return alert('Elija un profesor y escriba el nombre del curso.');
    }
    const payload = {
      id_usuario: this.profesorParaAsignar(),
      id_seccion: this.seccionSeleccionada,
      curso: this.cursoParaAsignar()
    };
    this.http.post('http://localhost:3000/api/asignar-salon', payload).subscribe({
      next: () => {
        this.cursoParaAsignar.set('');
        this.cargarAsignacionesDeSeccion();
      },
      error: () => alert('Error al asignar el curso.')
    });
  }

  quitarAsignacion(id: number) {
    if (confirm('¿Quitar este curso del aula?')) {
      this.http.delete(`http://localhost:3000/api/asignar-salon/${id}`).subscribe({
        next: () => this.cargarAsignacionesDeSeccion()
      });
    }
  }

  onFileSelected(event: any) {
    const file = event.target.files[0];
    if (file) this.archivoSeleccionado = file;
  }

  verAlumnosDeSeccion() {
    if (!this.seccionSeleccionada) return;
    this.http.get<any[]>(`http://localhost:3000/api/estudiantes/${this.seccionSeleccionada}`).subscribe({
      next: (alumnos) => this.listaAlumnosVista.set(alumnos)
    });
  }

  subirLista(fileInput: any) {
    if (!this.archivoSeleccionado || !this.seccionSeleccionada) return alert('Seleccione un archivo Excel.');
    const formData = new FormData();
    formData.append('archivo', this.archivoSeleccionado);
    formData.append('id_seccion', this.seccionSeleccionada);
    this.http.post('http://localhost:3000/api/importar-excel', formData).subscribe({
      next: () => {
        alert('Lista cargada con éxito');
        this.archivoSeleccionado = null;
        fileInput.value = '';
        this.verAlumnosDeSeccion();
      },
      error: () => alert('Error al procesar el archivo.')
    });
  }

  vaciarSeccion() {
    if (confirm('¿Está seguro de eliminar a TODOS los alumnos de esta sección?')) {
      this.http.delete(`http://localhost:3000/api/estudiantes/seccion/${this.seccionSeleccionada}`).subscribe({
        next: () => {
          alert('Sección vaciada correctamente');
          this.verAlumnosDeSeccion();
        }
      });
    }
  }

  descargarConsolidadoAula() {
    const doc = new jsPDF();
    const aula = `${this.seccionActiva.grado} "${this.seccionActiva.letra}"`;

    doc.setFontSize(16);
    doc.text(`Consolidado de Matrícula - Aula ${aula}`, 14, 20);
    doc.setFontSize(10);
    doc.text(`Generado el: ${new Date().toLocaleString()}`, 14, 28);

    const body = this.listaAlumnosVista().map(a => [
      a.codigo_estudiante,
      a.dni_estudiante || 'Sin DNI',
      `${a.apellidos} ${a.nombres}`,
      a.telefono_apoderado || 'Sin registro'
    ]);

    autoTable(doc, {
      startY: 35,
      head: [['Cod. Sistema', 'DNI', 'Apellidos y Nombres', 'Cel. Apoderado']],
      body: body,
      headStyles: { fillColor: [44, 62, 80] }
    });

    doc.save(`Nomina_Alumnos_${aula}.pdf`);
  }

  abrirFormNuevoEstudiante() {
    this.estudianteEditando = null;
    this.formEstNroOrden.set(this.listaAlumnosVista().length + 1);
    this.formEstDni.set('');
    this.formEstNombres.set('');
    this.formEstApellidos.set('');
    this.formEstNombreTutor.set('');
    this.formEstApellidoTutor.set('');
    this.formEstCorreoTutor.set('');
    this.formEstTelefonoApoderado.set('');
    this.formEstCodigo.set('');
    this.mostrarFormEstudiante.set(true);
  }

  abrirFormEditarEstudiante(est: any) {
    this.estudianteEditando = est;
    this.formEstNroOrden.set(est.nro_orden || 1);
    this.formEstDni.set(est.dni_estudiante || '');
    this.formEstNombres.set(est.nombres || '');
    this.formEstApellidos.set(est.apellidos || '');
    this.formEstNombreTutor.set(est.nombre_tutor || '');
    this.formEstApellidoTutor.set(est.apellido_tutor || '');
    this.formEstCorreoTutor.set(est.correo_tutor || '');
    this.formEstTelefonoApoderado.set(est.telefono_apoderado || '');
    this.formEstCodigo.set(est.codigo_estudiante || '');
    this.mostrarFormEstudiante.set(true);
  }

  cancelarFormEstudiante() {
    this.mostrarFormEstudiante.set(false);
    this.estudianteEditando = null;
  }

  guardarEstudiante() {
    if (!this.formEstDni() || !this.formEstNombres() || !this.formEstApellidos()) {
      return alert('Complete los campos obligatorios: DNI, Nombres y Apellidos.');
    }

    const payload = {
      nro_orden: this.formEstNroOrden(),
      dni: this.formEstDni(),
      nombres: this.formEstNombres(),
      apellidos: this.formEstApellidos(),
      nombre_tutor: this.formEstNombreTutor(),
      apellido_tutor: this.formEstApellidoTutor(),
      correo_tutor: this.formEstCorreoTutor(),
      telefono_apoderado: this.formEstTelefonoApoderado(),
      codigo_estudiante: this.formEstCodigo(),
      id_seccion: this.seccionSeleccionada
    };

    if (this.estudianteEditando) {
      // Editar estudiante
      const url = `http://localhost:3000/api/estudiantes/${this.estudianteEditando.id_estudiante}`;
      this.http.put(url, payload).subscribe({
        next: () => {
          this.mostrarFormEstudiante.set(false);
          this.estudianteEditando = null;
          this.verAlumnosDeSeccion();
          alert('Estudiante actualizado exitosamente');
        },
        error: (err) => {
          console.error(err);
          alert('Error al actualizar el estudiante.');
        }
      });
    } else {
      // Registrar nuevo estudiante
      const url = 'http://localhost:3000/api/estudiantes';
      this.http.post(url, payload).subscribe({
        next: () => {
          this.mostrarFormEstudiante.set(false);
          this.verAlumnosDeSeccion();
          alert('Estudiante registrado exitosamente');
        },
        error: (err) => {
          console.error(err);
          alert('Error al registrar el estudiante. Posible DNI duplicado.');
        }
      });
    }
  }

  eliminarEstudiante(id: number) {
    if (confirm('¿Está seguro de eliminar a este estudiante? Se perderán también sus asistencias asociadas.')) {
      this.http.delete(`http://localhost:3000/api/estudiantes/${id}`).subscribe({
        next: () => {
          alert('Estudiante eliminado con éxito');
          this.verAlumnosDeSeccion();
        },
        error: (err) => {
          console.error(err);
          alert('Error al eliminar el estudiante.');
        }
      });
    }
  }

  cerrarSesion() {
    localStorage.removeItem('adminMariscal');
    sessionStorage.removeItem('vistaAdmin');
    this.router.navigate(['/']);
  }
}