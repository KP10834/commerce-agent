import {publicPage} from './public-page.mjs';
const museum='https://sema.seoul.go.kr';
export async function readPage(space,action,value){
  const task=space===null?await taskSpace('공개 웹 조회'):await taskSpace(space);
  const page=task.page('p1');
  const query=encodeURIComponent(value);
  const url=action==='search'?'https://search.naver.com/search.naver?query='+query:
    action==='museum'?museum+'/':value;

  if(!['search','museum'].includes(action)&&!publicPage(url))throw Error('공개 상세 주소만 열 수 있습니다.');
  await page.goto(url);
  const actual=new URL(await page.url());
  if(actual.origin!==new URL(url).origin||/captcha|invalid-request|login/i.test(actual.pathname))throw Error('사이트가 조회를 제한했습니다.');
  await page.waitForFunction(()=>document.body?.innerText.trim().length>100,undefined,{timeout:10000});
  const data=await page.evaluate(()=>{
    const root=document.querySelector('main,#main_pack,#content')||document.body;
    const links=Array.from(document.querySelectorAll('a[href]'),a=>({title:(a.innerText||a.querySelector('img')?.alt||'').trim().slice(0,130),url:a.href})).filter(a=>a.title&&a.url.startsWith('https://'));
    const fields=Array.from(document.querySelectorAll('div.o_h1'),n=>[n.innerText.trim(),n.nextElementSibling?.innerText?.trim()]).filter(([k])=>['전시장소','전시기간','관람료'].includes(k));
    return {title:document.title,fields,text:fields.length?JSON.stringify(fields):root.innerText.trim().slice(0,8000),links};
  });
  data.links=data.links.filter(a=>publicPage(a.url)).slice(0,80);
  console.log('EGO '+JSON.stringify({space:task.spaceId,url:actual.href,...data}));
}