// An experimental footprint-style warning from executed XRP/USD trades.
// Only createTape calls this, with validated, deduplicated trades in event order.
const WINDOW = 15_000, MINUTE = 60_000;
const wait = state => ({state, signal:null});
export function observeAbsorption(trades, now, ready) {
  const start = now - WINDOW;
  // Freeze reference levels before the candidate trade window.
  const referenceEnd = Math.floor(start / MINUTE) * MINUTE;
  const referenceStart = referenceEnd - 5 * MINUTE;
  if (ready === null || ready > referenceStart) return wait('WARMING_UP');
  const reference = trades.filter(t => t.event >= referenceStart && t.event < referenceEnd);
  if (reference.length < 25 ||
      new Set(reference.map(t => Math.floor(t.event / MINUTE))).size < 5) return wait('THIN_REFERENCE');
  const recent = trades.filter(t => t.event >= start && t.event <= now);
  if (!recent.length || now - recent.at(-1).event > 5_000) return wait('STALE');
  if (recent.length < 8) return wait('THIN_WINDOW');
  const volume = rows => rows.reduce((sum,t) => sum + t.qty, 0);
  const minimumVolume = volume(reference) / 20;
  let low = Infinity, high = -Infinity;
  for (const t of reference) { low = Math.min(low,t.price); high = Math.max(high,t.price); }
  // Skip tight ranges whose two watch zones can overlap.
  if (high-low <= (high+low)*.0002) return wait('NARROW_RANGE');

  for (const [level, aggressor, watch, sign] of [[low,'sell','UP',1],[high,'buy','DOWN',-1]]) {
    const band = level*.0002; // 2 bp near the level, 1 bp allowed adverse probe.
    const offset = t => (t.price-level)*sign;
    const atLevel = t => offset(t) >= -band/2 && offset(t) <= band;
    if (!atLevel(recent.at(-1)) || recent.some(t => offset(t) < -band/2)) continue;
    const local = recent.filter(atLevel);
    const hits = local.filter(t => t.side === aggressor);
    if (local.length < 8 || hits.filter(t => t.event < start+WINDOW/2).length < 3 ||
        hits.filter(t => t.event >= start+WINDOW/2).length < 3) continue;
    const localVolume = volume(local), hitVolume = volume(hits);
    if (hitVolume >= minimumVolume && hitVolume/localVolume >= .7)
      return {state:'WATCH', signal:{level, aggressor, watch, trades:local.length, aggressiveShare:hitVolume/localVolume}};
  }
  return wait('NONE');
}

const explanations = {
  WARMING_UP:'Waiting for five complete one-minute reference candles.',
  THIN_REFERENCE:'Not enough trades to establish recent levels.',
  STALE:'Waiting for a fresh trade.',
  THIN_WINDOW:'Not enough trades in the last 15 seconds.',
  NARROW_RANGE:'Recent high and low are too close to separate.',
  NONE:'No eligible absorption detected.'
};
export function absorptionText({state, signal}) {
  if (!signal) return explanations[state];
  const {watch,level,aggressor,aggressiveShare} = signal;
  const flow = aggressor === 'sell' ? 'selling' : 'buying';
  const stalled = aggressor === 'sell' ? 'lower' : 'higher';
  return `Watch ${watch}: $${level.toFixed(5)} held against ${Math.round(aggressiveShare*100)}% aggressive ${flow} near the level; price did not break ${stalled}.`;
}
