import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cartGrant,verifyChoices} from './dialogue.mjs';
import {recentConversation} from './conversation.ts';

const one='https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=1';
const two='https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=2';
test('comparison and selection alone do not authorize cart changes',()=>{
  assert.equal(cartGrant('두 책 비교해줘'),null);
  assert.equal(cartGrant('2번으로 할게'),null);
  assert.equal(cartGrant('장바구니에 담지 말고 비교만 해줘'),null);
});
test('numbered cart requests resolve the remembered choice',()=>{
  const history=[{context:{products:[{url:one},{url:two}]}}];
  assert.equal(cartGrant('2번 장바구니에 담아줘',history),two);
  assert.equal(cartGrant('3번 담아줘',history),null);
});
test('yes is bound to the exact pending cart confirmation',()=>{
  const history=[{context:{nextAction:'CONFIRM_CART',selectedUrl:two}}];
  assert.equal(cartGrant('응',history),two);
  assert.equal(cartGrant('그 책 담아줘',history),two);
  assert.equal(cartGrant('아니 담지마',history),null);
  assert.equal(cartGrant('응',[]),null);
});
test('login completion preserves an earlier cart grant only',()=>{
  assert.equal(cartGrant('로그인했어 계속해줘',[{context:{nextAction:'LOGIN',cartGranted:true,selectedUrl:one}}]),one);
  assert.equal(cartGrant('로그인했어',[{context:{nextAction:'LOGIN'}}]),null);
});
test('choices must point to a source actually read',()=>{
  assert.doesNotThrow(()=>verifyChoices([{url:one}],one,[{url:one}]));
  assert.throws(()=>verifyChoices([{url:two}],two,[{url:one}]));
});
test('conversation history is owner-scoped and failed turns invalidate old consent',()=>{
  const db=new DatabaseSync(':memory:');
  db.exec("CREATE TABLE tasks(id TEXT,user_id TEXT,goal TEXT);CREATE TABLE runs(id TEXT,task_id TEXT,result TEXT,status TEXT);CREATE TABLE audit(user_id TEXT,action TEXT,detail TEXT)");
  for(const user of ['alice','bob']){
    db.prepare('INSERT INTO tasks VALUES(?,?,?)').run(user,user,user+' request');
    db.prepare('INSERT INTO runs VALUES(?,?,?,?)').run(user,user,user+' answer','WAITING_INPUT');
    db.prepare('INSERT INTO audit VALUES(?,?,?)').run(user,'CHAT_CONTEXT',JSON.stringify({run:user,nextAction:'CONFIRM_CART',selectedUrl:user==='alice'?one:two}));
  }
  const history=recentConversation(db,'alice','current');
  assert.equal(history.length,1);
  assert.equal(history[0].goal,'alice request');
  assert.equal(cartGrant('응',history),one);
  assert.equal(recentConversation(db,'bob','bob').length,0);
  assert(!JSON.stringify(history).includes('bob'));
  db.prepare('INSERT INTO runs VALUES(?,?,?,?)').run('failed','alice','sensitive command details','FAILED');
  const afterFailure=recentConversation(db,'alice','current');
  assert.equal(cartGrant('응',afterFailure),null);
  assert(!JSON.stringify(afterFailure).includes('sensitive command'));
  db.close();
});