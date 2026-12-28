// Both hostnames share this ledger. Reserve the full lifetime even if a
// machine is abandoned. Use a rolling 31-day window across billing boundaries.
export function capacity(jobs, charges, bytes, seconds, now) {
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > 64000000 ||
      !Number.isFinite(seconds) || seconds <= 0 || seconds > 600.1) return 413;
  if (jobs.filter(job => !job.ready).length >= 3) return 409;
  const recent = charges.filter(at => at > now - 31 * 86400_000);
  // 25 minutes * two cores, 5 jobs <= 250 CPU minutes. Reserve 3 GB per job.
  if (recent.length >= 5) return 429;
  return 200;
}
export function access(job, method, action, now) {
  if (!job || now >= job.expires || job.deleting) return false;
  if (method === 'POST' && action === 'cancel') return true;
  if (job.claimed) return method === 'GET' && /^(Vocals|Instrumental)\.(mp3|wav)$/.test(action);
  if (method !== 'POST') return false;
  return action === 'upload' ? !job.sent : action === 'claim' ? job.ready : action === 'status' && job.sent;
}
