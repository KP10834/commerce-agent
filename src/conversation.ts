import type {DatabaseSync} from 'node:sqlite';

export function recentConversation(db:DatabaseSync,user:string,excludeRun:string){
  return db.prepare("SELECT r.id,t.goal,r.result,r.status FROM runs r JOIN tasks t ON t.id=r.task_id WHERE t.user_id=? AND r.id<>? AND r.status IN ('DONE','PARTIAL','WAITING_INPUT','WAITING_LOGIN','FAILED','INTERRUPTED') ORDER BY r.rowid DESC LIMIT 6").all(user,excludeRun).reverse().map(h=>{
    const memory=db.prepare("SELECT detail FROM audit WHERE user_id=? AND action='CHAT_CONTEXT' AND json_extract(detail,'$.run')=? ORDER BY rowid DESC LIMIT 1").get(user,h.id);
    let context;
    if(memory){const {run,...value}=JSON.parse(String(memory.detail));context=value;}
    return {goal:String(h.goal),answer:['FAILED','INTERRUPTED'].includes(String(h.status))?'이전 작업 실행 실패':String(h.result||'').slice(0,4000),status:h.status,context};
  });
}
