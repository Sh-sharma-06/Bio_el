import React from 'react'
import {Activity, Box, Cpu, Fan, ListTree, ScanLine, Thermometer, ThermometerSun} from 'lucide-react'

const tempStops=[[30,224],[40,199],[48,182],[55,52],[60,25],[65,0]]
function hue(t){
  for(let i=1;i<tempStops.length;i++){
    const [a,h]=tempStops[i-1], [b,j]=tempStops[i]
    if(t<=b)return h+(j-h)*Math.max(0,(t-a)/(b-a))
  }
  return 0
}
const rackMasks=[
 '5.8% 16.5%,13.4% 16.5%,13.4% 88%,5.8% 88%',
 '14.8% 16.5%,22.5% 16.5%,22.5% 88%,14.8% 88%',
 '23.7% 16.5%,31.5% 16.5%,31.5% 88%,23.7% 88%',
 '32.7% 16.5%,40.5% 16.5%,40.5% 88%,32.7% 88%',
 '41.6% 16.5%,49.4% 16.5%,49.4% 88%,41.6% 88%',
 '50.5% 16.5%,58.3% 16.5%,58.3% 88%,50.5% 88%',
 '59.4% 16.5%,67.2% 16.5%,67.2% 88%,59.4% 88%',
 '68.3% 16.5%,76.2% 16.5%,76.2% 88%,68.3% 88%',
 '77.3% 16.5%,85.2% 16.5%,85.2% 88%,77.3% 88%',
 '86.4% 16.5%,94.2% 16.5%,94.2% 88%,86.4% 88%'
]
const centers=[9.6,18.6,27.6,36.6,45.5,54.4,63.3,72.2,81.2,90.3]
const serverLabel=id=>'SRV–'+String(id).padStart(2,'0')
const temperatures=f=>f.servers.map(s=>s.temp)
const average=f=>temperatures(f).reduce((a,b)=>a+b,0)/f.servers.length
const peak=f=>Math.max(...temperatures(f))
const minimum=f=>Math.min(...temperatures(f))

function Spark({data}){
 const values=data.filter(Number.isFinite)
 if(values.length<2)return null
 const lo=Math.min(...values),hi=Math.max(...values)
 const points=values.map((v,i)=>[i*100/(values.length-1),29-24*(v-lo)/(hi-lo||1)].join(',')).join(' ')
 return <svg viewBox="0 0 100 34" aria-hidden="true" className="spark"><polyline points={points} fill="none" stroke="currentColor" strokeWidth="2"/></svg>
}
export function Kpis({history}){
 const f=history.at(-1)
 const items=[
 ['Average temperature',Thermometer,'avg',average(f).toFixed(1),'°C',average],
 ['Maximum temperature',ThermometerSun,'max',peak(f).toFixed(1),'°C',peak],
 ['Cooling efficiency',Fan,'cool',f.cooling_efficiency?.toFixed(1)??'—','%',v=>v.cooling_efficiency],
 ['Active servers',Cpu,'active',f.servers.filter(v=>v.load>0).length,'/ '+f.servers.length,v=>v.servers.filter(s=>s.load>0).length]
 ]
 return <section className="kpis" aria-label="Fleet metrics">{items.map(([title,Icon,cls,num,unit,fn])=><article key={cls} className={'kpi '+cls} title={cls==='cool'?'Fraction of pre-tick temperature excess above ambient dissipated this tick':cls==='active'?'Servers with remaining assigned load':title}><Icon/><div><small>{title}</small><strong>{num}<em>{unit}</em></strong></div><Spark data={history.map(fn)}/></article>)}</section>
}

