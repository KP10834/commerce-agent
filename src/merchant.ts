import type {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {hash,id,tx} from './core.ts';
import {checkQuote} from './orders.ts';

export type PaymentPage={approval:string,run:string,product:string,name:string,total:number,method:string};
const tickets=new Map<string,string>();
export function issueMethod(approval:string){
  const method=randomBytes(32).toString('hex');
  tickets.set(approval,hash(method));
  return method;
}
export function discardMethod(approval:string){tickets.delete(approval);}
export function authorizedOrder(db:DatabaseSync,user:string,approval:string){
  return db.prepare(`SELECT a.*,t.max_amount,q.product_id,r.status AS phase
    FROM approvals a JOIN runs r ON r.id=a.run_id JOIN tasks t ON t.id=r.task_id
    JOIN order_quotes q ON q.run_id=r.id WHERE t.user_id=? AND a.id=?`).get(user,approval);
}
export function acceptForm(db:DatabaseSync,user:string,approval:string,method:string,now=Date.now()){
  return tx(db,()=>{
    const a=authorizedOrder(db,user,approval);
    if(!a||a.status!=='APPROVED'||a.phase!=='PAYMENT_BROWSER'||Number(a.expires)<=now||
      tickets.get(approval)!==hash(method))throw Error('유효한 주문 승인과 일회용 결제수단이 필요합니다.');
    const change=checkQuote(db,a,now);
    discardMethod(approval);
    if(change)return {status:change};
    const receipt='SHOP-'+id();
    db.prepare('INSERT INTO mock_pg VALUES(?,?,?,?)').run(a.run_id,receipt,a.amount,now);
    return {status:'ACCEPTED',receipt};
  });
}
export function receiptFor(db:DatabaseSync,user:string,run:string){
  return db.prepare('SELECT g.receipt,g.amount FROM mock_pg g JOIN runs r ON r.id=g.order_id JOIN tasks t ON t.id=r.task_id WHERE g.order_id=? AND t.user_id=?').get(run,user);
}
