import React from 'react'
import {afterEach,expect,test,vi} from 'vitest'
import {act,cleanup,render,screen,fireEvent} from '@testing-library/react'
import App from '../src/App'

const config={scheduler:'penguin',task_lifetime:4,arrivals_per_round:2,hard_probability:.3,clearing_mode:'lifetime'}
function frame(round){return {round,scheduler:'penguin',running:false,servers:Array.from({length:5},(_,i)=>({id:i+1,temp:36+round,cpu:5,load:5,health:'Healthy',hard_exposure:round})),
 incoming_tasks:round?[{type:'hard',units:25}]:[],transfers:round?[{from:1,to:2,units:5,blocked_by_guard:true},{from:3,to:4,units:8,blocked_by_guard:false}]:[],
 transfers_proposed:round?2:0,transfers_blocked:round?1:0,rotation_event:true,saturated:round===2}}
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
test('socket frames drive cards, transfer totals, task chips and saturation',async()=>{
 let socket
 vi.stubGlobal('WebSocket',class {constructor(){socket=this} close(){}})
 const data={'/sim/state':frame(0),'/sim/config':config,'/sim/presets':{schedulers:{recommended:config},workloads:{stress:{task_lifetime:4}}},'/experiments/latest':{metrics:['max_peak'],cells:[],results:[],caveats:['Test archive note']}}
 vi.stubGlobal('fetch',vi.fn(async path=>({ok:true,json:async()=>data[path]})))
 render(<App/>)
 await act(async()=>socket.onopen())
 expect(screen.getByText('Weaker cooling')).toBeTruthy()
 for(const n of [1,1,2])act(()=>socket.onmessage({data:JSON.stringify(frame(n))}))
 expect(screen.getByText('Round 2',{exact:true})).toBeTruthy()
 expect(screen.getByText('4 proposed · 2 blocked')).toBeTruthy()
 expect(screen.getByText('S1 → S2 · 5 u · Blocked')).toBeTruthy()
 expect(screen.getByText('S3 → S4 · 8 u · Moved')).toBeTruthy()
 expect(screen.getByText('Overloaded: results not comparable')).toBeTruthy()
 expect(screen.getByText('HARD')).toBeTruthy()
 fireEvent.click(screen.getByRole('button',{name:'Thermal Analytics'}))
 expect(screen.getByText('Test archive note')).toBeTruthy()
})
test('renders 10 servers and round assignment trace on overview',async()=>{
 let socket
 vi.stubGlobal('WebSocket',class {constructor(){socket=this} close(){}})
 const candidates=Array.from({length:10},(_,i)=>({id:i+1,temp:35+i,load:i*5,exposure:0,score:i*0.05,eligible:i<9,without_task:35+i,with_task:40+i}))
 const roundFrame={round:1,scheduler:'penguin',running:false,servers:Array.from({length:10},(_,i)=>({id:i+1,temp:35+i,cpu:i*5,load:i*5,health:'Healthy',hard_exposure:0})),
  incoming_tasks:[{type:'hard',units:25}],transfers:[],transfers_proposed:0,transfers_blocked:0,rotation_event:false,saturated:false,
  round_assignments:[{task:{id:'r1-a1',name:'Hard arrival #1',details:'',load:25,duration:4},round:1,server:1,scheduler:'penguin',reason:'Lowest eligible stress.',source:'arrival',candidates,actual_temp:40}]}
 const data={'/sim/state':roundFrame,'/sim/config':config,'/sim/presets':{schedulers:{recommended:config},workloads:{stress:{task_lifetime:4}}},'/experiments/latest':{metrics:['max_peak'],cells:[],results:[],caveats:[]}}
 vi.stubGlobal('fetch',vi.fn(async path=>({ok:true,json:async()=>data[path]})))
 render(<App/>)
 await act(async()=>socket.onopen())
 expect(screen.getByText('Server 10')).toBeTruthy()
 expect(screen.getByText('9 Busy')).toBeTruthy()
 expect(screen.getByText('1 Free')).toBeTruthy()
 expect(screen.getByText('1 Assigned')).toBeTruthy()
 expect(screen.getByText('1 · Task & burden')).toBeTruthy()
 expect(screen.getByText('2 · Condition & rule')).toBeTruthy()
 expect(screen.getByText('3 · Assigned server')).toBeTruthy()
 expect(screen.getByText('Why Server 1 was chosen')).toBeTruthy()
 expect(screen.getByText('✓ Assigned')).toBeTruthy()
 expect(screen.getByText('Hottest · excluded')).toBeTruthy()
})
test('preset servers button opens 10-server editor and submits to /sim/servers',async()=>{
 let socket
 vi.stubGlobal('WebSocket',class {constructor(){socket=this} close(){}})
 const roundFrame={round:0,scheduler:'penguin',running:false,servers:Array.from({length:10},(_,i)=>({id:i+1,temp:35+i,cpu:0,load:0,health:'Healthy',hard_exposure:0})),
  incoming_tasks:[],transfers:[],transfers_proposed:0,transfers_blocked:0,rotation_event:false,saturated:false,round_assignments:[],recent_assignments:[],queue:[],heat_per_load_unit:0.2}
 const data={'/sim/state':roundFrame,'/sim/config':config,'/sim/presets':{schedulers:{recommended:config},workloads:{stress:{task_lifetime:4}}},'/experiments/latest':{metrics:['max_peak'],cells:[],results:[],caveats:[]},'/sim/servers':roundFrame}
 const fetchMock=vi.fn(async path=>({ok:true,json:async()=>data[path]}))
 vi.stubGlobal('fetch',fetchMock)
 HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')}
 HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')}
 render(<App/>)
 await act(async()=>socket.onopen())
 fireEvent.click(screen.getByRole('button',{name:'Preset servers'}))
 expect(screen.getByText('Preset server values'))
 .toBeTruthy()
 fireEvent.click(screen.getByRole('button',{name:'Hotspot cluster (S1–S3 hot)'}))
 await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Apply server values'}))})
 expect(fetchMock).toHaveBeenCalledWith('/sim/servers',expect.objectContaining({method:'PUT'}))
})
test('shows queued task working state, temp rise, and rotation shift in lifecycle',async()=>{
 let socket
 vi.stubGlobal('WebSocket',class {constructor(){socket=this} close(){}})
 const liveFrame={round:2,scheduler:'penguin',running:false,servers:Array.from({length:10},(_,i)=>({id:i+1,temp:i===0?56.4:35,cpu:i===0?40:0,load:i===0?40:0,health:i===0?'Warning':'Healthy',hard_exposure:i===0?1:0})),
  incoming_tasks:[],transfers:[{from:1,to:2,units:40,blocked_by_guard:false}],transfers_proposed:1,transfers_blocked:0,rotation_event:true,saturated:false,
  round_assignments:[],recent_assignments:[],queue:[],heat_per_load_unit:0.2,
  tracked_tasks:[{id:'t1',name:'Heavy sim',load:80,duration:4,kind:'hard',assigned_round:1,expiry_round:4,remaining_rounds:2,assigned_server:1,status:'working',initial_temp:35,after_assign_temp:51,current_temp:56.4,peak_temp:56.4,temp_rise:21.4,holdings:{1:40,2:40},movements:[{round:2,from_server:1,to_server:2,units:40,blocked_by_guard:false,donor_temp:56.4,target_temp:35}]}]}
 const data={'/sim/state':liveFrame,'/sim/config':{...config,arrivals_per_round:0},'/sim/presets':{schedulers:{recommended:config},workloads:{stress:{task_lifetime:4}}},'/experiments/latest':{metrics:['max_peak'],cells:[],results:[],caveats:[]}}
 vi.stubGlobal('fetch',vi.fn(async path=>({ok:true,json:async()=>data[path]})))
 render(<App/>)
 await act(async()=>socket.onopen())
 fireEvent.click(screen.getByRole('button',{name:'Live Simulation'}))
 expect(screen.getByText('Queued task journey & shifts')).toBeTruthy()
 expect(screen.getByText('Manual queue only · 0 random')).toBeTruthy()
 expect(screen.getByText('Working · 2 rounds left')).toBeTruthy()
 expect(screen.getByText('Shifted')).toBeTruthy()
 expect(screen.getByText(/35\.0 °C → 56\.4 °C \(\+21\.4 °C\)/)).toBeTruthy()
 expect(screen.getByText(/SRV–01 \(40u\) \+ SRV–02 \(40u\)/)).toBeTruthy()
})
test('live simulation threshold triggers buzzer alert when mean temp crosses threshold',async()=>{
 let socket
 vi.stubGlobal('WebSocket',class {constructor(){socket=this} close(){}})
 const frameHot={round:3,scheduler:'penguin',running:false,mean_temp:51.5,servers:Array.from({length:10},(_,i)=>({id:i+1,temp:51.5,cpu:20,load:20,health:'Healthy',hard_exposure:1})),
  incoming_tasks:[],transfers:[],transfers_proposed:0,transfers_blocked:0,rotation_event:false,saturated:false,round_assignments:[],recent_assignments:[],queue:[],heat_per_load_unit:0.2,tracked_tasks:[]}
 const data={'/sim/state':frameHot,'/sim/config':config,'/sim/presets':{schedulers:{recommended:config},workloads:{stress:{task_lifetime:4}}},'/experiments/latest':{metrics:['max_peak'],cells:[],results:[],caveats:[]}}
 vi.stubGlobal('fetch',vi.fn(async path=>({ok:true,json:async()=>data[path]})))
 render(<App/>)
 await act(async()=>socket.onopen())
 fireEvent.click(screen.getByRole('button',{name:'Live Simulation'}))
 fireEvent.click(screen.getByRole('button',{name:'50°C'}))
 expect(screen.getByText(/Mean temperature 51\.5 °C crossed threshold 50\.0 °C — buzzer ringing!/)).toBeTruthy()
})
test('hardware tab renders 20x4 I2C LCD screen and DS18B20 sensor connections',async()=>{
 let socket
 vi.stubGlobal('WebSocket',class {constructor(){socket=this} close(){}})
 const hwFrame={round:4,scheduler:'penguin',running:false,mean_temp:44.5,servers:Array.from({length:10},(_,i)=>({id:i+1,temp:40+i,cpu:i*5,load:i*5,health:i>=8?'Warning':'Healthy',hard_exposure:0})),
  incoming_tasks:[],transfers:[],transfers_proposed:0,transfers_blocked:0,rotation_event:false,saturated:false,round_assignments:[],recent_assignments:[],queue:[],heat_per_load_unit:0.2,tracked_tasks:[]}
 const data={'/sim/state':hwFrame,'/sim/config':config,'/sim/presets':{schedulers:{recommended:config},workloads:{stress:{task_lifetime:4}}},'/experiments/latest':{metrics:['max_peak'],cells:[],results:[],caveats:[]}}
 vi.stubGlobal('fetch',vi.fn(async path=>({ok:true,json:async()=>data[path]})))
 render(<App/>)
 await act(async()=>socket.onopen())
 fireEvent.click(screen.getByRole('button',{name:'Hardware'}))
 expect(screen.getByText(/20×4 I²C LCD SCREEN \(0x27\)/)).toBeTruthy()
 expect(screen.getByText(/R004 MEAN:44\.5C/)).toBeTruthy()
 expect(screen.getByText(/PEAK:S10 49\.0C/)).toBeTruthy()
 expect(screen.getByText(/CONNECTED THERMAL SENSORS — 10× DS18B20 PROBES/)).toBeTruthy()
 expect(screen.getByText('S1 Probe')).toBeTruthy()
 expect(screen.getByText('S10 Probe')).toBeTruthy()
 expect(screen.getByText('4.7 kΩ Pull-Up')).toBeTruthy()
 expect(screen.getByText('DHT22 Ambient')).toBeTruthy()
 fireEvent.click(screen.getByRole('button',{name:/LCD Page \(1\/3\)/}))
 expect(screen.getByText(/POL:PENGUIN/)).toBeTruthy()
 fireEvent.click(screen.getByRole('button',{name:/LCD Page \(2\/3\)/}))
 expect(screen.getByText(/1W BUS: GPIO4/)).toBeTruthy()
})
