import {origin,candidates,prices} from './ticket-public.mjs';
export async function scan(year,month,max){
  const task=await taskSpace('티켓링크 공개 공연 비교');
  const page=task.page('p1');
  const result={checked:0,failed:0,restricted:false,timedOut:false,items:[]};
  async function open(path,ready){
    await page.goto(origin+path);
    await page.waitForFunction(ready,undefined,{timeout:10000});
    if(await page.url()!==origin+path){result.restricted=true;return false;}
    return true;
  }
  if(await open('/home',()=>location.pathname!='/home'||Array.from(document.links).some(a=>a.pathname.startsWith('/product/')&&a.innerText.trim().split('\n').length>=3))){
    const cards=await page.evaluate(()=>Array.from(document.querySelectorAll('a[href*="/product/"]'),a=>({path:a.hostname===location.hostname&&['http:','https:'].includes(a.protocol)?a.pathname:'',lines:a.innerText.trim().split('\n')})));
    const list=candidates(cards);
    if(!list.length)throw Error('티켓링크 홈에서 서울 공연 목록을 확인할 수 없습니다.');
    for(const card of list){
      if(!await open(card.path,()=>!/^\/product\/\d+$/.test(location.pathname)||document.body.innerText.includes('예매수수료')))break;
      const match=prices(await page.evaluate(()=>document.body.innerText),year,month,max);
      result.checked++;
      if(match)result.items.push({...match,title:card.lines[0],venue:card.lines[1],url:origin+card.path});
    }
  }
  result.items.sort((a,b)=>a.total-b.total);
  console.log('COMPARISON '+JSON.stringify({id:task.spaceId,result}));
}