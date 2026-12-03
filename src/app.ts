import {recentConversation} from './conversation.ts';
import {closeLocalAladin,checkLocalAladinLogin} from './local-aladin.ts';
import {resumeLogin} from './login-resume.ts';
import {createServer} from 'node:http';
import {mkdirSync,readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {dbOpen,id,hash,password,verify,claim} from './core.ts';
import {research} from './research.ts';
import {plan} from './plan.ts';

mkdirSync('data',{recursive:true});
const db=dbOpen('data/agent.sqlite');
const port=Number(process.env.PORT||3030);
let origin='http://127.0.0.1:'+port;
db.prepare("UPDATE runs SET status='INTERRUPTED' WHERE status='RUNNING' AND task_id IN (SELECT id FROM tasks WHERE url='ego')").run();
let busy=false;
let nextLoginCheck=0;
async function tick(){
  if(busy)return;
  busy=true;
  try{
    let t=claim(db,Date.now(),'ego');
    if(!t&&Date.now()>=nextLoginCheck){
      nextLoginCheck=Date.now()+5000;
      t=await resumeLogin(db,checkLocalAladinLogin);
    }
    if(!t)return;
    const log=(phase:string,detail:string)=>db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)').run(id(),t.user_id,'RESEARCH',JSON.stringify({run:t.run,phase,detail}),Date.now());
    log('START',t.history?'알라딘 로그인 완료 · 원래 요청 이어서 실행':'조회 시작');
    const update=(status:string,result:string)=>{
      db.prepare('UPDATE runs SET status=?,result=? WHERE id=?').run(status,result,t.run);
      log(status,result);
    };
    try{
      const history=t.history||recentConversation(db,t.user_id,t.run);
      const result=await research(t.goal,s=>update('RUNNING',s),t.user_id,history);
      if(result.context)db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)').run(id(),t.user_id,'CHAT_CONTEXT',JSON.stringify({run:t.run,...result.context}),Date.now());
      const status=result.answer.startsWith('로그인 대기')?'WAITING_LOGIN':result.answer.startsWith('추가 확인')?'WAITING_INPUT':result.answer.startsWith('부분 조회 결과')?'PARTIAL':'DONE';
      update(status,result.answer);
    }
    catch(e){update('FAILED',e instanceof Error?e.message:'조회 실패');}
  }finally{busy=false;}
}
setInterval(()=>void tick().catch(console.error),1000);
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const server=createServer(async(req,res)=>{
const send=(status:number,data:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
try{
if(req.url==='/'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(html);return;}let b:any={};if(req.method==='POST'){if(req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/json'))return send(403,{error:'Origin or content type rejected'});let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)return send(413,{error:'Too large'});}b=JSON.parse(raw||'{}');}const token=(req.headers.cookie||'').match(/(?:^|; )sid=([^;]+)/)?.[1];const session=token?db.prepare('SELECT * FROM sessions WHERE token=? AND expires>?').get(hash(token),Date.now()) as any:null;
if(req.method==='POST'&&['/register','/login'].includes(req.url||'')){const email=String(b.email||'').trim().toLowerCase(),pw=String(b.password||'');if(!email.includes('@')||pw.length<10||pw.length>128)return send(400,{error:'Invalid credentials'});let u:any=db.prepare('SELECT * FROM users WHERE email=?').get(email);if(req.url==='/register'){if(u)return send(409,{error:'Account exists'});u={id:id()};db.prepare('INSERT INTO users VALUES(?,?,?)').run(u.id,email,password(pw));}else if(!u||!verify(pw,u.password))return send(401,{error:'Invalid credentials'});if(session)await closeLocalAladin(String(session.user_id));if(token)db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token));const s=randomBytes(32).toString('hex');db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(s),u.id,Date.now()+86400000);res.setHeader('Set-Cookie',`sid=${s}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400`);return send(200,{ok:true});}
if(!session)return send(401,{error:'Login required'});const user=session.user_id;

if(req.url==='/logout'&&req.method==='POST'){await closeLocalAladin(String(user));db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token!));res.setHeader('Set-Cookie','sid=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict');return send(200,{ok:true});}
if(req.url==='/state'&&req.method==='GET')return send(200,{
  runs:db.prepare("SELECT r.id,t.goal,r.status,r.result FROM runs r JOIN tasks t ON t.id=r.task_id WHERE t.user_id=? AND t.url='ego' ORDER BY r.due DESC LIMIT 30").all(user).map(r=>{
    const steps=db.prepare("SELECT created,detail FROM audit WHERE user_id=? AND action='RESEARCH' AND json_extract(detail,'$.run')=? ORDER BY rowid").all(user,r.id).map(e=>({at:Number(e.created),...JSON.parse(String(e.detail))}));
    const started=steps[0]?.at??null;
    const end=r.status==='RUNNING'?undefined:[...steps].reverse().find(e=>['DONE','PARTIAL','FAILED','INTERRUPTED','WAITING_LOGIN','WAITING_INPUT'].includes(e.phase))?.at;
    return {...r,steps:steps.filter(e=>e.phase==='RUNNING'||e.phase==='START').map(e=>({at:e.at,detail:e.detail})),elapsedMs:started===null?null:(end??(r.status==='RUNNING'?Date.now():started))-started};
  }),
  tasks:db.prepare("SELECT id,goal,next_run FROM tasks WHERE user_id=? AND url='ego' AND active=1 ORDER BY next_run").all(user)
});
if(req.url==='/cancel'&&req.method==='POST'){db.prepare("UPDATE tasks SET active=0 WHERE id=? AND user_id=? AND url='ego'").run(b.id,user);return send(200,{ok:true});}
if(req.url==='/tasks'&&req.method==='POST'){
  if(typeof b.goal!=='string'||!b.goal.trim()||b.goal.length>1000)return send(400,{error:'요청을 1~1000자로 입력하세요.'});
  const now=Date.now();
  const timing=b.timing||'now';
  if(!['auto','now'].includes(timing))return send(400,{error:'실행 시점을 확인하세요.'});
  let when=now,interval=0;
  if(timing==='auto'){
    const schedule=b.goal.match(/(?:매주\s*[일월화수목금토]요일|매일|내일|오늘)\s*(?:(?:오전|오후)?\s*\d{1,2}(?:시(?:\s*\d{1,2}분|\s*반)?|:\d{2}))?/);
    if(schedule){const parsed=plan(schedule[0]+' 1원',now);when=parsed.when;interval=parsed.interval;}
  }
  db.prepare("INSERT INTO tasks VALUES(?,?,?,'ego',1,?,?,1)").run(id(),user,b.goal.trim(),when,interval);
  return send(201,{ok:true});
}
return send(404,{error:'요청한 기능이 없습니다.'});
}catch(e){return send(400,{error:e instanceof Error?e.message:'요청 실패'});}
});
server.listen(port,'127.0.0.1',()=>{const addr=server.address();if(addr&&typeof addr!=='string')origin='http://127.0.0.1:'+addr.port;console.log(origin);});
