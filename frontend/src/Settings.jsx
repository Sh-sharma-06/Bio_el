import React,{useEffect,useRef,useState} from 'react'
import {X,SlidersHorizontal} from 'lucide-react'

const fields={w1:'Temperature weight · w1',w2:'Load weight · w2',w3:'Exposure weight · w3',T:'Rotation interval · T',arrivals_per_round:'Arrivals per round',hard_probability:'Hard-task probability',task_lifetime:'Task lifetime · D',clear_every:'Clear interval · K'}
export default function Settings({config,presets,close,apply,busy,error,running}){
 const [draft,set]=useState(config),ref=useRef(null)
 useEffect(()=>{ref.current.showModal()},[])
 const change=(key,value)=>set(prev=>({...prev,[key]:value}))
 function range(key,min,max,step=1){return <label className="range" key={key}>{fields[key]}<output>{draft[key]}</output><input type="range" min={min} max={Math.max(max,draft[key])} step={step} value={draft[key]} onChange={e=>change(key,Number(e.target.value))}/></label>}
 const workload=Object.entries(presets.workloads).find(([,p])=>draft.clearing_mode==='lifetime'&&Object.entries(p).every(([k,v])=>draft[k]===v))?.[0]??''
 const policy=Object.entries(presets.schedulers).find(([,p])=>['scheduler','guard_enabled','wave_enabled','w1','w2','w3','T'].every(k=>p[k]===draft[k]))?.[0]??''
 return <dialog ref={ref} onCancel={close}><form onSubmit={e=>{e.preventDefault();apply(draft)}}><header className="panelhead"><h2><SlidersHorizontal/>Simulation settings</h2><button type="button" aria-label="Close settings" onClick={close}><X size={16}/></button></header>
 <fieldset disabled={busy}><legend>Placement</legend><div className="formgrid">
 <label>Scheduler preset<select value={policy} onChange={e=>{const p=presets.schedulers[e.target.value];set(prev=>({...prev,...Object.fromEntries(['scheduler','guard_enabled','wave_enabled','w1','w2','w3','T'].map(k=>[k,p[k]]))}))}}><option disabled value="">Custom</option>{Object.keys(presets.schedulers).map(k=><option key={k} value={k}>{k.replaceAll('_',' ')}</option>)}</select></label>
 <label>Scheduler<select value={draft.scheduler} onChange={e=>change('scheduler',e.target.value)}>{['penguin','thermal_aware','round_robin','least_loaded','none'].map(k=><option key={k} value={k}>{k.replaceAll('_',' ')}</option>)}</select></label></div>
 {['wave_enabled','guard_enabled'].map(k=><label className="check" key={k}><input type="checkbox" checked={draft[k]} onChange={e=>change(k,e.target.checked)}/>{k.replace('_',' ')}</label>)}
 {['w1','w2','w3'].map(k=>range(k,0,5,.05))}{range('T',1,20)}
 </fieldset><fieldset disabled={busy}><legend>Workload</legend><div className="formgrid">
 <label>Workload preset<select value={workload} onChange={e=>set(prev=>({...prev,...presets.workloads[e.target.value],clearing_mode:'lifetime'}))}><option disabled value="">Custom</option>{Object.keys(presets.workloads).map(k=><option key={k}>{k}</option>)}</select></label>
 <label>Clearing mode<select value={draft.clearing_mode} onChange={e=>change('clearing_mode',e.target.value)}><option>lifetime</option><option>batch</option></select></label></div>
 {range(draft.clearing_mode==='lifetime'?'task_lifetime':'clear_every',1,40)}{range('arrivals_per_round',0,40)}{range('hard_probability',0,1,.01)}
 <label>Seed<input required type="number" step="1" value={draft.seed} onChange={e=>change('seed',e.target.value===''?'':Number(e.target.value))}/></label>
 <input className="seed-slider" type="range" aria-label="Adjust seed" min={Math.min(0,draft.seed)} max={Math.max(2000,draft.seed)} value={draft.seed||0} onChange={e=>change('seed',Number(e.target.value))}/>
 </fieldset><footer>{running&&<p>Applying changes stops the clock and resets the simulation.</p>}{error&&<p role="alert">{error}</p>}<button className="primary" disabled={busy}>{busy?'Applying…':'Apply and reset'}</button></footer></form></dialog>
}
