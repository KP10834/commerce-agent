import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport,getDefaultEnvironment} from '@modelcontextprotocol/sdk/client/stdio.js';
import {fileURLToPath} from 'node:url';

export class ChromeConnectionRequired extends Error{}
let owner:string|undefined;
let client:Client|undefined;
let connecting:Promise<Client>|undefined;
let active=false;
let browserReady=false;
let loginPageId:number|undefined;
const reporters=new Map<string,(message:string)=>void>();
export function watchChrome(user:string,report?:(message:string)=>void){if(report)reporters.set(user,report);else reporters.delete(user);}
export const chromeToolTimeout=(name:string,ready:boolean)=>name==='list_pages'&&!ready?120000:30000;
const executable=fileURLToPath(new URL('../node_modules/chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools-mcp.js',import.meta.url));
async function connection(user:string){
  if(owner&&owner!==user)throw Error('다른 앱 계정이 Chrome에 연결 중입니다. 먼저 해당 계정에서 로그아웃하세요.');
  owner=user;
  if(client)return client;
  if(connecting)return connecting;
  connecting=(async()=>{
    const env={...getDefaultEnvironment(),CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS:'1',CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS:'1'};
    const transport=new StdioClientTransport({command:process.execPath,args:[executable,'--autoConnect','--no-usage-statistics','--no-performance-crux','--categoryNetwork=false','--categoryPerformance=false','--categoryMemory=false','--categoryInput=false'],env,stderr:'ignore'});
    const next=new Client({name:'commerce-agent',version:'1.0.0'});
    try{await next.connect(transport);}catch(e){await next.close().catch(()=>{});throw e;}
    client=next;
    return next;
  })();
  try{return await connecting;}catch{owner=undefined;throw Error('Chrome 연결 도구를 시작하지 못했습니다.');}finally{connecting=undefined;}
}
async function call(user:string,name:string,args:Record<string,unknown>={}){
  const c=await connection(user);
  const firstConnection=name==='list_pages'&&!browserReady;
  if(firstConnection)reporters.get(user)?.('Chrome · 연결 승인 대기 (최대 2분)');
  let result;
  try{result=await c.callTool({name,arguments:args},undefined,{timeout:chromeToolTimeout(name,browserReady)}); }catch(error){
    if((error as {code?:number}).code===-32001){if(firstConnection)throw new ChromeConnectionRequired('Chrome의 연결 승인 창에서 허용을 눌러 주세요.');throw Error('Chrome '+name+' 응답 제한 시간을 초과했습니다.');}
    throw new ChromeConnectionRequired('Chrome 연결이 종료됐습니다. 연결 상태를 확인하세요.');
  }
  if(result.isError){
    const message=result.content.filter((b:any)=>b.type==='text').map((b:any)=>b.text).join(' ');
    if(/DevToolsActivePort|Could not connect|connection.*closed|remote debugging/i.test(message))throw new ChromeConnectionRequired('Chrome에서 원격 연결 허용을 확인하세요.');
    throw Error('Chrome에서 '+name+' 작업을 완료하지 못했습니다.');
  }
  if(firstConnection){browserReady=true;reporters.get(user)?.('Chrome · 연결 완료');}
  return result;
}
export async function withChrome<T>(user:string,work:(page:ChromePage)=>Promise<T>){
  if(active)throw Error('Chrome에서 이전 작업을 처리 중입니다.');
  active=true;
  try{
    let selected=aladinPages(await call(user,'list_pages'))[0];
    if(!selected){
      selected=aladinPages(await call(user,'new_page',{url:'https://www.aladin.co.kr/home/welcome.aspx'}))[0];
    }
    if(!selected||!Number.isSafeInteger(selected.id))throw Error('연결된 Chrome의 알라딘 탭을 확인하지 못했습니다.');
    await call(user,'select_page',{pageId:selected.id,bringToFront:true});
    return await work(new ChromePage(user,selected.id));
  }finally{active=false;}
}
export class ChromePage{
  private user:string;
  private id:number;
  constructor(user:string,id:number){this.user=user;this.id=id;}
  async openLogin(){
    await call(this.user,'navigate_page',{pageId:this.id,type:'url',url:'https://www.aladin.co.kr/login/wlogin.aspx',handleBeforeUnload:'dismiss'});
    loginPageId=this.id;
  }
  async read(script:string){
    const fn="() => {if(location.origin!=='https://www.aladin.co.kr')throw Error('Wrong tab');"+script+"}";
    const result=await call(this.user,'evaluate_script',{pageId:this.id,function:fn,waitForStableDom:false});
    const text=result.content.filter((c:any)=>c.type==='text').map((c:any)=>c.text).join('\n');
    const json=text.match(/\x60\x60\x60json\s*([\s\S]*?)\x60\x60\x60/)?.[1];
    if(!json)throw Error('Chrome 페이지 응답을 읽지 못했습니다.');
    return JSON.parse(json);
  }
  async navigate(url:string,cart=false){
    if(!aladinNavigation(url,cart))throw Error('이 동작으로 열 수 있는 알라딘 주소가 아닙니다.');
    await call(this.user,'navigate_page',{pageId:this.id,type:'url',url,timeout:5000,handleBeforeUnload:'dismiss'});
    const until=Date.now()+5000;
    do{
      const state=await this.read("return {url:location.href,ready:document.readyState}");
      if(navigationReady(url,state.url,state.ready))return;
      await new Promise(resolve=>setTimeout(resolve,250));
    }while(Date.now()<until);
    throw Error('요청한 페이지의 본문 로드를 확인하지 못했습니다.');
  }
}
export async function checkChromeLogin(user:string,script:string){
  if(owner!==user||!browserReady||active||loginPageId===undefined)return false;
  active=true;
  try{
    const page=aladinPages(await call(user,'list_pages')).find(p=>p.id===loginPageId);
    if(!page||!aladinNavigation(page.url))return false;
    return Boolean((await new ChromePage(user,page.id).read(script)).connected);
  }finally{active=false;}
}
export function aladinNavigation(raw:string,cart=false){
  let url;
  try{url=new URL(raw);}catch{return false;}
  if(url.origin!=='https://www.aladin.co.kr'||url.username||url.password)return false;
  if(url.pathname.includes('%')||/order|checkout|payment|purchase|quickbuy|delete|cancel|basketajax/i.test(url.pathname))return false;
  if(/add|delete|cancel|pay|order/i.test(url.searchParams.get('method')||''))return false;
  if(/basket/i.test(url.pathname)||[...url.searchParams.keys()].some(k=>k.toLowerCase()==='addbook')){
    if(!cart||url.pathname.toLowerCase()!=='/shop/wbasket.aspx')return false;
    return !url.search||([...url.searchParams.keys()].length===1&&Boolean(url.searchParams.get('AddBook')));
  }
  return !/login|logout|account/i.test(url.pathname);
}
export async function disconnectChrome(user:string){
  if(owner!==user)return;
  if(active)throw Error('Chrome에서 이전 작업을 처리 중입니다. 완료 후 로그아웃하거나 계정을 바꿔 주세요.');
  await connecting?.catch(()=>{});
  await client?.close();
  client=undefined;owner=undefined;browserReady=false;loginPageId=undefined;
}
export function aladinPages(result:any){
  const data=result.structuredContent;
  const structured=data?.pages||data?.openedPages;
  let pages=structured;
  if(!pages){
    const text=(result.content||[]).filter((c:any)=>c.type==='text').map((c:any)=>c.text).join('\n');
    pages=text.split('\n').flatMap((line:string)=>{
      const id=line.match(/^(\d+):/);
      const url=line.match(/https:\/\/www\.aladin\.co\.kr[^\s)]*/);
      return id&&url?[{id:Number(id[1]),url:url[0]}]:[];
    });
  }
  return pages.filter((page:any)=>{
    try{const url=new URL(page.url);return Number.isSafeInteger(page.id)&&page.id>=0&&url.origin==='https://www.aladin.co.kr'&&!url.username&&!url.password;}
    catch{return false;}
  }).map((p:any)=>({id:p.id,url:p.url}));
}
export function navigationReady(expected:string,actual:string,state:string){
  try{
    const want=new URL(expected),current=new URL(actual);
    if(state==='loading'||current.origin!==want.origin||current.pathname.toLowerCase()!==want.pathname.toLowerCase())return false;
    return ['ItemId','SearchWord'].every(key=>!want.searchParams.has(key)||want.searchParams.get(key)===current.searchParams.get(key));
  }catch{return false;}
}
