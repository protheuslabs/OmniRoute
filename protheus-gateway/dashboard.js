const el = id => document.getElementById(id);
let credentials, rows = [];
const status = message => { el('status').textContent = message; };
function filtered() {
  const q=el('search').value.toLowerCase(), sort=el('sort').value;
  return rows.filter(r=>Object.values(r).some(v=>String(v??'').toLowerCase().includes(q)))
    .sort((a,b)=>typeof a[sort]==='number' ? b[sort]-a[sort] : String(a[sort]).localeCompare(String(b[sort])));
}
function render() {
  const list=filtered(), body=el('rows'); body.replaceChildren();
  for(const r of list) {
    const tr=document.createElement('tr');
    for(const value of [new Date(r.created).toISOString(),r.user_id,r.app_id,r.provider,r.model,r.charged,r.usage_source,r.state,r.duration_ms??'—',r.reserved_cost_microusd==null?'Unknown':(r.reserved_cost_microusd/1000000).toFixed(6),r.cost_basis??'Unknown',r.actual_cost??'Unknown']) {
      const td=document.createElement('td'); td.textContent=String(value); tr.append(td);
    }
    body.append(tr);
  }
  const tokens=list.reduce((n,r)=>n+r.charged,0), success=list.filter(r=>r.state==='success').length;
  const measured=list.filter(r=>r.usage_source==='provider_reported').length;
  const reserved=list.reduce((n,r)=>n+(r.reserved_cost_microusd??0),0);
  const unknown=list.filter(r=>r.reserved_cost_microusd==null).length;
  el('summary').textContent=`${list.length} attempts · ${tokens.toLocaleString()} accounted tokens · ${success} successful · ${new Set(list.map(r=>r.user_id)).size} active users · ${measured} measured · $${(reserved/1000000).toFixed(6)} reserved · ${unknown} unknown cost`;
  const bucket=el('bucket').value, periods=new Map();
  for(const r of list) {
    const d=new Date(r.created);
    if(bucket==='month') d.setUTCDate(1);
    if(bucket==='week') d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
    if(bucket!=='hour') d.setUTCHours(0);
    d.setUTCMinutes(0,0,0);
    const key=d.toISOString();
    periods.set(key,(periods.get(key)??0)+1);
  }
  const draw=(target, entries, unit)=>{
    const node=el(target); node.replaceChildren();
    const max=Math.max(1,...entries.map(([,n])=>n));
    for(const [name,n] of entries) {
      const row=document.createElement('div'), label=document.createElement('span'), bar=document.createElement('span');
      row.setAttribute('role','listitem'); label.textContent=name+' · '+n+' '+unit;
      bar.className='bar'; bar.style.width=(n/max*100)+'%'; row.append(label,bar); node.append(row);
    }
  };
  draw('trend',[...periods].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[bucket==='hour'?k.slice(0,16)+'Z':k.slice(0,10),v]),'requests');
  const groups=new Map(), dimension=el('dimension').value;
  for(const r of list) groups.set(r[dimension],(groups.get(r[dimension])??0)+r.charged);
  draw('chart',[...groups].sort((a,b)=>b[1]-a[1]),'tokens');
}
async function refresh() {
  if (!credentials) return;
  const query=new URLSearchParams({period:el('period').value,timezone:el('zone').value});
  if(query.get('period')==='custom') {
    query.set('from',String(new Date(el('from').value).getTime())); query.set('to',String(new Date(el('to').value).getTime()));
  }
  try {
    const response=await fetch('/'+el('scope').value+'?'+query,{headers:{authorization:'Bearer '+credentials.key,'x-omniroute-user-token':credentials.token},cache:'no-store'});
    if(!response.ok) throw new Error('Access denied or service unavailable ('+response.status+').');
    const data=await response.json(); rows=data.rows; render(); status('Loaded '+rows.length+' records. Times in table use UTC.'+(data.truncated?' Showing the latest 10,000. Narrow the date range for a complete export.':''));
    el('controls').hidden=false; el('analytics').hidden=false;
  } catch(e) { rows=[]; render(); el('analytics').hidden=true; status(e.message); }
}
el('login').onsubmit=e=>{e.preventDefault(); credentials={key:el('key').value,token:el('token').value}; el('key').value=''; el('token').value=''; void refresh();};
el('disconnect').onclick=()=>{credentials=undefined; rows=[]; render(); el('controls').hidden=true; el('analytics').hidden=true; status('Disconnected.');};
el('refresh').onclick=refresh; el('search').oninput=render; el('sort').onchange=render; el('bucket').onchange=render; el('dimension').onchange=render;
el('export').onclick=()=>{
  const escape=v=>{let s=String(v??''); if(/^[=+@\-\t\r]/.test(s)) s="'"+s; return '"'+s.replaceAll('"','""')+'"';};
  const fields=['created','user_id','app_id','provider','model','charged','usage_source','state','duration_ms','reserved_cost_microusd','cost_basis','actual_cost'];
  const csv=[fields.join(','),...filtered().map(r=>fields.map(f=>escape(r[f])).join(','))].join('\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'})), a=document.createElement('a'); a.href=url; a.download='omniroute-usage.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
};

async function loadProviders() {
  if (!credentials || el('scope').value !== 'admin/usage') return;
  const list=el('provider-list');
  list.replaceChildren();
  try {
    const response=await fetch('/admin/acquisition',{headers:{authorization:'Bearer '+credentials.key,'x-omniroute-user-token':credentials.token},cache:'no-store'});
    if (!response.ok) throw new Error('Provider setup requires administrator access.');
    const data=await response.json();
    el('acquisition').hidden=false;
    for (const p of data.providers) {
      const card=document.createElement('article'), title=document.createElement('h3');
      title.textContent=p.name+' · '+p.status; card.append(title);
      for (const value of [p.access+' · '+p.auth,p.setup,p.billing,p.permission,'Quota: '+p.quota+' · Renewal: '+p.renewal]) {
        const line=document.createElement('p'); line.textContent=value; card.append(line);
      }
      for (const [label,url] of [['Website',p.signup],['Credentials',p.keys],['Documentation',p.docs]]) {
        const link=document.createElement('a'); link.textContent=label+' '; link.href=url; link.target='_blank'; link.rel='noreferrer'; card.append(link);
      }
      list.append(card);
    }
  } catch (error) { el('acquisition').hidden=true; status(error.message); }
}
el('refresh-providers').onclick=loadProviders;
el('scope').addEventListener('change',()=>{el('acquisition').hidden=true; if(el('scope').value==='admin/usage') void loadProviders();});
el('disconnect').addEventListener('click',()=>{el('acquisition').hidden=true; el('provider-list').replaceChildren();});
