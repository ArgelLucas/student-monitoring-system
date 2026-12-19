// The diagnostic must remain disabled by default and cannot target the known
// production project. These are public project references, never credentials.
export function stagingCheckReady({enabled,url,stagingRef,productionRef}={}) {
 if(enabled!=='true')return false;
 if(typeof stagingRef!=='string'||typeof productionRef!=='string')return false;
 if(!/^[a-z0-9]{20}$/.test(stagingRef)||!/^[a-z0-9]{20}$/.test(productionRef))return false;
 if(stagingRef===productionRef)return false;
 return url===`https://${stagingRef}.supabase.co` || url===`https://${stagingRef}.supabase.co/`;
}

// One operator-initiated, read-only authorization check. Never return admin data or credentials.
// This is a HEAD request to the protected table, not a test of every admin function.
export async function verifyStudentAdminTableDenial(client) {
  if (!client) return {state:'inconclusive', status:null, detail:'Supabase is not configured.'};
  try {
    const auth=await client.auth.getUser();
    if(auth.error || !auth.data?.user) {
      return {state:'not_tested',status:null,detail:'Sign in with a test student account first.'};
    }
    const session=await client.rpc('portal_session_active');
    if(session.error || session.data!==true) {
      return {state:'not_tested',status:null,detail:'A valid student portal session is required.'};
    }
    const role=await client.rpc('is_admin');
    if(role.error || role.data!==false) {
      return {state:'not_tested',status:null,detail:'Run this check as a non-administrator account.'};
    }
    const response=await client.from('admin_users').select('user_id',{head:true}).limit(1);
    const status=Number.isInteger(response?.status)?response.status:null;
    if(status===401 || status===403) {
      return {state:'denied',status,detail:'Supabase rejected this authenticated student request to the protected administrator-role table.'};
    }
    if(status!==null && status>=200 && status<300 && !response.error) {
      return {state:'not_denied',status,detail:'The server did not reject this read-only administrator-table request. Review grants and RLS before interpreting this as safe.'};
    }
    return {state:'inconclusive',status,detail:'The server did not return a conclusive 401/403 or successful result. Inspect Supabase logs and connectivity.'};
  } catch {
    return {state:'inconclusive',status:null,detail:'The request could not be completed. A network error is not evidence of authorization denial.'};
  }
}
