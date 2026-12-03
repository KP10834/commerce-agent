import type {DatabaseSync} from 'node:sqlite';
import {recentConversation} from './conversation.ts';
import {id} from './core.ts';

export async function resumeLogin(db:DatabaseSync,check:(user:string)=>Promise<boolean>){
  const eligible=()=>{
    const now=Date.now();
    return db.prepare(`SELECT t.*,r.id AS run FROM runs r JOIN tasks t ON t.id=r.task_id
    WHERE t.url='ego' AND r.status='WAITING_LOGIN'
    AND EXISTS (SELECT 1 FROM audit a WHERE a.user_id=t.user_id AND a.action='CHAT_CONTEXT'
      AND json_extract(a.detail,'$.run')=r.id AND json_extract(a.detail,'$.autoLogin')=1)
    AND EXISTS (SELECT 1 FROM sessions s WHERE s.user_id=t.user_id AND s.expires>?)
    AND NOT EXISTS (SELECT 1 FROM runs newer JOIN tasks nt ON nt.id=newer.task_id
      WHERE nt.user_id=t.user_id AND newer.rowid>r.rowid)
    AND NOT EXISTS (SELECT 1 FROM tasks queued WHERE queued.user_id=t.user_id
      AND queued.active=1 AND queued.next_run<=?)
    ORDER BY r.rowid DESC LIMIT 1`).get(now,now) as any;
  };
  const task=eligible();
  if(!task)return;
  let connected;
  try{connected=await check(task.user_id);}catch{
    const result='추가 확인 · 로그인 자동 확인을 중단했습니다. Chrome 연결을 확인한 뒤 앱에서 “계속해줘”라고 입력해 주세요.';
    db.prepare("UPDATE runs SET status='WAITING_INPUT',result=? WHERE id=? AND status='WAITING_LOGIN'").run(result,task.run);
    db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)').run(id(),task.user_id,'RESEARCH',JSON.stringify({run:task.run,phase:'WAITING_INPUT',detail:result}),Date.now());
    return;
  }
  if(!connected||eligible()?.run!==task.run)return;
  const history=recentConversation(db,task.user_id,'');
  const updated=db.prepare("UPDATE runs SET status='RUNNING' WHERE id=? AND status='WAITING_LOGIN'").run(task.run);
  if(!updated.changes)return;
  return {...task,goal:'로그인 완료, 계속해줘',history};
}
