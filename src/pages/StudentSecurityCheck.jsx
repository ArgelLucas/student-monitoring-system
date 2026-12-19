import React,{useState} from 'react';
import {Link} from 'react-router-dom';
import {Card,Title,MotionPage} from '../components/UI.jsx';
import {supabase} from '../lib/supabase.js';
import {verifyStudentAdminTableDenial,stagingCheckReady} from '../lib/security-check.js';

const labels={
 denied:'Server rejected student access',
 not_denied:'Server did not reject request',
 inconclusive:'Unable to verify permission',
 not_tested:'Verification not performed',
};
export function StudentSecurityCheck(){
 const stagingEnabled=stagingCheckReady({enabled:import.meta.env.VITE_SECURITY_CHECK_ENABLED,url:import.meta.env.VITE_SUPABASE_URL,stagingRef:import.meta.env.VITE_SECURITY_CHECK_STAGING_REF,productionRef:import.meta.env.VITE_SECURITY_CHECK_PRODUCTION_REF});
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState(null);
 const [checkedAt,setCheckedAt]=useState('');
 async function verify(){
  if(busy || result || !stagingEnabled)return;
  setBusy(true);
  try{
   const outcome=await verifyStudentAdminTableDenial(supabase);
   setResult(outcome);setCheckedAt(new Date().toISOString());
  }finally{setBusy(false);}
 }
 return <MotionPage>
  <Title eyebrow="CONTROLLED SECURITY VERIFICATION" description="Read-only test for an approved student account. No student or administrator records are changed.">Verify administrator access protection</Title>
  <Card>
   <h2>Student-to-administrator access check</h2>
   <p>This sends one authenticated, read-only <strong>HEAD</strong> request to the protected Supabase <code>admin_users</code> table. HEAD does not retrieve administrator record contents. It does not test or change administrator privileges.</p>
   <p><strong>Expected:</strong> HTTP 403 Forbidden (or 401 Unauthorized). A browser redirect to the student dashboard alone does not prove server-side denial.</p>
   {!stagingEnabled && <p role="alert"><strong>Staging-only verification disabled.</strong> Configure an isolated Supabase staging project, enable the diagnostic explicitly, and set distinct staging and production project references in the deployment environment. No request has been sent.</p>}
   <button className="btn primary" type="button" onClick={verify} disabled={busy || Boolean(result) || !stagingEnabled}>{busy?'Checking server…':result?'Verification completed':'Run one read-only verification'}</button>
   {result && <div role="status" aria-live="polite" className="student-v6-system-notice">
     <strong>{labels[result.state] || 'Check complete'}{result.status!==null?' · HTTP '+result.status:''}</strong>
     <p>{result.detail}</p>
     <small>Checked at {new Date(checkedAt).toLocaleString('en-PH',{timeZone:'Asia/Manila'})} PHT. This result is for one request, not the entire application.</small>
   </div>}
   <p>To confirm NEXUS detection, view <strong>API Security → Live endpoint activity</strong> and look for <strong>Administrator role table</strong>. NEXUS samples recent five-minute windows and polls every 120 seconds; Supabase log ingestion may be delayed. One denied request is normally below the incident threshold.</p>
   <p>This is an operator-supervised diagnostic. It is deliberately limited to one request per page load; do not run bulk attempts against production.</p>
   <Link className="btn subtle" to="/student">Return to student dashboard</Link>
  </Card>
 </MotionPage>;
}
