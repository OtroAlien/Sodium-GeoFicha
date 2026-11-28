export const PERMISSIONS = {
  'dashboard.view': 'Ver inicio y novedades del día',
  'attendance.view': 'Ver asistencia en vivo',
  'incidents.view': 'Ver incidencias',
  'incidents.manage': 'Gestionar y resolver incidencias',
  'employees.view': 'Ver empleados',
  'employees.edit': 'Editar empleados',
  'shifts.view': 'Ver turnos',
  'shifts.manage': 'Crear y asignar turnos',
  'clock.view': 'Ver fichajes',
  'clock.correct': 'Corregir y validar fichajes',
  'checks.view': 'Ver controles de presencia',
  'checks.run': 'Ejecutar controles de presencia',
  'sites.view': 'Ver sedes y geocercas',
  'sites.manage': 'Configurar sedes y geocercas',
  'requests.view': 'Ver licencias y solicitudes',
  'requests.review': 'Aprobar o rechazar solicitudes',
  'reports.view': 'Ver reportes',
  'reports.export': 'Exportar reportes',
  'notifications.view': 'Recibir notificaciones',
  'evidence.view': 'Ver evidencias de fichaje',
  'settings.view': 'Ver configuración',
  'settings.manage': 'Modificar configuración y reglas',
  'users.manage': 'Administrar usuarios, roles y permisos',
  'audit.view': 'Consultar bitácora de auditoría',
  'demo.run': 'Usar simulador de demostración',
  'kiosk.use': 'Abrir modo kiosco',
  'self.use': 'Usar la app de empleado',
} as const;

export type Permission = keyof typeof PERMISSIONS;

const ALL = Object.keys(PERMISSIONS) as Permission[];

export const DEFAULT_ROLES: { key: string; name: string; description: string; permissions: Permission[] }[] = [
  {
    key: 'ADMIN',
    name: 'Administrador',
    description: 'Configura la empresa, sedes, usuarios, reglas y permisos.',
    permissions: ALL,
  },
  {
    key: 'RRHH',
    name: 'Recursos Humanos',
    description: 'Gestiona asistencia, incidencias, licencias, correcciones y reportes de toda la organización.',
    permissions: ALL.filter((p) => !['users.manage', 'sites.manage'].includes(p)),
  },
  {
    key: 'SUPERVISOR',
    name: 'Supervisor',
    description: 'Ve y gestiona el equipo de los sectores que tiene asignados.',
    permissions: [
      'dashboard.view', 'attendance.view', 'incidents.view', 'incidents.manage', 'employees.view', 'shifts.view',
      'clock.view', 'checks.view', 'checks.run', 'sites.view', 'requests.view', 'requests.review', 'reports.view',
      'notifications.view', 'evidence.view', 'self.use',
    ],
  },
  {
    key: 'EMPLEADO',
    name: 'Empleado',
    description: 'Ficha, responde controles y consulta su propia información.',
    permissions: ['self.use'],
  },
];
