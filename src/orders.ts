import type {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
export type Item={id:string,name:string,amount:number,shipping:number};
export function setupOrders(db:DatabaseSync){
  db.exec(`CREATE TABLE IF NOT EXISTS shop_items(id TEXT PRIMARY KEY,name TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),shipping INTEGER NOT NULL CHECK(shipping>=0));
  INSERT OR IGNORE INTO shop_items VALUES ('P3','휴지 30롤',15900,3000),('P1','샴푸 500ml',12900,3000),('P2','생수 2L 6개',5900,3000);
  CREATE TABLE IF NOT EXISTS order_quotes(run_id TEXT PRIMARY KEY REFERENCES runs(id),product_id TEXT NOT NULL,subtotal INTEGER NOT NULL,shipping INTEGER NOT NULL);`);
}
export function openOrder(db:DatabaseSync,run:string,selection:{product:string,amount:number},limit:number){
  const p=db.prepare('SELECT * FROM shop_items WHERE id=?').get(selection.product) as Item|undefined;
  if(!p||p.amount+p.shipping!==selection.amount||selection.amount>limit)throw Error('주문서 금액이 변경되었습니다.');
  db.prepare('INSERT INTO order_quotes VALUES(?,?,?,?)').run(run,p.id,p.amount,p.shipping);
  db.prepare("INSERT INTO approvals VALUES(?,?,?,?,?,?,'PENDING')").run(randomUUID(),run,selection.amount,'생활상점',p.name,Date.now()+900000);
}
export function checkQuote(db:DatabaseSync,a:any,now:number){
  const quote=db.prepare('SELECT * FROM order_quotes WHERE run_id=?').get(a.run_id);
  const item=quote && db.prepare('SELECT * FROM shop_items WHERE id=?').get(quote.product_id);
  if(!item || Number(item.amount)+Number(item.shipping)>a.max_amount){
    db.prepare("UPDATE approvals SET status='INVALIDATED' WHERE id=?").run(a.id);
    db.prepare("UPDATE runs SET status='QUOTE_INVALID' WHERE id=?").run(a.run_id);
    return 'QUOTE_INVALID';
  }
  if(item.name!==a.product||item.amount!==quote!.subtotal||item.shipping!==quote!.shipping||Number(item.amount)+Number(item.shipping)!==a.amount){
    db.prepare('UPDATE order_quotes SET subtotal=?,shipping=? WHERE run_id=?').run(item.amount,item.shipping,a.run_id);
    db.prepare("UPDATE approvals SET id=?,product=?,amount=?,expires=?,status='PENDING' WHERE id=?").run(randomUUID(),item.name,Number(item.amount)+Number(item.shipping),now+900000,a.id);
    db.prepare("UPDATE runs SET status='WAITING_APPROVAL' WHERE id=?").run(a.run_id);
    return 'REAPPROVAL_REQUIRED';
  }
}