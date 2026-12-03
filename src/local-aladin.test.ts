import test from 'node:test';
import assert from 'node:assert/strict';
import {cartProduct,listCartProducts,observedCartProduct,startLocalAladin,checkLocalAladinLogin} from './local-aladin.ts';
import {aladinNavigation,aladinPages,navigationReady,chromeToolTimeout,disconnectChrome} from './chrome-session.ts';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
const origin='https://www.aladin.co.kr';
test('login opens the human login page and keeps Chrome isolated until disconnect',async t=>{
  let loggedIn=false;
  let pageUrl=origin+'/home/welcome.aspx';
  const commands:any[]=[];
  t.mock.method(Client.prototype,'connect',async()=>{});
  t.mock.method(Client.prototype,'callTool',async(command:any)=>{
    commands.push(command);
    if(command.name==='list_pages')return {structuredContent:{pages:[{id:1,url:pageUrl}]}};
    if(command.name==='evaluate_script')return {content:[{type:'text',text:'```json\n'+JSON.stringify({connected:loggedIn,local:true})+'\n```'}]};
    return {content:[]};
  });
  try{
    assert.equal((await startLocalAladin('first')).connected,false);
    assert.equal(commands.find(c=>c.name==='navigate_page')?.arguments.url,origin+'/login/wlogin.aspx');
    commands.length=0;
    assert.equal(await checkLocalAladinLogin('other'),false);
    assert.equal(commands.length,0);
    pageUrl='https://nid.naver.com/nidlogin.login';
    assert.equal(await checkLocalAladinLogin('first'),false);
    assert.deepEqual(commands.map(c=>c.name),['list_pages']);
    pageUrl=origin+'/home/welcome.aspx';
    assert.equal(await checkLocalAladinLogin('first'),false);
    loggedIn=true;
    assert.equal(await checkLocalAladinLogin('first'),true);
    assert.equal(commands.some(c=>c.name==='navigate_page'||c.name==='select_page'),false);
    await assert.rejects(startLocalAladin('second'),/다른 앱 계정/);
    await disconnectChrome('first');
    assert.equal(await checkLocalAladinLogin('first'),false);
    loggedIn=true;
    commands.length=0;
    assert.equal((await startLocalAladin('second')).connected,true);
    assert.equal(commands.some(c=>c.name==='navigate_page'),false);
  }finally{
    await disconnectChrome('first');
    await disconnectChrome('second');
  }
});
test('cart selection requires an exact Aladin product URL',()=>{
  assert.equal(cartProduct(origin+'/shop/wproduct.aspx?ItemId=123'),'123');
  for(const raw of ['123','Book title','/shop/wproduct.aspx?ItemId=123'])assert.throws(()=>cartProduct(raw),/알라딘 상품 상세 링크/);
  for(const url of ['https://evil.test/shop/wproduct.aspx?ItemId=123',origin+'/order/worder.aspx',origin+'/shop/wproduct.aspx?ItemId=no',origin.replace('https:','http:')+'/shop/wproduct.aspx?ItemId=123'])assert.throws(()=>cartProduct(url));
});
test('normal navigation does not mutate the cart',()=>{
  assert.equal(aladinNavigation(origin+'/shop/wproduct.aspx?ItemId=123'),true);
  assert.equal(aladinNavigation(origin+'/search/wsearchresult.aspx?SearchWord=Order'),true);
  assert.equal(aladinNavigation(origin+'/shop/wbasket.aspx?AddBook=book1'),false);
});
test('explicit cart navigation accepts only the observed single-item operation',()=>{
  assert.equal(aladinNavigation(origin+'/shop/wbasket.aspx',true),true);
  assert.equal(aladinNavigation(origin+'/shop/wbasket.aspx?AddBook=book1',true),true);
  assert.equal(aladinNavigation(origin+'/shop/wbasket.aspx?AddBook=book1&qty=10',true),false);
  assert.equal(aladinNavigation(origin+'/shop/wbasket.aspx?AddBook=one&AddBook=two',true),false);
  assert.equal(aladinNavigation(origin+'/shop/wbasket.aspx?method=delete',true),false);
});
test('browser commands stay on public Aladin pages and block checkout',()=>{
  for(const path of ['/order/worder.aspx','/payment/submit','/shop/QuickBuy.aspx','/checkout','/login/wlogin.aspx','/%6frder/worder.aspx']){
    assert.equal(aladinNavigation(origin+path),false);
    assert.equal(aladinNavigation(origin+path,true),false);
  }
  assert.equal(aladinNavigation('https://evil.test/'),false);
  assert.equal(aladinNavigation('https://nid.naver.com/nidlogin.login'),false);
  assert.equal(aladinNavigation('https://user:secret@www.aladin.co.kr/shop/wproduct.aspx'),false);
});
test('Chrome page listing supports text and structured responses',()=>{
  const url='https://www.aladin.co.kr/shop/common/wbest.aspx?BranchType=1';
  assert.deepEqual(aladinPages({content:[{type:'text',text:'## Pages\n15: Best books ('+url+') [selected]\n16: private page (https://example.test/private)'}]}),[{id:15,url}]);
  assert.deepEqual(aladinPages({structuredContent:{pages:[{id:4,url},{id:5,url:'https://evil.test/'}]}}),[{id:4,url}]);
  assert.deepEqual(aladinPages({content:[{type:'text',text:'No matching pages'}]}),[]);
});
test('navigation cannot read a stale product or unfinished document',()=>{
  const expected=origin+'/shop/wproduct.aspx?ItemId=379077056';
  assert.equal(navigationReady(expected,expected,'interactive'),true);
  assert.equal(navigationReady(expected,expected,'loading'),false);
  assert.equal(navigationReady(expected,origin+'/shop/wproduct.aspx?ItemId=2','complete'),false);
  assert.equal(navigationReady(expected,'chrome-error://chromewebdata/','complete'),false);
  assert.equal(navigationReady(origin+'/shop/wbasket.aspx?AddBook=one',origin+'/shop/wbasket.aspx','complete'),true);
});
test('initial Chrome approval gets time without restarting the browser client per action',()=>{
  assert.equal(chromeToolTimeout('list_pages',false),120000);
  assert.equal(chromeToolTimeout('list_pages',true),30000);
  assert.equal(chromeToolTimeout('evaluate_script',true),30000);
});


