import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {plan} from './plan.ts';

test('Korean schedule, budget and unsupported instructions',()=>{
  const now=Date.parse('2026-11-30T09:01:00+09:00');
  const weekly=plan('매주 월요일 오전 9시에 생수 2만 원 이하로 찾아줘',now);
  assert.equal(weekly.when,Date.parse('2026-12-07T09:00:00+09:00'));
  assert.equal(weekly.interval,604800000);assert.equal(weekly.maxAmount,20000);
  assert.equal(plan('샴푸 20,000원',now).when,now);
  assert.equal(plan('내일 오후 12시 30분 샴푸 2만 원',now).when,Date.parse('2026-12-01T12:30:00+09:00'));
  for(const bad of ['생수','생수 1.5만원','모레 생수 2만원','생수 2만원 3만원','매일 25시 생수 1만원'])assert.throws(()=>plan(bad,now));
});
test('browser search, linked checkout, approval and recurring schedule', {timeout:440000},async()=>{
  const dir=mkdtempSync(join(tmpdir(),'commerce-test-'));
  const server=spawn(process.execPath,['--experimental-strip-types',fileURLToPath(new URL('./app.ts',import.meta.url))],{cwd:dir,env:{...process.env,PORT:'0',OPENAI_API_KEY:'',SHOP_ORIGIN:''},stdio:['ignore','pipe','inherit']});
  const stopped=once(server,'exit');
  let browser;
  try{
    const [line]=await once(server.stdout,'data');
    const origin=line.toString().trim();
    const shop=new DatabaseSync(join(dir,'data/agent.sqlite'));
    try{shop.exec("UPDATE shop_items SET id='DEMO_WATER',name='맑은샘 생수 2L 6개입' WHERE id='P2'");}finally{shop.close();}
    browser=await chromium.launch();const p=await browser.newPage();p.setDefaultTimeout(12000);
    await p.goto(origin);await p.getByRole('button',{name:'데모 계정으로 체험'}).click();
    await p.getByRole('button',{name:'생활상점 연결',exact:true}).click();
    await p.getByRole('button',{name:'생활상점 연결됨'}).waitFor();
    await p.getByRole('button',{name:'실행 계획 보기'}).click();
    await p.getByRole('button',{name:'이 계획으로 등록'}).click();
    await p.waitForFunction(()=>document.body.innerText.includes('모의 결제 승인')||document.body.innerText.includes('실행 실패')||document.body.innerText.includes('일치 상품 없음'),undefined,{timeout:200000});
    if(!await p.getByRole('button',{name:'모의 결제 승인'}).count())throw Error(await p.locator('#runs').innerText());
    await p.locator('#shot:visible').waitFor();
    let state=await (await p.request.get(origin+'/state')).json();
    assert(state.steps.some((v:any)=>v.step.includes('click')));assert(state.steps.some((v:any)=>v.step.includes('finish')));assert.equal(state.approvals[0].product,'맑은샘 생수 2L 6개입');assert.equal(state.approvals[0].amount,8900);assert.equal(state.payments.length,0);
    await p.getByRole('button',{name:'모의 결제 승인'}).click();
    await p.getByText('모의 결제 완료',{exact:true}).waitFor({timeout:200000});
    await p.getByRole('button',{name:'매주 월요일 예시'}).click();
    await p.getByRole('button',{name:'실행 계획 보기'}).click();
    await p.getByRole('button',{name:'이 계획으로 등록'}).click();
    await p.getByRole('button',{name:'예약 중지'}).waitFor();
    state=await (await p.request.get(origin+'/state')).json();
    assert.match(state.payments[0].id,/^SHOP-/);assert(state.steps.some((v:any)=>v.step.includes('주문하고 결제하기')));assert(state.steps.some((v:any)=>v.step==='가맹점 주문번호 확인'));assert.equal(state.payments.length,1);assert.equal(state.payments[0].amount,8900);
    assert(state.tasks.some((t:any)=>t.interval_ms===604800000 && t.active));
    await p.getByRole('button',{name:'연결 해제'}).click();
    await p.getByRole('button',{name:'생활상점 연결',exact:true}).waitFor();
    state=await (await p.request.get(origin+'/state')).json();
    assert.equal(state.linked,false);
    assert(state.access.some((v:any)=>v.action==='SHOP_REVOKED'));
  }finally{await browser?.close();server.kill();await stopped;rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:150});}
});
test('상품 설명과 작업 시각을 구분한다',()=>{
  const now=Date.parse('2026-11-30T09:01:00+09:00');
  assert.equal(plan('후기 좋은 생수 2만 원',now).when,now);
  assert.equal(plan('내일 14:30 샴푸 2만 원',now).when,Date.parse('2026-12-01T14:30:00+09:00'));
  assert.equal(plan('내일 오후 2시 반 샴푸 2만 원',now).when,Date.parse('2026-12-01T14:30:00+09:00'));
  const goal='12월 서울 공연 중 수수료 포함 10만 원 이하로 비교해 줘';
  assert.deepEqual(plan(goal,now),{goal,maxAmount:100000,when:now,interval:0,url:'ticketlink',year:2026,month:12});
  assert.deepEqual(plan(goal,now,'now'),plan(goal,now));
  assert.throws(()=>plan('3시간 후 생수 2만 원',now));
  assert.throws(()=>plan(goal,now,'invalid'));
});
test('ticket lookup ends on a home-page denial or an unresponsive list',async()=>{
  const {readTicketContext}=await import('./tickets.ts');
  for(const blocked of [true,false]){
    let closed=false;
    const context={route:async()=>{},close:async()=>{closed=true;},newPage:async()=>({
      goto:async()=>({status:()=>200}),
      waitForFunction:()=>blocked?Promise.resolve():new Promise(()=>{}),
      url:()=>'https://www.ticketlink.co.kr/invalid-request'
    })};
    const result=await readTicketContext(context as any,2026,12,100000,10);
    assert.equal(closed,true);assert.equal(result.restricted,blocked);
    assert.equal(result.timedOut,!blocked);assert.equal(result.checked,0);
  }
});
