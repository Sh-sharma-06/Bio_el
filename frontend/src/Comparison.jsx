import React,{useState} from 'react'
import {ChartNoAxesColumn,Info} from 'lucide-react'
const metrics={max_peak:'Maximum peak · °C',overheating_events:'Overheating events',degree_rounds_above_65:'Degree-rounds above 65 °C',spread:'Temperature spread · °C',jain:'Jain fairness'}
const cellKey=c=>[c.group,c.D,c.arrivals,c.hard_probability].join('/')
export default function Comparison({resource}){
 const [cell,setCell]=useState('all')
 if(!resource.data)return <div className="panel fallback" role="status">{resource.error?<>{resource.error} <button onClick={resource.retry}>Retry experiments</button></>:'Loading experiment results…'}</div>
 const d=resource.data, groups=new Map()
 for(const row of d.results){if(cell!=='all'&&cell!==cellKey(row))continue
   if(!groups.has(row.policy))groups.set(row.policy,[])
   groups.get(row.policy).push(row)
 }
 return <><div className="toolbar"><span><ChartNoAxesColumn size={16}/> Experiment results</span><label>Workload <select value={cell} onChange={e=>setCell(e.target.value)}><option value="all">All valid cells · equal weight</option>{d.cells.filter(c=>!c.saturated).map(c=><option key={cellKey(c)} value={cellKey(c)}>D {c.D} · {c.arrivals} arrivals · {c.hard_probability*100}% hard</option>)}</select></label></div>
 {d.saturated&&<p role="status">Skipped {d.skipped_cells.length} saturated cells.</p>}
 <div className="comparisons">{d.metrics.map(m=>{
 const rows=[...groups].map(([name,val])=>[name,val.reduce((sum,v)=>sum+v[m],0)/val.length])
 const max=m==='jain'?1:Math.max(0,...rows.map(v=>v[1]))
 return <article key={m} className="panel compare"><h2>{metrics[m]??m}</h2><small>{m==='jain'?'↑ Higher':'↓ Lower'} is better</small>
 {rows.length===0&&<p>No valid results.</p>}{rows.map(([n,v])=><div key={n} className={'barrow '+(n===d.recommended_policy?'rec':'')}><span>{n}{n===d.recommended_policy&&<em>Recommended</em>}</span><b>{v.toLocaleString(undefined,{maximumFractionDigits:3})}</b><div><i style={{width:(max?v/max*100:0)+'%'}}/></div></div>)}</article>})}</div>
 <aside className="panel caveats"><Info size={18}/><div>{d.caveats.map(c=><p key={c}>{c}</p>)}</div></aside></>
}
