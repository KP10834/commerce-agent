import type {PaymentPage} from './merchant.ts';
import { chromium } from 'playwright';
import { mkdirSync, renameSync } from 'node:fs';
import { drive } from './claude.ts';

export async function checkout(token:string,origin:string,run:string,goal:string,limit:number,progress:(step:string)=>void,payment?:PaymentPage) {

  const browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:820,height:460},serviceWorkers:'block'});
  await context.addCookies([{name:'shop_session',value:token,url:origin+'/shop',httpOnly:true,sameSite:'Strict'}]);
  try {
    const page=context.pages()[0]||await context.newPage();
    page.setDefaultTimeout(8000);
    mkdirSync('data/previews',{recursive:true});
    async function capture(step:string){
      const dest='data/previews/'+run+'.jpg';
      await page.screenshot({type:'jpeg',quality:70,path:dest+'.tmp'});
      renameSync(dest+'.tmp',dest);
      progress(step);
    }
    await context.route('**/*',route=>{
      const url=new URL(route.request().url());
      const method=route.request().method();
      const allowed=payment
        ? (method==='GET' && ['/shop/checkout','/shop/receipt'].includes(url.pathname)) || (method==='POST' && url.pathname==='/shop/submit')
        : method==='GET' && ['/shop','/shop/product','/shop/checkout'].includes(url.pathname);
      if(url.origin!==origin||!allowed)return route.abort();
      return route.continue();
    });
    if(payment){
      const receiptUrl=origin+'/shop/receipt?run='+encodeURIComponent(run);
      const response=await page.goto(origin+'/shop/checkout?id='+encodeURIComponent(payment.product)+'&approval='+encodeURIComponent(payment.approval));
      if(!response?.ok())throw Error('승인한 주문서를 다시 확인해야 합니다.');
      await capture('승인한 주문서 다시 열기');
      try{await drive(page,'승인한 주문을 결제하고 주문번호 확인',payment.total,capture,payment);}
      catch{ /* A lost browser or model response must be reconciled before deciding the outcome. */ }
      if(page.url()!==receiptUrl)await page.goto(receiptUrl);
      const confirmation=page.locator('[data-receipt]');
      if(!await confirmation.count())throw Error('가맹점 주문 내역에서 결제를 확인할 수 없습니다.');
      const receipt=await confirmation.getAttribute('data-receipt');
      const amount=Number(await confirmation.getAttribute('data-amount'));
      if(!receipt||amount!==payment.total)throw Error('가맹점 주문 내역 확인 필요');
      await capture('가맹점 주문번호 확인');
      return {product:payment.product,amount,receipt};
    }
    await page.goto(origin+'/shop');
    await capture('Claude Code 연결 중');
    if(await drive(page,goal,limit,capture)==='no_match')return;
    const order=page.locator('[data-product]');
    const product=await order.getAttribute('data-product');
    const amount=Number(await order.getAttribute('data-amount'));
    if(!product||!Number.isSafeInteger(amount)||amount<=0||amount>limit)throw Error('주문서 합계를 확인하세요.');
    return {product,amount};
  } finally {await browser.close();}
}