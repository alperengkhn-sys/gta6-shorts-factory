export function parseSilenceIntervals(logText) {
  const events = [];
  const lines = String(logText || "").split("\n");
  for (const line of lines) {
    const start = line.match(/silence_start:\s*([0-9.]+)/i);
    const end = line.match(/silence_end:\s*([0-9.]+)/i);
    if (start) events.push({ type:"start", time:Number(start[1]) });
    if (end) events.push({ type:"end", time:Number(end[1]) });
  }
  events.sort((a,b) => a.time - b.time);
  const intervals = [];
  let open = null;
  for (const event of events) {
    if (event.type === "start" && open === null) open = event.time;
    if (event.type === "end" && open !== null) {
      intervals.push([Math.max(0,open),Math.max(open,event.time)]);
      open = null;
    }
  }
  if (open !== null) intervals.push([Math.max(0,open),Number.POSITIVE_INFINITY]);
  return intervals;
}

function silentOverlap(start, end, intervals) {
  let total = 0;
  for (const [a,b] of intervals) total += Math.max(0, Math.min(end,b)-Math.max(start,a));
  return total;
}

export function chooseActiveSegment(durationSeconds, silenceIntervals, options = {}) {
  const total = Math.max(0, Number(durationSeconds) || 0);
  if (!Number.isFinite(total) || total <= 0) throw new Error("Source duration is unavailable.");
  const maxDuration = Math.min(total, Math.max(15, Number(options.maxDuration) || 60));
  const minDuration = Math.min(maxDuration, Math.max(10, Number(options.minDuration) || 20));
  const targetDuration = Math.min(maxDuration, Math.max(minDuration, Number(options.targetDuration) || 45));
  if (total <= maxDuration) return { startSeconds:0, durationSeconds:total, activityRatio:1, method:"full_source_under_limit" };

  const intervals = silenceIntervals || [];
  const candidates = new Set([0, Math.max(0,total-targetDuration)]);
  for (let start = 0; start + targetDuration <= total; start += 5) candidates.add(Number(start.toFixed(2)));
  for (const [silenceStart,silenceEnd] of intervals) {
    if (Number.isFinite(silenceEnd)) candidates.add(Math.min(Math.max(0,silenceEnd),Math.max(0,total-targetDuration)));
    candidates.add(Math.min(Math.max(0,silenceStart-targetDuration),Math.max(0,total-targetDuration)));
  }

  let best = null;
  for (const start of candidates) {
    const end = Math.min(total,start+targetDuration);
    const length = end-start;
    if (length < minDuration) continue;
    const silent = Math.min(length,silentOverlap(start,end,intervals));
    const ratio = Math.max(0,(length-silent)/length);
    const boundaryBonus = intervals.some(([a,b]) => Number.isFinite(b) && b >= start-1.5 && b <= start+1.5) ? 0.025 : 0;
    const score = ratio + boundaryBonus;
    if (!best || score > best.score || (score === best.score && start < best.startSeconds)) {
      best = { startSeconds:Number(start.toFixed(2)), durationSeconds:Number(length.toFixed(2)), activityRatio:Number(ratio.toFixed(3)), score, method:"audio_activity_window" };
    }
  }
  return best || { startSeconds:0, durationSeconds:targetDuration, activityRatio:1, method:"fallback_window" };
}
