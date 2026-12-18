import React, {useState} from 'react'
import {Activity, ArrowRight, ListOrdered, Plus, Route, Server, SkipForward, Thermometer} from 'lucide-react'
import {api} from './data'

const degrees = value => value.toFixed(1) + ' °C'
const serverTag = id => 'SRV–' + String(id).padStart(2, '0')
const healthOf = temp => temp >= 65 ? 'Critical' : temp >= 55 ? 'Warning' : 'Healthy'
const BURDEN_PRESETS = [
  {label: 'Light (5 u)', load: '5', duration: '3'},
  {label: 'Moderate (15 u)', load: '15', duration: '4'},
  {label: 'Heavy / Hard (25 u)', load: '25', duration: '4'},
  {label: 'Intense (50 u)', load: '50', duration: '5'},
  {label: 'Extreme (80 u)', load: '80', duration: '5'},
]

export function TaskLifecycle({state, config, onToggleManualOnly, busy}) {
  const queue = state.queue ?? []
  const tracked = state.tracked_tasks ?? []
  const manualOnly = config?.arrivals_per_round === 0
  const reasonById = new Map((state.recent_assignments ?? []).map(r => [r.task.id, r.reason]))

  return (
    <article className="panel lifecycle">
      <header className="panelhead">
        <h2><Activity size={16}/> Queued task journey &amp; shifts</h2>
        <div className="controls">
          {tracked.length > 0 && <span className="micro">{tracked.length} tracked · scroll</span>}
          <span className={'state-pill ' + (manualOnly ? 'assigned' : 'free')}>
            {manualOnly ? 'Manual queue only · 0 random' : `Random arrivals: ${config?.arrivals_per_round ?? 2}/round`}
          </span>
          {onToggleManualOnly && config && (
            <button type="button" disabled={busy} onClick={onToggleManualOnly}>
              {manualOnly ? 'Resume random arrivals' : 'Use manual queue only'}
            </button>
          )}
        </div>
      </header>

      {queue.length > 0 && (
        <div className="lifecycle-waiting">
          {queue.map(q => (
            <div key={q.id} className="lifecycle-wait-item">
              <span className="state-pill free">Queued</span>
              <b>{q.name}</b>
              <span>{q.load} u · {q.duration} rounds · waiting for next tick</span>
            </div>
          ))}
        </div>
      )}

      {tracked.length === 0 && queue.length === 0 ? (
        <p className="muted">
          Queue a task and step or start the clock to follow its full journey: assigned server, working state, temperature rise, and rotation wave shifts.
        </p>
      ) : (
        <div className="lifecycle-list">
          {tracked.map(t => {
            const shifted = t.movements.some(m => !m.blocked_by_guard)
            const activeHoldings = Object.entries(t.holdings ?? {})
            const riseSign = t.temp_rise >= 0 ? '+' : ''
            const choiceReason = reasonById.get(t.id) ?? (
              `${t.kind === 'hard' ? 'Heavy/hard' : 'Light/easy'} task (${t.load} u) assigned to ${serverTag(t.assigned_server)} at ${degrees(t.initial_temp)} under ${state.scheduler} policy.`
            )
            return (
              <section key={t.id} className={'lifecycle-card ' + (t.status === 'working' ? 'is-working' : '')}>
                <div className="lifecycle-top">
                  <div className="controls">
                    <span className={'chip ' + t.kind}>{t.kind.toUpperCase()} {t.load}u</span>
                    <strong>{t.name}</strong>
                  </div>
                  <div className="controls">
                    {shifted && <span className="state-pill assigned">Shifted</span>}
                    <span className={'state-pill ' + (t.status === 'working' ? 'busy' : 'free')}>
                      {t.status === 'working' ? `Working · ${t.remaining_rounds} round${t.remaining_rounds === 1 ? '' : 's'} left` : 'Completed'}
                    </span>
                  </div>
                </div>

                <div className="journey-grid">
                  <div className="journey-step">
                    <small>1 · Assigned</small>
                    <b>R{t.assigned_round} → {serverTag(t.assigned_server)}</b>
                    <span>{t.load} units · {t.duration} rounds</span>
                  </div>
                  <div className="journey-step">
                    <small>2 · Working on</small>
                    <b>
                      {t.status === 'working' && activeHoldings.length
                        ? activeHoldings.map(([sid, u]) => `${serverTag(sid)} (${u}u)`).join(' + ')
                        : `Finished at R${t.expiry_round}`}
                    </b>
                    <span>{t.status === 'working' ? 'Active execution on server(s)' : 'Workload cleared'}</span>
                  </div>
                  <div className="journey-step">
                    <small>3 · Temp rise</small>
                    <b>{degrees(t.initial_temp)} → {degrees(t.current_temp)} ({riseSign}{t.temp_rise.toFixed(1)} °C)</b>
                    <span>1st tick {degrees(t.after_assign_temp)} · Peak {degrees(t.peak_temp)}</span>
                  </div>
                  <div className="journey-step">
                    <small>4 · Task shift / movement</small>
                    {t.movements.length ? (
                      <ul className="shift-list">
                        {t.movements.map((m, i) => (
                          <li key={i} className={m.blocked_by_guard ? 'blocked' : ''}>
                            R{m.round}: {m.blocked_by_guard ? 'Blocked' : 'Shifted'} <b>{m.units}u</b> {serverTag(m.from_server)} → {serverTag(m.to_server)} ({m.donor_temp.toFixed(1)}° → {m.target_temp.toFixed(1)}°)
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span>{t.status === 'working' ? 'No shift yet (waves run every T rounds when > 55 °C)' : 'Completed without needing a shift'}</span>
                    )}
                  </div>
                </div>
                <div className="lifecycle-reason">
                  <b>Why {serverTag(t.assigned_server)} was chosen:</b> {choiceReason}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </article>
  )
}

function explainChoice(record, heatPerUnit) {
  const chosen = record.candidates.find(s => s.id === record.server)
  if (!chosen) return null
  const isHard = record.task.load >= 25
  const heatAdded = (heatPerUnit ?? 0.2) * record.task.load
  const excluded = record.candidates.filter(c => !c.eligible)
  const eligibleOthers = record.candidates.filter(c => c.eligible && c.id !== chosen.id)
  const runner = record.scheduler === 'penguin'
    ? eligibleOthers.sort((a, b) => (a.score - b.score) || (a.id - b.id))[0]
    : record.scheduler === 'thermal_aware'
    ? eligibleOthers.sort((a, b) => (a.temp - b.temp) || (a.id - b.id))[0]
    : record.scheduler === 'least_loaded'
    ? eligibleOthers.sort((a, b) => (a.load - b.load) || (a.id - b.id))[0]
    : eligibleOthers[0]

  return (
    <div className="why-chosen">
      <div>
        <strong>Why Server {record.server} was chosen</strong>
        <p>
          <b>Task heaviness:</b> {isHard ? 'Heavy / Hard' : 'Light / Easy'} ({record.task.load} units{' '}
          {isHard ? '≥ 25 u threshold' : '< 25 u threshold'}, +{heatAdded.toFixed(1)} °C/tick for {record.task.duration} rounds).{' '}
          {isHard
            ? excluded.length
              ? `Because the task is heavy, ${excluded.map(e => `${serverTag(e.id)} (${degrees(e.temp)})`).join(', ')} ${excluded.length === 1 ? 'was' : 'were'} excluded as hottest before selection.`
              : 'All servers were tied in temperature, so every server stayed eligible.'
            : 'Because the task is light (< 25 u), no server was excluded for temperature.'}
        </p>
        <p>
          <b>Server condition:</b> {serverTag(chosen.id)} entered the round at {degrees(chosen.temp)} ({healthOf(chosen.temp)}),{' '}
          {chosen.load} u load, and {chosen.exposure} hard jobs
          {chosen.score != null ? ` (stress ${chosen.score.toFixed(4)})` : ''}.
          {runner && (
            <> It beat runner-up {serverTag(runner.id)} ({degrees(runner.temp)}, {runner.load} u
            {runner.score != null ? `, stress ${runner.score.toFixed(4)}` : ''}).</>
          )}
        </p>
      </div>
    </div>
  )
}

export function Decision({state}) {
  const queued = state.recent_assignments ?? []
  const round = state.round_assignments ?? []
  const seen = new Set(queued.map(r => r.task.id))
  const records = [...queued, ...round.filter(r => !seen.has(r.task.id))]
  const [selection, select] = useState('')
  const record = records.find(r => r.task.id === selection) ?? records[0]
  if (!record) return <article className="panel decision"><header className="panelhead"><h2><Route/>Assignment trace</h2></header><p>Advance a round or queue a task to see how the scheduler scores all {state.servers?.length ?? 10} servers and routes each workload.</p></article>
  const chosen = record.candidates.find(s => s.id === record.server)
  const kind = record.task.load >= 25 ? 'hard' : 'easy'
  const scores = record.candidates.map(c => c.score).filter(Number.isFinite)
  const maxScore = scores.length ? Math.max(...scores, 0.001) : 1
  return <article className="panel decision"><header className="panelhead"><h2><Route/>Assignment trace</h2>
    <label>Inspect <select value={records.some(r=>r.task.id===selection)?selection:''} onChange={e=>select(e.target.value)}>
      <option value="">{queued.length && records[0]===queued[0] ? 'Latest queued assignment' : 'Latest assignment'}</option>{records.map(r=><option key={r.task.id} value={r.task.id}>R{r.round} · {r.task.name} → S{r.server}</option>)}</select></label></header>
    <div className="assign-flow">
      <div className="flow-step"><small>1 · Task & burden</small><b><span className={'chip '+kind}>{kind.toUpperCase()}</span> {record.task.name}</b><span>{record.task.load} units · {record.task.duration} rounds (+{degrees((state.heat_per_load_unit ?? 0.2) * record.task.load)}/tick)</span></div>
      <ArrowRight size={16} className="flow-arrow"/>
      <div className="flow-step"><small>2 · Condition & rule</small><strong>{record.scheduler.replaceAll('_',' ')}</strong><span>{record.reason}</span></div>
      <ArrowRight size={16} className="flow-arrow"/>
      <div className="flow-step target"><small>3 · Assigned server</small><b>Server {record.server} ({serverTag(record.server)})</b><span>{chosen?.score!=null ? 'Stress '+chosen.score.toFixed(4)+' · ' : ''}{degrees(chosen.without_task)} → {degrees(chosen.with_task)}</span></div>
    </div>
    {explainChoice(record, state.heat_per_load_unit)}
    {record.task.details&&<p>{record.task.details}</p>}
    <div className="candidates"><table><caption>All {record.candidates.length} server conditions immediately before placement and one-tick projections</caption>
    <thead><tr>{['Server','Condition','Load','Hard jobs','Stress','Projected','Decision'].map(v=><th key={v}>{v}</th>)}</tr></thead>
    <tbody>{record.candidates.map(s=>{const h=healthOf(s.temp);return <tr key={s.id} className={s.id===record.server?'selected':!s.eligible?'excluded':''}><th>{serverTag(s.id)}</th><td><span className={'health '+h}>{degrees(s.temp)} · {h}</span></td><td>{s.load} u</td><td>{s.exposure}</td><td>{s.score!=null?<span className="score-cell">{s.score.toFixed(4)}<span className="score-track"><i style={{width:Math.min(100,s.score/maxScore*100)+'%'}}/></span></span>:'—'}</td><td>{degrees(s.without_task)} → {degrees(s.with_task)}</td><td>{s.id===record.server?'✓ Assigned':s.eligible?'Available':'Hottest · excluded'}</td></tr>})}</tbody></table></div>
    <div className="heat-result"><Thermometer size={16}/><div>Server {record.server} reached <b>{degrees(record.actual_temp)}</b>. Without this task, the model predicts {degrees(chosen.without_task)} for the same tick. Task contribution <b>+{degrees(chosen.with_task-chosen.without_task)}</b>.</div></div>
  </article>
}

export function TaskQueue({state,ingest,controls,openLive,openServerPresets,config,onToggleManualOnly,appBusy}) {
  const [name,setName]=useState(''), [units,setUnits]=useState('25'), [duration,setDuration]=useState('4')
  const [details,setDetails]=useState(''), [busy,setBusy]=useState(false), [message,setMessage]=useState('')
  async function enqueueOnly(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const result=await api('/sim/tasks',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({name:name.trim(),details,load:Number(units),duration:Number(duration)})})
      ingest(result)
      setMessage(name.trim()+' added to the queue.')
      setName('');setDetails('')
    } catch(err){setMessage(err.message)} finally {setBusy(false)}
  }
  async function assignAndStep() {
    if(!name.trim())return
    setBusy(true)
    try {
      await api('/sim/tasks',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({name:name.trim(),details,load:Number(units),duration:Number(duration)})})
      const stepped=await api('/sim/step',{method:'POST'})
      ingest(stepped)
      const placed=stepped.recent_assignments?.[0]
      setMessage(placed ? `${placed.task.name} assigned to Server ${placed.server}.` : 'Assigned and stepped.')
      setName('');setDetails('')
    } catch(err){setMessage(err.message)} finally {setBusy(false)}
  }
  const queue=state.queue??[]
  const numericUnits=Number(units)
  return <><div className="title"><div><h1>Task queue</h1><p>Preset server conditions, turn off random arrivals if desired, add tasks to the queue, and watch assignment, temperature rise, and task shifts.</p></div><div className="controls">{openServerPresets&&<button type="button" onClick={openServerPresets}><Server size={15}/>Preset servers</button>}<button onClick={openLive}>Live Simulation <ArrowRight size={15}/></button></div></div>
  <div className="queue-grid"><form className="panel task-form" onSubmit={enqueueOnly}><header className="panelhead"><h2><Plus/>Add a task</h2></header>
    <label>Task name<input required maxLength="100" value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Render a video"/></label>
    <div className="burden-presets"><span>Task burden preset</span><div className="preset-pills">{BURDEN_PRESETS.map(p=><button type="button" key={p.label} aria-pressed={units===p.load} onClick={()=>{setUnits(p.load);setDuration(p.duration)}}>{p.label}</button>)}</div></div>
    <div className="formgrid"><label>Load (units)<input required type="number" min="1" max="10000" value={units} onChange={e=>setUnits(e.target.value)}/></label>
    <label>Duration (rounds)<input required type="number" min="1" max="10000" value={duration} onChange={e=>setDuration(e.target.value)}/></label></div>
    <label>Task details<textarea rows="2" maxLength="1000" value={details} onChange={e=>setDetails(e.target.value)}/></label>
    {numericUnits>0&&Number.isFinite(state.heat_per_load_unit)&&<p className="estimate"><span className={'chip '+(numericUnits>=25?'hard':'easy')}>{numericUnits>=25?'HEAVY / HARD':'LIGHT / EASY'}</span> First-tick heat contribution <b>+{degrees(numericUnits*state.heat_per_load_unit)}</b> on the assigned server. Loads of 25 units or more count as hard jobs and exclude the hottest server(s).</p>}
    <div className="controls"><button className="primary" disabled={busy||!name.trim()}><Plus size={15}/>{busy?'Adding…':'Queue task'}</button><button type="button" disabled={busy||!name.trim()||state.running} title={state.running?'Pause simulation to step manually':'Queue this task and advance one round immediately'} onClick={assignAndStep}><SkipForward size={15}/>Assign &amp; step</button></div> <span role="status">{message}</span></form>
    <div className="queue-right"><article className="panel waiting"><header className="panelhead"><h2><ListOrdered/>Waiting tasks</h2><span>{queue.length} queued</span></header>
    {queue.length?<ol>{queue.map(t=><li key={t.id}><b>{t.name}</b> · {t.load} units · {t.duration} rounds</li>)}</ol>:<p>The queue is empty.</p>}</article>{controls}</div></div>
    <TaskLifecycle state={state} config={config} onToggleManualOnly={onToggleManualOnly} busy={appBusy}/>
    <Decision state={state}/></>
}
