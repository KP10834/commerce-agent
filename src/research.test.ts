import {publicPage} from './public-page.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {finishAnswer,executionError,browseError} from './claude-response.mjs';

test('browse errors distinguish URL, access, timeout and API failures without exposing secrets',()=>{
  const invalid=Object.assign(new TypeError('Invalid URL: secret'),{code:'ERR_INVALID_URL'});
  assert.match(browseError(invalid),/조회 주소/);
  assert.equal(browseError(Error('먼저 화면에서 확인한 상세 주소를 선택하세요.')),'먼저 화면에서 확인한 상세 주소를 선택하세요.');
  assert.match(browseError({killed:true,stderr:'secret'}),/제한 시간/);
  assert.match(browseError({status:401,message:'secret key'}),/HTTP 401/);
  assert.match(browseError(Error('Chrome에서 evaluate_script 작업을 완료하지 못했습니다.')),/evaluate_script/);
  for(const error of [Error('secret token'),{code:'ENOENT',message:'secret path'},invalid,{status:401,message:'secret key'}])assert(!browseError(error).includes('secret'));
});

const url='https://sema.seoul.go.kr/kr/whatson/exhibition/detail?exNo=1';
const detail={action:'open',url,text:'Admission and dates'};
test('a result requires a browser visit',()=>{
  assert.throws(()=>finishAnswer('Cannot verify',false,[]));
  assert.throws(()=>finishAnswer('Cannot verify',true,[]));
});
test('completed results require an opened detail and its source',()=>{
  assert.throws(()=>finishAnswer('Summary',false,[{action:'museum',url}]));
  assert.throws(()=>finishAnswer('Summary',false,[detail]));
  assert.equal(finishAnswer('Verified '+url,false,[detail]),'Verified '+url);
});
test('partial findings stay marked as incomplete',()=>{
  assert(finishAnswer('Some data',true,[detail]).startsWith('\uBD80\uBD84'));
});
test('timeouts and usage limits never expose a command or prompt',()=>{
  const command='Command failed: private prompt';
  assert(!executionError({killed:true,message:command}).includes(command));
  assert(!executionError({stdout:JSON.stringify({is_error:true,api_error_status:429}),message:command}).includes(command));
  assert(!executionError({message:command}).includes(command));
});
test('ordinary browsing blocks cart mutation links as well as checkout',()=>{
  assert.equal(publicPage('https://www.aladin.co.kr/shop/wbasket.aspx?AddBook=123'),false);
  assert.equal(publicPage('https://www.aladin.co.kr/shop/BasketAjax.aspx?ISBN=123'),false);
  assert.equal(publicPage('https://www.aladin.co.kr/order/worder.aspx'),false);
  assert.equal(publicPage('https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=123'),true);
});


test('cart cannot finish from a fresh login alone or an invented partial failure',()=>{
  const login={action:'open',url:'https://www.aladin.co.kr/home/welcome.aspx',text:'logged in'};
  for(const evidence of [[],[login],[detail]]){
    assert.throws(()=>finishAnswer('Previous Chrome error',true,evidence,{cartRequired:true,cartDone:false}));
    assert.throws(()=>finishAnswer('Cart added '+url,false,evidence,{cartRequired:true,cartDone:false}));
  }
});
test('cart failure reports the actual tool error instead of model claims',()=>{
  const answer=finishAnswer('Login verified; website down; cart added',true,[],{cartRequired:true,cartDone:false,toolFailure:'navigate_page timeout'});
  assert(answer.includes('navigate_page timeout'));
  assert(!answer.includes('Login verified'));
  assert(!answer.includes('website down'));
});
test('a confirmed cart result still needs current detail evidence and a source',()=>{
  assert.throws(()=>finishAnswer('Cart added '+url,false,[],{cartRequired:true,cartDone:true}));
  assert.equal(finishAnswer('Cart added '+url,false,[detail],{cartRequired:true,cartDone:true}),'Cart added '+url);
});
test('an actual first browser failure can be reported without inventing findings',()=>{
  assert.throws(()=>finishAnswer('Old login succeeded',true,[]));
  const answer=finishAnswer('Old login succeeded',true,[],{toolFailure:'browser unavailable'});
  assert(answer.includes('browser unavailable'));
  assert(!answer.includes('Old login succeeded'));
});

test('verified cart state can complete without a detail page visit',()=>{
  const evidence=[{action:'search',url:'https://www.aladin.co.kr/search/wsearchresult.aspx'},{action:'cart',url,text:'verified in basket'}];
  assert.equal(finishAnswer('Cart verified '+url,false,evidence,{cartRequired:true,cartDone:true}),'Cart verified '+url);
  assert.throws(()=>finishAnswer('Cart verified '+url,false,evidence,{cartRequired:true,cartDone:false}));
});
