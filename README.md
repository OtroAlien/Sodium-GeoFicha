# Sodium GeoFicha

Control de asistencia para organizaciones con personal por turnos: fichaje con verificación de identidad y ubicación, controles de presencia durante el turno, detección de fichajes sospechosos y una bandeja de incidencias para que Recursos Humanos y los supervisores resuelvan cada situación.

Este repositorio contiene una **demo funcional** preparada para un hospital ficticio (*Hospital Modelo Santa Clara*). La arquitectura ya es multiempresa: el mismo sistema puede atender a otras instituciones con sus propias sedes, sectores, turnos y reglas.

> **Todo es ficticio.** Nombres, DNI, direcciones y coordenadas son inventados. La verificación facial, la prueba de vida y los avisos por push, email y WhatsApp están **simulados**: no se procesan imágenes reales ni se envían mensajes. Cada simulación aparece marcada en pantalla.

---

## Qué incluye

| Área | Qué se puede hacer |
| --- | --- |
| **Inicio** | Resumen de la jornada en tiempo real: programados, presentes, ausentes, tardanzas, fichajes incompletos, fuera de sede, controles pendientes, “Requieren atención” y estado por sector. |
| **Asistencia en vivo** | Quién está, quién llegó tarde, quién no llegó y quién tiene alertas, con filtros por sede, sector y estado y un mapa esquemático de sedes. |
| **Incidencias** | Bandeja con prioridad (urgente, alta, atención). Justificar, aprobar, pedir explicación, contactar, escalar, resolver, descartar o reabrir, con historial de cada paso. |
| **Fichajes** | Cada registro con ubicación, distancia a la sede, resultado facial, dispositivo y puntaje de riesgo. Corrección auditada: **el valor original nunca se sobrescribe**. |
| **Controles de presencia** | Controles automáticos aleatorios durante el turno y controles manuales. Si el empleado no responde, se genera la incidencia y se avisa al supervisor. |
| **Turnos** | Plantillas (mañana, tarde, noche, rotativos, guardias de 12 y 24 h, fin de semana, feriados), calendario por semana, día o mes, turnos sin cubrir y reemplazos. |
| **Empleados** | Ficha completa: datos laborales, turnos, fichajes, incidencias, controles, solicitudes, enrolamiento facial y línea de tiempo. |
| **Sedes y geocercas** | Radio autorizado editable, redes Wi-Fi y balizas como señales auxiliares. |
| **Solicitudes** | Licencias, vacaciones, justificaciones y pedidos de corrección; aprobación por RRHH y respuesta al empleado. |
| **Reportes** | Asistencia, puntualidad, ausencias, incidencias, horas extra y **novedades para liquidación de sueldos**, con exportación a Excel y CSV. |
| **Notificaciones** | Avisos internos según reglas configurables (a quién y por qué canal). |
| **Configuración** | Tolerancias, reglas de alerta, controles de presencia, canales, integraciones, privacidad, usuarios, roles y permisos, feriados. |
| **Auditoría** | Quién hizo qué y cuándo, con valores anteriores y nuevos. Incluye cada acceso a fotos de fichaje y cada exportación. |
| **App del empleado** (`/app`) | Web mobile-first: fichar entrada/salida, responder controles, ver historial, justificar incidencias y pedir licencias. |
| **Modo kiosco** (`/kiosco`) | Tablet fija para sectores donde no se usa el celular: legajo o DNI + verificación facial. |
| **Simulador** (`/simulador`) | Genera en vivo los escenarios de la demo: fichaje correcto, tardanza, ausencia, fuera de sede, GPS falso, foto sospechosa, control no respondido, control respondido, control desde fuera y salida anticipada. |

El sistema **no toma decisiones disciplinarias**: detecta, avisa y deja todo listo para que una persona revise.

---

## Usuarios de demostración

Contraseña para todos: `demo1234` (se puede cambiar con `SEED_DEMO_PASSWORD`).

| Usuario | Persona | Rol | Ve |
| --- | --- | --- | --- |
| `rrhh@hospital.demo` | Laura Giménez | Recursos Humanos | Toda la institución |
| `supervisora@hospital.demo` | Claudia Romero | Supervisora | Enfermería UTI, Clínica Médica, Pediatría y Quirófano |
| `admin@hospital.demo` | Sergio Paz | Administrador | Todo, incluida la configuración |
| `enfermero@hospital.demo` | Lucas Fernández | Empleado | Solo la app del empleado |
| `guardia@`, `administracion@`, `laboratorio@`, `servicios@`, `cap@hospital.demo` | Otros supervisores | Supervisor | Sus sectores |
| `admin@minera.demo` | — | Administrador de una segunda empresa | Demuestra el aislamiento entre empresas |

