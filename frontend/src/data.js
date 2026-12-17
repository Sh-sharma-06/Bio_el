import {useCallback,useEffect,useReducer,useRef,useState} from 'react'

export async function api(path, options) {
  const response=await fetch(path,options)
  if(!response.ok) {
    const body=await response.json().catch(()=>({}))
    throw new Error(typeof body.detail==='string'?body.detail:'Request failed ('+response.status+')')
  }
  return response.json()
}

export function useResource(path) {
  const [revision,retry]=useReducer(n=>n+1,0)
  const [result,set]=useState({})
  useEffect(()=>{
    let current=true
    set({loading:true})
    api(path).then(data=>current&&set({data})).catch(e=>current&&set({error:e.message}))
    return ()=>{current=false}
  },[path,revision])
  return {...result,retry}
}

const initial={current:null,history:[],proposed:0,blocked:0,partial:false}
function collect(old,frame){
  const last=old.current?.round
  if(frame.round===last)return {...old,current:frame}
  const base=last===undefined||frame.round<last||frame.round===0?initial:old
  return {current:frame,history:[...base.history,frame].slice(-100),
    partial:base.partial||frame.round>(base.current?.round??0)+1,
    proposed:base.proposed+frame.transfers_proposed,blocked:base.blocked+frame.transfers_blocked}
}

export function useLive(){
  const [stream,accept]=useReducer(collect,initial)
  const [status,setStatus]=useState('Connecting')
  const [error,setError]=useState('')
  const [revision,retry]=useReducer(n=>n+1,0)
  const serial=useRef(0)
  const ingest=useCallback(frame=>{serial.current++;accept(frame)},[])
  const refresh=useCallback(async()=>{
    const before=serial.current
    const frame=await api('/sim/state')
    if(before===serial.current)ingest(frame)
  },[ingest])
  useEffect(()=>{
    let alive=true,ws,timer,delay=500
    function connect(){
      ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws/state')
      ws.onopen=async()=>{
        if(!alive)return
        setStatus('Connected');setError('');delay=500
        try{await refresh()}catch(e){if(alive)setError(e.message)}
      }
      ws.onmessage=e=>{if(alive){try{ingest(JSON.parse(e.data));setError('')}catch{setError('Invalid round message')}}}
      ws.onerror=()=>ws.close()
      ws.onclose=()=>{if(alive){setStatus('Reconnecting');timer=setTimeout(connect,delay);delay=Math.min(delay*2,8000)}}
    }
    setStatus('Connecting');connect()
    return ()=>{alive=false;clearTimeout(timer);ws.onclose=null;ws.close()}
  },[revision,ingest,refresh])
  return {...stream,status,error,retry,ingest,refresh}
}
