import type { JsonRecord } from '@/services/jigsaw-service';

export function AutomaticRecordMatching({ payload }: { payload?: JsonRecord }) {
  const identity = [payload?.email, payload?.phone || payload?.phone_number].filter(Boolean).join(' · ');
  return <div className="jigsaw-form mt-3" role="status"><p className="jigsaw-small">Matching is automatic for calls, WhatsApp, SMS, email and documents. Every ATS candidate and client record matching the email or phone receives the activity.</p>{identity && <p className="jigsaw-small">{identity}</p>}<p className="jigsaw-small">If no record exists yet, matching will retry. No record selection is required.</p></div>;
}