Desde el menú de perfil se puede cambiar de usuario sin cerrar sesión (solo en modo demo).

### Casos preparados para hoy

Los datos se generan **en relación con la hora actual**, así que siempre hay una jornada en curso:

- **Ausencias:** María López y Roberto Díaz (UTI).
- **Tardanzas:** Juan Pérez (27 min) y Esteban Ruiz (28 min).
- **Fichajes incompletos:** Gabriela Torres y Diego Morales.
- **Fuera de sede:** Natalia Herrera. **GPS falso:** Federico Castro.
- **Control no respondido:** Ramón Aguirre. **Control respondido:** Sofía Ramírez.
- **Salida anticipada:** Hernán Silva. **Horas extra para aprobar:** Paula Navarro.
- **En licencia:** Andrea Molina. **Fichaje duplicado:** Oscar Medina. **Rostro no coincide:** Valeria Rojas.
- **Justificación pendiente:** Carlos Gómez. **Caso ya resuelto:** Mariana Ortiz.

Además hay dos semanas de historial (≈1.700 turnos) para que los reportes tengan contenido.

### Recorrido sugerido (10 minutos)

1. Entrar como **RRHH** → Inicio: revisar los números del día y “Requieren atención”.
2. Abrir la ausencia de **María López** → *Justificar ausencia*.
3. Abrir el fichaje incompleto de **Gabriela Torres** → *Corregir fichaje* (el original queda guardado).
4. Revisar **Natalia Herrera** (fuera de sede) y **Federico Castro** (GPS falso): mapa, señales de riesgo y evidencia.
5. **Simulador** → *Control no respondido*: aparece la incidencia y a quién se avisó → *Ver como supervisora*.
6. Como supervisora, *Marcar como resuelta*.
7. **Empleados** → ver la línea de tiempo de la persona.
8. **Turnos** → semana del sector, turnos sin cubrir y reemplazos.
9. **Reportes** → *Liquidación de sueldos* → exportar a Excel.
10. **Auditoría** → todo lo anterior quedó registrado.

Para volver al estado inicial: **Simulador → Reiniciar datos de demo**.

---

## Tecnología

- **Front:** React 18 + TypeScript + Vite, React Router, TanStack Query, Lucide. Sistema de diseño propio en CSS, sin dependencias de UI pesadas.
- **API:** Node 20 + Express + TypeScript, validación con Zod, sesiones JWT en cookie `httpOnly` (también acepta `Authorization: Bearer` para una futura app nativa).
- **Base de datos:** PostgreSQL con Prisma (migraciones versionadas en `server/prisma/migrations`).
- **Exportación:** ExcelJS (XLSX) y CSV con `;` y BOM para que Excel en español lo abra bien.

```
├── client/            Front (panel de gestión, app del empleado y kiosco)
│   └── src/
│       ├── pages/     Una pantalla por archivo
│       ├── components/
│       └── lib/       API, sesión, formato y etiquetas
├── server/
│   ├── prisma/        Esquema y migraciones
│   └── src/
│       ├── routes/    Endpoints REST por módulo
│       ├── services/  Reglas de negocio: fichaje, geocerca, riesgo, controles, incidencias, notificaciones, auditoría
│       ├── seed/      Datos de demostración
│       └── index.ts   Servidor (sirve también el front compilado)
├── railway.json       Configuración para Railway (no desplegado)
└── package.json       Scripts de la raíz
```

### Decisiones de diseño

