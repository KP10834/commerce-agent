import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';

test('app detects login, resumes once, preserves the cart grant, and stops after logout',{timeout:35000},async()=>{
  const tempRoot=realpathSync(tmpdir());
  const dir=mkdtempSync(join(tempRoot,'commerce-login-test-'));
  const appUrl=new URL('./app.ts',import.meta.url).href;
  const researchUrl=new URL('./research.ts',import.meta.url).href;
  const aladinUrl=new URL('./local-aladin.ts',import.meta.url).href;
  const dialogueUrl=new URL('./dialogue.mjs',import.meta.url).href;
  const product='https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=123';
  const researchSource=`
    import {appendFileSync} from 'node:fs';
    import {cartGrant} from ${JSON.stringify(dialogueUrl)};
    export async function research(goal,onStep,user,history){
      appendFileSync('calls',goal+'\\n');
      if(goal==='로그인 완료, 계속해줘'){
        if(cartGrant(goal,history)!==${JSON.stringify(product)})throw Error('Cart permission lost');
        return {answer:'자동 재개 테스트 완료'};
      }
      return {answer:'로그인 대기 · 테스트',context:{nextAction:'LOGIN',autoLogin:true,cartGranted:true,selectedUrl:${JSON.stringify(product)},pendingGoal:goal}};
    }`;
  const aladinSource=`
    import {existsSync,appendFileSync} from 'node:fs';
    export async function closeLocalAladin(){}
    export async function checkLocalAladinLogin(){appendFileSync('checks','check\\n');return existsSync('login-ready');}`;
  const hook=join(dir,'mock-browser.mjs');
  writeFileSync(hook,`import {registerHooks} from 'node:module';
    registerHooks({load(url,context,next){
      if(url===${JSON.stringify(researchUrl)})return {format:'module',shortCircuit:true,source:${JSON.stringify(researchSource)}};
      if(url===${JSON.stringify(aladinUrl)})return {format:'module',shortCircuit:true,source:${JSON.stringify(aladinSource)}};
      return next(url,context);
    }});`);
  const server=spawn(process.execPath,['--experimental-strip-types','--import',pathToFileURL(hook).href,fileURLToPath(appUrl)],{cwd:dir,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
  const stopped=once(server,'exit');
  let stderr='';
  server.stderr!.on('data',chunk=>{stderr+=chunk;});
  try{
    const [output]=await Promise.race([once(server.stdout!,'data'),stopped.then(([code])=>{throw Error('Test server exited '+code+': '+stderr);})]);
    const origin=String(output).trim();
    let cookie='';
    const request=async(path:string,data?:unknown)=>fetch(origin+path,{method:data===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},...(data===undefined?{}:{body:JSON.stringify(data)})});
    const login=await request('/register',{email:'login-test@example.test',password:'test-password-only'});
    assert.equal(login.status,200);
    cookie=login.headers.get('set-cookie')!.split(';')[0];
    const until=async(status:string)=>{
      for(let i=0;i<90;i++){
        const state=await (await request('/state')).json();
        if(state.runs[0]?.status===status)return state.runs[0];
        await delay(100);
      }
      throw Error('App did not reach '+status);
    };
    assert.equal((await request('/tasks',{goal:'선택한 책 장바구니에 담아줘'})).status,201);
    const waiting=await until('WAITING_LOGIN');
    await delay(5500);
    assert(existsSync(join(dir,'checks')));
    assert.equal((await until('WAITING_LOGIN')).id,waiting.id);
    writeFileSync(join(dir,'login-ready'),'ready');
    const done=await until('DONE');
    assert.equal(done.id,waiting.id);
    assert(done.steps.some((s:any)=>s.detail.includes('로그인 완료')));
    assert(done.elapsedMs>=waiting.elapsedMs+5000);
    await delay(5500);
    assert.equal(readFileSync(join(dir,'calls'),'utf8').trim().split('\n').length,2);
    rmSync(join(dir,'login-ready'));
    await request('/tasks',{goal:'선택한 책 장바구니에 담아줘'});
    await until('WAITING_LOGIN');
    assert.equal((await request('/logout',{})).status,200);
    const checks=readFileSync(join(dir,'checks'),'utf8');
    writeFileSync(join(dir,'login-ready'),'ready');
    await delay(5500);
    assert.equal(readFileSync(join(dir,'checks'),'utf8'),checks);
    assert.equal(readFileSync(join(dir,'calls'),'utf8').trim().split('\n').length,3);
    assert.equal((await request('/state')).status,401);
  }finally{
    server.kill();
    await stopped;
    assert.equal(dirname(dir),tempRoot);
    rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:150});
  }
});
