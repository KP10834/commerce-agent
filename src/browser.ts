const getChromium = async () => (await import('playwright')).chromium;
import { mkdirSync } from 'node:fs';
const origin=process.env.SHOP_ORIGIN;
export async function browse(user:string,url:string,goal:string) {
 if(!origin||new URL(url).origin!==origin||!origin.startsWith('https://'))throw Error('External origin not configured');
 mkdirSync('data/profiles',{recursive:true,mode:0o700});
 const ctx=await (await getChromium()).launchPersistentContext('data/profiles/'+user,{headless:false});
 try {
   await ctx.route('**/*',route=>{
     const req=route.request();
     if(!['GET','HEAD'].includes(req.method()) || (req.isNavigationRequest() && new URL(req.url()).origin!==origin))return route.abort();
     return route.continue();
   });
   const page=ctx.pages()[0]||await ctx.newPage();
   await page.goto(url,{timeout:30000,waitUntil:'domcontentloaded'});
   const input=page.locator('input[type=search]:visible, input[role=searchbox]:visible, form[role=search] input[name]:visible').first();
   if(!await input.count())return {url:page.url(),message:'검색창을 찾지 못해 직접 확인이 필요합니다.'};
   const destination=await input.evaluate((el:HTMLInputElement,query:string)=>{
     const form=el.form;
     if(!form || form.method.toLowerCase()!=='get' || !el.name)return null;
     const dest=new URL(form.action,location.href);
     if(dest.origin!==location.origin)return null;
     dest.searchParams.set(el.name,query);
     return dest.href;
   },goal);
   if(!destination)return {url:page.url(),message:'직접 조작이 필요한 검색창입니다.'};
   await input.fill(goal);
   await page.goto(destination,{waitUntil:'domcontentloaded',timeout:30000});
   return {url:page.url(),message:'검색 결과를 열었습니다. 상품과 주문서는 쇼핑몰에서 직접 확인하세요.'};
 } finally {await ctx.close();}
}
export async function loginShop(user:string,url:string){if(!origin||new URL(url).origin!==origin||!origin.startsWith('https://'))throw Error('External origin not configured');mkdirSync('data/profiles',{recursive:true,mode:0o700});const ctx=await (await getChromium()).launchPersistentContext('data/profiles/'+user,{headless:false});try{const page=ctx.pages()[0]||await ctx.newPage();await page.goto(url);await new Promise<void>(resolve=>{ctx.on('close',()=>resolve());setTimeout(resolve,120000).unref();});}finally{await ctx.close().catch(()=>{});}}
