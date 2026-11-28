import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { useAuth } from './lib/auth';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { LiveAttendance } from './pages/LiveAttendance';
import { Incidents } from './pages/Incidents';
import { Employees } from './pages/Employees';
import { EmployeeProfile } from './pages/EmployeeProfile';
import { Shifts } from './pages/Shifts';
import { ClockEvents } from './pages/ClockEvents';
import { PresenceChecks } from './pages/PresenceChecks';
import { Sites } from './pages/Sites';
import { Requests } from './pages/Requests';
import { Reports } from './pages/Reports';
import { Notifications } from './pages/Notifications';
import { SettingsPage } from './pages/Settings';
import { Audit } from './pages/Audit';
import { Simulator } from './pages/Simulator';
import { Kiosk } from './pages/Kiosk';
import { EmployeeApp } from './pages/employee/EmployeeApp';

function Guard({ perm, children }: { perm: string; children: JSX.Element }) {
  const { can } = useAuth();
  if (can(perm)) return children;
  return (
    <div className="card" style={{ maxWidth: 520, margin: '48px auto', padding: 24, textAlign: 'center' }}>
      <ShieldOff size={28} style={{ color: 'var(--text-3)' }} />
      <h1 style={{ fontSize: 20, margin: '10px 0 6px' }}>No tenés acceso a esta sección</h1>
      <p className="muted">Tu rol no incluye este permiso. Si lo necesitás, pedíselo a un administrador.</p>
      <Link className="btn btn-primary" to="/" style={{ marginTop: 12 }}>Volver al inicio</Link>
    </div>
  );
}

export function App() {
  const { session, loading, can } = useAuth();
  if (loading) return <Loading />;
  if (!session)
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    );
  const isEmployee = session.user.role === 'EMPLEADO';
  return (
    <Routes>
      <Route path="/app" element={<EmployeeApp />} />
      <Route path="/kiosco" element={can('kiosk.use') ? <Kiosk /> : <Navigate to="/" />} />
      {isEmployee ? (
        <Route path="*" element={<Navigate to="/app" replace />} />
      ) : (
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="asistencia" element={<Guard perm="attendance.view"><LiveAttendance /></Guard>} />
          <Route path="incidencias" element={<Guard perm="incidents.view"><Incidents /></Guard>} />
          <Route path="incidencias/:id" element={<Guard perm="incidents.view"><Incidents /></Guard>} />
          <Route path="empleados" element={<Guard perm="employees.view"><Employees /></Guard>} />
          <Route path="empleados/:id" element={<Guard perm="employees.view"><EmployeeProfile /></Guard>} />
          <Route path="turnos" element={<Guard perm="shifts.view"><Shifts /></Guard>} />
          <Route path="fichajes" element={<Guard perm="clock.view"><ClockEvents /></Guard>} />
          <Route path="controles" element={<Guard perm="checks.view"><PresenceChecks /></Guard>} />
          <Route path="sedes" element={<Guard perm="sites.view"><Sites /></Guard>} />
          <Route path="solicitudes" element={<Guard perm="requests.view"><Requests /></Guard>} />
          <Route path="reportes" element={<Guard perm="reports.view"><Reports /></Guard>} />
          <Route path="notificaciones" element={<Guard perm="notifications.view"><Notifications /></Guard>} />
          <Route path="configuracion" element={<Guard perm="settings.view"><SettingsPage /></Guard>} />
          <Route path="auditoria" element={<Guard perm="audit.view"><Audit /></Guard>} />
          <Route path="simulador" element={<Guard perm="demo.run"><Simulator /></Guard>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      )}
    </Routes>
  );
}
