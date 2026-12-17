import React, {useEffect, useRef, useState} from 'react'
import {Server, X} from 'lucide-react'

const PRESET_PROFILES = {
  cool: {
    label: 'Balanced cool (35 °C)',
    make: servers => servers.map(s => ({id: s.id, temp: 35.0, load: 0, hard_exposure: 0}))
  },
  hotspot: {
    label: 'Hotspot cluster (S1–S3 hot)',
    make: servers => servers.map(s => ({
      id: s.id,
      temp: s.id === 1 ? 68.0 : s.id === 2 ? 64.0 : s.id === 3 ? 67.0 : 36.0 + (s.id % 3),
      load: s.id <= 3 ? 30 : (s.id % 2) * 5,
      hard_exposure: s.id <= 3 ? 3 : 0,
    }))
  },
  gradient: {
    label: 'Staggered thermal ramp',
    make: servers => servers.map((s, idx) => ({
      id: s.id,
      temp: Number((36 + idx * 3.2).toFixed(1)),
      load: idx * 5,
      hard_exposure: idx >= 6 ? 2 : idx >= 3 ? 1 : 0,
    }))
  },
  stressed: {
    label: 'Near-critical (cool pocket S6 & S9)',
    make: servers => servers.map(s => ({
      id: s.id,
      temp: s.id === 6 || s.id === 9 ? 37.5 : 59.0 + (s.id % 4) * 2.5,
      load: s.id === 6 || s.id === 9 ? 0 : 25,
      hard_exposure: s.id === 6 || s.id === 9 ? 0 : 2,
    }))
  },
}

const healthFor = temp => temp >= 65 ? 'Critical' : temp >= 55 ? 'Warning' : 'Healthy'

export default function ServerPresets({servers, close, apply, busy, error, running}) {
  const [rows, setRows] = useState(() => servers.map(s => ({
    id: s.id, temp: Number(s.temp.toFixed(1)), load: s.load, hard_exposure: s.hard_exposure
  })))
  const [profile, setProfile] = useState('')
  const ref = useRef(null)
  useEffect(() => { ref.current?.showModal?.() }, [])

  function update(id, field, value) {
    setProfile('')
    setRows(prev => prev.map(r => r.id === id ? {...r, [field]: value} : r))
  }

  function applyProfile(key) {
    setProfile(key)
    if (PRESET_PROFILES[key]) setRows(PRESET_PROFILES[key].make(rows))
  }

  function submit(e) {
    e.preventDefault()
    apply(rows.map(r => ({
      id: r.id,
      temp: Number(r.temp),
      load: Number(r.load),
      hard_exposure: Number(r.hard_exposure),
    })))
  }

  return (
    <dialog ref={ref} onCancel={close} className="preset-dialog">
      <form onSubmit={submit}>
        <header className="panelhead">
          <h2><Server size={16}/> Preset server values</h2>
          <button type="button" aria-label="Close server presets" onClick={close}><X size={16}/></button>
        </header>
        <div className="preset-profiles">
          <span>Quick condition preset</span>
          <div className="preset-pills">
            {Object.entries(PRESET_PROFILES).map(([key, item]) => (
              <button type="button" key={key} aria-pressed={profile === key} onClick={() => applyProfile(key)}>
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="candidates">
          <table>
            <caption>Set initial temperature, current load, and hard-job exposure for all {rows.length} servers</caption>
            <thead>
              <tr><th>Server</th><th>Temp (°C)</th><th>Load (u)</th><th>Hard jobs</th><th>Condition</th></tr>
            </thead>
            <tbody>
              {rows.map(r => {
                const h = healthFor(Number(r.temp))
                return (
                  <tr key={r.id}>
                    <th>SRV–{String(r.id).padStart(2, '0')}{r.id === 3 && <small className="cooling-note">slow cool</small>}</th>
                    <td><input type="number" step="0.5" min="20" max="120" required aria-label={`Server ${r.id} temperature`} value={r.temp} onChange={e => update(r.id, 'temp', e.target.value)}/></td>
                    <td><input type="number" step="1" min="0" max="10000" required aria-label={`Server ${r.id} load`} value={r.load} onChange={e => update(r.id, 'load', e.target.value)}/></td>
                    <td><input type="number" step="1" min="0" max="10000" required aria-label={`Server ${r.id} hard jobs`} value={r.hard_exposure} onChange={e => update(r.id, 'hard_exposure', e.target.value)}/></td>
                    <td><span className={'health ' + h}>{h}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <footer>
          {running && <p>Applying server presets pauses the running clock.</p>}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Applying…' : 'Apply server values'}</button>
        </footer>
      </form>
    </dialog>
  )
}
