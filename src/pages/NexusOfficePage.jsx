import React,{useEffect,useState,useRef} from 'react';
import { Activity, BrainCircuit, ClipboardList, Code2, Bug, ShieldCheck, RefreshCw, Play, ExternalLink } from 'lucide-react';
import { supabase } from '../lib/supabase.js';
import '../styles/nexus-office.css';

const roles=[['project-manager','Project Manager',ClipboardList],['developer','Developer',Code2],['qa','QA Engineer',Bug],['security','Security Engineer',ShieldCheck]];
async function call(action,extra={}){
  const {data,error}=await supabase.functions.invoke('nexus-api',{body:{action,...extra}});
  if(error){let message=error.message;try{const body=await error.context?.json();message=body?.error||message;}catch{}throw new Error(message);}
  if(data?.error)throw new Error(data.error);return data;
}
export function NexusOfficePage(){
  const [runs,setRuns]=useState([]),[selected,setSelected]=useState(null),[detail,setDetail]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[fresh,setFresh]=useState(null),[note,setNote]=useState('');
  const active=useRef(false),revision=useRef(0),selectedRef=useRef(null),pending=useRef(null);
  async function refresh(){
    if(pending.current!==null)return;
    const v=++revision.current;pending.current=v;
    try{
      const data=await call('list');if(!active.current||v!==revision.current)return;
      setRuns(data.runs);const id=selectedRef.current||data.runs[0]?.id||null;
      selectedRef.current=id;setSelected(id);
      if(id){const next=await call('detail',{run_id:id});if(!active.current||v!==revision.current)return;setDetail(next);}
      else setDetail(null);
      setFresh(new Date());setError('');
    }catch(e){if(active.current&&v===revision.current)setError(e.message);}
    finally{if(pending.current===v)pending.current=null;}
  }
  useEffect(()=>{active.current=true;refresh();const t=setInterval(()=>{if(document.visibilityState==='visible')refresh();},15000);return()=>{active.current=false;revision.current++;pending.current=null;clearInterval(t);};},[]);
  async function select(id){selectedRef.current=id;setSelected(id);setDetail(null);setNote('');revision.current++;pending.current=null;await refresh();}
  async function dispatch(){if(!window.confirm('Start the synthetic NEXUS attendance mission? This consumes GitHub Actions minutes.'))return;setBusy(true);setNotice('');try{await call('dispatch');setNotice('GitHub accepted the mission. Refresh to locate the new run.');selectedRef.current=null;revision.current++;pending.current=null;await refresh();}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function review(decision){if(!detail||!note.trim())return;setBusy(true);try{await call('review',{run_id:detail.run.id,run_attempt:detail.run.attempt,decision,note});setNote('');setNotice('Review recorded. No code was merged or deployed.');revision.current++;pending.current=null;await refresh();}catch(e){setError(e.message);}finally{setBusy(false);}}
  const events=detail?.events||[],state=events.filter(e=>e.agent==='orchestrator').at(-1)?.state;
  const eligible=detail?.source==='persisted_artifact'&&detail.run.conclusion==='success'&&['blocked','awaiting_human_review'].includes(state);
  const hasActive=runs.some(r=>r.status!=='completed');
  return <div className="nx-office">
    <header className="nx-head"><div><p className="nx-kicker">STUDENTMONITOR / ENGINEERING OPERATIONS</p><h1><BrainCircuit size={30}/> SMS NEXUS</h1><p>Four-agent engineering office · isolated synthetic mission</p></div><div className="nx-actions"><button disabled={busy} onClick={refresh}><RefreshCw size={16}/> Refresh</button><button className="nx-primary" disabled={busy||hasActive||!fresh||Boolean(error)} onClick={dispatch}><Play size={16}/> Start mission</button></div></header>
    <div className="nx-fresh" role="status">{fresh?'Last synchronized '+fresh.toLocaleTimeString():'Awaiting backend connection'} · GitHub run status polls every 15 seconds; agent evidence arrives after completion.</div>
    {error&&<div className="nx-alert" role="alert">{error} {fresh?'Displayed data may be stale.':''}</div>}{notice&&<div className="nx-notice" role="status">{notice}</div>}
    <section className="nx-panel"><div className="nx-row"><div><p className="nx-kicker">MISSION CONTROL</p><h2>Attendance midnight-boundary validation</h2></div><strong className="nx-state" data-state={state||detail?.run.status}>{state?.replaceAll('_',' ')||detail?.run.status||'No mission selected'}</strong></div><p>Candidate changes are restricted to an isolated source fixture. No student records, production changes or automatic deployment.</p>
    <label>Workflow run <select value={selected||''} disabled={busy} onChange={e=>select(Number(e.target.value))}><option value="" disabled>Select run</option>{runs.map(r=><option key={r.id} value={r.id}>#{r.id} · {r.status} {r.conclusion||''}</option>)}</select></label>
    {detail&&<a href={detail.run.url} target="_blank" rel="noreferrer">Open GitHub run <ExternalLink size={14}/></a>}
    </section>
    <section className="nx-panel"><h2>Virtual office</h2><div className="nx-grid">{roles.map(([id,name,Icon])=>{const e=events.filter(x=>x.agent===id).at(-1);return <article className="nx-desk" key={id}><div className="nx-workstation"><Icon size={34}/><span aria-hidden="true">▰ ▰ ▰</span></div><h3>{name}</h3><strong className="nx-state" data-state={e?.state}>{e?.state||'No evidence yet'}</strong><p>{e?.detail||'Awaiting mission evidence.'}</p></article>;})}</div></section>
    <section className="nx-panel"><h2><Activity size={20}/> Execution timeline</h2>{events.length?<ol className="nx-timeline">{[...events].reverse().map((e,i)=><li key={i}><strong>{e.agent} · {e.state}</strong><time>{new Date(e.at).toLocaleString()}</time><pre>{e.detail}</pre></li>)}</ol>:<p>{detail?.source==='artifact_unavailable'?'No available mission artifact for this attempt.':'No agent events available yet.'}</p>}</section>
    <section className="nx-panel"><h2>Human review center</h2><p>Recording a review acknowledges or rejects the isolated recommendation only. A green workflow run is not proof of a safe patch.</p>{eligible&&<><label>Review note<textarea maxLength={1000} value={note} onChange={e=>setNote(e.target.value)} placeholder="Record your review findings"/></label><div className="nx-actions"><button disabled={busy||!note.trim()||state!=='awaiting_human_review'} onClick={()=>review('acknowledge')}>Acknowledge candidate</button><button disabled={busy||!note.trim()} onClick={()=>review('reject')}>Reject candidate</button></div></>}{(detail?.reviews||[]).map((r,i)=><article key={i}><strong>{r.decision}</strong><p>{r.note}</p><small>{new Date(r.created_at).toLocaleString()}</small></article>)}</section>
  </div>;
}
