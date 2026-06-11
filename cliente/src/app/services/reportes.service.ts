import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class ReportesService {
  private baseUrl = 'http://localhost:3000/api/reportes';

  constructor(private http: HttpClient) {}

  downloadReport(
    tipo: string,
    idSeccion: string,
    idHorario: string,
    fechaInicio: string,
    fechaFin: string,
    idEstudiante?: string
  ): Observable<Blob> {
    let params = new HttpParams()
      .set('tipo', tipo)
      .set('id_seccion', idSeccion)
      .set('id_horario', idHorario)
      .set('fecha_inicio', fechaInicio)
      .set('fecha_fin', fechaFin);

    if (idEstudiante) {
      params = params.set('id_estudiante', idEstudiante);
    }

    return this.http.get(`${this.baseUrl}/descargar`, {
      params,
      responseType: 'blob'
    });
  }
}
