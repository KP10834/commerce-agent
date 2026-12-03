import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {join} from 'node:path';
import Kernel from '@onkernel/sdk';
import {chromium} from 'playwright';
import {withTicketBrowser,startTicketLogin} from './kernel.ts';

function fixture(handle:(method:string,url:URL,body:any)=>unknown){
  return new Kernel({apiKey:'test-only',baseURL:'https://kernel.invalid',maxRetries:0,
    fetch:async(input,init)=>{
      const value=handle(init?.method||'GET',new URL(String(input)),init?.body?JSON.parse(String(init.body)):null);
      return value===undefined?new Response(null,{status:204}):Response.json(value);
    }});
}
const domain='www.ticketlink.co.kr';
const profile_name='commerce-ticketlink-alice';

test('hosted login creates an isolated profile with password saving disabled',async()=>{
  const api=fixture((method,url,body)=>{
    if(method==='GET'){assert.equal(url.searchParams.get('profile_name'),profile_name);return [];}
    if(url.pathname==='/auth/connections'){
      assert.equal(body.profile_name,profile_name);assert.equal(body.domain,domain);
      assert.equal(body.save_credentials,false);assert.equal(body.auto_reauth,false);
      return {id:'a',domain,profile_name};
    }
    assert.equal(url.pathname,'/auth/connections/a/login');return {hosted_url:'https://example.test/login'};
  });
  assert.deepEqual(await startTicketLogin('alice',api),{url:'https://example.test/login'});
});

test('remote CDP reuses the existing context and cleans up the provider session',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'kernel-cdp-test-'));
  const local=spawn(chromium.executablePath(),['--headless','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  const exited=once(local,'exit');
  const watchdog=setTimeout(()=>local.kill(),20000);
  try{
    let endpoint='';
    for await(const line of createInterface({input:local.stderr!})){
      const match=line.match(/DevTools listening on (ws:\/\/\S+)/);
      if(match){endpoint=match[1];break;}
    }
    assert(endpoint,'Chromium CDP endpoint missing');
    let deleted=0;
    const api=fixture((method,url,body)=>{
      if(method==='GET')return [{id:'a',profile_name,domain,status:'AUTHENTICATED'}];
      if(method==='DELETE'){assert.equal(url.pathname,'/browsers/test-session');deleted++;return;}
      assert.equal(url.pathname,'/browsers');assert.deepEqual(body.profile,{name:profile_name,save_changes:false});
      return {session_id:'test-session',cdp_ws_url:endpoint};
    });
    const title=await withTicketBrowser('alice',async context=>{
      const page=await context.newPage();await page.setContent('<title>공연 조회</title>');return page.title();
    },api);
    assert.equal(title,'공연 조회');assert.equal(deleted,1);
  }finally{clearTimeout(watchdog);local.kill();await exited;await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
});

test('expired login blocks launching a browser',async()=>{
  const api=fixture((method)=>{assert.equal(method,'GET');return [{domain,profile_name,status:'NEEDS_AUTH'}];});
  await assert.rejects(withTicketBrowser('alice',async()=>{},api),/인증을 완료/);
});
test('anonymous lookup releases its session even if CDP cannot connect',async()=>{
  let deleted=false;
  const api=fixture((method,url,body)=>{
    if(method==='GET')return [];
    if(method==='DELETE'){deleted=true;return;}
    assert.equal(body.profile,undefined);return {session_id:'s',cdp_ws_url:'unused'};
  });
  await assert.rejects(withTicketBrowser('bob',async()=>{},api,async()=>{throw Error('offline');}),/offline/);
  assert(deleted);
});
