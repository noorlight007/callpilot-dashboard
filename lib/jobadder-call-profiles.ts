export interface JobAdderProfile { kind: 'candidate' | 'client'; ats_id: string; url: string }

export function jobAdderProfiles(values: unknown): JobAdderProfile[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  return values.filter((profile): profile is JobAdderProfile => {
    if (!profile || !['candidate', 'client'].includes(profile.kind) || typeof profile.url !== 'string') return false;
    try {
      const url = new URL(profile.url);
      const host = url.hostname.toLowerCase();
      if (url.protocol !== 'https:' || url.username || url.password || host.startsWith('api.') || host.startsWith('id.')
        || !(host === 'jobadder.com' || host.endsWith('.jobadder.com')) || seen.has(url.href)) return false;
      seen.add(url.href); return true;
    } catch { return false; }
  });
}

/** Keep attempts per SDK call, so ringing/active/held updates never open duplicates. */
export function createJobAdderCallOpener(open: (url: string) => boolean) {
  const attempts = new Map<unknown, Set<string>>();
  return (callKey: unknown, profiles: JobAdderProfile[]): JobAdderProfile[] => {
    if (!callKey) return [];
    let seen = attempts.get(callKey);
    if (!seen) {
      seen = new Set(); attempts.set(callKey, seen);
      if (attempts.size > 100) attempts.delete(attempts.keys().next().value);
    }
    const blocked: JobAdderProfile[] = [];
    for (const profile of jobAdderProfiles(profiles)) {
      if (seen.has(profile.url)) continue;
      seen.add(profile.url);
      try { if (!open(profile.url)) blocked.push(profile); }
      catch { blocked.push(profile); }
    }
    return blocked;
  };
}
