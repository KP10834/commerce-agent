import {setupOrders,checkQuote} from './orders.ts';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, scryptSync, timingSafeEqual, randomBytes, createHash } from 'node:crypto';
export const id = () => randomUUID();
export const hash = (v:string) => createHash('sha256').update(v).digest('hex');
export function password(p:string, salt=randomBytes(16).toString('hex')) {return salt+':'+scryptSync(p,salt,64).toString('hex');}
export function verify(p:string, stored:string) {const [salt,digest]=stored.split(':'); return timingSafeEqual(Buffer.from(password(p,salt).split(':')[1],'hex'),Buffer.from(digest,'hex'));}
export function dbOpen(path:string) {const db=new DatabaseSync(path);db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id),goal TEXT NOT NULL,url TEXT NOT NULL,max_amount INTEGER NOT NULL CHECK(max_amount>0),next_run INTEGER NOT NULL,interval_ms INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,task_id TEXT REFERENCES tasks(id),due INTEGER NOT NULL,status TEXT NOT NULL,result TEXT, UNIQUE(task_id,due));
CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY,run_id TEXT UNIQUE REFERENCES runs(id),amount INTEGER NOT NULL,merchant TEXT NOT NULL,product TEXT NOT NULL,expires INTEGER NOT NULL,status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,approval_id TEXT UNIQUE REFERENCES approvals(id),amount INTEGER NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mock_pg(order_id TEXT PRIMARY KEY REFERENCES runs(id),receipt TEXT UNIQUE NOT NULL,amount INTEGER NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,user_id TEXT,action TEXT,detail TEXT,created INTEGER);
`);setupOrders(db);return db;}
export function tx<T>(db:DatabaseSync, fn:()=>T):T {db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
export function claim(db:DatabaseSync,now=Date.now(),route:string|null=null) {return tx(db,()=>{const t=db.prepare('SELECT * FROM tasks WHERE active=1 AND next_run<=? AND (? IS NULL OR url=?) ORDER BY next_run LIMIT 1').get(now,route,route) as any;if(!t)return null;const run=id();db.prepare("INSERT INTO runs VALUES(?,?,?,'RUNNING',NULL)").run(run,t.id,t.next_run);const next=t.interval_ms? t.next_run+(Math.floor((now-t.next_run)/t.interval_ms)+1)*t.interval_ms:t.next_run;db.prepare('UPDATE tasks SET next_run=?,active=? WHERE id=?').run(next,t.interval_ms?1:0,t.id);return {...t,run};});}
export function recordReceipt(db:DatabaseSync,approval:string) {
  return tx(db,()=>{
    const a=db.prepare("SELECT a.run_id,g.receipt,g.amount,g.created FROM approvals a JOIN mock_pg g ON g.order_id=a.run_id WHERE a.id=? AND a.status='APPROVED' AND a.amount=g.amount").get(approval);
    if(!a)return {status:'PAYMENT_CHECK'};
    db.prepare("INSERT INTO payments VALUES(?,?,?,'MOCK_APPROVED',?) ON CONFLICT(approval_id) DO NOTHING").run(a.receipt,approval,a.amount,a.created);
    db.prepare("UPDATE runs SET status='MOCK_PAID' WHERE id=?").run(a.run_id);
    return {status:'MOCK_PAID',receipt:a.receipt};
  });
}
export function recoverPayments(db:DatabaseSync){
  const pending=db.prepare("SELECT a.id FROM approvals a JOIN runs r ON r.id=a.run_id WHERE r.status='PAYMENT_CHECK' AND a.status='APPROVED'").all();
  for(const a of pending)recordReceipt(db,String(a.id));
}
export function approve(db:DatabaseSync,user:string,approval:string,decision:boolean,now=Date.now()){
  return tx(db,()=>{
    const a=db.prepare('SELECT a.*,t.max_amount,r.status AS phase FROM approvals a JOIN runs r ON r.id=a.run_id JOIN tasks t ON t.id=r.task_id WHERE a.id=? AND t.user_id=?').get(approval,user);
    if(!a)throw Error('승인 요청을 찾을 수 없습니다.');
    if(a.status==='APPROVED' && decision){
      const paid=db.prepare('SELECT id FROM payments WHERE approval_id=?').get(approval);
      return paid?{status:'MOCK_PAID',receipt:paid.id}:{status:a.phase};
    }
    if(a.status!=='PENDING'||Number(a.expires)<=now||Number(a.amount)>Number(a.max_amount))throw Error('승인할 수 없는 주문입니다.');
    if(decision){const change=checkQuote(db,a,now);if(change)return {status:change};}
    db.prepare('UPDATE approvals SET status=? WHERE id=?').run(decision?'APPROVED':'REJECTED',approval);
    db.prepare('UPDATE runs SET status=? WHERE id=?').run(decision?'PAYMENT_READY':'REJECTED',a.run_id);
    db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)').run(id(),user,decision?'PAYMENT_AUTHORIZED':'REJECT',approval,now);
    return {status:decision?'PAYMENT_READY':'REJECTED'};
  });
}