import {withTicketBrowser,kernelEnabled} from './kernel.ts';
import {chromium,type BrowserContext} from 'playwright';

import {origin,candidates,prices} from './ticket-public.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {homedir} from 'node:os';
import {join} from 'node:path';
const exec=promisify(execFile);
let egoBusy=false;
async function compareWithEgo(year:number,month:number,max:number){
  if(![year,month,max].every(Number.isSafeInteger))throw Error('잘못된 조회 조건');
  if(egoBusy)throw Error('티켓링크 연결 또는 조회가 진행 중입니다.');
  egoBusy=true;
  try{
    const binary=process.env.EGO_BROWSER_BIN || (process.platform==='win32'?join(homedir(),'.local/share/ego/active_version_dir/ego-browser.exe'):'ego-browser');
    const run=(script:string)=>exec(binary,['nodejs','-e',script],{timeout:120000,windowsHide:true});
    const module=JSON.stringify(new URL('./ego-ticket.mjs',import.meta.url).href);
    const {stdout,stderr}=await run(`await (await import(${module})).scan(${year},${month},${max})`);
    const line=(stdout+'\n'+stderr).split(/\r?\n/).find(s=>s.startsWith('COMPARISON '));
    if(!line)throw Error('조회 결과를 확인할 수 없습니다.');
    const {id,result}=JSON.parse(line.slice(11));
    if(!Number.isSafeInteger(id))throw Error('잘못된 브라우저 작업 번호');
    if(!result.restricted)await run(`await (await taskSpace(${id})).finish({keep:[]})`);
    return result;
  }finally{egoBusy=false;}
}
export async function readTicketContext(context:BrowserContext,year:number,month:number,max:number,budgetMs=20000){
    const items: Array<{title:string,venue:string,url:string,seat:string,price:number,fee:number,total:number,period:string}>=[];
    let checked=0,failed=0,restricted=false,timedOut=false;
    let timer:ReturnType<typeof setTimeout>;
    async function scan(){
    await context.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      if(req.method()!=='GET'||(req.isNavigationRequest() && (u.origin!==origin||!/^\/(?:home|invalid-request|product\/\d+)$/.test(u.pathname))))return route.abort();
      return route.continue();
    });
    const home=await context.newPage();
    const response=await home.goto(origin+'/home',{waitUntil:'domcontentloaded',timeout:12000});
    if([401,403,429].includes(response?.status()??0)){restricted=true;return;}
    await home.waitForFunction(()=>location.pathname==='/invalid-request'||document.querySelector('a[href*="/product/"]'),undefined,{timeout:8000});
    if(new URL(home.url()).pathname==='/invalid-request'){restricted=true;return;}
    const links=home.locator('a[href*="/product/"]');

    const readCards=()=>links.evaluateAll(xs=>xs.map(a=>({path:(a as HTMLAnchorElement).pathname,lines:(a as HTMLElement).innerText.trim().split('\n')})));
    const cards=await readCards();
    const list=candidates(cards);
    if(!list.length)throw Error('티켓링크 홈에서 서울 공연 목록을 확인할 수 없습니다.');

    const p=await context.newPage();
    for(const c of list){
      try{
        const detail=await p.goto(origin+c.path,{waitUntil:'domcontentloaded',timeout:12000});
        if([401,403,429].includes(detail?.status()??0)){restricted=true;break;}
        await p.waitForFunction(()=>location.pathname==='/invalid-request'||document.body?.innerText.includes('예매수수료'),undefined,{timeout:8000});
        if(new URL(p.url()).pathname==='/invalid-request'){restricted=true;break;}
        const result=prices(await p.locator('body').innerText({timeout:3000}),year,month,max);
        checked++;
        if(result)items.push({...result,title:c.lines[0],venue:c.lines[1],url:origin+c.path});
      }catch{failed++;break;}
    }
    }
    try{
      await Promise.race([scan(),new Promise<void>(resolve=>{timer=setTimeout(()=>{timedOut=true;resolve();},budgetMs);})]);
    }catch{failed++;}
    finally{clearTimeout(timer!);await context.close();}
    return {checked,failed,restricted,timedOut,items:items.sort((a,b)=>a.total-b.total)};
  }
export async function compareTickets(user:string,year:number,month:number,max:number){
  const read=(context:BrowserContext)=>readTicketContext(context,year,month,max);
  if(kernelEnabled())return withTicketBrowser(user,read);
  if(process.env.TICKET_BROWSER!=='playwright')return compareWithEgo(year,month,max);
  const browser=await chromium.launch();
  try{return await read(await browser.newContext({locale:'ko-KR',serviceWorkers:'block'}));}
  finally{await browser.close();}
}