export function RackScene({frame}){
 const total=frame.servers.length
 const latest=frame.recent_assignments?.[0]
 const activeQueued=latest?.round===frame.round?latest:null
 const roundAssigned=new Map()
 for(const a of frame.round_assignments??[])roundAssigned.set(a.server,(roundAssigned.get(a.server)??0)+a.task.load)
 return <article className="panel scene"><header className="panelhead"><h2><Box/>Server thermal visualization</h2><span className="micro">Infrared view · {total} machines</span></header>
 <div className="room-scroll"><div className="room"><img src="/thermal-room.png" alt="Ten industrial server rack cabinets, shown in server ID order"/>
 {frame.servers.map((s,i)=><div key={s.id} className="mask" style={{clipPath:'polygon('+rackMasks[i%rackMasks.length]+')',backgroundColor:'hsl('+hue(s.temp)+' 92% 47%)'}}/>)}
 <aside className="thermalscale" aria-label="Thermal scale 30 to 70 degrees Celsius"><i/>{[70,60,50,40,30].map(t=><span key={t}>{t}°</span>)}</aside>
 <svg className="rackflows" viewBox="0 0 1000 385" aria-label="Workload transfers"><defs>{['pass','deny'].map((k,i)=><marker key={k} id={'rack-'+k} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5 0 10z" fill={i?'#e08a6d':'#89c2d9'}/></marker>)}</defs>
 {frame.transfers.map((t,i)=>{const fx=centers[t.from-1],tx=centers[t.to-1];if(fx==null||tx==null)return null;const x1=fx*10,x2=tx*10;return <path key={frame.round+'-'+i} d={'M'+x1+' 275 Q'+(x1+x2)/2+' '+(190-i*12)+' '+x2+' 275'} markerEnd={'url(#rack-'+(t.blocked_by_guard?'deny':'pass')+')'} fill="none" stroke={t.blocked_by_guard?'#e08a6d':'#89c2d9'} strokeWidth="3" strokeDasharray={t.blocked_by_guard?'5 4':undefined}><title>{t.from} → {t.to}, {t.units} units, {t.blocked_by_guard?'blocked':'executed'}</title></path>})}</svg>
 {frame.servers.map((s,i)=>{const added=roundAssigned.get(s.id),queued=activeQueued?.server===s.id,busy=s.load>0;return <div className={'rack-read '+(total>5?'dense ':'')+(queued||added?'receiving':'')} key={s.id} style={{left:(centers[i]??(10+i*9))+'%',borderTopColor:'hsl('+hue(s.temp)+' 90% 58%)'}}><small>{serverLabel(s.id)}</small><strong>{s.temp.toFixed(1)}°</strong><span>{s.health} · {busy?'Busy':'Free'}</span>{(queued||added)&&<span className="receipt">{queued?'Task assigned':'+'+added+'u'}</span>}</div>})}
 </div></div><footer className="scenefoot"><span><ScanLine size={13}/> Live surface temperatures</span><span>Workload arrows · dashed when blocked</span></footer></article>
}

export function Trend({history}){
 const rows=history.slice(-100),last=rows.at(-1),first=rows[0]
 const funcs=[['Avg',average,'var(--avg-line,#89c2d9)'],['Max',peak,'var(--max-line,#e08a6d)'],['Min',minimum,'var(--min-line,#468faf)']]
 const lo=Math.min(30,...rows.map(minimum)),hi=Math.ceil(Math.max(65,...rows.map(peak))/10)*10
 const x=r=>32+(r-first.round)/Math.max(1,last.round-first.round)*300,y=t=>107-(t-lo)/(hi-lo)*92
 return <article className="panel trend"><header className="panelhead"><h2><Activity/>Temperature trend</h2></header><div className="series">{funcs.map(([name,,color])=><span key={name}><i style={{background:color}}/>{name}</span>)}</div>
 <svg viewBox="0 0 355 132" role="img" aria-label="Average, maximum and minimum fleet temperature by round">{[lo,(lo+hi)/2,hi].map(t=><g key={t}><line x1="32" x2="336" y1={y(t)} y2={y(t)} className="gridline"/><text x="27" y={y(t)+3} textAnchor="end">{Math.round(t)}°</text></g>)}
 <line x1="32" x2="336" y1={y(65)} y2={y(65)} stroke="#b5655d" strokeDasharray="3 5"/>
 {funcs.map(([name,fn,col])=><g key={name}><path stroke={col} fill="none" strokeWidth="2" d={rows.map((f,i)=>(i&&rows[i-1].round===f.round-1?'L':'M')+x(f.round)+' '+y(fn(f))).join(' ')}/><circle r="2" cx={x(last.round)} cy={y(fn(last))} fill={col}/></g>)}
 <text x="32" y="125">{first.round}</text><text x="180" y="125">Round</text><text x="332" y="125" textAnchor="end">{last.round}</text></svg></article>
}
export function Distribution({frame}){
 const bands=[['Critical','≥65°','#d96b6b'],['Warning','55–65°','#e09f5a'],['Healthy','<55°','var(--mint)']]
 let pos=0
 const stops=bands.map(([name,,color])=>{const start=pos;pos+=100*frame.servers.filter(s=>s.health===name).length/frame.servers.length;return color+' '+start+'% '+pos+'%'})
 return <article className="panel distribution"><header className="panelhead"><h2><Thermometer/>Thermal distribution</h2></header><div className="distbody"><div className="donut" style={{background:'conic-gradient('+stops.join(',')+')'}}><b>{average(frame).toFixed(1)}°<small>Average</small></b></div><div>{bands.map(([name,range,color])=><p key={name}><i style={{background:color}}/>{name} <small>{range}</small><b>{frame.servers.filter(s=>s.health===name).length}</b></p>)}</div></div></article>
}

export function EventLog({history}){
 const events=[]
 for(let i=history.length-1;i>=0&&events.length<12;i--){
   const f=history[i],prior=history[i-1]
   const add=text=>events.push({round:f.round,text})
   for(const t of f.transfers)add('S'+t.from+' → S'+t.to+' · '+t.units+' units '+(t.blocked_by_guard?'blocked by guard':'transferred'))
   if(prior&&prior.round===f.round-1)f.servers.forEach((s,j)=>{if(s.health!==prior.servers[j].health)add('Server '+s.id+' entered '+s.health.toLowerCase()+' state')})
   if(f.round===0)add('Fleet initialized')
   else if(f.round_assignments?.length){
     for(const a of f.round_assignments){
       const tag=a.source==='queue'?a.task.name:(a.task.load>=25?'HARD':'EASY')+' '+a.task.load+'u'
       const chosen=a.candidates?.find(c=>c.id===a.server)
       add(tag+' → S'+a.server+(chosen?.score!=null?' (stress '+chosen.score.toFixed(3)+')':''))
     }
   }else if(!f.transfers.length&&f.incoming_tasks.length)add(f.incoming_tasks.length+' tasks assigned')
 }
 return <section className="panel eventlog"><h2><ListTree/>Event log</h2><div>{events.slice(0,12).map((e,i)=><p key={i}><small>R{String(e.round).padStart(3,'0')}</small>{e.text}</p>)}</div></section>
}
