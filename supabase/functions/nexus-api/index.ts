import { createClient } from "npm:@supabase/supabase-js@2.57.0";
import { unzipSync, strFromU8 } from "npm:fflate@0.8.2";
import { runId, validateEvents, missionState, canReview, normalizeRun, isOfficeRun, missionProfile } from "./contract.mjs";

const repo="https://api.github.com/repos/ArgelLucas/gh-aw-trial";
const workflow="/actions/workflows/nexus-office.yml";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"};
class ApiError extends Error { constructor(public status:number,message:string){super(message);} }
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
const required=(name:string)=>{const v=Deno.env.get(name);if(!v)throw new ApiError(503,"NEXUS backend is not configured.");return v;};
async function github(path:string, init:RequestInit={}){
  const res=await fetch(repo+path,{...init,headers:{Authorization:"Bearer "+required("NEXUS_GITHUB_TOKEN"),Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},redirect:"manual",signal:AbortSignal.timeout(12000)});
  return res;
}
async function jsonGit(path:string){
  const r=await github(path);
  if(!r.ok)throw new ApiError(502,"GitHub could not supply mission data ("+r.status+").");
  return await r.json();
}
async function boundedBytes(res:Response,limit:number){
  if(Number(res.headers.get("content-length"))>limit)throw new ApiError(502,"Mission artifact exceeds size limit.");
  if(!res.body)throw new ApiError(502,"Missing artifact body.");
  const reader=res.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw new ApiError(502,"Mission artifact exceeds size limit.");chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return bytes;
}
async function downloadEvents(id:number,artifactId:number){
  // Do not forward GitHub credentials to the signed download URL.
  const res=await github("/actions/artifacts/"+artifactId+"/zip");
  const loc=res.headers.get("location");
  if(![302,303,307].includes(res.status)||!loc)throw new ApiError(502,"Artifact download unavailable.");
  const url=new URL(loc);
  if(url.protocol!=="https:"||url.username||url.password||!(url.hostname.endsWith(".blob.core.windows.net")||url.hostname.endsWith(".actions.githubusercontent.com")||url.hostname==="github.com"))throw new ApiError(502,"Unexpected artifact download host.");
  const zip=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!zip.ok)throw new ApiError(502,"Artifact download failed.");
  const bytes=await boundedBytes(zip,4*1024*1024);
  const entries=unzipSync(bytes,{filter:f=>(f.name==="nexus-output/events.json"||f.name==="events.json")&&f.originalSize<=600000});
  const names=Object.keys(entries);
  if(names.length!==1||entries[names[0]].length>600000)throw new ApiError(502,"Mission event file missing or invalid.");
  try{return validateEvents(JSON.parse(strFromU8(entries[names[0]])));}catch{throw new ApiError(502,"Mission event data failed validation.");}
}
Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{headers:cors});
  if(req.method!=="POST")return reply({error:"Method not allowed"},405);
  try{
    const auth=req.headers.get("Authorization")||"";
    if(!/^Bearer [^\s]+$/.test(auth))throw new ApiError(401,"Sign in required.");
    const url=required("SUPABASE_URL");
    const userClient=createClient(url,required("SUPABASE_ANON_KEY"),{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
    const {data:identity,error:identityError}=await userClient.auth.getUser(auth.slice(7));
    if(identityError||!identity.user)throw new ApiError(401,"Invalid session.");
    const [role,session]=await Promise.all([userClient.rpc("is_admin"),userClient.rpc("portal_session_active")]);
    if(role.error||session.error||role.data!==true||session.data!==true)throw new ApiError(403,"Active administrator session required.");
    const db=createClient(url,required("SUPABASE_SERVICE_ROLE_KEY"),{auth:{persistSession:false,autoRefreshToken:false}});
    const raw=await boundedBytes(new Response(req.body,{headers:req.headers}),8192);
    let body;try{body=JSON.parse(strFromU8(raw));}catch{throw new ApiError(400,"Invalid JSON request.");}
    if(!body||typeof body!=="object"||Array.isArray(body))throw new ApiError(400,"Invalid request.");
    async function getRuns(){
      const data=await jsonGit(workflow+"/runs?branch=main&per_page=15");
      return (data.workflow_runs||[]).filter(isOfficeRun).map(normalizeRun);
    }
    async function evidence(id:number){
      const rawRun=await jsonGit("/actions/runs/"+id);
      if(!isOfficeRun(rawRun))throw new ApiError(404,"Not a NEXUS office run.");
      const run=normalizeRun(rawRun);
      if(run.status!=="completed")return {run,events:[],reviews:[],source:"pending",captured_at:null};
      const saved=await db.from("nexus_missions").select("*").eq("run_id",id).eq("run_attempt",run.attempt).maybeSingle();
      if(saved.error)throw new ApiError(503,"NEXUS migration or storage unavailable.");
      let record=saved.data;
      if(!record){
        const list=await jsonGit("/actions/runs/"+id+"/artifacts?per_page=100");
        const matches=(list.artifacts||[]).filter((a:any)=>a.name==="nexus-mission"&&!a.expired&&Date.parse(a.created_at)>=Date.parse(run.started_at));
        if(matches.length!==1)return {run,events:[],reviews:[],source:"artifact_unavailable",captured_at:null};
        const artifactId=runId(matches[0].id);
        const events=await downloadEvents(id,artifactId);
        const state=missionState(events);
        if(!["blocked","awaiting_human_review","error"].includes(state))return {run,events,reviews:[],source:"partial_artifact",captured_at:null};
        const insert=await db.from("nexus_missions").upsert({run_id:id,run_attempt:run.attempt,artifact_id:artifactId,mission_state:state,events},{onConflict:"run_id,run_attempt",ignoreDuplicates:true});
        if(insert.error)throw new ApiError(503,"Could not persist mission evidence.");
        const reread=await db.from("nexus_missions").select("*").eq("run_id",id).eq("run_attempt",run.attempt).single();
        if(reread.error)throw new ApiError(503,"Mission evidence unavailable.");
        record=reread.data;
      }
      const reviews=await db.from("nexus_reviews").select("decision,note,created_at").eq("run_id",id).eq("run_attempt",run.attempt).order("created_at");
      if(reviews.error)throw new ApiError(503,"Review history unavailable.");
      return {run,events:validateEvents(record.events),reviews:reviews.data,source:"persisted_artifact",captured_at:record.captured_at};
    }
    switch(body.action){
      case "list": return reply({runs:await getRuns()});
      case "detail": {let id;try{id=runId(body.run_id);}catch{throw new ApiError(400,"Invalid run ID.");}return reply(await evidence(id));}
      case "dispatch":{
        let mission;try{mission=missionProfile(body.mission);}catch{throw new ApiError(400,"Unknown mission profile.");}
        if((await getRuns()).some((r:any)=>r.status!=="completed"))throw new ApiError(409,"A NEXUS mission is already active.");
        const reservation=await db.rpc("nexus_reserve_dispatch",{p_actor:identity.user.id});
        if(reservation.error)throw new ApiError(503,"Dispatch reservation unavailable; apply the migration first.");
        if(reservation.data!==true)throw new ApiError(429,"A mission was requested recently. Check run history before trying again.");
        const r=await github(workflow+"/dispatches",{method:"POST",body:JSON.stringify({ref:"main",inputs:{mission}})});
        if(!r.ok)throw new ApiError(502,"GitHub did not confirm dispatch ("+r.status+"). Check run history before retrying.");
        return reply({accepted:true},202);
      }
      case "review":{
        let id;try{id=runId(body.run_id);}catch{throw new ApiError(400,"Invalid run ID.");}
        if(!["acknowledge","reject"].includes(body.decision)||typeof body.note!=="string"||!body.note.trim()||body.note.length>1000)throw new ApiError(400,"Valid review decision and note required.");
        const ev=await evidence(id);
        if(ev.source!=="persisted_artifact"||body.run_attempt!==ev.run.attempt||!canReview(ev.run,ev.events,body.decision))throw new ApiError(409,"Mission is not eligible for this review.");
        const result=await db.from("nexus_reviews").insert({run_id:id,run_attempt:ev.run.attempt,reviewer_id:identity.user.id,decision:body.decision,note:body.note.trim()});
        if(result.error)throw new ApiError(result.error.code==="23505"?409:503,result.error.code==="23505"?"You already reviewed this mission attempt.":"Review could not be saved.");
        return reply({saved:true},201);
      }
      default:throw new ApiError(400,"Unknown NEXUS action.");
    }
  }catch(e){return e instanceof ApiError?reply({error:e.message},e.status):reply({error:"NEXUS request could not be completed."},502);}
});
