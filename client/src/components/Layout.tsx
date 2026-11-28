import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import {
  Bell, Building2, CalendarClock, ChevronDown, ClipboardCheck, FileBarChart, FileText, Fingerprint, Home, LogOut, Menu, MonitorSmartphone,
  RadioTower, Settings, ShieldCheck, Smartphone, FlaskConical, TriangleAlert, Users, UserRoundCog, Activity,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

import { TZ, longDate } from '../lib/format';
import { Avatar } from './ui';
import { GlobalSearch } from './GlobalSearch';
import { Logo } from './Logo';
import { NotificationsPopover } from './NotificationsPopover';
import { GlobalDrawers } from './GlobalDrawers';

interface NavCounts { incidents: number; urgent: number; requests: number; review: number; unread: number; mine: number }

export function useNavCounts() {
  return useQuery({ queryKey: ['nav-counts'], queryFn: () => api.get<NavCounts>('/nav-counts'), refetchInterval: 20_000 });
}

function Clock() {
  const [now, setNow] = useState(DateTime.now().setZone(TZ));
  useEffect(() => {
    const t = setInterval(() => setNow(DateTime.now().setZone(TZ)), 15_000);
    return () => clearInterval(t);
  }, []);
  const d = longDate(now);
  return (
    <span className="when">
      {d.charAt(0).toUpperCase() + d.slice(1)} · {now.toFormat('HH:mm')} h
    </span>
  );
}

const DEMO_USERS = [
  { email: 'rrhh@hospital.demo', label: 'Laura Giménez', role: 'Recursos Humanos' },
  { email: 'supervisora@hospital.demo', label: 'Claudia Romero', role: 'Supervisora de Enfermería' },
  { email: 'servicios@hospital.demo', label: 'Jorge Benítez', role: 'Supervisor de Servicios Generales' },
  { email: 'admin@hospital.demo', label: 'Sergio Paz', role: 'Administrador' },
  { email: 'enfermero@hospital.demo', label: 'Lucas Fernández', role: 'Empleado (app)' },
];

function ProfileMenu() {
  const { session, logout, switchTo, can } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  if (!session) return null;
  const u = session.user;
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="btn btn-ghost" style={{ height: 44, gap: 10 }} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        <Avatar name={u.name} color={u.avatarColor} />
        <span className="hide-sm" style={{ textAlign: 'left', lineHeight: 1.2 }}>
          <div className="strong" style={{ fontSize: 14 }}>{u.name}</div>
          <div className="xs muted">{u.roleName}</div>
        </span>
        <ChevronDown size={16} className="hide-sm" />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div style={{ padding: '8px 10px 10px' }}>
            <div className="strong">{u.name}</div>
            <div className="small muted">{u.email}</div>
            <div className="small muted">{u.position ?? u.roleName}</div>
          </div>
          {session.demoTools && (
            <>
              <hr />
              <div className="xs muted" style={{ padding: '4px 10px' }}>Cambiar de usuario (demo)</div>
              {DEMO_USERS.filter((d) => d.email !== u.email).map((d) => (
                <button
                  key={d.email}
                  onClick={async () => {
                    setOpen(false);
                    const s = await switchTo(d.email);
                    nav(s.user.role === 'EMPLEADO' ? '/app' : '/');
                  }}
                >
                  <UserRoundCog size={16} />
                  <span>
                    <div>{d.label}</div>
                    <div className="xs muted">{d.role}</div>
                  </span>
                </button>
              ))}
            </>
          )}
          {session.demoTools && (
            <>
              <hr />
              <div className="xs muted" style={{ padding: '4px 10px' }}>Herramientas de demostración</div>
              {can('demo.run') && <button onClick={() => { setOpen(false); nav('/simulador'); }}><FlaskConical size={16} /> Simulador de escenarios</button>}
              {can('kiosk.use') && <button onClick={() => { setOpen(false); nav('/kiosco'); }}><MonitorSmartphone size={16} /> Modo kiosco</button>}
              {u.employeeId && can('self.use') && <button onClick={() => { setOpen(false); nav('/app'); }}><Smartphone size={16} /> Mi app de fichaje</button>}
            </>
          )}
          <hr />
          <button onClick={() => logout()}>
            <LogOut size={16} /> Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const { session, can } = useAuth();
  const { data: counts } = useNavCounts();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setMenuOpen(false), [loc.pathname]);
  if (!session) return null;

  const item = (to: string, label: string, Icon: typeof Home, perm?: string, count?: number, neutral?: boolean) =>
    (!perm || can(perm)) && (
      <NavLink to={to} end={to === '/'}>
        <Icon size={18} />
        {label}
        {!!count && <span className={`count ${neutral ? 'neutral' : ''}`}>{count}</span>}
      </NavLink>
    );

  return (
    <div className="app">
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <Logo sub="Control de asistencia" />
        <nav className="nav">
          {item('/', 'Inicio', Home, 'dashboard.view')}
          {item('/asistencia', 'Asistencia en vivo', Activity, 'attendance.view')}
          {can('incidents.view') && <div className="nav-section">Para resolver</div>}
          {item('/incidencias', 'Incidencias', TriangleAlert, 'incidents.view', counts?.incidents)}
          {item('/fichajes', 'Fichajes a revisar', Fingerprint, 'clock.view', counts?.review)}
          {item('/solicitudes', 'Solicitudes', FileText, 'requests.view', counts?.requests)}
          <div className="nav-section">Personal</div>
          {item('/empleados', 'Empleados', Users, 'employees.view')}
          {item('/turnos', 'Turnos', CalendarClock, 'shifts.view')}
          {item('/controles', 'Controles de presencia', RadioTower, 'checks.view')}
          {item('/reportes', 'Reportes', FileBarChart, 'reports.view')}
          {(can('sites.view') || can('settings.view') || can('audit.view')) && <div className="nav-section">Administración</div>}
          {item('/sedes', 'Sedes y geocercas', Building2, 'sites.view')}
          {item('/configuracion', 'Configuración', Settings, 'settings.view')}
          {item('/auditoria', 'Auditoría', ShieldCheck, 'audit.view')}
          {session.user.role === 'EMPLEADO' && item('/app', 'Mi app de fichaje', Smartphone, 'self.use')}
        </nav>
        <div className="sidebar-foot">
          <div className="row" style={{ gap: 6 }}>
            <ClipboardCheck size={14} /> {session.company.plan}
          </div>
          <div style={{ marginTop: 4 }}>Sodium Software · Datos ficticios</div>
        </div>
      </aside>
      {menuOpen && <div className="overlay" style={{ zIndex: 55 }} onClick={() => setMenuOpen(false)} />}
      <div className="main">
        <header className="header">
          <button className="btn btn-ghost btn-icon mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Abrir menú">
            <Menu size={20} />
          </button>
          <div className="header-title">
            <span className="org truncate">{session.company.name}</span>
            <Clock />
          </div>
          <div className="spacer" />
          {session.user.role !== 'EMPLEADO' && can('employees.view') && <GlobalSearch />}
          <div className="bell" style={{ position: 'relative' }}>
            <button className="btn btn-ghost btn-icon" onClick={() => setNotifOpen(!notifOpen)} aria-label={`Notificaciones (${counts?.unread ?? 0} sin leer)`}>
              <Bell size={20} />
            </button>
            {!!counts?.unread && <span className="bubble">{counts.unread > 99 ? '99+' : counts.unread}</span>}
            {notifOpen && <NotificationsPopover onClose={() => setNotifOpen(false)} />}
          </div>
          <ProfileMenu />
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
      <GlobalDrawers />
    </div>
  );
}
