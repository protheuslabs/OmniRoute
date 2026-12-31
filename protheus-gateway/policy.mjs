import { windows } from './ledger.mjs';
export const defaultLimits = Object.fromEntries(['user','app','provider','model','platform','key'].map(scope => [scope,{
  concurrent: scope === 'user' ? 2 : 5,
  hour: { requests: 30, tokens: 120000 }, day: { requests: 100, tokens: 400000 },
  week: { requests: 500, tokens: 2000000 }, month: { requests: 2000, tokens: 8000000 },
}]));
export function validateLimits(limits) {
  for (const scope of Object.keys(defaultLimits)) {
    const p = limits?.[scope];
    if (!p || !Number.isSafeInteger(p.concurrent) || p.concurrent < 1) throw new Error('Invalid concurrency policy');
    for (const w of Object.keys(windows)) {
      if (!p[w] || !Number.isSafeInteger(p[w].requests) || p[w].requests < 1 ||
        !Number.isSafeInteger(p[w].tokens) || p[w].tokens < 1) throw new Error('Invalid quota policy');
    }
  }
  return limits;
}
export function periodRange(period, zone = 'UTC', now = Date.now(), custom) {
  // Calendar boundaries are expressed in the selected zone. Resolve the local
  // midnight using Intl offsets, including daylight-saving transitions.
  const fmt = new Intl.DateTimeFormat('en-CA', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const parts = t => Object.fromEntries(fmt.formatToParts(t).filter(x => x.type !== 'literal').map(x => [x.type,Number(x.value)]));
  const local = parts(now);
  const localToUtc = target => {
    let guess = target;
    for (let i=0;i<4;i++) {
      const p = parts(guess);
      const represented = Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
      const delta = target - represented;
      if (!delta) break;
      guess += delta;
    }
    return guess;
  };
  if (period === 'custom') {
    if (!custom || !Number.isSafeInteger(custom[0]) || !Number.isSafeInteger(custom[1]) || custom[0]>=custom[1]) throw new Error('Invalid range');
    return custom;
  }
  if (period === 'lifetime') return [0,now+1];
  if (period === 'rolling60') return [now-windows.hour,now+1];
  if (period === 'rolling24') return [now-windows.day,now+1];
  if (period === 'rolling7') return [now-windows.week,now+1];
  if (period === 'rolling30') return [now-windows.month,now+1];
  const date = new Date(Date.UTC(local.year,local.month-1,local.day));
  if (period === 'hour') {
    return [now - (local.minute*60+local.second)*1000 - now%1000,now+1];
  }
  if (period === 'week') date.setUTCDate(date.getUTCDate() - (date.getUTCDay()+6)%7);
  else if (period === 'month') date.setUTCDate(1);
  else if (period !== 'today') throw new Error('Invalid period');
  return [localToUtc(date.getTime()),now+1];
}
