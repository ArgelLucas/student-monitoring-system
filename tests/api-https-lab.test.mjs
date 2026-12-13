// CI-only disposable PostgreSQL + actual PostgREST. No production URLs or keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
const key=readFileSync('/tmp/sms-lab-key.pem'),cert=readFileSync('/tmp/sms-lab-cert.pem');
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',ADMIN='cccccccc-cccc-4ccc-8ccc-cccccccccccc',MON='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
function token(id,expired=false){
 const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const payload=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'authenticated',sub:id,session_id:id,exp:Math.floor(Date.now()/1000)+(expired?-600:600)});
 return payload+'.'+createHmac('sha256','disposable-lab-jwt-secret-not-for-production-2026').update(payload).digest('base64url');
}
test('actual HTTPS REST/RPC authorization with synthetic data',async t=>{
 const proxy=https.createServer({key,cert,minVersion:'TLSv1.2'},(req,res)=>{
  const upstream=http.request({hostname:'127.0.0.1',port:3100,path:req.url,method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res);});
  upstream.on('error',()=>res.writeHead(502).end());req.pipe(upstream);
 });
 await new Promise(r=>proxy.listen(0,'127.0.0.1',r));
 t.after(()=>new Promise(r=>proxy.close(r)));
 const port=proxy.address().port;
 function call(path,id,body,override){
  return new Promise((resolve,reject)=>{
   const data=body===undefined?null:JSON.stringify(body);
   const req=https.request({hostname:'127.0.0.1',port,path,method:data?'POST':'GET',ca:cert,rejectUnauthorized:true,minVersion:'TLSv1.2',headers:{...(id?{Authorization:'Bearer '+(override??token(id))}:{}),...(data?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)}:{})}},res=>{
    const protocol=res.socket.getProtocol(),verified=res.socket.authorized;
    let text='';res.on('data',c=>text+=c);res.on('end',()=>{try{resolve({status:res.statusCode,body:JSON.parse(text),protocol,verified});}catch(e){reject(e);}});
   });req.on('error',reject);req.setTimeout(10000,()=>req.destroy(Error('lab timeout')));req.end(data??undefined);
  });
 }
 const check=async(name,fn)=>{await t.test(name,fn);};
 const denied=r=>assert.ok([401,403].includes(r.status),'Expected HTTP authorization denial; received '+r.status);
 await check('HTTPS01 trusted TLS and anonymous profile denial',async()=>{const r=await call('/student_profiles?select=user_id');assert.equal(r.verified,true);assert.ok(['TLSv1.2','TLSv1.3'].includes(r.protocol));denied(r);});
 await check('HTTPS02 invalid JWT rejected',async()=>denied(await call('/student_profiles?select=user_id',A,undefined,'invalid.jwt.signature')));
 await check('HTTPS03 expired JWT rejected',async()=>denied(await call('/student_profiles?select=user_id',A,undefined,token(A,true))));
 await check('HTTPS04 student sees only own profile',async()=>{const r=await call('/student_profiles?select=user_id',A);assert.equal(r.status,200);assert.deepEqual(r.body,[{user_id:A}]);});
 await check('HTTPS05 cross-student profile filtered',async()=>{const r=await call('/student_profiles?select=user_id&user_id=eq.'+B,A);assert.equal(r.status,200);assert.deepEqual(r.body,[]);});
 await check('HTTPS06 student sees only own attendance',async()=>{const r=await call('/attendance_records?select=student_id',A);assert.equal(r.status,200);assert.deepEqual(r.body,[{student_id:A}]);});
 await check('HTTPS07 grade rows filtered for student',async()=>{const r=await call('/class_record_scores?select=score',A);assert.equal(r.status,200);assert.deepEqual(r.body,[]);});
 await check('HTTPS08 student cannot call administrator grade write',async()=>{const r=await call('/rpc/save_class_record_scores',A,{p_changes:[]});denied(r);});
 await check('HTTPS09 monitor cannot read student profiles',async()=>{const r=await call('/student_profiles?select=user_id',MON);assert.equal(r.status,200);assert.deepEqual(r.body,[]);});
 await check('HTTPS10 monitor reads security events',async()=>{const r=await call('/nexus_security_events?select=code',MON);assert.equal(r.status,200);assert.ok(r.body.some(x=>x.code==='SM101'));});
 await check('HTTPS11 administrator sees synthetic profiles',async()=>{const r=await call('/student_profiles?select=user_id',ADMIN);assert.equal(r.status,200);assert.deepEqual(r.body.map(x=>x.user_id).sort(),[A,B].sort());});
 await check('HTTPS12 administrator grade read succeeds',async()=>{const r=await call('/class_record_scores?select=score',ADMIN);assert.equal(r.status,200);assert.deepEqual(r.body,[{score:10}]);});
});
