// Money is represented as integer micro US dollars. Paid dispatch remains disabled.
export const moneyScopes = {user:'user_id',app:'app_id',provider:'provider',platform:null};
export function validateMoneyLimits(input) {
  const limits = input ?? Object.fromEntries(Object.keys(moneyScopes).map(s => [s,{day:0,week:0,month:0}]));
  for (const scope of Object.keys(moneyScopes)) {
    for (const window of ['day','week','month']) {
      const cap = limits?.[scope]?.[window];
      if (!Number.isSafeInteger(cap) || cap < 0) throw new Error('Invalid monetary limit');
    }
  }
  return limits;
}
export function moneyWindowStart(window, now) {
  const d = new Date(now);
  d.setUTCHours(0,0,0,0);
  if (window === 'week') d.setUTCDate(d.getUTCDate() - (d.getUTCDay()+6)%7);
  else if (window === 'month') d.setUTCDate(1);
  else if (window !== 'day') throw new Error('Invalid monetary window');
  return d.getTime();
}
export function reserveMoney(db, limits, request, now, LimitError) {
  if (!limits) return;
  const cost = request.maxCostMicrousd;
  if (!Number.isSafeInteger(cost) || cost < 0 || typeof request.costBasis !== 'string' ||
      !request.costBasis.length || request.costBasis.length > 200) throw new LimitError('unknown_cost');
  const dimensions = {user:request.user,app:request.app,provider:request.provider,platform:null};
  for (const [scope,column] of Object.entries(moneyScopes)) {
    for (const window of ['day','week','month']) {
      const args = [moneyWindowStart(window,now),now];
      if (column) args.push(dimensions[scope]);
      const row = db.prepare('SELECT coalesce(sum(c.reserved_microusd),0) total, count(*) - count(c.request_id) unknown FROM requests r LEFT JOIN money_reservations c ON c.request_id=r.id WHERE r.created>=? AND r.created<=?' + (column ? ' AND r.'+column+'=?' : '')).get(...args);
      if (row.unknown) throw new LimitError('unknown_historical_cost');
      if (!Number.isSafeInteger(row.total) || row.total > limits[scope][window] - cost)
        throw new LimitError(scope+'_'+window+'_money');
    }
  }
  db.prepare('INSERT INTO money_reservations(request_id,reserved_microusd,basis) VALUES(?,?,?)')
    .run(request.id,cost,request.costBasis);
}
