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
    for(const value of [new Date(r.created).toISOString(),r.user_id,r.app_id,r.provider,r.model,r.charged,r.usage_source,r.state,r.duration_ms??'—']) {
      const td=document.createElement('td'); td.textContent=String(value); tr.append(td);
    }
    body.append(tr);
  }
  const tokens=list.reduce((n,r)=>n+r.charged,0), success=list.filter(r=>r.state==='success').length;
  el('summary').textContent=`${list.length} requests · ${tokens.toLocaleString()} accounted tokens · ${success} successful · ${new Set(list.map(r=>r.user_id)).size} active users`;
  const groups=new Map(); for(const r of list) groups.set(r.provider,(groups.get(r.provider)??0)+r.charged);
  const chart=el('chart'); chart.replaceChildren();
  for(const [name,n] of groups) {
    const row=document.createElement('div'), label=document.createElement('span'), bar=document.createElement('span');
    label.textContent=name+' · '+n; bar.className='bar'; bar.style.width=(tokens ? n/tokens*100 : 0)+'%'; row.append(label,bar); chart.append(row);
  }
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
    el('controls').hidden=false;
  } catch(e) { rows=[]; render(); status(e.message); }
}
el('login').onsubmit=e=>{e.preventDefault(); credentials={key:el('key').value,token:el('token').value}; el('key').value=''; el('token').value=''; void refresh();};
el('disconnect').onclick=()=>{credentials=undefined; rows=[]; render(); el('controls').hidden=true; status('Disconnected.');};
el('refresh').onclick=refresh; el('search').oninput=render; el('sort').onchange=render;
el('export').onclick=()=>{
  const escape=v=>{let s=String(v??''); if(/^[=+@\-\t\r]/.test(s)) s="'"+s; return '"'+s.replaceAll('"','""')+'"';};
  const fields=['created','user_id','app_id','provider','model','charged','usage_source','state','duration_ms'];
  const csv=[fields.join(','),...filtered().map(r=>fields.map(f=>escape(r[f])).join(','))].join('\n');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv'})), a=document.createElement('a'); a.href=url; a.download='omniroute-usage.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
};
