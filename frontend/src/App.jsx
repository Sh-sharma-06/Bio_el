import React,{useEffect,useRef,useState} from 'react'
import {BellRing,Cpu,Radio,ChartNoAxesColumn,Sun,Moon,Play,Pause,SkipForward,RotateCcw,Settings2,Server,Snowflake,Home,Info,Timer,ListOrdered,Volume2,VolumeX} from 'lucide-react'
import {api,useLive,useResource} from './data'
import Settings from './Settings'
import ServerPresets from './ServerPresets'
import {TaskQueue,Decision,TaskLifecycle} from './TaskQueue'
import Comparison from './Comparison'
import {Servers,Huddle,History,Tasks} from './Telemetry'
import {Kpis,RackScene,Trend,Distribution,EventLog} from './Thermal'
import HardwareTab from './hardware/HardwareTab'
import {beepPiezo} from './hardware/buzzer'

export default function App(){
 const live=useLive(),s=live.current,configs=useResource('/sim/config'),presets=useResource('/sim/presets'),latest=useResource('/experiments/latest')
 const [cfg,setCfg]=useState(null),[view,setView]=useState('overview'),[editing,setEditing]=useState(false),[presettingServers,setPresettingServers]=useState(false)
 const [pending,setPending]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const [meanThreshold,setMeanThreshold]=useState(()=>{try{const v=Number(localStorage.getItem('thermal-mean-threshold'));return Number.isFinite(v)&&v>=20&&v<=100?v:55}catch{return 55}})
 const [thresholdInput,setThresholdInput]=useState(()=>String(meanThreshold))
 const [buzzerMuted,setBuzzerMuted]=useState(false),[testRing,setTestRing]=useState(false)
 const audioCtxRef=useRef(null)
 const [theme,setTheme]=useState(()=>document.documentElement.dataset.theme==='dark'?'dark':'light')
 useEffect(()=>{document.documentElement.dataset.theme=theme},[theme])
 const meanTemp=s?(Number.isFinite(s.mean_temp)?s.mean_temp:s.servers?.length?s.servers.reduce((a,v)=>a+v.temp,0)/s.servers.length:35):35
 const meanCrossed=Boolean(s&&meanTemp>=meanThreshold)
 const buzzerActive=Boolean(s&&(meanCrossed||(s.overheating_now?.length??0)>0))||testRing
 useEffect(()=>{
   if(buzzerMuted||!buzzerActive)return
   beepPiezo(audioCtxRef)
   const id=setInterval(()=>beepPiezo(audioCtxRef),1200)
   return ()=>clearInterval(id)
 },[buzzerActive,buzzerMuted])
 function applyThreshold(raw){
   const next=Number(raw)
   if(!Number.isFinite(next)||next<20||next>100){setError('Threshold must be between 20 and 100 °C.');return}
   setError('');setMeanThreshold(next);setThresholdInput(String(next))
   try{localStorage.setItem('thermal-mean-threshold',String(next))}catch{}
   setNotice(`Mean temperature buzzer threshold set to ${next.toFixed(1)} °C.`)
   beepPiezo(audioCtxRef)
 }
 function ringBuzzerNow(){
   setBuzzerMuted(false)
   beepPiezo(audioCtxRef)
   setTestRing(true)
   setTimeout(()=>setTestRing(false),1400)
 }
 function toggleTheme(){
   const next=theme==='light'?'dark':'light'
   setTheme(next)
   try{localStorage.setItem('thermal-dynamics-theme',next)}catch{/* Use session state when storage is unavailable. */}
 }
 const config=cfg??configs.data
 async function command(cmd,next){
   setPending(cmd);setError('');setNotice('')
   try{
     if(next){
       const saved=await api('/sim/config',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)})
       setCfg(saved);setEditing(false);setNotice('Configuration applied. Simulation paused and reset.')
       await live.refresh()
     }else{
       const frame=await api('/sim/'+cmd,{method:'POST'});live.ingest(frame)
       if(cmd==='reset')setNotice('Simulation reset to round 0.')
     }
   }catch(e){setError(e.message)}finally{setPending('')}
 }
 async function applyServers(servers){
   setPending('servers');setError('');setNotice('')
   try{
     const next=await api('/sim/servers',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({servers})})
     live.ingest(next);setPresettingServers(false);setNotice('Server conditions preset.')
   }catch(e){setError(e.message)}finally{setPending('')}
 }
 async function toggleManualOnly(){
   if(!config)return
   const nextArrivals=config.arrivals_per_round===0?(presets.data?.workloads?.stress?.arrivals_per_round??2):0
   setPending('config');setError('');setNotice('')
   try{
     const saved=await api('/sim/config',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...config,arrivals_per_round:nextArrivals})})
     setCfg(saved)
     setNotice(nextArrivals===0?'Manual queue mode enabled (random arrivals paused).':'Random arrivals resumed ('+nextArrivals+'/round).')
     await live.refresh()
   }catch(e){setError(e.message)}finally{setPending('')}
 }
 const workload=Object.entries(presets.data?.workloads??{}).find(([,p])=>config?.clearing_mode==='lifetime'&&Object.entries(p).every(([k,v])=>config?.[k]===v))?.[0]??'custom'
 const stage=!s?'Connecting':!s.round?'Initial distribution':s.rotation_event?'Rotation wave':'Workload placement'
 const elapsed=Math.floor(s?.elapsed_seconds??0)
 const nextWave=config?.wave_enabled&&s?.scheduler==='penguin'?config.T-(s.round%config.T):null
 async function speed(multiplier){
   setPending('speed');setError('')
   try{live.ingest(await api('/sim/speed',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({multiplier})}))}
   catch(e){setError(e.message)}finally{setPending('')}
 }
 const controls=s&&<article className="panel controlpanel"><header className="panelhead"><h2><Settings2/>Simulation controls</h2><button className="iconbtn" aria-label="Settings" disabled={!config||!presets.data||!!pending} onClick={()=>{setEditing(true);setError('')}}><Settings2 size={15}/></button></header>
 <div className="clockline"><span data-testid="round">Round {s.round}</span><span>{stage}</span></div>
 {nextWave!==null&&<><progress aria-label="Rotation cycle progress" max={config.T} value={s.round&&nextWave===config.T?config.T:config.T-nextWave}/><small className="nextwave">Next wave in {nextWave} round{nextWave===1?'':'s'}</small></>}
 <div className="elapsed"><Timer size={13}/>Elapsed {String(Math.floor(elapsed/60)).padStart(2,'0')}:{String(elapsed%60).padStart(2,'0')} <span className="workload">{workload} workload</span></div>
 <div className="controlrow"><button className="primary" disabled={!!pending} onClick={()=>command(s.running?'stop':'start')}>{s.running?<Pause size={14}/>:<Play size={14}/>} {s.running?'Pause':s.round?'Resume':'Start'}</button><button disabled={!!pending||s.running} onClick={()=>command('step')}><SkipForward size={14}/>Step</button><button disabled={!!pending} onClick={()=>command('reset')}><RotateCcw size={14}/>Reset</button><button type="button" disabled={!!pending} onClick={()=>{setPresettingServers(true);setError('')}}><Server size={14}/>Preset servers</button></div>
 <div className="speed"><span>Simulation speed</span>{[.5,1,2].map(v=><button disabled={!!pending} key={v} aria-pressed={(s.speed??1)===v} onClick={()=>speed(v)}>{v}×</button>)}</div></article>
 return <><header className="mast"><div className="wrap navrow"><div className="brand"><Snowflake className="brandmark"/><div><h1>THERMAL DYNAMICS</h1><small>Bio-Inspired Server Thermal Management</small></div></div>
 <nav aria-label="Views">{[['overview','Overview',Home],['live','Live Simulation',Radio],['queue','Task Queue',ListOrdered],['compare','Thermal Analytics',ChartNoAxesColumn],['hardware','Hardware',Cpu],['system','System Information',Info]].map(([key,label,Icon])=><button key={key} aria-current={view===key?'page':undefined} onClick={()=>setView(key)}><Icon size={15}/>{label}</button>)}</nav>
 <div className="navright"><span className={'connection '+(live.status==='Connected'?'on':'')}><i/>{live.status}</span><span className="simstatus">{s?.running?'Running':'Paused'}</span><button className="iconbtn" aria-label={'Switch to '+(theme==='dark'?'light':'dark')+' mode'} onClick={toggleTheme}>{theme==='dark'?<Sun size={16}/>:<Moon size={16}/>}</button></div></div></header>
 <main className="wrap cockpit">
 {[['configuration',configs],['presets',presets]].map(([name,res])=>res.error?<p key={name} role="alert">Failed to load {name}: {res.error} <button onClick={res.retry}>Retry</button></p>:!res.data?<p key={name} role="status">Loading {name}…</p>:null)}
 {live.error&&<p role="alert">{live.error} <button onClick={live.retry}>Reconnect</button></p>}
 {s?.saturated&&<p className="alert" role="alert">Overloaded: results not comparable</p>}{meanCrossed&&<p className="alert buzzer-alert" role="alert"><BellRing size={15}/> Mean temperature {meanTemp.toFixed(1)} °C crossed threshold {meanThreshold.toFixed(1)} °C — buzzer ringing!</p>}{notice&&<p role="status">{notice}</p>}{error&&!editing&&!presettingServers&&<p role="alert">{error}</p>}
 {view==='hardware'?<HardwareTab state={s} config={config} status={live.status} command={command} ingest={live.ingest} pending={pending} meanThreshold={meanThreshold} meanCrossed={meanCrossed} buzzerMuted={buzzerMuted} setBuzzerMuted={setBuzzerMuted} testRing={testRing} onRingTest={ringBuzzerNow}/>:view==='queue'&&s?<TaskQueue state={s} ingest={live.ingest} controls={controls} openLive={()=>setView('live')} openServerPresets={()=>{setPresettingServers(true);setError('')}} config={config} onToggleManualOnly={toggleManualOnly} appBusy={!!pending}/>:view==='compare'?<><h2 className="pagetitle">Thermal analytics</h2>{s&&<div className="analyticgrid"><Trend history={live.history}/><Distribution frame={s}/></div>}<Comparison resource={latest}/></>:view==='system'?<section className="panel info"><h2>System information</h2><p>Ten virtual servers share hard and easy tasks. Each tick combines load-driven heating with cooling toward 35 °C. Server 3 cools more slowly.</p><h3>Coordination</h3><p>Penguin assigns work by stress. On a rotation wave, eligible hot servers propose moving work to a lower-stress neighbour. The guard checks predicted temperatures before accepting a proposal.</p><h3>Reading the instruments</h3><p>The rack texture illustrates hardware. Each cabinet has one modelled temperature. Arrows track workload transfers. Cooling efficiency measures the fraction of pre-tick temperature excess above ambient dissipated in the last tick. The reading begins when excess heat is available.</p><p>Active servers have load remaining after rotation and clearing. Elapsed time counts running wall time. Round count continues until you pause or reset.</p>{config&&<dl>{Object.entries(config).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl>}</section>:!s?<div className="panel fallback" role="status">Waiting for simulation telemetry…</div>:<>
 {view==='live'&&<section className="panel threshold-bar" aria-label="Mean temperature buzzer threshold">
   <form className="threshold-form" onSubmit={e=>{e.preventDefault();applyThreshold(thresholdInput)}}>
     <label>Mean temp threshold (°C)
       <input type="number" step="0.5" min="20" max="100" value={thresholdInput} onChange={e=>setThresholdInput(e.target.value)}/>
     </label>
     <button type="submit" className="primary">Set threshold</button>
     <div className="preset-pills">{[45,50,55,65].map(v=><button type="button" key={v} aria-pressed={meanThreshold===v} onClick={()=>applyThreshold(v)}>{v}°C</button>)}</div>
   </form>
   <div className="controls">
     <span className={'state-pill '+(buzzerActive?'ringing':'free')}><BellRing size={12}/> {meanCrossed?`RINGING · Mean ${meanTemp.toFixed(1)}° ≥ ${meanThreshold.toFixed(1)}°`:testRing?'BUZZER RINGING':`QUIET · Mean ${meanTemp.toFixed(1)}° / ${meanThreshold.toFixed(1)}°`}</span>
     <button type="button" aria-pressed={!buzzerMuted} onClick={()=>{const next=!buzzerMuted;setBuzzerMuted(next);if(!next)beepPiezo(audioCtxRef)}}>{buzzerMuted?<VolumeX size={14}/>:<Volume2 size={14}/>}{buzzerMuted?'Muted':'Sound ON'}</button>
     <button type="button" onClick={ringBuzzerNow}><BellRing size={14}/>Ring buzzer</button>
   </div>
 </section>}
 <Kpis history={live.history}/>
 <div className="hero-grid"><RackScene frame={s}/><div className="coord"><Huddle live={live}/><div className="coord-note"><Snowflake size={16}/> Neighbours share workload around a {s.servers.length}-server ring.</div></div></div>
 {(view==='live'||(s.tracked_tasks?.length??0)>0)&&<TaskLifecycle state={s} config={config} onToggleManualOnly={toggleManualOnly} busy={!!pending}/>}
 <Decision state={s}/>
 <div className="instrument-grid"><Trend history={live.history}/>{controls}<Distribution frame={s}/></div>
 <EventLog history={live.history}/><Servers servers={s.servers} assignments={s.round_assignments}/>{view==='live'&&<History history={live.history}/>}<Tasks tasks={s.incoming_tasks} assignments={s.round_assignments} scheduler={s.scheduler}/></>}
 {editing&&<Settings config={config} presets={presets.data} close={()=>setEditing(false)} busy={!!pending} error={error} running={s?.running} apply={next=>command('config',next)}/>}
 {presettingServers&&s&&<ServerPresets servers={s.servers} close={()=>setPresettingServers(false)} busy={!!pending} error={error} running={s.running} apply={applyServers}/>}</main></>
}
