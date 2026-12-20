import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  BellRing,
  BookOpen,
  Cable,
  Cpu,
  Monitor,
  Pause,
  Play,
  Plus,
  Radio,
  SkipForward,
  Thermometer,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react'
import { api } from '../data'
import './hardware.css'

function ledColor(server) {
  if (server.health === 'Critical' || server.temp >= 65) return '#ef4444'
  if (server.health === 'Warning' || server.temp >= 55) return '#f59e0b'
  return server.temp >= 45 ? '#2dd4bf' : '#38bdf8'
}

export default function HardwareTab({
  state,
  config,
  status,
  command,
  ingest,
  pending,
  meanThreshold = 55,
  meanCrossed = false,
  buzzerMuted = false,
  setBuzzerMuted,
  testRing = false,
  onRingTest,
}) {
  const [hwBusy, setHwBusy] = useState(false)
  const [hwNote, setHwNote] = useState('')
  const [lastShift, setLastShift] = useState({ round: null, transfers: [] })
  const [lastChoice, setLastChoice] = useState(null)
  const [lcdPage, setLcdPage] = useState(1)

  const servers = state?.servers ?? []
  const count = servers.length
  const liveTransfers = state?.transfers ?? []
  const overheating = state?.overheating_now ?? []
  const alarmOn = overheating.length > 0 || meanCrossed || testRing
  const guardOn = config ? Boolean(config.guard_enabled) : true
  const periodT = config?.T ?? 2
  const round = state?.round ?? 0
  const meanTemp = state ? (Number.isFinite(state.mean_temp) ? state.mean_temp : count ? servers.reduce((a, v) => a + v.temp, 0) / count : 35) : 35
  const activeCount = servers.filter((srv) => srv.load > 0).length
  const peakSrv = count ? servers.reduce((best, srv) => (srv.temp > best.temp ? srv : best), servers[0]) : null
  const coolestSrv = count ? servers.reduce((best, srv) => (srv.temp < best.temp ? srv : best), servers[0]) : null

  useEffect(() => {
    if (liveTransfers.length > 0) {
      setLastShift({ round, transfers: liveTransfers })
    }
  }, [round, liveTransfers])

  useEffect(() => {
    const latestAssign = state?.recent_assignments?.[0] ?? state?.round_assignments?.[0]
    if (latestAssign) setLastChoice(latestAssign)
  }, [state?.recent_assignments, state?.round_assignments])

  function triggerTestBuzzer() {
    if (onRingTest) onRingTest()
    setHwNote('Buzzer test ringing (GPIO 25)')
  }

  function cycleLcdPage() {
    setLcdPage((prev) => {
      const next = (prev % 3) + 1
      setHwNote(`LCD Screen switched to Page ${next}/3`)
      return next
    })
  }

  const shownTransfers = liveTransfers.length > 0 ? liveTransfers : lastShift.transfers
  const showingLiveWave = liveTransfers.length > 0
  const displayedChoice = state?.recent_assignments?.[0] ?? state?.round_assignments?.[0] ?? lastChoice

  async function queueButtonTask(kind) {
    setHwBusy(true)
    setHwNote('')
    const isHard = kind === 'hard'
    const payload = {
      name: isHard ? 'HIL Hard Task' : 'HIL Easy Task',
      details: 'Queued from Hardware tab pushbutton',
      load: isHard ? 25 : 5,
      duration: isHard ? 4 : 3,
    }
    try {
      const updated = await api('/sim/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (ingest) ingest(updated)
      setHwNote(`Queued ${payload.name} (${payload.load} u)`)
    } catch (err) {
      setHwNote(err.message)
    } finally {
      setHwBusy(false)
    }
  }

  // Dynamic ring coordinates computed from streamed server count (s.servers.length)
  const cx = 787
  const cy = 286
  const ringR = count > 6 ? 104 : 94
  const labelR = ringR + 25
  const ledR = count > 6 ? 12 : 15
  const coords = Object.fromEntries(
    servers.map((srv, idx) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * idx) / Math.max(1, count)
      return [
        srv.id,
        {
          x: cx + ringR * Math.cos(angle),
          y: cy + ringR * Math.sin(angle),
          lx: cx + labelR * Math.cos(angle),
          ly: cy + labelR * Math.sin(angle),
        },
      ]
    })
  )

  // Potentiometer dial angle mapped across T = 1..20
  const clampedT = Math.max(1, Math.min(20, Number(periodT) || 1))
  const potAngle = (-135 + ((clampedT - 1) / 19) * 270) * (Math.PI / 180)
  const potX = 472 + 15 * Math.sin(potAngle)
  const potY = 438 - 15 * Math.cos(potAngle)

  const oledCols = count > 5 ? 2 : 1
  const oledRows = Math.ceil(Math.max(1, count) / oledCols)

  const lcdLines =
    lcdPage === 1
      ? [
          `R${String(round).padStart(3, '0')} MEAN:${meanTemp.toFixed(1)}C`,
          `PEAK:S${peakSrv?.id ?? 1} ${peakSrv ? peakSrv.temp.toFixed(1) : '35.0'}C`,
          `ACT:${activeCount}/${count || 10} GRD:${guardOn ? 'ON ' : 'OFF'}`,
          alarmOn ? 'ALARM: OVERHEAT!' : `SENS:${count || 10}xDS18B20 OK`,
        ]
      : lcdPage === 2
        ? [
            `POL:${(state?.scheduler ?? 'penguin').slice(0, 14).toUpperCase()}`,
            `MAX:S${peakSrv?.id ?? 1} ${peakSrv ? peakSrv.temp.toFixed(1) : '35.0'}C`,
            `MIN:S${coolestSrv?.id ?? 1} ${coolestSrv ? coolestSrv.temp.toFixed(1) : '35.0'}C`,
            `T=${periodT}R  THR:${meanThreshold.toFixed(0)}C`,
          ]
        : [
            '1W BUS: GPIO4   OK',
            `PROBES: ${count || 10}x DS18B20`,
            'AMB:35.0C  GPIO17',
            'I2C:0x27+0x3C  OK',
          ]

  const wiringRows = [
    ['20×4 Character LCD (PCF8574)', 'GPIO 21 (SDA) / GPIO 22 (SCL)', 'I²C (0x27, 5 V)', 'Displays live mean/peak temp, active servers, Guard state & alarm status'],
    ['SSD1306 128×64 OLED', 'GPIO 21 (SDA) / GPIO 22 (SCL)', 'I²C (0x3C, 3.3 V)', 'Shows round, per-server temp/load, and Guard state'],
    [`${count || 10}× DS18B20 Temp Sensors (S1–S${count || 10})`, 'GPIO 4 (DQ + 4.7 kΩ pull-up)', '1-Wire Digital Bus (3.3 V)', 'Measures per-server temperatures on shared 3-wire bus (3.3V / DQ / GND)'],
    ['DHT22 Ambient Reference Sensor', 'GPIO 17', '1-Wire Digital (3.3 V)', 'Measures rack ambient baseline (35.0 °C) for thermal cooling model'],
    ['WS2812 Addressable LED Ring', 'GPIO 16 (DIN)', '1-Wire NeoPixel (5 V)', 'Displays live server thermal health & ring topology'],
    ['Easy Task Pushbutton (5u)', 'GPIO 32', 'Digital Input (INPUT_PULLUP)', 'Queues a light/easy task (load 5 u) via POST /sim/tasks'],
    ['Hard Task Pushbutton (25u)', 'GPIO 33', 'Digital Input (INPUT_PULLUP)', 'Queues a heavy/hard task (load 25 u) via POST /sim/tasks'],
    ['Guard Toggle Switch', 'GPIO 27', 'Digital Input (Read-Only)', 'Reflects active config guard_enabled (ON/OFF)'],
    ['Rotation Potentiometer (T)', 'GPIO 34 (ADC1_CH6)', 'Analog Input (Read-Only)', 'Reflects active config rotation period T (rounds)'],
    ['Active Piezo Buzzer', 'GPIO 25', 'Digital Output / PWM', 'Pulses alarm when any server ≥ 65 °C or mean ≥ threshold'],
    ['5 V / 3.3 V Rail + Common GND', 'VIN (5 V) / 3V3 / GND', 'Power Supply', 'Powers ESP32 DevKit, 20×4 LCD, WS2812 ring, OLED & sensor bus'],
  ]

  const sensorGridX = 64
  const sensorGridW = 870
  const slotW = sensorGridW / Math.max(1, count || 1)

  return (
    <div className="hw-wrap">
      <div className="panel hw-banner" role="note">
        <div className="hw-banner-note">
          <AlertCircle size={18} />
          <span>
            Simulated view of the hardware. Sensor readings come from the software thermal model and stream live to the LCD, OLED, and LED ring.
          </span>
        </div>
        <div className="hw-actions">
          <span className="micro">
            <Radio size={12} /> {status} · {count} sensors
          </span>
          {state && command && (
            <>
              <button
                type="button"
                className="primary"
                disabled={!!pending || hwBusy}
                onClick={() => command(state.running ? 'stop' : 'start')}
              >
                {state.running ? <Pause size={13} /> : <Play size={13} />}
                {state.running ? 'Pause' : state.round ? 'Resume' : 'Start'}
              </button>
              <button
                type="button"
                disabled={!!pending || hwBusy || state.running}
                onClick={() => command('step')}
              >
                <SkipForward size={13} /> Step
              </button>
            </>
          )}
          <button type="button" disabled={hwBusy} onClick={() => queueButtonTask('easy')}>
            <Plus size={13} /> Easy Task (5u)
          </button>
          <button type="button" disabled={hwBusy} onClick={() => queueButtonTask('hard')}>
            <Plus size={13} /> Hard Task (25u)
          </button>
          <button type="button" onClick={cycleLcdPage}>
            <Monitor size={13} /> LCD Page ({lcdPage}/3)
          </button>
          <button
            type="button"
            aria-pressed={!buzzerMuted}
            onClick={() => setBuzzerMuted && setBuzzerMuted(!buzzerMuted)}
          >
            {buzzerMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            {buzzerMuted ? 'Buzzer Muted' : 'Buzzer Sound ON'}
          </button>
          <button type="button" onClick={triggerTestBuzzer}>
            <BellRing size={13} /> Ring Buzzer
          </button>
          {hwNote && (
            <span className="hw-feedback" role="status">
              {hwNote}
            </span>
          )}
        </div>
      </div>

      <article className="panel hw-circuit-panel">
        <header className="panelhead hw-circuit-head">
          <h2>
            <Cpu size={16} /> Virtual Hardware-in-the-Loop Circuit
          </h2>
          <span className="micro">
            Round {round} · 20×4 I²C LCD + {count}× DS18B20 Sensors · {state?.scheduler ?? 'penguin'}
          </span>
        </header>

        <div className="hw-circuit-wrap">
          <svg
            className="hw-svg"
            viewBox="0 0 980 706"
            role="img"
            aria-label={`Virtual ESP32 hardware-in-the-loop circuit with 20x4 I2C LCD screen, ${count} DS18B20 temperature sensors, and ${count} WS2812 server LEDs`}
          >
            <defs>
              <marker id="hw-arrow-pass" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
                <path d="M0 0 L10 5 L0 10 z" fill="#38bdf8" />
              </marker>
              <marker id="hw-arrow-block" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
                <path d="M0 0 L10 5 L0 10 z" fill="#ef4444" />
              </marker>
            </defs>

            {/* 5V / 3.3V Power Rail */}
            <rect x="24" y="16" width="932" height="44" rx="8" className="hw-board" />
            <text x="42" y="35" className="hw-label">
              5V / 3.3V REGULATED SUPPLY RAIL &amp; COMMON GND
            </text>
            <text x="42" y="50" className="hw-purpose">
              Purpose: Powers ESP32 DevKit, 20×4 I²C LCD (5V), SSD1306 OLED (3.3V), WS2812 ring (5V), and DS18B20 sensor bus (3.3V)
            </text>
            <text x="938" y="42" textAnchor="end" className="hw-sublabel">
              {state?.running ? 'STREAMING LIVE' : 'PAUSED'}
            </text>

            {/* Power & GND wires */}
            <path d="M 336 60 L 336 108" className="hw-wire hw-wire-power" />
            <path d="M 374 60 L 374 108" className="hw-wire hw-wire-gnd" />
            <path d="M 787 60 L 787 78" className="hw-wire hw-wire-power" />
            <path d="M 124 60 L 124 78" className="hw-wire hw-wire-power" />
            <path d="M 230 60 L 230 246 L 224 246" className="hw-wire hw-wire-power" />

            {/* Shared I2C Bus (ESP32 GPIO 21/22 -> OLED 0x3C & LCD 0x27) */}
            <path d="M 282 210 L 253 210" className="hw-wire hw-wire-data" />
            <path d="M 253 210 L 253 138 L 224 138" className="hw-wire hw-wire-data" />
            <path d="M 253 210 L 253 296 L 224 296" className="hw-wire hw-wire-data" />

            {/* WS2812 Ring Data Line (GPIO 16) */}
            <path d="M 424 185 L 618 185" className="hw-wire hw-wire-data" />

            {/* Piezo Buzzer Alarm Line (GPIO 25) */}
            <path d="M 424 126 L 482 126" className="hw-wire hw-wire-alarm" />

            {/* ESP32 -> Sensor Hub Feeds: 3.3V, GPIO 4 (1-Wire DQ), GPIO 17 (DHT22), GND */}
            <path d="M 424 248 L 482 248" className="hw-wire hw-wire-power" />
            <path d="M 424 290 L 482 290" className="hw-wire hw-wire-sensor" />
            <path d="M 424 330 L 482 330" className="hw-wire hw-wire-sensor" />
            <path d="M 424 358 L 482 358" className="hw-wire hw-wire-gnd" />

            {/* Sensor Hub -> DS18B20 3-Wire Bus Conduit (3.3V, DQ, GND) */}
            <path d="M 586 248 L 594 248 L 594 508" className="hw-wire hw-wire-power" />
            <path d="M 586 290 L 601 290 L 601 508" className="hw-wire hw-wire-sensor" />
            <path d="M 586 358 L 608 358 L 608 508" className="hw-wire hw-wire-gnd" />

            {/* Bottom GPIO Controls */}
            <path d="M 300 372 L 300 384 L 88 384 L 88 404" className="hw-wire" />
            <path d="M 320 372 L 320 394 L 228 394 L 228 404" className="hw-wire" />
            <path d="M 364 372 L 364 404" className="hw-wire" />
            <path d="M 404 372 L 404 388 L 511 388 L 511 404" className="hw-wire" />

            {/* Terminal & junction dots */}
            {[
              [336, 60, '#dc2626'], [336, 108, '#dc2626'],
              [374, 60, '#64748b'], [374, 108, '#64748b'],
              [787, 60, '#dc2626'], [787, 78, '#dc2626'],
              [124, 60, '#dc2626'], [124, 78, '#dc2626'],
              [230, 60, '#dc2626'], [224, 246, '#dc2626'],
              [424, 248, '#dc2626'], [482, 248, '#dc2626'], [586, 248, '#dc2626'], [594, 508, '#dc2626'],
              [282, 210, '#0284c7'], [253, 210, '#0284c7'], [224, 138, '#0284c7'], [224, 296, '#0284c7'],
              [424, 185, '#0284c7'], [618, 185, '#0284c7'],
              [424, 126, '#d97706'], [482, 126, '#d97706'],
              [424, 290, '#059669'], [482, 290, '#059669'], [586, 290, '#059669'], [601, 508, '#059669'],
              [424, 330, '#059669'], [482, 330, '#059669'],
              [424, 358, '#64748b'], [482, 358, '#64748b'], [586, 358, '#64748b'], [608, 508, '#64748b'],
              [300, 372, '#4f46e5'], [88, 404, '#4f46e5'],
              [320, 372, '#4f46e5'], [228, 404, '#4f46e5'],
              [364, 372, '#4f46e5'], [364, 404, '#4f46e5'],
              [404, 372, '#4f46e5'], [511, 404, '#4f46e5'],
            ].map(([dx, dy, fill], idx) => (
              <circle key={idx} cx={dx} cy={dy} r="3.8" fill={fill} className="hw-pin-dot" />
            ))}

            {/* Wire callout badges */}
            <rect x="303" y="75" width="54" height="17" rx="4" className="hw-wire-badge" />
            <text x="330" y="87" textAnchor="middle" className="hw-sublabel">5V/VIN</text>

            <rect x="360" y="75" width="36" height="17" rx="4" className="hw-wire-badge" />
            <text x="378" y="87" textAnchor="middle" className="hw-sublabel">GND</text>

            <rect x="212" y="201" width="82" height="18" rx="4" className="hw-wire-badge" />
            <text x="253" y="213" textAnchor="middle" className="hw-sublabel">SDA:21 / SCL:22</text>

            <rect x="429" y="117" width="48" height="17" rx="4" className="hw-wire-badge" />
            <text x="453" y="129" textAnchor="middle" className="hw-sublabel">GPIO 25</text>

            <rect x="488" y="176" width="90" height="18" rx="4" className="hw-wire-badge" />
            <text x="533" y="188" textAnchor="middle" className="hw-sublabel">GPIO 16 (DIN)</text>

            <rect x="433" y="239" width="40" height="17" rx="4" className="hw-wire-badge" />
            <text x="453" y="251" textAnchor="middle" className="hw-sublabel">3.3V</text>

            <rect x="429" y="281" width="48" height="17" rx="4" className="hw-wire-badge" />
            <text x="453" y="293" textAnchor="middle" className="hw-sublabel">GPIO 4</text>

            <rect x="429" y="321" width="48" height="17" rx="4" className="hw-wire-badge" />
            <text x="453" y="333" textAnchor="middle" className="hw-sublabel">GPIO 17</text>

            <rect x="433" y="349" width="40" height="17" rx="4" className="hw-wire-badge" />
            <text x="453" y="361" textAnchor="middle" className="hw-sublabel">GND</text>

            <rect x="132" y="375" width="58" height="17" rx="4" className="hw-wire-badge" />
            <text x="161" y="387" textAnchor="middle" className="hw-sublabel">GPIO 32</text>

            <rect x="242" y="385" width="58" height="17" rx="4" className="hw-wire-badge" />
            <text x="271" y="397" textAnchor="middle" className="hw-sublabel">GPIO 33</text>

            <rect x="335" y="379" width="58" height="17" rx="4" className="hw-wire-badge" />
            <text x="364" y="391" textAnchor="middle" className="hw-sublabel">GPIO 27</text>

            <rect x="434" y="379" width="58" height="17" rx="4" className="hw-wire-badge" />
            <text x="463" y="391" textAnchor="middle" className="hw-sublabel">GPIO 34</text>

            {/* SSD1306 OLED Display (0x3C) */}
            <g>
              <rect x="24" y="78" width="200" height="122" rx="8" className="hw-oled-frame" />
              <rect x="34" y="88" width="180" height="82" rx="4" className="hw-oled-screen" />
              <text x="42" y="102" className="hw-oled-title">
                R{String(round).padStart(3, '0')} · GUARD:{guardOn ? 'ON' : 'OFF'}
              </text>
              {servers.map((srv, idx) => {
                const col = count > 5 ? (idx < oledRows ? 0 : 1) : 0
                const row = count > 5 ? (idx < oledRows ? idx : idx - oledRows) : idx
                const ox = 42 + col * 86
                const oy = 114 + row * 11.5
                return (
                  <text key={srv.id} x={ox} y={oy} className="hw-oled-text">
                    S{srv.id}:{srv.temp.toFixed(0)}° {srv.load}u
                  </text>
                )
              })}
              <text x="124" y="184" textAnchor="middle" className="hw-oled-title">
                SSD1306 OLED (0x3C)
              </text>
              <text x="124" y="195" textAnchor="middle" className="hw-purpose">
                3.3V I²C · Per-server temp &amp; load
              </text>
            </g>

            {/* 20x4 Character I2C LCD Screen (0x27) */}
            <g
              className="hw-svg-btn"
              role="button"
              tabIndex={0}
              aria-label={`20x4 I2C LCD Screen page ${lcdPage} of 3, click to switch page`}
              onClick={cycleLcdPage}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && cycleLcdPage()}
            >
              <rect x="24" y="218" width="200" height="154" rx="8" className="hw-lcd-pcb" />
              {/* Corner mounting pads */}
              {[[32, 226], [216, 226], [32, 364], [216, 364]].map(([mx, my], i) => (
                <circle key={i} cx={mx} cy={my} r="3.2" fill="#eab308" stroke="#713f12" strokeWidth="1" />
              ))}
              {/* 16-pin solder pads along top edge + I2C backpack label */}
              <rect x="44" y="223" width="112" height="7" rx="2" fill="#0f291e" stroke="#52b788" strokeWidth="0.8" />
              {Array.from({ length: 14 }, (_, i) => (
                <circle key={i} cx={50 + i * 7.8} cy={226.5} r="1.7" fill="#fbbf24" />
              ))}
              <text x="206" y="229" textAnchor="end" className="hw-lcd-pcb-sub">
                PCF8574 0x27
              </text>

              {/* Bezel & Backlit LCD Glass */}
              <rect x="33" y="236" width="182" height="98" rx="5" className="hw-lcd-bezel" />
              <rect
                x="39"
                y="242"
                width="170"
                height="86"
                rx="3"
                className={alarmOn ? 'hw-lcd-screen hw-lcd-screen-alarm' : 'hw-lcd-screen'}
              />
              {lcdLines.map((line, i) => (
                <text key={i} x="46" y={258 + i * 17.5} className="hw-lcd-text">
                  {line}
                </text>
              ))}

              <text x="124" y="349" textAnchor="middle" className="hw-lcd-pcb-label">
                20×4 I²C LCD SCREEN (0x27)
              </text>
              <text x="124" y="362" textAnchor="middle" className="hw-lcd-pcb-sub">
                5V I²C · Click to switch page ({lcdPage}/3)
              </text>
            </g>

            {/* ESP32 DevKit V1 Controller */}
            <g>
              <rect x="282" y="108" width="142" height="264" rx="10" className="hw-mcu" />
              <text x="353" y="124" textAnchor="middle" className="hw-label">ESP32 DevKit V1</text>
              <text x="353" y="136" textAnchor="middle" className="hw-purpose">Central HIL controller</text>
              <image
                href="/esp32-devkit.png"
                x="305"
                y="141"
                width="96"
                height="176"
                preserveAspectRatio="xMidYMid meet"
              />
              <circle cx="411" cy="120" r="4.5" fill={state?.running ? '#22c55e' : '#f59e0b'} />
              <rect x="290" y="322" width="126" height="40" rx="5" className="hw-board" />
              <text x="353" y="338" textAnchor="middle" className="hw-sublabel">
                {state?.scheduler ?? 'penguin'} · Mean {meanTemp.toFixed(1)}°
              </text>
              <text x="353" y="353" textAnchor="middle" className="hw-purpose">
                Threshold: {meanThreshold.toFixed(1)} °C
              </text>
            </g>

            {/* Piezo Buzzer */}
            <g
              className="hw-svg-btn"
              role="button"
              tabIndex={0}
              aria-label="Test Piezo Buzzer"
              onClick={triggerTestBuzzer}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && triggerTestBuzzer()}
            >
              <rect x="482" y="78" width="104" height="88" rx="8" className="hw-board" />
              {alarmOn && (
                <>
                  <circle cx="534" cy="110" r="21" className="hw-buzzer-pulse" />
                  <path d="M 510 100 Q 502 110 510 120 M 503 95 Q 492 110 503 125" className="hw-sound-wave" />
                  <path d="M 558 100 Q 566 110 558 120 M 565 95 Q 576 110 565 125" className="hw-sound-wave" />
                </>
              )}
              <circle
                cx="534"
                cy="110"
                r="14"
                fill={alarmOn ? '#ef4444' : 'var(--panel)'}
                stroke={alarmOn ? '#fca5a5' : 'var(--line)'}
                strokeWidth="2"
              />
              <circle cx="534" cy="110" r="5" fill={alarmOn ? '#fef2f2' : 'var(--sub)'} />
              <text x="534" y="140" textAnchor="middle" className="hw-label">
                {testRing ? 'RINGING!' : meanCrossed ? `RING (≥${meanThreshold}°)` : overheating.length ? `ALARM (${overheating.length})` : 'Buzzer: QUIET'}
              </text>
              <text x="534" y="154" textAnchor="middle" className="hw-purpose">
                Mean ≥ {meanThreshold.toFixed(0)}° or ≥ 65°
              </text>
            </g>

            {/* 1-Wire & Ambient Sensor Interface Hub */}
            <g>
              <rect x="482" y="204" width="104" height="168" rx="8" className="hw-board" />
              <text x="534" y="220" textAnchor="middle" className="hw-label">SENSOR HUB</text>
              <text x="534" y="232" textAnchor="middle" className="hw-purpose">1-Wire + Ambient</text>

              {/* Continuous 3.3V, 1-Wire DQ (GPIO 4), and GND internal bus lines */}
              <line x1="482" y1="248" x2="586" y2="248" className="hw-wire hw-wire-power" />
              <line x1="482" y1="290" x2="586" y2="290" className="hw-wire hw-wire-sensor" />
              <line x1="482" y1="358" x2="586" y2="358" className="hw-wire hw-wire-gnd" />

              {/* 4.7kOhm pull-up resistor between 3.3V (y=248) and GPIO 4 DQ (y=290) */}
              <path
                d="M 504 248 L 504 256 L 498 259 L 510 264 L 498 269 L 510 274 L 498 279 L 504 282 L 504 290"
                fill="none"
                stroke="#f59e0b"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <circle cx="504" cy="248" r="3.4" fill="#dc2626" className="hw-pin-dot" />
              <circle cx="504" cy="290" r="3.4" fill="#059669" className="hw-pin-dot" />
              <text x="543" y="263" textAnchor="middle" className="hw-sublabel">4.7 kΩ Pull-Up</text>
              <text x="543" y="276" textAnchor="middle" className="hw-purpose">3.3V → DQ</text>

              {/* DHT22 Ambient Power (3.3V + GND) & Data (GPIO 17) */}
              <path d="M 575 248 L 575 316 L 569 316" className="hw-wire hw-wire-power" />
              <line x1="482" y1="330" x2="493" y2="330" className="hw-wire hw-wire-sensor" />
              <path d="M 569 343 L 575 343 L 575 358" className="hw-wire hw-wire-gnd" />
              <circle cx="575" cy="248" r="3.2" fill="#dc2626" className="hw-pin-dot" />
              <circle cx="575" cy="358" r="3.2" fill="#64748b" className="hw-pin-dot" />

              {/* DHT22 Ambient Baseline Reference Sensor */}
              <rect x="493" y="303" width="76" height="48" rx="5" fill="var(--panel)" stroke="var(--line)" strokeWidth="1.2" />
              <circle cx="493" cy="330" r="3.2" fill="#059669" className="hw-pin-dot" />
              <circle cx="569" cy="316" r="3.0" fill="#dc2626" className="hw-pin-dot" />
              <circle cx="569" cy="343" r="3.0" fill="#64748b" className="hw-pin-dot" />
              <text x="531" y="317" textAnchor="middle" className="hw-sublabel">DHT22 Ambient</text>
              <text x="531" y="332" textAnchor="middle" className="hw-label">35.0 °C Ref</text>
              <text x="531" y="344" textAnchor="middle" className="hw-purpose">GPIO 17 · 3.3V</text>
            </g>

            {/* WS2812 Dynamic N-LED Ring */}
            <g>
              <rect x="618" y="78" width="338" height="412" rx="14" className="hw-board" />
              <text x={cx} y="100" textAnchor="middle" className="hw-label">
                WS2812 {count}-LED RING (HUDDLE)
              </text>
              <text x={cx} y="114" textAnchor="middle" className="hw-purpose">
                Server health LEDs &amp; workload shift arrows
              </text>
              <circle cx={cx} cy={cy} r={ringR} className="hw-ring-pcb" />
              <circle cx={cx} cy={cy} r={ringR} className="hw-ring-trace" />

              <text x={cx} y={cy - 6} textAnchor="middle" className="hw-sublabel">
                ROUND
              </text>
              <text x={cx} y={cy + 16} textAnchor="middle" className="hw-label">
                {String(round).padStart(3, '0')}
              </text>

              {/* Proposed & blocked transfers */}
              {shownTransfers.map((t, idx) => {
                const a = coords[t.from]
                const b = coords[t.to]
                if (!a || !b) return null
                const dx = b.x - a.x
                const dy = b.y - a.y
                const len = Math.hypot(dx, dy) || 1
                const pad = ledR + 5
                const x1 = a.x + (dx * pad) / len
                const y1 = a.y + (dy * pad) / len
                const x2 = b.x - (dx * (pad + 2)) / len
                const y2 = b.y - (dy * (pad + 2)) / len
                const mx = (x1 + x2) / 2
                const my = (y1 + y2) / 2
                return (
                  <g key={`${showingLiveWave ? round : lastShift.round}-tx-${idx}`} className={showingLiveWave ? '' : 'hw-shift-stale'}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      className={`hw-transfer-arrow ${t.blocked_by_guard ? 'hw-transfer-block' : 'hw-transfer-pass'}`}
                      markerEnd={`url(#${t.blocked_by_guard ? 'hw-arrow-block' : 'hw-arrow-pass'})`}
                    >
                      <title>
                        S{t.from} → S{t.to} ({t.units} u) {t.blocked_by_guard ? 'blocked by guard' : 'moved'}
                      </title>
                    </line>
                    <rect x={mx - 19} y={my - 9} width="38" height="16" rx="4" className="hw-wire-badge" />
                    <text x={mx} y={my + 2.5} textAnchor="middle" className="hw-sublabel">
                      {t.units}u
                    </text>
                  </g>
                )
              })}

              {/* Dynamic server LEDs */}
              {servers.map((srv) => {
                const pt = coords[srv.id]
                const col = ledColor(srv)
                return (
                  <g key={srv.id}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={ledR}
                      fill={col}
                      stroke="var(--panel)"
                      strokeWidth="2.2"
                    >
                      <title>
                        Server {srv.id}: {srv.temp.toFixed(1)} °C · {srv.load} u · {srv.health}
                      </title>
                    </circle>
                    <text x={pt.x} y={pt.y + 3.5} textAnchor="middle" fill="#0b141f" fontFamily="var(--mono)" fontSize={count > 6 ? '8.5' : '9.5'} fontWeight="700">
                      S{srv.id}
                    </text>
                    <text x={pt.lx} y={pt.ly + 4} textAnchor="middle" className="hw-sublabel">
                      {srv.temp.toFixed(1)}°
                    </text>
                  </g>
                )
              })}
            </g>

            {/* Controls Row: Pushbuttons, Guard Toggle, Potentiometer */}
            <g
              className="hw-svg-btn"
              role="button"
              tabIndex={0}
              aria-label="Queue Easy Task (5 units)"
              onClick={() => !hwBusy && queueButtonTask('easy')}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !hwBusy && queueButtonTask('easy')}
            >
              <rect x="24" y="404" width="128" height="86" rx="8" className="hw-board" />
              <circle cx="88" cy="432" r="13" fill="#38bdf8" stroke="var(--panel)" strokeWidth="2" />
              <text x="88" y="460" textAnchor="middle" className="hw-label">BTN 1: Easy</text>
              <text x="88" y="473" textAnchor="middle" className="hw-purpose">Queue 5u light task</text>
              <text x="88" y="484" textAnchor="middle" className="hw-sublabel">GPIO 32 · Clickable</text>
            </g>

            <g
              className="hw-svg-btn"
              role="button"
              tabIndex={0}
              aria-label="Queue Hard Task (25 units)"
              onClick={() => !hwBusy && queueButtonTask('hard')}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !hwBusy && queueButtonTask('hard')}
            >
              <rect x="164" y="404" width="128" height="86" rx="8" className="hw-board" />
              <circle cx="228" cy="432" r="13" fill="#f59e0b" stroke="var(--panel)" strokeWidth="2" />
              <text x="228" y="460" textAnchor="middle" className="hw-label">BTN 2: Hard</text>
              <text x="228" y="473" textAnchor="middle" className="hw-purpose">Queue 25u heavy task</text>
              <text x="228" y="484" textAnchor="middle" className="hw-sublabel">GPIO 33 · Clickable</text>
            </g>

            <g>
              <rect x="304" y="404" width="120" height="86" rx="8" className="hw-board" />
              <rect x="342" y="421" width="44" height="22" rx="11" fill={guardOn ? '#22c55e' : '#64748b'} />
              <circle cx={guardOn ? 375 : 353} cy="432" r="8" fill="#f8fafc" />
              <text x="364" y="460" textAnchor="middle" className="hw-label">
                Guard: {guardOn ? 'ON' : 'OFF'}
              </text>
              <text x="364" y="473" textAnchor="middle" className="hw-purpose">
                Downhill heat safety
              </text>
              <text x="364" y="484" textAnchor="middle" className="hw-sublabel">
                GPIO 27 (read-only)
              </text>
            </g>

            <g>
              <rect x="436" y="404" width="150" height="86" rx="8" className="hw-board" />
              <circle cx="472" cy="438" r="18" fill="var(--panel)" stroke="var(--mint)" strokeWidth="2" />
              <line x1="472" y1="438" x2={potX} y2={potY} stroke="var(--mint)" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="472" cy="438" r="3.5" fill="var(--mint)" />
              <text x="538" y="434" textAnchor="middle" className="hw-label">T = {periodT}</text>
              <text x="538" y="447" textAnchor="middle" className="hw-sublabel">rounds</text>
              <text x="511" y="473" textAnchor="middle" className="hw-purpose">
                Sets wave interval T
              </text>
              <text x="511" y="484" textAnchor="middle" className="hw-sublabel">
                GPIO 34 (read-only)
              </text>
            </g>

            {/* Full-Width Connected Thermal Sensors Panel (DS18B20 1-Wire Array) */}
            <g>
              <rect x="24" y="508" width="932" height="182" rx="12" className="hw-board" />
              <text x="42" y="529" className="hw-label">
                CONNECTED THERMAL SENSORS — {count || 10}× DS18B20 PROBES (1-WIRE BUS · GPIO 4)
              </text>
              <text x="42" y="544" className="hw-purpose">
                Shared 3.3V VCC (Red), GPIO 4 DQ + 4.7 kΩ pull-up (Teal), and Common GND (Slate)
              </text>

              {/* Vertical 3-wire bus drops from Sensor Hub into the shared rails */}
              <line x1="594" y1="508" x2="594" y2="559" className="hw-wire hw-wire-power" />
              <line x1="601" y1="508" x2="601" y2="570" className="hw-wire hw-wire-sensor" />
              <line x1="608" y1="508" x2="608" y2="581" className="hw-wire hw-wire-gnd" />
              <circle cx="594" cy="508" r="3.4" fill="#dc2626" className="hw-pin-dot" />
              <circle cx="601" cy="508" r="3.4" fill="#059669" className="hw-pin-dot" />
              <circle cx="608" cy="508" r="3.4" fill="#64748b" className="hw-pin-dot" />
              <circle cx="594" cy="559" r="3.6" fill="#dc2626" className="hw-pin-dot" />
              <circle cx="601" cy="570" r="3.6" fill="#059669" className="hw-pin-dot" />
              <circle cx="608" cy="581" r="3.6" fill="#64748b" className="hw-pin-dot" />
              <rect x="617" y="514" width="110" height="17" rx="4" className="hw-wire-badge" />
              <text x="672" y="526" textAnchor="middle" className="hw-sublabel">ESP32 1W BUS IN</text>

              {/* Shared 3-wire bus rails */}
              <line x1="64" y1="559" x2="934" y2="559" className="hw-wire hw-wire-power" />
              <line x1="64" y1="570" x2="934" y2="570" className="hw-wire hw-wire-sensor" />
              <line x1="64" y1="581" x2="934" y2="581" className="hw-wire hw-wire-gnd" />

              <rect x="32" y="553" width="28" height="11" rx="3" className="hw-wire-badge" />
              <text x="46" y="561.5" textAnchor="middle" className="hw-sublabel" style={{ fontSize: '7.5px' }}>3.3V</text>
              <rect x="32" y="564.5" width="28" height="11" rx="3" className="hw-wire-badge" />
              <text x="46" y="573" textAnchor="middle" className="hw-sublabel" style={{ fontSize: '7.5px' }}>DQ</text>
              <rect x="32" y="575.5" width="28" height="11" rx="3" className="hw-wire-badge" />
              <text x="46" y="584" textAnchor="middle" className="hw-sublabel" style={{ fontSize: '7.5px' }}>GND</text>

              {count === 0 ? (
                <text x="490" y="638" textAnchor="middle" className="hw-sublabel">
                  Waiting for server telemetry to populate DS18B20 sensor probes…
                </text>
              ) : (
                servers.map((srv, idx) => {
                  const sx = sensorGridX + idx * slotW + 4
                  const sw = slotW - 8
                  const scx = sx + sw / 2
                  const col = ledColor(srv)
                  return (
                    <g key={srv.id}>
                      {/* 3-pin vertical drops from shared rails to DS18B20 probe */}
                      <line x1={scx - 10} y1="559" x2={scx - 10} y2="598" className="hw-wire hw-wire-power" />
                      <line x1={scx} y1="570" x2={scx} y2="598" className="hw-wire hw-wire-sensor" />
                      <line x1={scx + 10} y1="581" x2={scx + 10} y2="598" className="hw-wire hw-wire-gnd" />
                      <circle cx={scx - 10} cy="559" r="2.6" fill="#dc2626" />
                      <circle cx={scx} cy="570" r="2.6" fill="#059669" />
                      <circle cx={scx + 10} cy="581" r="2.6" fill="#64748b" />

                      {/* DS18B20 Probe Card */}
                      <rect x={sx} y="598" width={sw} height="80" rx="6" fill="var(--panel)" stroke={col} strokeWidth="1.4">
                        <title>
                          DS18B20 #{srv.id} → Server {srv.id} | Pin: GPIO 4 (1-Wire DQ) | Temp: {srv.temp.toFixed(1)} °C | Load: {srv.load} u
                        </title>
                      </rect>
                      {/* TO-92 Sensor Package Cap */}
                      <rect x={scx - 14} y="604" width="28" height="12" rx="3" className="hw-sensor-chip" />
                      <circle cx={scx - 7} cy="610" r="2.5" fill={col} />
                      <text x={scx + 5} y="613" textAnchor="middle" fill="#e2e8f0" fontFamily="var(--mono)" fontSize="7.5" fontWeight="700">
                        DS
                      </text>

                      <text x={scx} y="631" textAnchor="middle" className="hw-label" style={{ fontSize: count > 6 ? '9.5px' : '10.5px' }}>
                        S{srv.id} Probe
                      </text>
                      <text x={scx} y="647" textAnchor="middle" className="hw-label" style={{ fill: col, fontSize: count > 6 ? '10.5px' : '11.5px' }}>
                        {srv.temp.toFixed(1)}°C
                      </text>
                      <text x={scx} y="663" textAnchor="middle" className="hw-sublabel" style={{ fontSize: '8.5px' }}>
                        {srv.id === 3 ? 'k=0.08 slow' : `${srv.load}u load`}
                      </text>
                      <text x={scx} y="673" textAnchor="middle" className="hw-sublabel" style={{ fontSize: '7.5px' }}>
                        GPIO 4 (1W)
                      </text>
                    </g>
                  )
                })
              )}
            </g>
          </svg>
        </div>

        <div className="hw-legend">
          <span><i className="hw-dot" style={{ background: '#38bdf8' }} /> Cool (&lt; 45 °C)</span>
          <span><i className="hw-dot" style={{ background: '#2dd4bf' }} /> Warm (45–55 °C)</span>
          <span><i className="hw-dot" style={{ background: '#f59e0b' }} /> Warning (55–65 °C)</span>
          <span><i className="hw-dot" style={{ background: '#ef4444' }} /> Critical (≥ 65 °C · Buzzer)</span>
          <span>━ Red wire: 5V / 3.3V power</span>
          <span>━ Blue wire: I²C &amp; LED data</span>
          <span>━ Teal wire: DS18B20 1-Wire &amp; DHT22 sensor bus</span>
          <span>━ Slate wire: Common GND</span>
          <span>━ Indigo wire: GPIO controls</span>
          <span>━ Amber wire: Buzzer alarm</span>
          <span>➜ Cyan dashed: Executed shift</span>
          <span>⇢ Red dashed: Guard blocked</span>
        </div>

        {(displayedChoice || shownTransfers.length > 0) && (
          <div className="hw-live-notes">
            {displayedChoice && (
              <div className="hw-note-box">
                <strong>Why Server {displayedChoice.server} was chosen ({displayedChoice.task.name})</strong>
                <p>{displayedChoice.reason}</p>
              </div>
            )}
            {shownTransfers.length > 0 && (
              <div className="hw-note-box">
                <strong>{showingLiveWave ? `Current wave shifts (R${round})` : `Latest shift wave (R${lastShift.round})`}</strong>
                <p>
                  {shownTransfers
                    .map((t) => `S${t.from} → S${t.to} (${t.units}u ${t.blocked_by_guard ? 'blocked' : 'shifted'})`)
                    .join(' · ')}
                </p>
              </div>
            )}
          </div>
        )}
      </article>

      <div className="hw-grid">
        <article className="panel hw-full">
          <header className="panelhead">
            <h2><Cable size={16} /> ESP32 &amp; Sensor Wiring Table</h2>
            <span className="micro">{wiringRows.length} connections</span>
          </header>
          <div className="hw-table-wrap">
            <table className="hw-table">
              <thead>
                <tr>
                  <th>Component</th>
                  <th>ESP32 Pin</th>
                  <th>Bus / Type</th>
                  <th>Purpose</th>
                </tr>
              </thead>
              <tbody>
                {wiringRows.map(([comp, pin, bus, purpose]) => (
                  <tr key={comp}>
                    <td><strong>{comp}</strong></td>
                    <td><code>{pin}</code></td>
                    <td>{bus}</td>
                    <td>{purpose}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>

        <article className="panel">
          <header className="panelhead">
            <h2><Thermometer size={16} /> Sensor &amp; Display Integration</h2>
            <span className="micro">1-Wire &amp; I²C buses</span>
          </header>
          <ol className="hw-steps">
            <li>
              <strong>DS18B20 1-Wire Array (GPIO 4):</strong> All {count || 10} server probes connect in parallel to <code>3.3V</code>, <code>GND</code>, and shared <code>DQ (GPIO 4)</code> with a <code>4.7 kΩ</code> pull-up resistor; each probe carries a unique 64-bit ROM address mapped to Server <code>S1–S{count || 10}</code>.
            </li>
            <li>
              <strong>DHT22 Ambient Sensor (GPIO 17):</strong> Measures rack intake ambient temperature (<code>35.0 °C</code> baseline) used in Eq. 1 cooling calculations.
            </li>
            <li>
              <strong>20×4 I²C LCD Screen (0x27) &amp; OLED (0x3C):</strong> Both displays share the ESP32 hardware I²C bus (<code>GPIO 21 SDA</code> / <code>GPIO 22 SCL</code>) using distinct addresses; the LCD displays fleet mean/peak temperature, Guard state, and alarms, while the OLED lists every node.
            </li>
          </ol>
        </article>

        <article className="panel">
          <header className="panelhead">
            <h2><BookOpen size={16} /> How It Works</h2>
            <span className="micro">Penguin thermal control loop</span>
          </header>
          <ol className="hw-steps">
            <li>
              <strong>Thermal Update (Eq. 1):</strong> Each server ticks via{' '}
              <code>T_next = T + 0.2·load − k_i·(T − 35)</code>, where ambient is 35 °C and Server 3 cools slower (<code>k_3 = 0.08</code> vs <code>0.15</code>).
            </li>
            <li>
              <strong>Stress Score:</strong> Candidates are ranked by{' '}
              <code>w1·ΔT/(ΔT+30) + w2·L/(L+100) + w3·H/(H+4)</code> using temperature excess, load, and hard-job exposure.
            </li>
            <li>
              <strong>Hot-Edge Exclusion:</strong> Hard jobs (<code>load ≥ 25</code>) exclude any server tied at <code>max(T)</code> before choosing the lowest-stress node.
            </li>
            <li>
              <strong>Rotation Wave:</strong> Every <code>T</code> rounds, hot servers (<code>T &gt; 55 °C</code> with load) propose shifting <code>max(1, load // 2)</code> units to their lowest-stress ring neighbour.
            </li>
            <li>
              <strong>Guard Rule:</strong> Proposals are simulated one tick ahead after expiring work and committed only when the target stays strictly cooler than the donor (<code>T_next[to] &lt; T_next[from]</code>).
            </li>
          </ol>
        </article>

        <article className="panel hw-full">
          <header className="panelhead">
            <h2><Wrench size={16} /> Systems Required</h2>
            <span className="micro">HIL bench &amp; plant add-on</span>
          </header>
          <div className="hw-systems">
            <div className="hw-sys-group">
              <h3>Virtual / HIL Bench</h3>
              <ul>
                <li>ESP32 DevKit microcontroller (central ring, sensor &amp; telemetry controller)</li>
                <li>20×4 I²C Character LCD screen with PCF8574 backpack (address <code>0x27</code>, 5 V)</li>
                <li>SSD1306 128×64 I²C OLED display (address <code>0x3C</code>, 3.3 V)</li>
                <li>WS2812 addressable LED ring ({count || 10} LEDs matched to the active fleet)</li>
                <li>3× tactile controls (Easy task, Hard task, Guard toggle) &amp; 10 kΩ potentiometer (<code>T</code>)</li>
                <li>5 V active piezo buzzer (overheat alarm at ≥ 65 °C) &amp; 5 V / 3.3 V power supply</li>
              </ul>
            </div>
            <div className="hw-sys-group">
              <h3>Connected Sensor &amp; Thermal Plant Hardware</h3>
              <ul>
                <li>{count || 10}× DS18B20 1-Wire digital temperature sensors (<code>GPIO 4</code> + <code>4.7 kΩ</code> pull-up resistor)</li>
                <li>1× DHT22 ambient temperature reference sensor (<code>GPIO 17</code>, 35 °C rack intake baseline)</li>
                <li>{count || 10}× logic-level MOSFET-driven 10 Ω 5 W power resistor heaters</li>
                <li>{count || 10}× PWM cooling fans (with Server 3 throttled to model weaker cooling)</li>
              </ul>
            </div>
          </div>
        </article>
      </div>
    </div>
  )
}