- **Multiempresa desde el inicio:** todas las tablas llevan `companyId` y cada consulta se filtra por la empresa de la sesión. Los supervisores solo ven sus sectores.
- **Permisos por rol** configurables desde la pantalla de configuración (Administrador conserva siempre todos).
- **Proveedor biométrico intercambiable:** `server/src/services/biometrics.ts` define la interfaz; hoy usa un proveedor simulado y está preparado para Amazon Rekognition Face Liveness.
- **Motor de riesgo** (`services/risk.ts`): suma señales con peso (app de ubicación falsa, root, emulador, salto imposible, baja precisión, fuera de geocerca, dispositivo nuevo, rostro dudoso…) en un puntaje de 0 a 100. Desde el umbral configurable, el fichaje pasa a revisión humana.
- **Motor periódico** (`services/engine.ts`, cada 60 s): detecta ausencias, controles vencidos y fichajes incompletos sin duplicar incidencias.
- **Evidencias privadas:** las fotos nunca son públicas; se sirven a través de la API, con permiso y registro de cada acceso, y tienen vencimiento según la política de retención.
- **Notificaciones honestas:** el canal interno funciona; push, email y WhatsApp se registran como `SIMULADA` hasta configurar un proveedor real.

---

## Instalación local

Requisitos: **Node 20+** y **PostgreSQL 14+**.

```bash
# 1. Dependencias (instala raíz, server y client)
npm install

# 2. Variables de entorno
cp server/.env.example server/.env
#    Completar DATABASE_URL y JWT_SECRET

# 3. Crear las tablas
npm run db:migrate

# 4. Cargar los datos de demostración (se puede repetir cuando se quiera)
npm run db:seed

# 5. Levantar en modo desarrollo (dos terminales)
npm run dev:api     # API en http://localhost:4000
npm run dev:web     # Front en http://localhost:5173 (redirige /api a la API)
```

Para probar la versión compilada como en producción:

```bash
npm run build
npm start           # aplica migraciones y sirve front + API en http://localhost:4000
```

### Variables de entorno

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `DATABASE_URL` | Sí | Conexión a PostgreSQL. |
| `JWT_SECRET` | Sí en producción | Secreto para firmar sesiones. Usar un valor largo y aleatorio. |
| `PORT` | No | Puerto de la API (Railway lo define solo). |
| `SESSION_HOURS` | No | Duración de la sesión (12 por defecto). |
| `CORS_ORIGIN` | No | Origen del front en desarrollo. |
| `DEMO_TOOLS` | No | `true` habilita simulador, reinicio y selectores de simulación. **Poner `false` con clientes reales.** |
| `DEMO_LIVE` | No | `true` genera fichajes normales automáticamente para que la demo se vea viva. |
| `SEED_IF_EMPTY` | No | `true` carga la demo si la base está vacía al arrancar. |
| `SEED_DEMO_PASSWORD` | No | Contraseña de los usuarios de demo. |
| `ENGINE_INTERVAL_SECONDS` | No | Frecuencia del motor de detección (60 por defecto). |

---

## Despliegue futuro en Railway

> **No está desplegado.** Estos pasos quedan documentados para cuando se autorice.

1. Crear un proyecto en Railway y agregar un servicio **PostgreSQL**.
2. Agregar un servicio desde este repositorio. Railway toma `railway.json`:
   - build: `npm run build` (la instalación corre `postinstall`, que instala `server` y `client`);
   - start: `npm start` (aplica `prisma migrate deploy` y levanta el servidor);
   - healthcheck: `/api/health`.
3. Variables del servicio: `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `JWT_SECRET` (aleatorio), `NODE_ENV=production`, y las de demo según corresponda.
4. Con `SEED_IF_EMPTY=true`, el primer arranque carga los datos de demostración.

Un solo servicio sirve el front compilado y la API bajo el mismo dominio, así que no hace falta configurar CORS en producción.

---

## Privacidad y seguridad

- La ubicación se toma solo al fichar y en los controles, nunca fuera del turno (configurable).
- El enrolamiento facial requiere consentimiento informado y lo supervisa RRHH.
- Las fotos se guardan en forma privada con vencimiento; cada visualización queda en la auditoría.
- Las correcciones de fichaje no borran el dato original: se guarda el valor corregido aparte, con autor y motivo.
- Contraseñas con bcrypt, sesión en cookie `httpOnly` + `SameSite`, cabeceras de seguridad con Helmet.
- Sin credenciales en el código: todo por variables de entorno (`server/.env.example`).

## Próximas etapas sugeridas

1. Proveedor biométrico real (Amazon Rekognition Face Liveness) y almacenamiento privado (S3 o R2).
2. App nativa (React Native) usando los mismos endpoints con token Bearer, con integridad de dispositivo (Play Integrity / App Attest).
3. Proveedores reales de push, email y WhatsApp Business.
4. Integración directa con el sistema de sueldos.
5. Alta de empresas desde un panel de plataforma.
