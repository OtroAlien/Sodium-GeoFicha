import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useAction } from '../lib/app';
import { relative } from '../lib/format';
import { channel, delivery } from '../lib/labels';
import { Badge, Card, Empty, Loading, PageHead, Severity, Tabs } from '../components/ui';
import { useDrawers } from '../components/GlobalDrawers';

export interface Notif {
  id: string; type: string; priority: string; title: string; message: string; createdAt: string; readAt: string | null;
  incident: { id: string; code: string; status: string } | null; employee: { id: string; name: string } | null;
  deliveries: { channel: string; status: string; detail: string | null }[];
}

export function Notifications() {
  const { openIncident } = useDrawers();
  const [tab, setTab] = useState<'all' | 'unread' | 'URGENTE'>('unread');
  const params = tab === 'unread' ? { unread: true } : tab === 'URGENTE' ? { priority: 'URGENTE' } : {};
  const { data, isLoading } = useQuery({ queryKey: ['notifications', tab], queryFn: () => api.get<{ rows: Notif[]; unread: number; urgentUnread: number }>('/notifications', params), refetchInterval: 20_000 });
  const readAll = useAction(() => api.post('/notifications/read-all'), { success: 'Todas marcadas como leídas' });
  const read = useAction((id: string) => api.post(`/notifications/${id}/read`));

  return (
    <div>
      <PageHead
        title="Notificaciones"
        subtitle="Avisos internos. Los envíos por push, email o WhatsApp se muestran como simulados hasta configurar un proveedor real."
        actions={<button className="btn" disabled={!data?.unread || readAll.isPending} onClick={() => readAll.mutate(undefined)}><CheckCheck size={16} /> Marcar todas como leídas</button>}
      />
      <Card pad={false}>
        <div style={{ padding: '0 12px' }}>
          <Tabs value={tab} onChange={setTab} tabs={[{ key: 'unread', label: 'Sin leer', count: data?.unread }, { key: 'URGENTE', label: 'Urgentes', count: data?.urgentUnread }, { key: 'all', label: 'Todas' }]} />
        </div>
        {isLoading ? <Loading /> : !data?.rows.length ? <Empty title="No tenés notificaciones en esta bandeja" /> : (
          <div>
            {data.rows.map((n) => (
              <div key={n.id} className="notif" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', background: n.readAt ? undefined : 'var(--primary-50)', display: 'flex', gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <Severity value={n.priority} />
                    <span className="notif-title strong">{n.title}</span>
                  </div>
                  <div className="notif-msg small" style={{ marginTop: 4 }}>{n.message}</div>
                  <div className="row-wrap xs muted" style={{ marginTop: 6, gap: 6 }}>
                    <span>{relative(n.createdAt)}</span>
                    {n.deliveries.map((d) => (
                      <Badge key={d.channel} tone={delivery[d.status]?.tone ?? 'neutral'} title={d.detail ?? undefined}>{channel[d.channel]}: {delivery[d.status]?.label ?? d.status}</Badge>
                    ))}
                  </div>
                </div>
                <div className="stack-sm" style={{ alignItems: 'flex-end' }}>
                  {n.incident && <button className="btn btn-sm btn-primary" onClick={() => { if (!n.readAt) read.mutate(n.id); openIncident(n.incident!.id); }}>Ver {n.incident.code}</button>}
                  {!n.readAt && <button className="btn btn-sm btn-ghost" onClick={() => read.mutate(n.id)}>Marcar leída</button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
