// Etiquetas en español para enums (usadas en exportaciones y mensajes generados por el servidor).
export const incidentTypeLabel: Record<string, string> = {
  AUSENCIA: 'Ausencia',
  TARDANZA: 'Tardanza',
  FICHAJE_INCOMPLETO: 'Fichaje incompleto',
  FICHAJE_DUPLICADO: 'Fichaje duplicado',
  FUERA_DE_GEOCERCA: 'Fichaje fuera de sede',
  GPS_SOSPECHOSO: 'GPS sospechoso',
  FICHAJE_SOSPECHOSO: 'Fichaje sospechoso',
  CONTROL_NO_RESPONDIDO: 'Control de presencia no respondido',
  SALIDA_ANTICIPADA: 'Salida anticipada',
  HORAS_EXTRA: 'Horas extra',
  ERROR_RECONOCIMIENTO: 'Error de reconocimiento facial',
  ERROR_UBICACION: 'Error de ubicación',
  DISPOSITIVO_NO_VALIDO: 'Dispositivo no válido',
  MANUAL: 'Incidencia manual',
};

export const incidentStatusLabel: Record<string, string> = {
  NUEVA: 'Nueva',
  PENDIENTE_REVISION: 'Pendiente de revisión',
  EN_REVISION: 'En revisión',
  ESPERANDO_EMPLEADO: 'Esperando al empleado',
  JUSTIFICADA: 'Justificada',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
  RESUELTA: 'Resuelta',
  CERRADA: 'Cerrada',
};

export const attendanceStatusLabel: Record<string, string> = {
  PROGRAMADO: 'Aún no comienza',
  PRESENTE: 'Presente',
  TARDE: 'Tarde',
  AUSENTE: 'Ausente',
  FUERA_DE_SEDE: 'Fuera de sede',
  CONTROL_PENDIENTE: 'Control pendiente',
  CONTROL_INCUMPLIDO: 'Control no respondido',
  SOSPECHOSO: 'Fichaje sospechoso',
  INCOMPLETO: 'Fichaje incompleto',
  LICENCIA: 'En licencia',
  SALIDA_REGISTRADA: 'Salida registrada',
};

export const requestTypeLabel: Record<string, string> = {
  LICENCIA: 'Licencia',
  ENFERMEDAD: 'Enfermedad',
  VACACIONES: 'Vacaciones',
  AUSENCIA_JUSTIFICADA: 'Ausencia justificada',
  PERMISO: 'Permiso',
  CAMBIO_TURNO: 'Cambio de turno',
  CORRECCION_FICHAJE: 'Corrección de fichaje',
  JUSTIFICACION: 'Justificación',
  OTRA: 'Otra',
};

export const requestStatusLabel: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
  REQUIERE_INFO: 'Requiere información',
};

export const clockStatusLabel: Record<string, string> = {
  CORRECTO: 'Correcto',
  APROBADO: 'Aprobado',
  PENDIENTE: 'Pendiente',
  A_REVISAR: 'A revisar',
  SOSPECHOSO: 'Sospechoso',
  RECHAZADO: 'Rechazado',
  CORREGIDO: 'Corregido',
};

export const severityLabel: Record<string, string> = {
  INFORMATIVA: 'Informativa',
  ATENCION: 'Atención',
  ALTA: 'Alta',
  URGENTE: 'Urgente',
};

export const employeeTypeLabel: Record<string, string> = {
  MEDICO: 'Médico/a',
  ENFERMERIA: 'Enfermería',
  ADMINISTRATIVO: 'Administrativo/a',
  TECNICO: 'Técnico/a',
  LIMPIEZA: 'Limpieza',
  SEGURIDAD: 'Seguridad',
  MANTENIMIENTO: 'Mantenimiento',
  RRHH: 'Recursos Humanos',
  DIRECCION: 'Dirección',
};

export const shiftTypeLabel: Record<string, string> = {
  MANANA: 'Mañana',
  TARDE: 'Tarde',
  NOCHE: 'Noche',
  ROTATIVO: 'Rotativo',
  GUARDIA_12: 'Guardia 12 h',
  GUARDIA_24: 'Guardia 24 h',
  FIN_DE_SEMANA: 'Fin de semana',
  FERIADO: 'Feriado',
  ESPECIAL: 'Especial',
};

export const incidentCode = (n: number) => `INC-${String(n).padStart(4, '0')}`;
