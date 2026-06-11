import { Routes } from '@angular/router';
import { AdminComponent } from './componentes/admin/admin.component';
import { PanelAsistenciaComponent } from './componentes/panel-asistencia/panel-asistencia.component';
// Importamos tu componente de login
import { LoginComponent } from './componentes/login/login.component';

export const routes: Routes = [
  // Cuando la ruta esté vacía (localhost:4200), cargamos el Login
  { path: '', component: LoginComponent },

  // Las rutas protegidas
  { path: 'admin', component: AdminComponent },
  { path: 'docente', component: PanelAsistenciaComponent }
];