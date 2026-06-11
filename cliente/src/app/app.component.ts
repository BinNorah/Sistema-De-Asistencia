import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router'; // <-- ¡ESTA ES LA LÍNEA QUE FALTA!

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet], // <-- ¡AQUÍ TAMBIÉN DEBE ESTAR!
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent { }
