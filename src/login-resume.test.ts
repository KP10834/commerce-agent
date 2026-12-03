import test from 'node:test';
import assert from 'node:assert/strict';
import {dbOpen} from './core.ts';
import {resumeLogin} from './login-resume.ts';
import {cartGrant} from './dialogue.mjs';

const product='https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=123';
function fixture(){
  const db=dbOpen(':memory:');
  db.prepare('INSERT INTO users VALUES(?,?,?)').run('alice','alice@example.test','unused');
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('session','alice',Date.now()+60000);
  db.prepare("INSERT INTO tasks VALUES('task','alice','선택한 책 담아줘','ego',1,0,0,0)").run();
  db.prepare("INSERT INTO runs VALUES('run','task',0,'WAITING_LOGIN','로그인 대기')").run();
  db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)').run('context','alice','CHAT_CONTEXT',JSON.stringify({run:'run',nextAction:'LOGIN',autoLogin:true,cartGranted:true,selectedUrl:product}),Date.now());
  return db;
}
test('login polling waits, then resumes the same run once with its original cart permission',async()=>{
  const db=fixture();
  try{
    assert.equal(await resumeLogin(db,async user=>{assert.equal(user,'alice');return false;}),undefined);
    const task=await resumeLogin(db,async()=>true);
    assert.equal(task.run,'run');
    assert.equal(cartGrant(task.goal,task.history),product);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM runs').get()?.n,1);
    assert.equal(await resumeLogin(db,async()=>{throw Error('must not poll twice');}),undefined);
  }finally{db.close();}
});
test('logout, a newer request, and manual Chrome approval waits do not auto resume',async()=>{
  for(const sql of [
    'DELETE FROM sessions',
    "UPDATE sessions SET expires=0",
    "INSERT INTO runs VALUES('newer','task',1,'FAILED','user changed request')",
    "UPDATE tasks SET active=1,next_run=0",
    "UPDATE audit SET detail=json_remove(detail,'$.autoLogin')"
  ]){
    const db=fixture();
    try{
      db.exec(sql);
      assert.equal(await resumeLogin(db,async()=>{throw Error('ineligible run must not poll');}),undefined);
    }finally{db.close();}
  }
});
test('logout while checking blocks continuation and login grants no new cart permission',async()=>{
  const db=fixture();
  try{
    assert.equal(await resumeLogin(db,async()=>{db.exec('DELETE FROM sessions');return true;}),undefined);
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('new-session','alice',Date.now()+60000);
    db.exec("UPDATE audit SET detail=json_set(detail,'$.cartGranted',0)");
    const task=await resumeLogin(db,async()=>true);
    assert.equal(cartGrant(task.goal,task.history),null);
  }finally{db.close();}
});
test('a lost Chrome connection stops polling and preserves a safe manual continuation',async()=>{
  const db=fixture();
  try{
    assert.equal(await resumeLogin(db,async()=>{throw Error('private browser details');}),undefined);
    const run=db.prepare("SELECT status,result FROM runs WHERE id='run'").get();
    assert.equal(run?.status,'WAITING_INPUT');
    assert(!String(run?.result).includes('private'));
    assert.equal(await resumeLogin(db,async()=>{throw Error('must stop polling');}),undefined);
  }finally{db.close();}
});
