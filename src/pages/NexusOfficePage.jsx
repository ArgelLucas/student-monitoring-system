import React,{useEffect,useState,useRef} from 'react';
import { Activity, BrainCircuit, ClipboardList, Code2, Bug, ShieldCheck, RefreshCw, Play, ExternalLink } from 'lucide-react';
import { supabase } from '../lib/supabase.js';
import '../styles/nexus-office.css';

const missions=[['overnight','Overnight display repair'],['hardened','Hardened input validation'],['audit','Read-only audit']];
const roles=[['project-manager','Project Manager',ClipboardList],['developer','Developer',Code2],['qa','QA Engineer',Bug],['security','Security Engineer',ShieldCheck]];
async function call(action,extra={}){
  const {data,error}=await supabase.functions.invoke('nexus-api',{body:{action,...extra}});
  if(error){let message=error.message;try{const body=await error.context?.json();message=body?.error||message;}catch{}throw new Error(message);}
  if(data?.error)throw new Error(data.error);return data;
}
export function NexusOfficePage(){
  const [runs,setRuns]=useState([]),[selected,setSelected]=useState(null),[detail,setDetail]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[fresh,setFresh]=useState(null),[note,setNote]=useState('');
  const [mission,setMission]=useState('overnight'),[filter,setFilter]=useState('all'),[cursor,setCursor]=useState(null);
  const active=useRef(false),revision=useRef(0),selectedRef=useRef(null),pending=useRef(null),dispatchedAfter=useRef(null);
  async function refresh(){
    if(pending.current!==null)return;
    const v=++revision.current;pending.current=v;
    try{
      const data=await call('list');if(!active.current||v!==revision.current)return;
      setRuns(data.runs);const newRun=dispatchedAfter.current===null?null:data.runs.find(r=>r.id>dispatchedAfter.current);if(newRun){selectedRef.current=newRun.id;dispatchedAfter.current=null;setNotice('New mission located.');setCursor(null);}
      const id=selectedRef.current||data.runs[0]?.id||null;
      selectedRef.current=id;setSelected(id);
      if(id){const next=await call('detail',{run_id:id});if(!active.current||v!==revision.current)return;setDetail(next);}
      else setDetail(null);
      setFresh(new Date());setError('');
    }catch(e){if(active.current&&v===revision.current)setError(e.message);}
    finally{if(pending.current===v)pending.current=null;}
  }
  useEffect(()=>{active.current=true;refresh();const t=setInterval(()=>{if(document.visibilityState==='visible')refresh();},15000);return()=>{active.current=false;revision.current++;pending.current=null;clearInterval(t);};},[]);
  async function select(id){selectedRef.current=id;setSelected(id);setDetail(null);setCursor(null);setNote('');dispatchedAfter.current=null;revision.current++;pending.current=null;await refresh();}
  async function dispatch(){if(!window.confirm('Start '+missions.find(m=>m[0]===mission)[1]+'? This consumes GitHub Actions minutes.'))return;setBusy(true);setNotice('');try{await call('dispatch',{mission});dispatchedAfter.current=Math.max(0,...runs.map(r=>r.id));setCursor(null);setNotice('GitHub accepted the mission. Refresh to locate the new run.');selectedRef.current=null;revision.current++;pending.current=null;await refresh();}catch(e){setError(e.message);}finally{setBusy(false);}}
  async function review(decision){if(!detail||!note.trim())return;setBusy(true);try{await call('review',{run_id:detail.run.id,run_attempt:detail.run.attempt,decision,note});setNote('');setNotice('Review recorded. No code was merged or deployed.');revision.current++;pending.current=null;await refresh();}catch(e){setError(e.message);}finally{setBusy(false);}}
  const events=detail?.events||[],state=events.filter(e=>e.agent==='orchestrator').at(-1)?.state;
  const eligible=detail?.source==='persisted_artifact'&&detail.run.conclusion==='success'&&['blocked','awaiting_human_review'].includes(state);
  const hasActive=runs.some(r=>r.status!=='completed');
  const visibleEvents=cursor===null?events:events.slice(0,cursor+1);
  const filteredEvents=visibleEvents.filter(e=>filter==='all'||e.agent===filter);
  const finished=detail?.run.status==='completed';
  const diffs=events.filter(e=>e.agent==='developer'&&e.detail.startsWith('Candidate diff'));
  const shownAgents=roles.filter(([id])=>events.some(e=>e.agent===id)).length;
  return <div className="nx-office">
    <header className="nx-head"><div><p className="nx-kicker">STUDENTMONITOR / ENGINEERING OPERATIONS</p><h1><BrainCircuit size={30}/> SMS NEXUS</h1><p>Four-agent engineering office · isolated synthetic mission</p></div><div className="nx-actions"><button disabled={busy} onClick={refresh}><RefreshCw size={16}/> Refresh</button><button className="nx-primary" disabled={busy||hasActive||!fresh||Boolean(error)} onClick={dispatch}><Play size={16}/> Start mission</button></div></header>
    <div className="nx-fresh" role="status">{fresh?'Last synchronized '+fresh.toLocaleTimeString():'Awaiting backend connection'} · GitHub run status polls every 15 seconds; agent evidence arrives after completion.</div>
    {error&&<div className="nx-alert" role="alert">{error} {fresh?'Displayed data may be stale.':''}</div>}{notice&&<div className="nx-notice" role="status">{notice}</div>}
    <section className="nx-panel"><div className="nx-row"><div><p className="nx-kicker">MISSION CONTROL</p><h2>Assign an engineering mission</h2></div><strong className="nx-state" data-state={state||detail?.run.status}>{state?.replaceAll('_',' ')||detail?.run.status||'No mission selected'}</strong></div><p>Candidate changes are restricted to an isolated source fixture. No student records, production changes or automatic deployment.</p>
    <label>Mission profile<select value={mission} disabled={busy||hasActive} onChange={e=>setMission(e.target.value)}>{missions.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label><p>Selected profile applies to the next dispatch, not the historical run below.</p><label>Workflow run <select value={selected||''} disabled={busy} onChange={e=>select(Number(e.target.value))}><option value="" disabled>Select run</option>{runs.map(r=><option key={r.id} value={r.id}>#{r.id} · {r.status} {r.conclusion||''}</option>)}</select></label>
    {detail&&<a href={detail.run.url} target="_blank" rel="noreferrer">Open GitHub run <ExternalLink size={14}/></a>}
    </section>
    <section className="nx-panel"><div className="nx-row"><h2>Virtual office</h2><span>{shownAgents}/4 roles recorded</span></div><p>{finished?"Historical evidence • use replay to inspect actual task handoffs":"Live run status • detailed events are available after artifact upload."}</p>{finished&&events.length>0&&<div className="nx-replay"><label>Replay recorded events<input type="range" min="0" max={events.length-1} value={cursor??events.length-1} onChange={e=>setCursor(Number(e.target.value))}/></label><button onClick={()=>setCursor(null)}>Show final state</button><span>{cursor===null?"Final state":"Historical event "+(cursor+1)+" / "+events.length}</span></div>}<div className="nx-grid">{roles.map(([id,name,Icon])=>{const e=visibleEvents.filter(x=>x.agent===id).at(-1);const skipped=finished&&cursor===null&&!e&&['blocked','awaiting_human_review','error'].includes(state);return <article className="nx-desk" key={id}><div className="nx-workstation" data-active={e?.state==='running'||e?.state==='revision_requested' ? 'yes':'no'}><div className="nx-pixel-monitor"><Icon size={22}/><i/></div><div className="nx-pixel-desk"><div className="nx-pixel-worker"/><div className="nx-keyboard"/></div><span aria-hidden="true">▰ ▰ ▰</span></div><h3>{name}</h3><strong className="nx-state" data-state={e?.state}>{e?.state||(skipped?'Not executed':'No evidence yet')}</strong><p>{e?.detail||(skipped?'Mission ended before this role recorded activity.':'Awaiting mission evidence.')}</p></article>;})}</div></section>
    <section className="nx-panel"><h2><Activity size={20}/> Agent communication &amp; execution timeline</h2><label>Filter by role<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All roles</option><option value="orchestrator">Orchestrator</option>{roles.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>{filteredEvents.length?<ol className="nx-timeline">{[...filteredEvents].reverse().map((e,i)=><li key={i}><strong>{e.agent} · {e.state}</strong><time>{new Date(e.at).toLocaleString()}</time><pre>{e.detail}</pre></li>)}</ol>:<p>{detail?.source==='artifact_unavailable'?'No available mission artifact for this attempt.':'No agent events available yet.'}</p>}</section>
    <section className="nx-panel"><h2>Candidate code comparison</h2>{diffs.length?diffs.map((d,i)=><details key={i}><summary>Candidate revision {i+1}</summary><pre className="nx-diff">{d.detail}</pre></details>):<p>No candidate diff recorded for this run.</p>}<p>Diffs are isolated proposals, never applied automatically.</p></section><section className="nx-panel"><h2>Human review center</h2><p>Recording a review acknowledges or rejects the isolated recommendation only. A green workflow run is not proof of a safe patch.</p>{eligible&&<><label>Review note<textarea maxLength={1000} value={note} onChange={e=>setNote(e.target.value)} placeholder="Record your review findings"/></label><div className="nx-actions"><button disabled={busy||!note.trim()||state!=='awaiting_human_review'} onClick={()=>review('acknowledge')}>Acknowledge candidate</button><button disabled={busy||!note.trim()} onClick={()=>review('reject')}>Reject candidate</button></div></>}{(detail?.reviews||[]).map((r,i)=><article key={i}><strong>{r.decision}</strong><p>{r.note}</p><small>{new Date(r.created_at).toLocaleString()}</small></article>)}</section>
  </div>;
}
