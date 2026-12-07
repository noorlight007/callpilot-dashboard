'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '@/services/jigsaw-service';

type Forwarding = { enabled: boolean; number: string; cost_notice: string };
export function MobileForwardingSettings() {
  const [value, setValue] = useState<Forwarding | null>(null);
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [feedback, setFeedback] = useState('');
  useEffect(() => {
    let active = true;
    apiRequest<Forwarding>('/voice/api/mobile/forwarding/').then(data => { if (active) setValue(data); })
      .catch(error => { if (active) setFailure(error.message || 'Unable to load mobile forwarding.'); });
    return () => { active = false; };
  }, []);
  async function save() {
    if (!value) return;
    setBusy(true); setFailure(''); setFeedback('');
    try {
      const data = await apiRequest<Forwarding>('/voice/api/mobile/forwarding/', { method: 'PATCH', body: JSON.stringify({ enabled: value.enabled, number: value.number.trim() }) });
      setValue(data); setFeedback('Your forwarding preference is saved for new incoming calls.');
    } catch (error) { setFailure((error as Error).message || 'Unable to save forwarding.'); }
    finally { setBusy(false); }
  }
  return <section className="jigsaw-card">
    <div className="jigsaw-card-header"><div><h2>When my app does not answer</h2><p>Your own fallback preference for normal business phone calls.</p></div></div>
    <div className="jigsaw-card-pad jigsaw-form">
      {value ? <>
        <label className="jigsaw-inline"><input type="checkbox" role="switch" className="jigsaw-switch" checked={value.enabled} disabled={busy} onChange={event => setValue({ ...value, enabled: event.target.checked })} />If the app does not answer, ring my mobile number</label>
        <label className="jigsaw-label">My mobile number<input type="tel" className="jigsaw-input" autoComplete="tel" placeholder="+447911123456" value={value.number} disabled={busy} onChange={event => setValue({ ...value, number: event.target.value })} /></label>
        <p className="jigsaw-small">{value.cost_notice} Off by default. WhatsApp calls use the unanswered/voicemail flow.</p>
        <p className="jigsaw-small">Registered handsets have 45 seconds to answer. With no registered handset, forwarding can start immediately alongside the browser. A shared ring group uses the first available forwarding extension in extension order.</p>
        <div><button type="button" className="jigsaw-btn jigsaw-btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save my forwarding preference'}</button></div>
      </> : !failure && <p role="status">Loading your forwarding preference…</p>}
      {failure && <p role="alert" className="jigsaw-notice error">{failure}</p>}
      {feedback && <p role="status" className="jigsaw-notice">{feedback}</p>}
    </div>
  </section>;
}
