import test from 'node:test';
import assert from 'node:assert/strict';
import {API} from '../src/services/api.js';
test('v2 login is used even for obsolete mode arguments',async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original});const calls=[];
 globalThis.fetch=async(url,options)=>{calls.push({url,...options});return Response.json({token:'fixture-token'})};
 for(const mode of [true,false,undefined])assert.equal((await API.login('https://fixture.invalid','user','fixture-secret',mode)).token,'fixture-token');
 assert.equal(calls.length,3);
 for(const call of calls){assert.equal(new URL(call.url).pathname,'/api/v1/user/loginv2');assert.equal(call.headers.Authorization,undefined);assert.equal(call.body.get('email'),'user');assert.equal(call.body.get('password'),'fixture-secret')}
});
test('login errors never downgrade or retry',async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original});
 for(const status of [400,401,403,500,503]){let calls=0;globalThis.fetch=async()=>{calls++;return Response.json({message:'Backend login failed'},{status})};await assert.rejects(API.login('https://fixture.invalid','user','fixture-secret'),e=>e.status===status);assert.equal(calls,1)}
 globalThis.fetch=async()=>Response.json({});await assert.rejects(API.login('https://fixture.invalid','user','fixture-secret'),/tidak mengembalikan token/);
});
