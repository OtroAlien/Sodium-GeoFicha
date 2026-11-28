export type Tone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral' | 'violet';

export const attendanceStatus: Record<string, { label: string; tone: Tone }> = {
  PROGRAMADO: { label: 'Aún no comienza', tone: 'neutral' },
  NO_LLEGO: { label: 'Todavía no llegó', tone: 'warn' },
  PRESENTE: { label: 'Presente', tone: 'ok' },
  TARDE: { label: 'Llegó tarde', tone: 'warn' },
  AUSENTE: { label: 'Ausente', tone: 'danger' },
  FUERA_DE_SEDE: { label: 'Fuera de sede', tone: 'danger' },
  CONTROL_PENDIENTE: { label: 'Control pendiente', tone: 'info' },
  CONTROL_INCUMPLIDO: { label: 'Control no respondido', tone: 'danger' },
  SOSPECHOSO: { label: 'Fichaje sospechoso', tone: 'violet' },
  INCOMPLETO: { label: 'Fichaje incompleto', tone: 'warn' },
  LICENCIA: { label: 'En licencia', tone: 'info' },
  SALIDA_REGISTRADA: { label: 'Salida registrada', tone: 'neutral' },
};

export const incidentType: Record<string, string> = {
  AUSENCIA: 'Ausencia',
  TARDANZA: 'Tardanza',
  FICHAJE_INCOMPLETO: 'Fichaje incompleto',
  FICHAJE_DUPLICADO: 'Fichaje duplicado',
  FUERA_DE_GEOCERCA: 'Fuera de sede',
  GPS_SOSPECHOSO: 'GPS sospechoso',
  FICHAJE_SOSPECHOSO: 'Fichaje sospechoso',
  CONTROL_NO_RESPONDIDO: 'Control no respondido',
  SALIDA_ANTICIPADA: 'Salida anticipada',
  HORAS_EXTRA: 'Horas extra',
  ERROR_RECONOCIMIENTO: 'Reconocimiento facial',
  ERROR_UBICACION: 'Error de ubicación',
  DISPOSITIVO_NO_VALIDO: 'Dispositivo no válido',
  MANUAL: 'Incidencia manual',
};

export const incidentStatus: Record<string, { label: string; tone: Tone }> = {
  NUEVA: { label: 'Nueva', tone: 'info' },
  PENDIENTE_REVISION: { label: 'Pendiente de revisión', tone: 'warn' },
  EN_REVISION: { label: 'En revisión', tone: 'warn' },
  ESPERANDO_EMPLEADO: { label: 'Esperando al empleado', tone: 'neutral' },
  JUSTIFICADA: { label: 'Justificada', tone: 'ok' },
  APROBADA: { label: 'Aprobada', tone: 'ok' },
  RECHAZADA: { label: 'Rechazada', tone: 'neutral' },
  RESUELTA: { label: 'Resuelta', tone: 'ok' },
  CERRADA: { label: 'Cerrada', tone: 'neutral' },
};
export const OPEN_INCIDENT = ['NUEVA', 'PENDIENTE_REVISION', 'EN_REVISION', 'ESPERANDO_EMPLEADO'];

export const severity: Record<string, string> = { URGENTE: 'Urgente', ALTA: 'Alta', ATENCION: 'Atención', INFORMATIVA: 'Informativa' };

export const clockStatus: Record<string, { label: string; tone: Tone }> = {
  CORRECTO: { label: 'Correcto', tone: 'ok' },
  APROBADO: { label: 'Aprobado', tone: 'ok' },
  PENDIENTE: { label: 'Pendiente', tone: 'warn' },
  A_REVISAR: { label: 'A revisar', tone: 'warn' },
  SOSPECHOSO: { label: 'Sospechoso', tone: 'violet' },
  RECHAZADO: { label: 'Rechazado', tone: 'danger' },
  CORREGIDO: { label: 'Corregido', tone: 'info' },
};

export const geofence: Record<string, { label: string; tone: Tone }> = {
  DENTRO: { label: 'Dentro de sede', tone: 'ok' },
  FUERA: { label: 'Fuera de sede', tone: 'danger' },
  IMPRECISA: { label: 'Ubicación imprecisa', tone: 'warn' },
  SOSPECHOSA: { label: 'Ubicación sospechosa', tone: 'violet' },
  NO_DISPONIBLE: { label: 'Sin ubicación', tone: 'neutral' },
};

export const bio: Record<string, { label: string; tone: Tone }> = {
  APROBADO: { label: 'Verificado', tone: 'ok' },
  FALLIDO: { label: 'No coincide', tone: 'warn' },
  SOSPECHOSO: { label: 'Sospechoso', tone: 'violet' },
  NO_REALIZADO: { label: 'No realizado', tone: 'neutral' },
};

export const checkStatus: Record<string, { label: string; tone: Tone }> = {
  PENDIENTE: { label: 'Esperando respuesta', tone: 'info' },
  RESPONDIDO: { label: 'Respondido', tone: 'ok' },
  NO_RESPONDIDO: { label: 'No respondido', tone: 'danger' },
  FUERA_DE_SEDE: { label: 'Fuera de sede', tone: 'danger' },
  FALLIDO: { label: 'Validación fallida', tone: 'warn' },
  CANCELADO: { label: 'Cancelado', tone: 'neutral' },
};

export const requestType: Record<string, string> = {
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
export const requestStatus: Record<string, { label: string; tone: Tone }> = {
  PENDIENTE: { label: 'Pendiente', tone: 'warn' },
  APROBADA: { label: 'Aprobada', tone: 'ok' },
  RECHAZADA: { label: 'Rechazada', tone: 'danger' },
  REQUIERE_INFO: { label: 'Requiere información', tone: 'info' },
};

export const employeeType: Record<string, string> = {
  MEDICO: 'Médicos',
  ENFERMERIA: 'Enfermería',
  ADMINISTRATIVO: 'Administrativos',
  TECNICO: 'Técnicos',
  LIMPIEZA: 'Limpieza',
  SEGURIDAD: 'Seguridad',
  MANTENIMIENTO: 'Mantenimiento',
  RRHH: 'Recursos Humanos',
  DIRECCION: 'Dirección',
};
export const employeeStatus: Record<string, { label: string; tone: Tone }> = {
  ACTIVO: { label: 'Activo', tone: 'ok' },
  LICENCIA: { label: 'En licencia', tone: 'info' },
  SUSPENDIDO: { label: 'Suspendido', tone: 'warn' },
  BAJA: { label: 'Baja', tone: 'neutral' },
};

export const shiftType: Record<string, string> = {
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

export const channel: Record<string, string> = { INTERNA: 'Interna', PUSH: 'Push', EMAIL: 'Email', WHATSAPP: 'WhatsApp' };
export const delivery: Record<string, { label: string; tone: Tone }> = {
  ENTREGADA: { label: 'Entregada', tone: 'ok' },
  SIMULADA: { label: 'Simulada', tone: 'violet' },
  NO_CONFIGURADA: { label: 'No configurada', tone: 'neutral' },
  FALLIDA: { label: 'Fallida', tone: 'danger' },
};

export const roleLabel: Record<string, string> = { ADMIN: 'Administrador', RRHH: 'Recursos Humanos', SUPERVISOR: 'Supervisor', EMPLEADO: 'Empleado' };
