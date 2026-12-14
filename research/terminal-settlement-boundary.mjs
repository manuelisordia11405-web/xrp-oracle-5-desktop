// KXXRP15M research only. Exchange observations are never official outcome inputs.
export const ROUNDING_TICK_USD = 0.0001;
const SCALE = 100000000n, TICK = 10000n;
const valid = n => Number.isFinite(n) && n > 0;
function units(value) {
 const match = typeof value === 'string' && /^(\d{1,8})(?:\.(\d{1,8}))?$/.exec(value);
 if (!match) return null;
 const n = BigInt(match[1]) * SCALE + BigInt((match[2] ?? '').padEnd(8,'0'));
 return n > 0n ? n : null;
}
function decimal(ticks) { return `${ticks / 10000n}.${String(ticks % 10000n).padStart(4,'0')}`; }

// This checks numerical consistency only. The caller must verify the exact market and official source.
export function comparePublishedSettlement(target, finalValue) {
 const a = units(target), b = units(finalValue);
 if (a === null || b === null || a % TICK || b % TICK) return null;
 return b >= a ? 'UP' : 'DOWN';
}

// Audit utility, not an RTI adapter. Accept only a preauthenticated 1 Hz CF series.
// The nearest 4-decimal result is shown except at an exact halfway case: the public
// wording reviewed did not specify a half-tick convention. No imputation or resampling.
export function auditCfbMinute({boundaryMs, source, observations} = {}) {
 if (source !== 'CF_XRPUSDRTI_1HZ' || !Number.isSafeInteger(boundaryMs) ||
     boundaryMs < 60000 || boundaryMs % 1000 !== 0 ||
     !Array.isArray(observations) || observations.length !== 60) return {status:'INCOMPLETE'};
 let sum = 0n;
 for (const [i, row] of observations.entries()) {
  const n = units(row?.value);
  if (row?.atMs !== boundaryMs - 60000 + i*1000 || n === null) return {status:'INCOMPLETE'};
  sum += n;
 }
 const denominator = 60n * TICK;
 const base = sum / denominator, remainder = sum % denominator;
 if (remainder*2n === denominator) return {status:'ROUNDING_MIDPOINT_UNVERIFIED'};
 return {status:'AUDIT_ONLY',value:decimal(base+BigInt(remainder*2n > denominator))};
}

export function assessTargetProximity({target, spot, now, spotMs, minute} = {}) {
 if (!valid(target) || !valid(spot) || !Number.isFinite(now) || !Number.isFinite(spotMs) ||
     spotMs > now || now - spotMs > 15000) return {status:'UNAVAILABLE'};
 const flexible = minute?.covered === true && Number.isSafeInteger(minute.count) && minute.count >= 10 &&
     valid(minute.low) && valid(minute.high) && minute.low <= spot && minute.high >= spot;
 const recentRange = flexible ? minute.high - minute.low : null;
 // One official display tick or a full observed one-minute range, whichever is larger.
 // This is a conservative research flag, not a fitted error bound or prediction.
 const band = Math.max(ROUNDING_TICK_USD, recentRange ?? 0), distance = Math.abs(spot-target);
 const near = distance <= band + 2*Number.EPSILON*Math.max(1, target, spot);
 return {status:near?'TOO_CLOSE':flexible?'OUTSIDE_WARNING_BAND':'LIMITED_CONTEXT',distance,band,recentRange};
}

export function proximityText(x) {
 if (x.status === 'UNAVAILABLE') return 'Waiting for a target and fresh XRP trade.';
 const distance = x.distance.toFixed(5), band = x.band.toFixed(5);
 if (x.status === 'TOO_CLOSE') return `TOO CLOSE TO CALL · XRP is $${distance} from target (research band $${band}). Exchange price does not determine settlement.`;
 if (x.status === 'LIMITED_CONTEXT') return 'Outside one rounding tick; not enough recent trades to assess the wider warning band.';
 return `Outside the $${band} research warning band. This is not a settlement forecast.`;
}
