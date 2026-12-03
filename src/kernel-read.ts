import Kernel from '@onkernel/sdk';
import {publicPage,hosts} from './public-page.mjs';

export function kernelReader(report:(step:string)=>void=()=>{},profileName?:string){
  const api=new Kernel({maxRetries:0,timeout:45000});
  let session:string|undefined;
  return {
    async read(action:string,value:string){
      const url=action==='museum'?'https://sema.seoul.go.kr/':action==='search'?'https://search.naver.com/search.naver?query='+encodeURIComponent(value):value;
      if(!['search','museum'].includes(action)&&!publicPage(url))throw Error('공개 상세 주소만 열 수 있습니다.');
      if(!session){
        report('Kernel · 브라우저 세션 생성 요청');
        const created=await api.browsers.create({timeout_seconds:600,headless:true,...(profileName?{profile:{name:profileName,save_changes:false}}:{})});
        session=created.session_id;
        report('Kernel · 세션 생성 완료');
      }
      report('Kernel · 원격 브라우저 명령 실행 대기');
      const code=`
        const url=${JSON.stringify(url)};
        const hosts=${JSON.stringify(hosts)};
        const publicPage=${publicPage.toString()};
        await context.unroute('**/*');
        await context.route('**/*',route=>{
          const req=route.request();
          if(req.method()!=='GET')return route.abort();
          if(req.isNavigationRequest()){
            const target=new URL(req.url());
            if(!publicPage(target.href)&&!(target.origin==='https://search.naver.com'&&target.pathname==='/search.naver')&&target.href!=='https://sema.seoul.go.kr/')return route.abort();
          }
          return route.continue();
        });
        const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});
        if(!response?.ok()||/captcha|invalid-request|login/i.test(new URL(page.url()).pathname))throw Error('Public page unavailable');
        await page.waitForFunction(()=>document.body?.innerText.trim().length>100,undefined,{timeout:8000});
        const data=await page.evaluate(()=>{
          const root=document.querySelector('main,#main_pack,#content')||document.body;
          const links=Array.from(document.querySelectorAll('a[href]'),a=>({title:(a.innerText||a.querySelector('img')?.alt||'').trim().slice(0,130),url:a.href}));
          const fields=Array.from(document.querySelectorAll('div.o_h1'),n=>[n.innerText.trim(),n.nextElementSibling?.innerText?.trim()]).filter(([k])=>['전시장소','전시기간','관람료'].includes(k));
          return {title:document.title,fields,text:fields.length?JSON.stringify(fields):root.innerText.trim().slice(0,8000),links};
        });
        return {...data,url:page.url(),links:data.links.filter(a=>a.title&&publicPage(a.url)).slice(0,80)};
      `;
      const response=await fetch('https://api.onkernel.com/browsers/'+encodeURIComponent(session)+'/playwright/execute',{
        method:'POST',headers:{Authorization:'Bearer '+process.env.KERNEL_API_KEY,'Content-Type':'application/json'},
        body:JSON.stringify({timeout_sec:30,code}),signal:AbortSignal.timeout(45000)
      });
      if(!response.ok)throw Error('Kernel 실행 API HTTP '+response.status);
      const result=await response.json();
      if(!result.success)throw Error('Kernel 공개 페이지 조회에 실패했습니다.');
      return result.result;
    },
    async close(){if(session)await api.browsers.deleteByID(session);}
  };
}