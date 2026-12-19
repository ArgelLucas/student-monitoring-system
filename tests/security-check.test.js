import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyStudentAdminTableDenial,productionCheckReady} from '../src/lib/security-check.js';

const client=(httpStatus=403,{user=true,session=true,admin=false,throwNetwork=false}={})=>{
 const hits=[];
 const instance={
  auth:{getUser:async()=>({data:{user:user?{id:'synthetic-student'}:null},error:null})},
  rpc:async name=>{hits.push(['rpc',name]);return {data:name==='portal_session_active'?session:admin,error:null};},
  from:name=>{
   hits.push(['from',name]);
   assert.equal(name,'admin_users');
   return {select:(fields,options)=>{
    hits.push(['select',fields,options]);
    assert.equal(fields,'user_id');
    assert.deepEqual(options,{head:true});
    return {limit:async n=>{
     assert.equal(n,1);
     if(throwNetwork)throw Error('synthetic network error');
     return {data:null,error:httpStatus>=400?{code:'42501'}:null,status:httpStatus};
    }};
   }};
  },
 };
 return {instance,hits};
};

test('one student HEAD check denies with 403 and never retrieves records',async()=>{
 const {instance,hits}=client(403);
 assert.deepEqual(await verifyStudentAdminTableDenial(instance),{
  state:'denied',status:403,detail:'Supabase rejected this authenticated student request to the protected administrator-role table.'
 });
 assert.deepEqual(hits.map(x=>x[0]),['rpc','rpc','from','select']);
});
test('a genuine 401 can be denial, but not a model-confirmed attack',async()=>{
 assert.equal((await verifyStudentAdminTableDenial(client(401).instance)).state,'denied');
});
test('2xx is not mistaken for a denied request',async()=>{
 const v=await verifyStudentAdminTableDenial(client(200).instance);
 assert.equal(v.state,'not_denied');assert.equal(v.status,200);
});
test('anonymous, inactive session, and administrator accounts never probe protected table',async()=>{
 for(const options of [{user:false},{session:false},{admin:true}]) {
  const {instance,hits}=client(403,options);
  assert.equal((await verifyStudentAdminTableDenial(instance)).state,'not_tested');
  assert.equal(hits.some(x=>x[0]==='from'),false);
 }
});
test('network failures are unknown, not successful denials',async()=>{
 const a=await verifyStudentAdminTableDenial(client(403,{throwNetwork:true}).instance);
 assert.equal(a.state,'inconclusive');assert.equal(a.status,null);
});
test('student-only route is protected by existing StudentGate',()=>{
 const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
 assert.match(app,/path="\/student\/security-check" element=\{<StudentGate><StudentSecurityCheck\/><\/StudentGate>\}/);
 const jsx=readFileSync(new URL('../src/pages/StudentSecurityCheck.jsx',import.meta.url),'utf8');
 assert.match(jsx,/verifyStudentAdminTableDenial\(supabase\)/);
 assert.ok(jsx.includes('disabled={busy || Boolean(result) || alreadyChecked || !productionEnabled}'));
 assert.ok(jsx.includes("window.confirm('PRODUCTION:"));
 assert.doesNotMatch(jsx,/set_student_approval|service_role/);
});

test('production diagnostic requires deliberate opt-in, exact GitHub Pages origin, and valid Supabase URL',()=>{
 const base={enabled:'true',origin:'https://argellucas.github.io',pathname:'/student-monitoring-system/',url:'https://abcdefghijklmnopqrst.supabase.co'};
 assert.equal(productionCheckReady(base),true);
 assert.equal(productionCheckReady({...base,url:base.url+'/'}),true);
 assert.equal(productionCheckReady({...base,enabled:'false'}),false);
 assert.equal(productionCheckReady({...base,enabled:undefined}),false);
 assert.equal(productionCheckReady({...base,origin:'http://argellucas.github.io'}),false);
 assert.equal(productionCheckReady({...base,origin:'https://preview.example.org'}),false);
 assert.equal(productionCheckReady({...base,pathname:'/student-monitoring-system-preview/'}),false);
 assert.equal(productionCheckReady({...base,pathname:'/'}),false);
 assert.equal(productionCheckReady({...base,url:'https://untrusted.example.org'}),false);
 assert.equal(productionCheckReady({...base,url:'http://abcdefghijklmnopqrst.supabase.co'}),false);
 assert.equal(productionCheckReady({...base,url:'https://not-a-valid-ref.supabase.co'}),false);
 const jsx=readFileSync(new URL('../src/pages/StudentSecurityCheck.jsx',import.meta.url),'utf8');
 assert.ok(jsx.includes('!productionEnabled'));
 assert.ok(jsx.includes('disabled={busy || Boolean(result) || alreadyChecked || !productionEnabled}'));
 assert.ok(jsx.includes('window.confirm(\'PRODUCTION:'));
 assert.ok(jsx.includes("window.sessionStorage.setItem(STORAGE_KEY,'yes')"));
 assert.doesNotMatch(jsx,/signInWithPassword|service_role|set_student_approval/);
});
