import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BellRing, Fingerprint, MapPinned, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Avatar, Field } from '../components/ui';
import { LogoMark } from '../components/Logo';

interface DemoUser { email: string; name: string; role: string; roleName: string; position: string | null }

export function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: demoUsers } = useQuery({ queryKey: ['demo-users'], queryFn: () => api.get<DemoUser[]>('/auth/demo-users') });

  const go = async (e: string, p: string) => {
    setBusy(true);
    setError('');
    try {
      const s = await login(e, p);
      nav(s.user.role === 'EMPLEADO' ? '/app' : '/', { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-side">
        <div className="row" style={{ gap: 12 }}>
          <LogoMark size={40} />
          <div>
            <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em' }}>Sodium GeoFicha</div>
            <div style={{ opacity: 0.7, fontSize: 13 }}>por Sodium Software</div>
          </div>
        </div>
        <div style={{ maxWidth: 460, position: 'relative', zIndex: 1 }}>
          <h1 style={{ fontSize: 32, lineHeight: 1.2, marginBottom: 14 }}>Sepa quién debía trabajar, quién está trabajando y qué requiere atención.</h1>
          <p style={{ opacity: 0.8, fontSize: 16 }}>Fichaje con identidad verificada, geocercas por sede, controles de presencia y alertas automáticas para Recursos Humanos.</p>
          <div className="stack" style={{ marginTop: 32 }}>
            {[
              [Fingerprint, 'Identidad verificada', 'Selfie, prueba de vida y comparación facial en cada fichaje.'],
              [MapPinned, 'Presencia real', 'Geocercas por sede y controles aleatorios durante el turno.'],
              [BellRing, 'Novedades sin buscar', 'Ausencias, tardanzas y fichajes sospechosos llegan solos.'],
              [ShieldCheck, 'Revisión humana', 'Ninguna decisión disciplinaria es automática. Todo queda auditado.'],
            ].map(([Icon, t, d]) => {
              const I = Icon as typeof Fingerprint;
              return (
                <div key={t as string} className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
                  <span style={{ width: 36, height: 36, borderRadius: 9, background: 'rgba(255,255,255,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
                    <I size={18} />
                  </span>
                  <div>
                    <div style={{ fontWeight: 600 }}>{t as string}</div>
                    <div style={{ opacity: 0.7, fontSize: 14 }}>{d as string}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ opacity: 0.55, fontSize: 12.5 }}>Demostración con datos ficticios. No utilizar para evaluaciones laborales reales.</div>
      </div>
      <div className="login-form">
        <div className="login-box stack">
          <div>
            <h1>Iniciar sesión</h1>
            <p className="muted" style={{ marginTop: 4 }}>Ingresá con tu usuario institucional.</p>
          </div>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              go(email, password);
            }}
          >
            <Field label="Email">
              <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@hospital.demo" required />
            </Field>
            <Field label="Contraseña">
              <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            {error && <div className="callout danger small">{error}</div>}
            <button className="btn btn-primary btn-lg" disabled={busy}>
              Ingresar <ArrowRight size={18} />
            </button>
          </form>
          {!!demoUsers?.length && (
            <div className="stack-sm" style={{ marginTop: 8 }}>
              <div className="row">
                <span className="small strong">Accesos de demostración</span>
                <span className="xs muted">contraseña: demo1234</span>
              </div>
              {demoUsers.slice(0, 4).map((u) => (
                <button key={u.email} className="demo-user" onClick={() => go(u.email, 'demo1234')} disabled={busy}>
                  <Avatar name={u.name} color={u.role === 'RRHH' ? '#1d4ed8' : u.role === 'SUPERVISOR' ? '#0891b2' : u.role === 'ADMIN' ? '#475569' : '#059669'} />
                  <span style={{ flex: 1 }}>
                    <div className="strong">{u.roleName}</div>
                    <div className="small muted">{u.name}{u.position ? ` · ${u.position}` : ''}</div>
                  </span>
                  <ArrowRight size={16} className="muted" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
