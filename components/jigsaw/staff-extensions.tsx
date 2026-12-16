"use client";
import { useEffect, useState } from 'react';
import { apiRequest } from '@/services/jigsaw-service';
type Directory = { can_manage: boolean; results: { user_id: number; name: string; extension: string | null; enabled: boolean }[] };
export function StaffExtensions() {
  const [data, setData] = useState<Directory | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { let active = true; apiRequest<Directory>('/voice/api/extensions/').then(value => { if (active) setData(value); }).catch(failure => { if (active) setError(failure.message); }); return () => { active = false; }; }, []);
  const assign = async () => { setBusy(true); setError(''); try { setData(await apiRequest<Directory>('/voice/api/extensions/', { method: 'POST', body: JSON.stringify({ assign_missing: true }) })); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not assign extensions.'); } finally { setBusy(false); } };
  return <section className="jigsaw-card"><div className="jigsaw-card-header"><div><h2>Staff extensions</h2><p>Permanent internal numbers shared by each staff member’s desktop and mobile.</p></div>{data?.can_manage && <button type="button" className="jigsaw-btn" disabled={busy} onClick={() => void assign()}>{busy ? 'Assigning…' : 'Assign missing extensions'}</button>}</div>{error && <p role="alert" className="jigsaw-card-pad">{error}</p>}<div className="jigsaw-card-pad">{data?.results.map(row => <div className="jigsaw-rule" key={row.user_id}><strong>{row.name}</strong><span>{row.extension || 'Unassigned'}{row.extension && !row.enabled ? ' · Disabled' : ''}</span></div>)}</div></section>;
}
