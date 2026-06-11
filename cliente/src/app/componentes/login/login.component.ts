import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent {
  tipoAcceso: 'docente' | 'admin' = 'docente';

  dni = '';
  password = '';
  mensajeError = signal('');

  http = inject(HttpClient);
  router = inject(Router);

  cambiarAcceso(tipo: 'docente' | 'admin') {
    this.tipoAcceso = tipo;
    this.dni = '';
    this.password = '';
    this.mensajeError.set('');
  }

  ingresar() {
    this.mensajeError.set('');

    if (!this.dni || !this.password) {
      this.mensajeError.set('Por favor, complete todos los campos.');
      return;
    }

    // Preparamos los datos para la nueva ruta maestra
    const credenciales = {
      dni: this.dni,
      contrasena: this.password
    };

    // Apuntamos a la nueva ruta unificada de usuarios
    this.http.post('http://localhost:3000/api/login', credenciales).subscribe({
      next: (respuesta: any) => {
        if (respuesta.ok) {
          const usuarioDb = respuesta.usuario;

          // Validamos que el rol coincida con la pestaña seleccionada
          if (this.tipoAcceso === 'admin' && usuarioDb.rol !== 'admin') {
            return this.mensajeError.set('Esta cuenta no tiene permisos de administrador.');
          }
          if (this.tipoAcceso === 'docente' && usuarioDb.rol !== 'docente') {
            return this.mensajeError.set('Esta cuenta no tiene permisos de docente.');
          }

          // Redirigimos guardando la sesión correcta
          if (usuarioDb.rol === 'admin') {
            localStorage.setItem('adminMariscal', 'true');
            this.router.navigate(['/admin']);
          } else {
            localStorage.setItem('docenteMariscal', JSON.stringify(usuarioDb));
            this.router.navigate(['/docente']);
          }
        }
      },
      error: () => {
        this.mensajeError.set('Credenciales incorrectas. Verifique sus datos en el sistema.');
      }
    });
  }
}