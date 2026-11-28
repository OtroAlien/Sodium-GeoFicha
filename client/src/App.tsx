import { Navigate, Route, Routes } from 'react-router-dom';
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
          <Route path="asistencia" element={<LiveAttendance />} />
          <Route path="incidencias" element={<Incidents />} />
          <Route path="incidencias/:id" element={<Incidents />} />
          <Route path="empleados" element={<Employees />} />
          <Route path="empleados/:id" element={<EmployeeProfile />} />
          <Route path="turnos" element={<Shifts />} />
          <Route path="fichajes" element={<ClockEvents />} />
          <Route path="controles" element={<PresenceChecks />} />
          <Route path="sedes" element={<Sites />} />
          <Route path="solicitudes" element={<Requests />} />
          <Route path="reportes" element={<Reports />} />
          <Route path="notificaciones" element={<Notifications />} />
          <Route path="configuracion" element={<SettingsPage />} />
          <Route path="auditoria" element={<Audit />} />
          <Route path="simulador" element={<Simulator />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      )}
    </Routes>
  );
}
