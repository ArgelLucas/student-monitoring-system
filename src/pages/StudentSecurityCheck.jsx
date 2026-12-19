import React,{useState} from 'react';
import {Link} from 'react-router-dom';
import {Card,Title,MotionPage} from '../components/UI.jsx';
import {supabase} from '../lib/supabase.js';
import {verifyStudentAdminTableDenial,productionCheckReady} from '../lib/security-check.js';

const STORAGE_KEY='sms-one-readonly-admin-authorization-check-v1';
const labels={
 denied:'Server rejected student access',
 not_denied:'Server did not reject request',
 inconclusive:'Unable to verify permission',
 not_tested:'Verification not performed',
};
export function StudentSecurityCheck(){
 const productionEnabled=productionCheckReady({
  enabled:import.meta.env.VITE_SECURITY_CHECK_ENABLED,
  url:import.meta.env.VITE_SUPABASE_URL,
  origin:window.location.origin,
  pathname:window.location.pathname,
 });
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState(null);
 const [checkedAt,setCheckedAt]=useState('');
 const [alreadyChecked,setAlreadyChecked]=useState(()=>window.sessionStorage.getItem(STORAGE_KEY)==='yes');
 async function verify(){
  if(busy || result || alreadyChecked || !productionEnabled)return;
  if(!window.confirm('PRODUCTION: Run one read-only HEAD request against the restricted administrator-role table? Use only an approved non-admin test student account. This does not modify records or block users.'))return;
  setBusy(true);
  setAlreadyChecked(true);
  // Soft guard against accidental retries from this browser session, not a security rate limit.
  try{window.sessionStorage.setItem(STORAGE_KEY,'yes');}catch{}
  try{
   const outcome=await verifyStudentAdminTableDenial(supabase);
   setResult(outcome);setCheckedAt(new Date().toISOString());
  }finally{setBusy(false);}
 }
 return <MotionPage>
  <Title eyebrow="CONTROLLED PRODUCTION SECURITY VERIFICATION" description="One operator-confirmed, read-only authorization test for an approved student test account. No student or administrator records are changed.">Verify administrator access protection</Title>
  <Card>
   <h2>Student-to-administrator access check</h2>
   <p>This page sends one authenticated, read-only <strong>HEAD</strong> request to the protected Supabase <code>admin_users</code> table after checking the active student session and non-administrator role. HEAD does not retrieve administrator record contents. No permissions or account statuses are modified.</p>
   <p><strong>Expected:</strong> HTTP 403 Forbidden (or 401 Unauthorized). A browser redirect alone does not prove server-side denial.</p>
   {!productionEnabled && <p role="alert"><strong>Production verification disabled.</strong> This diagnostic is only enabled for the authorized GitHub Pages production origin when the deployment explicitly opts in. No request has been sent.</p>}
   {alreadyChecked && !result && <p role="status"><strong>This browser session has already started one verification.</strong> To avoid repeated production requests, no additional test can be started in this tab.</p>}
   <button className="btn primary" type="button" onClick={verify} disabled={busy || Boolean(result) || alreadyChecked || !productionEnabled}>{busy?'Checking server…':alreadyChecked?'Verification already started':'Run one read-only verification'}</button>
   {result && <div role="status" aria-live="polite" className="student-v6-system-notice">
     <strong>{labels[result.state] || 'Check complete'}{result.status!==null?' · HTTP '+result.status:''}</strong>
     <p>{result.detail}</p>
     <small>Checked at {new Date(checkedAt).toLocaleString('en-PH',{timeZone:'Asia/Manila'})} PHT. This result covers one request, not the entire application.</small>
   </div>}
   <p>To check NEXUS detection, open <strong>API Security → Live endpoint activity → Administrator role table</strong>. Supabase gateway logging and NEXUS collection may be delayed. One rejection is below the five-response endpoint incident threshold.</p>
   <p>This page intentionally does not generate repeated failures, simulate an attack, reveal student data, or change production database permissions. The browser-session guard is a convenience, not a server-side rate limit.</p>
   <Link className="btn subtle" to="/student">Return to student dashboard</Link>
  </Card>
 </MotionPage>;
}
