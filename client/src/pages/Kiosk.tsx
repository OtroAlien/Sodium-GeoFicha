import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Delete, ScanFace, TriangleAlert } from 'lucide-react';
import { DateTime } from 'luxon';
import { api } from '../lib/api';
import { useMeta } from '../lib/app';
import { useAuth } from '../lib/auth';
import { TZ, time } from '../lib/format';
import { Avatar } from '../components/ui';
import { Logo } from '../components/Logo';

interface Match { id: string; name: string; legajo: string; sector: string; avatarColor: string; hasShift: boolean; shiftStart: string | null; shiftEnd: string | null; nextAction: 'ENTRADA' | 'SALIDA' }
interface ClockRes { status: string; messages: string[]; employeeName: string; incidents: { id: string; title: string }[]; riskScore: number }
type Step = 'teclado' | 'elegir' | 'rostro' | 'listo';

function useClock() {
  const [now, setNow] = useState(DateTime.now().setZone(TZ));
  useEffect(() => {
    const t = setInterval(() => setNow(DateTime.now().setZone(TZ)), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function Kiosk() {
  const { data: meta } = useMeta();
  const { session } = useAuth();
  const now = useClock();
  const [siteId, setSiteId] = useState('');
  const mainSite = meta?.sites.slice().sort((a, b) => meta.sectors.filter((x) => x.siteId === b.id).length - meta.sectors.filter((x) => x.siteId === a.id).length)[0];
  const site = meta?.sites.find((s) => s.id === siteId) ?? mainSite;
  const [code, setCode] = useState('');
  const [step, setStep] = useState<Step>('teclado');
  const [emp, setEmp] = useState<Match | null>(null);
  const [face, setFace] = useState<'APROBADO' | 'FALLIDO' | 'SOSPECHOSO'>('APROBADO');
  const [result, setResult] = useState<ClockRes | null>(null);
  const [error, setError] = useState('');
  const matches = useQuery({ queryKey: ['kiosk', code], queryFn: () => api.get<Match[]>('/kiosk/identify', { q: code }), enabled: step === 'elegir' && code.length >= 3 });

  const reset = () => { setCode(''); setStep('teclado'); setEmp(null); setResult(null); setError(''); setFace('APROBADO'); };
  useEffect(() => {
    if (step !== 'listo') return;
    const t = setTimeout(reset, 8000);
    return () => clearTimeout(t);
  }, [step]);
  useEffect(() => {
    if (step === 'elegir' && matches.data?.length === 1) { setEmp(matches.data[0]); setStep('rostro'); }
  }, [matches.data, step]);

  const press = (k: string) => setCode((c) => (k === 'del' ? c.slice(0, -1) : c.length < 10 ? c + k : c));
  const scan = async () => {
    if (!emp) return;
    setError('');
    await new Promise((r) => setTimeout(r, 1600));
    try {
      const r = await api.post<ClockRes>('/kiosk/clock', { employeeId: emp.id, type: emp.nextAction, face, siteId: site?.id });
      setResult(r);
      setStep('listo');
    } catch (e) {
      setError((e as Error).message);
      setStep('rostro');
    }
  };
  const [scanning, setScanning] = useState(false);

  return (
    <div className="kiosk">
      <div className="kiosk-head">
        <Logo />
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600 }}>Kiosco de fichaje</div>
          <select className="select" value={site?.id ?? ''} onChange={(e) => setSiteId(e.target.value)} style={{ background: 'transparent', color: '#cbd5e1', border: 'none', padding: 0, height: 'auto', width: 'auto' }} aria-label="Sede del kiosco">
            {meta?.sites.map((s) => <option key={s.id} value={s.id} style={{ color: '#000' }}>{s.name}</option>)}
          </select>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 32, fontWeight: 650, fontVariantNumeric: 'tabular-nums' }}>{now.toFormat('HH:mm:ss')}</div>
          <div style={{ color: '#94a3b8', fontSize: 14 }}>{(() => { const t = now.setLocale('es').toFormat("cccc d 'de' LLLL"); return t[0].toUpperCase() + t.slice(1); })()}</div>
        </div>
      </div>
      <div className="kiosk-main">
        <div className="kiosk-card">
          {step === 'teclado' && (
            <>
              <h2 style={{ textAlign: 'center', margin: '0 0 4px' }}>Ingresá tu legajo o DNI</h2>
              <p className="muted small" style={{ textAlign: 'center', marginBottom: 14 }}>Después vas a mirar a la cámara para confirmar tu identidad.</p>
              <div className="kiosk-display">{code || <span className="muted">· · · ·</span>}</div>
              <div className="keypad">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => <button key={k} onClick={() => press(k)}>{k}</button>)}
                <button onClick={() => press('del')} aria-label="Borrar"><Delete size={22} /></button>
                <button onClick={() => press('0')}>0</button>
                <button style={{ background: 'var(--primary)', color: '#fff', fontSize: 18 }} disabled={code.length < 3} onClick={() => setStep('elegir')}>Seguir</button>
              </div>
              <p className="xs muted" style={{ textAlign: 'center', marginTop: 14 }}>Demo: probá con un legajo de 5 dígitos (por ejemplo 10230) o los primeros números de un DNI.</p>
            </>
          )}

          {step === 'elegir' && (
            <div className="stack">
              <h2 style={{ margin: 0 }}>¿Quién sos?</h2>
              {matches.isLoading ? <p className="muted">Buscando…</p> : !matches.data?.length ? (
                <div className="callout warn"><TriangleAlert size={16} /><div>No encontramos a nadie con “{code}”. Revisá el número o pedí ayuda a tu supervisor.</div></div>
              ) : matches.data.map((m) => (
                <button key={m.id} className="demo-user" onClick={() => { setEmp(m); setStep('rostro'); }}>
                  <Avatar name={m.name} color={m.avatarColor} />
                  <span style={{ flex: 1 }}><div className="strong">{m.name}</div><div className="small muted">Legajo {m.legajo} · {m.sector}</div></span>
                </button>
              ))}
              <button className="btn" onClick={reset}><ArrowLeft size={16} /> Volver</button>
            </div>
          )}

          {step === 'rostro' && emp && (
            <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
              <div>
                <div className="strong" style={{ fontSize: 20 }}>{emp.name}</div>
                <div className="muted small">{emp.hasShift ? `Turno ${time(emp.shiftStart)} a ${time(emp.shiftEnd)}` : 'Sin turno asignado en este horario'}</div>
              </div>
              <div className={`camera ${scanning ? 'scan' : ''}`}><ScanFace size={64} strokeWidth={1.2} /></div>
              <p className="small muted" style={{ margin: 0 }}>{scanning ? 'Verificando identidad y prueba de vida…' : 'Mirá a la cámara y quedate quieto un segundo.'}</p>
              {error && <div className="callout danger" style={{ width: '100%' }}><div>{error}</div></div>}
              <button className="btn btn-primary btn-lg btn-block big-action" disabled={scanning} onClick={async () => { setScanning(true); await scan(); setScanning(false); }}>
                Registrar {emp.nextAction === 'ENTRADA' ? 'entrada' : 'salida'}
              </button>
              {session?.demoTools && (
                <div className="demo-banner" style={{ width: '100%', justifyContent: 'space-between' }}>
                  <span>Demo · resultado facial:</span>
                  <select className="select" style={{ width: 'auto' }} value={face} onChange={(e) => setFace(e.target.value as typeof face)}>
                    <option value="APROBADO">Coincide</option>
                    <option value="FALLIDO">No coincide</option>
                    <option value="SOSPECHOSO">Foto de pantalla</option>
                  </select>
                </div>
              )}
              <button className="btn btn-ghost" onClick={reset}>Cancelar</button>
            </div>
          )}

          {step === 'listo' && result && (
            <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
              {['CORRECTO', 'APROBADO'].includes(result.status) ? <CheckCircle2 size={72} color="var(--ok)" /> : <TriangleAlert size={72} color="var(--warn)" />}
              <h2 style={{ margin: 0 }}>{['CORRECTO', 'APROBADO'].includes(result.status) ? `¡Listo, ${result.employeeName.split(' ')[0]}!` : 'Fichaje registrado para revisión'}</h2>
              {result.messages.map((m, i) => <p key={i} style={{ margin: 0 }}>{m}</p>)}
              <button className="btn btn-primary btn-lg" onClick={reset}>Terminar</button>
              <p className="xs muted">La pantalla vuelve al inicio en unos segundos.</p>
            </div>
          )}
        </div>
      </div>
      <div style={{ padding: '10px 24px', color: '#64748b', fontSize: 12.5, display: 'flex', justifyContent: 'space-between' }}>
        <span>Las fotos se usan solo para verificar tu identidad y se guardan en forma privada.</span>
        <Link to="/" style={{ color: '#94a3b8' }}>Salir del kiosco</Link>
      </div>
    </div>
  );
}