test('list extraction binds one cart link to one book row',()=>{
  const book={href:origin+'/shop/wproduct.aspx?ItemId=123',textContent:'Selected paperback'};
  const cart={href:origin+'/shop/wbasket.aspx?AddBook=ISBN123'};
  const row={getAttribute:()=> '123',innerText:'Selected paperback Author Publisher 25200',querySelectorAll:()=>[book],querySelector:()=>cart};
  const root={querySelectorAll:()=>[row]};
  const extracted=listCartProducts(root);
  assert.equal(extracted.length,1);
  assert.equal(extracted[0].cartUrl,cart.href);
  assert.equal(observedCartProduct(book.href,[{products:extracted}])?.title,book.textContent);
  const runInPage=new Function('root','return ('+listCartProducts.toString()+')(root)');
  assert.deepEqual(runInPage(root),extracted);
  const ambiguous={...row,querySelectorAll:()=>[book,{...book,href:origin+'/shop/wproduct.aspx?ItemId=456'}]};
  assert.deepEqual(listCartProducts({querySelectorAll:()=>[ambiguous]}),[]);
});
test('only the exact observed list product can supply its cart link',()=>{
  const url=origin+'/shop/wproduct.aspx?ItemId=123';
  const product={url,title:'Book',text:'Book Author Paperback',cartUrl:origin+'/shop/wbasket.aspx?AddBook=ISBN123'};
  assert.equal(observedCartProduct(url,[]),undefined);
  assert.equal(observedCartProduct(origin+'/shop/wproduct.aspx?ItemId=456',[{products:[product]}]),undefined);
  for(const cartUrl of [origin+'/order/worder.aspx',origin+'/shop/wbasket.aspx',origin+'/shop/wbasket.aspx?AddBook=one&qty=5','https://evil.test/shop/wbasket.aspx?AddBook=one']){
    assert.equal(observedCartProduct(url,[{products:[{...product,cartUrl}]}]),undefined);
  }
});
