import Kernel from '@onkernel/sdk';
import {chromium,type BrowserContext} from 'playwright';

export const kernelEnabled=()=>process.env.TICKET_BROWSER==='kernel' && Boolean(process.env.KERNEL_API_KEY?.trim());
function client(){
  if(!kernelEnabled())throw Error('서버에 KERNEL_API_KEY를 설정한 뒤 다시 시작하세요.');
  return new Kernel({maxRetries:0,timeout:20000});
}
const domain='www.ticketlink.co.kr';
async function connection(api:Kernel,profile_name:string){
  const page=await api.auth.connections.list({domain,profile_name});
  return page.items.find(c=>c.domain===domain && c.profile_name===profile_name);
}
const busyUsers=new Set<string>();
async function oneAtATime<T>(user:string,work:()=>Promise<T>){
  if(busyUsers.has(user))throw Error('티켓링크 연결 또는 조회가 진행 중입니다.');
  busyUsers.add(user);
  try{return await work();}finally{busyUsers.delete(user);}
}
export function startTicketLogin(user:string,api=client()){
  return oneAtATime(user,async()=>{
    const profile_name='commerce-ticketlink-'+user;
    let c=await connection(api,profile_name);
    if(!c){
      try{c=await api.auth.connections.create({domain,profile_name,allowed_domains:['ticketlink.co.kr','payco.com'],health_checks:false,auto_reauth:false,save_credentials:false});}
      catch(e){if(!(e instanceof Kernel.APIError)||e.status!==409)throw e;c=await connection(api,profile_name);if(!c)throw e;}
    }
    const url=c.flow_status==='IN_PROGRESS' && c.hosted_url ? c.hosted_url : (await api.auth.connections.login(c.id)).hosted_url;
    if(!url || new URL(url).protocol!=='https:')throw Error('로그인 화면을 열 수 없습니다.');
    return {url};
  });
}
export function withTicketBrowser<T>(user:string,read:(context:BrowserContext)=>Promise<T>,api=client(),connect=(url:string)=>chromium.connectOverCDP(url,{timeout:20000})){
  return oneAtATime(user,async()=>{
    const profile_name='commerce-ticketlink-'+user;
    const c=await connection(api,profile_name);
    if(c && (c.flow_status==='IN_PROGRESS'||c.status!=='AUTHENTICATED'))throw Error('티켓링크 로그인 창에서 인증을 완료한 뒤 다시 조회하세요.');
    const session=await api.browsers.create({
      ...(c?{profile:{name:profile_name,save_changes:false}}:{}),
      start_url:'https://www.ticketlink.co.kr/home',timeout_seconds:180,headless:true
    });
    try{
      const browser=await connect(session.cdp_ws_url);
      try{
        const context=browser.contexts()[0];
        if(!context)throw Error('원격 브라우저 컨텍스트가 없습니다.');
        return await read(context);
      }finally{await browser.close();}
    }finally{await api.browsers.deleteByID(session.session_id);}
  });
}