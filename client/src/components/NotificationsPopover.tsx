import { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { useAction } from '../lib/app';
import { relative } from '../lib/format';
import { Empty, Loading, Severity } from './ui';
import { useDrawers } from './GlobalDrawers';

export interface NotificationRow {
  id: string;
  type: string;
  priority: string;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  incident: { id: string; code: string; status: string } | null;
  employee: { id: string; name: string } | null;
  deliveries: { channel: string; status: string; detail: string | null }[];
}

export function NotificationsPopover({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { openIncident } = useDrawers();
  const nav = useNavigate();
  const { data, isLoading } = useQuery({ queryKey: ['notifications', 'popover'], queryFn: () => api.get<{ unread: number; rows: NotificationRow[] }>('/notifications', { limit: 12 }) });
  const read = useAction((id: string) => api.post(`/notifications/${id}/read`));
  const readAll = useAction(() => api.post('/notifications/read-all'), { success: 'Todas las notificaciones quedaron como leídas' });
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && onClose();
    setTimeout(() => document.addEventListener('mousedown', h), 0);
    return () => document.removeEventListener('mousedown', h);
  }, [onClose]);
  return (
    <div className="popover" ref={ref}>
      <div className="row" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
        <h3>Notificaciones</h3>
        {!!data?.unread && <span className="badge info">{data.unread} sin leer</span>}
        <div className="spacer" />
        <button className="btn btn-ghost btn-sm" onClick={() => readAll.mutate(undefined)} disabled={!data?.unread}>
          Marcar todas como leídas
        </button>
      </div>
      {isLoading ? (
        <Loading />
      ) : !data?.rows.length ? (
        <Empty title="No tenés notificaciones" />
      ) : (
        data.rows.map((n) => (
          <div
            key={n.id}
            className={`notif ${n.readAt ? '' : 'unread'}`}
            onClick={() => {
              if (!n.readAt) read.mutate(n.id);
              if (n.incident) openIncident(n.incident.id);
              else if (n.employee) nav(`/empleados/${n.employee.id}`);
              onClose();
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row">
                <span className="notif-title truncate">{n.title}</span>
                <div className="spacer" />
                <Severity value={n.priority} />
              </div>
              <div className="notif-msg">{n.message}</div>
              <div className="xs muted" style={{ marginTop: 4 }}>
                {relative(n.createdAt)}
                {n.incident && ` · ${n.incident.code}`}
              </div>
            </div>
          </div>
        ))
      )}
      <div style={{ padding: 10, textAlign: 'center' }}>
        <Link to="/notificaciones" onClick={onClose}>
          Ver todas las notificaciones
        </Link>
      </div>
    </div>
  );
}
