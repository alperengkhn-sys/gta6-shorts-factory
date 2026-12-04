const ACTIVE_STATUSES = new Set(["submitting","processing","published","unknown"]);
const RETRYABLE_STATUSES = new Set(["failed","rejected","retry_authorized"]);

export function publicationReservationDecision(existing, jobId) {
  if (!existing) return { reserve:true, mode:"new" };
  if (String(existing.last_job_id||"") === String(jobId||"")) {
    return { reserve:false, reason:"duplicate_job" };
  }
  const status=String(existing.status||"").toLowerCase();
  if (ACTIVE_STATUSES.has(status)) {
    return { reserve:false, reason:"publication_already_exists" };
  }
  if (RETRYABLE_STATUSES.has(status)) {
    return { reserve:true, mode:"explicit_retry" };
  }
  return { reserve:false, reason:"publication_state_changed" };
}
