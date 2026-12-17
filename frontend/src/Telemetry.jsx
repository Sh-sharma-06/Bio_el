import React from 'react'
import {Orbit,Activity,Layers,Server,ShieldCheck,TriangleAlert,OctagonAlert} from 'lucide-react'

export const palette=['#2c7da0','#468faf','#61a5c2','#778da9','#d4936a','#014f86','#89c2d9','#9b8cc2','#5ea3a3','#c97a7e']
const colorFor=i=>palette[i%palette.length]
export const fmt=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:1})
function heat(t){return 'hsl('+Math.max(0,Math.min(210,210-(t-35)*5.6))+' 72% 53%)'}
export function Servers({servers,assignments=[]}){
  const byServer=new Map()
  for(const a of assignments){
    const list=byServer.get(a.server)??[]
    list.push(a)
    byServer.set(a.server,list)
  }
  const busyCount=servers.filter(s=>s.load>0).length
  const freeCount=servers.length-busyCount
  return <section><div className="section-head"><h2 className="section-label"><Server size={15}/> Server fleet</h2><div className="fleet-summary"><span className="state-pill busy">{busyCount} Busy</span><span className="state-pill free">{freeCount} Free</span>{assignments.length>0&&<span className="state-pill assigned">{byServer.size} Assigned</span>}</div></div><div className="cards">{servers.map(s=>{
    const Icon=s.health==='Critical'?OctagonAlert:s.health==='Warning'?TriangleAlert:ShieldCheck
    const got=byServer.get(s.id)??[]
    const isBusy=s.load>0
    const statusLabel=got.length?'Assigned':isBusy?'Busy':'Free'
    const statusClass=got.length?'assigned':isBusy?'busy':'free'
    return <article className={'panel card '+(got.length?'assigned-card':'')} key={s.id}><div className="cardtop"><b><i style={{background:colorFor(s.id-1)}}/>Server {s.id}</b><span className={'health '+s.health}><Icon size={12}/>{s.health}</span></div>
      <div className="card-status"><span className={'state-pill '+statusClass}>{statusLabel}</span><span className="card-substate">{got.length?got.map(a=>(a.source==='queue'?a.task.name:(a.task.load>=25?'Hard':'Easy')+' '+a.task.load+'u')).join(', '):isBusy?'Processing load':'Idle · Ready'}</span></div>
      <div className="temp">{s.temp.toFixed(1)}<small> °C</small></div>
      <div className="thermo" aria-label="Temperature scale 35 to 85 degrees, warning 55, critical 65"><span style={{width:Math.min(100,Math.max(2,(s.temp-35)*2))+'%',background:heat(s.temp)}}/><i/><i/></div>
      <div className="thresholds"><span>55°</span><span>65°</span></div>
      <dl>{[['Status',isBusy?'Busy ('+s.load+' u)':'Free (0 u)'],['CPU',fmt(s.cpu)+'%'],['Hard exposure',s.hard_exposure]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {s.id===3&&<small className="cooling">Weaker cooling</small>}
    </article>})}</div></section>
}

export function Huddle({live}){
 const s=live.current
 const n=s.servers.length,dense=n>6
 const rx=dense?126:111,ry=dense?104:103,nodeR=dense?17:23,tempDy=dense?29:37,pad=dense?19:25
 const assigned=new Set((s.round_assignments??[]).map(a=>a.server))
 const coords=Object.fromEntries(s.servers.map((v,i)=>{
   const a=-Math.PI/2+2*Math.PI*i/n
   return [v.id,{x:200+rx*Math.cos(a),y:144+ry*Math.sin(a)}]
 }))
 return <article className="panel"><header className="panelhead"><h2><Orbit/>Penguin coordination</h2><span className="micro">{s.rotation_event?'Rotation wave':'Ring topology · '+n+' nodes'}</span></header>
 <div className="ringfield"><svg viewBox="0 0 400 286" role="img" aria-label={'Ring topology, round '+s.round}>
 <defs>{['moved','blocked'].map((v,i)=><marker key={v} id={v} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill={i?'#d4936a':'var(--mint)'}/></marker>)}</defs>
 <circle cx="200" cy="144" r={dense?136:129} className="outerorbit"/><circle cx="200" cy="144" r={dense?72:78} className="outerorbit"/>
 <polygon points={Object.values(coords).map(p=>p.x+','+p.y).join(' ')} className="edges"/>
 <text x="200" y="138" textAnchor="middle" className="svgsub">ROUND</text><text x="200" y="170" textAnchor="middle" className="svground">{String(s.round).padStart(3,'0')}</text>
 {s.servers.map(v=>{const {x,y}=coords[v.id];return <g key={v.id}><circle cx={x} cy={y} r={nodeR} className={'node'+(assigned.has(v.id)?' assigned':'')} stroke={colorFor(v.id-1)}/><text x={x} y={y+4} textAnchor="middle" className={'nodeid'+(dense?' compact':'')}>S{v.id}</text><text x={x} y={y+tempDy} textAnchor="middle" className="nodetemp">{v.temp.toFixed(1)}°</text></g>})}
 {s.transfers.map((t,i)=>{const a=coords[t.from],b=coords[t.to];if(!a||!b)return null;const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),blocked=t.blocked_by_guard
 const x1=a.x+dx*pad/len,y1=a.y+dy*pad/len,x2=b.x-dx*(pad+1)/len,y2=b.y-dy*(pad+1)/len
 return <g key={s.round+'-'+i} className="arrow"><line x1={x1} y1={y1} x2={x2} y2={y2} stroke={blocked?'#d4936a':'var(--mint)'} strokeWidth="3" strokeDasharray={blocked?'5 4':undefined} markerEnd={'url(#'+(blocked?'blocked':'moved')+')'}/><text x={(x1+x2)/2} y={(y1+y2)/2-5} textAnchor="middle" className="unitlabel">{t.units} u</text></g>})}
 </svg></div><div className="legend"><span>➜ Executed</span><span className="blocked">⇢ Guard blocked</span></div>
 {s.transfers.length>0&&<div className="move-list">{s.transfers.map((t,i)=><span key={i}>S{t.from} → S{t.to} · {t.units} u · {t.blocked_by_guard?'Blocked':'Moved'}</span>)}</div>}
 <div className="ringfoot"><div><small>This round</small><b>{s.transfers_proposed} proposed · {s.transfers_blocked} blocked</b></div><div><small>{live.partial?'Observed total':'Running total'}</small><b>{live.proposed} proposed · {live.blocked} blocked</b></div></div></article>
}

export function History({history}){
 const latest=history.at(-1), end=latest.round, begin=Math.max(0,end-99)
 const low=Math.min(30,...history.flatMap(f=>f.servers.map(s=>Math.floor(s.temp/10)*10)))
 const high=Math.max(80,...history.flatMap(f=>f.servers.map(s=>Math.ceil(s.temp/10)*10)))
 const y=t=>116-(t-low)/(high-low)*98,x=r=>35+(r-begin)/Math.max(1,end-begin)*500
 return <article className="panel chart"><header className="panelhead"><h2><Activity/>Temperature history</h2><span className="micro">Last 100 rounds</span></header>
 <svg viewBox="0 0 560 145" role="img" aria-label="Temperature per server with a 65 degree critical threshold">
 {[low,Math.round((low+high)/2),high].map(n=><g key={n}><line x1="35" x2="535" y1={y(n)} y2={y(n)} className="gridline"/><text x="28" y={y(n)+4} textAnchor="end">{n}°</text></g>)}
 <line x1="35" x2="535" y1={y(65)} y2={y(65)} stroke="#c56464" strokeDasharray="4 5"/><text x="534" y={y(65)-5} textAnchor="end">65°C</text>
 {latest.servers.map((s,i)=><g key={s.id}><path fill="none" stroke={colorFor(i)} strokeWidth="2" d={history.map((f,k)=>((!k||f.round!==history[k-1].round+1)?'M':'L')+x(f.round)+' '+y(f.servers[i].temp)).join(' ')}/><circle cx={x(end)} cy={y(s.temp)} r="2.5" fill={colorFor(i)}/></g>)}
 <text x="35" y="138">{begin}</text><text x="285" y="138" textAnchor="middle">Round</text><text x="535" y="138" textAnchor="end">{end}</text></svg>
 <div className="series">{latest.servers.map(s=><span key={s.id}><i style={{background:colorFor(s.id-1)}}/>S{s.id}</span>)}</div></article>
}
export function Tasks({tasks,assignments=[],scheduler}){
 return <article className="panel tasks"><header className="panelhead"><h2><Layers/>Incoming tasks</h2><span className="micro">{tasks.length} arrivals{scheduler?' · '+scheduler.replaceAll('_',' '):''}</span></header><div className="chips">{assignments.length?assignments.map((a,i)=>{const kind=a.task.load>=25?'hard':'easy';return <span key={a.task.id??i} className={'chip '+kind}>{kind.toUpperCase()} <b>{a.task.load}u</b><span className="chip-route">→ SRV–{String(a.server).padStart(2,'0')}</span></span>}):tasks.length?tasks.map((t,i)=><span key={i} className={'chip '+t.type}>{t.type.toUpperCase()} <b>{t.units}</b></span>):<span className="muted">No arrivals this round</span>}</div></article>
}
