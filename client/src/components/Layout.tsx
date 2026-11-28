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
import { useMeta, useScope } from '../lib/app';
import { TZ, longDate } from '../lib/format';
import { Avatar } from './ui';
import { Logo } from './Logo';
import { NotificationsPopover } from './NotificationsPopover';
import { GlobalDrawers } from './GlobalDrawers';

interface NavCounts { incidents: number; urgent: number; requests: number; review: number; unread: number }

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
  const { session, logout, switchTo } = useAuth();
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
  const { data: meta } = useMeta();
  const { siteId, sectorId, setSite, setSector } = useScope();
  const { data: counts } = useNavCounts();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setMenuOpen(false), [loc.pathname]);
  if (!session) return null;

  const sectors = (meta?.sectors ?? []).filter((s) => !siteId || s.siteId === siteId);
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
          {item('/incidencias', 'Incidencias', TriangleAlert, 'incidents.view', counts?.urgent)}
          {item('/solicitudes', 'Licencias y solicitudes', FileText, 'requests.view', counts?.requests, true)}
          <div className="nav-section">Personal</div>
          {item('/empleados', 'Empleados', Users, 'employees.view')}
          {item('/turnos', 'Turnos', CalendarClock, 'shifts.view')}
          {item('/fichajes', 'Fichajes', Fingerprint, 'clock.view', counts?.review, true)}
          {item('/controles', 'Controles de presencia', RadioTower, 'checks.view')}
          <div className="nav-section">Organización</div>
          {item('/sedes', 'Sedes y geocercas', Building2, 'sites.view')}
          {item('/reportes', 'Reportes', FileBarChart, 'reports.view')}
          {item('/notificaciones', 'Notificaciones', Bell, 'notifications.view', counts?.unread, true)}
          {(can('settings.view') || can('audit.view')) && <div className="nav-section">Sistema</div>}
          {item('/configuracion', 'Configuración', Settings, 'settings.view')}
          {item('/auditoria', 'Auditoría', ShieldCheck, 'audit.view')}
          {session.demoTools && (can('demo.run') || can('kiosk.use')) && <div className="nav-section">Demostración</div>}
          {session.demoTools && item('/simulador', 'Simulador de escenarios', FlaskConical, 'demo.run')}
          {item('/kiosco', 'Modo kiosco', MonitorSmartphone, 'kiosk.use')}
          {session.user.employeeId && item('/app', 'Mi app de fichaje', Smartphone, 'self.use')}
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
          {meta && session.user.role !== 'EMPLEADO' && (
            <div className="row hide-sm">
              <select className="select" value={siteId} onChange={(e) => setSite(e.target.value)} aria-label="Sede" style={{ width: 170 }}>
                <option value="">Todas las sedes</option>
                {meta.sites.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <select className="select" value={sectorId} onChange={(e) => setSector(e.target.value)} aria-label="Sector" style={{ width: 210 }}>
                <option value="">{session.user.sectorIds ? 'Mis sectores' : 'Todos los sectores'}</option>
                {sectors.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          )}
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
