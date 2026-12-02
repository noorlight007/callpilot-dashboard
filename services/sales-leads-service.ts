import { sales } from './jigsaw-additions-service';
import type { JsonRecord } from './jigsaw-service';

export const ACTIVE_LEAD_RUNS = new Set(['queued', 'scanning', 'qualifying', 'importing', 'running']);

export function leadCount(value: unknown): number {
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 1 || count > 100) throw new Error('Choose between 1 and 100 clients.');
  return count;
}

export function leadSettingsPayload(draft: JsonRecord): JsonRecord {
  const timezone = String(draft.timezone || '').trim();
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }).format(); }
  catch { throw new Error('Enter a valid timezone, such as Europe/London.'); }
  if (!timezone || timezone.length > 64) throw new Error('Enter a valid timezone, such as Europe/London.');
  const runTime = String(draft.run_time || '');
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(runTime)) throw new Error('Choose a daily start time in HH:MM format.');
  const minimumScore = Number(draft.minimum_score ?? 60);
  if (!Number.isSafeInteger(minimumScore) || minimumScore < 0 || minimumScore > 100) throw new Error('The minimum opportunity score must be between 0 and 100.');
  return { enabled: !!draft.enabled, daily_target: leadCount(draft.daily_target ?? 20), run_time: runTime, timezone, minimum_score: minimumScore };
}

export function opportunityScore(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= 100 ? score : null;
}

export function leadRun(value: JsonRecord): JsonRecord {
  if (!value || typeof value !== 'object') return {};
  return value.run && typeof value.run === 'object' ? { ...value.run, leads: value.leads ?? value.run.leads } : value;
}

export function leadRunSummary(run: JsonRecord): string {
  const imported = Number(run.counts?.imported || 0), requested = Number(run.requested_count ?? run.count ?? 20);
  if (ACTIVE_LEAD_RUNS.has(run.status)) return `${imported} of ${requested} clients imported. The search continues in the background.`;
  if (run.status === 'completed' && imported >= requested) return `${imported} unique, qualified clients imported into AI Sales Agent.`;
  if (['completed', 'partial'].includes(run.status)) return `${imported} of ${requested} clients imported. There were fewer qualifying opportunities available in this search.`;
  if (run.status === 'blocked') return 'This search needs setup attention before it can continue.';
  if (run.status === 'failed') return 'The search could not finish. Review the reason below before starting another run.';
  if (run.status === 'cancelled') return `${imported} clients imported before this search stopped.`;
  return 'Open a run to see its progress and imported clients.';
}

export const salesLeads = <T = JsonRecord>(path: string, method = 'GET', data?: unknown) => sales<T>(`leads/${path}`, method, data);
