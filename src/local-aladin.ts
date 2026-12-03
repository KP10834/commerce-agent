import {withChrome,aladinNavigation,disconnectChrome,checkChromeLogin} from './chrome-session.ts';

const origin='https://www.aladin.co.kr';
const loginScript="return {connected:Array.from(document.querySelectorAll('a')).some(a=>a.textContent.trim()==='로그아웃'),local:true}";
export const checkLocalAladinLogin=(user:string)=>checkChromeLogin(user,loginScript);
export async function startLocalAladin(user:string){
  return withChrome(user,async page=>{
    const status=await page.read(loginScript);
    if(!status.connected)await page.openLogin();
    return status;
  });
}
export async function localAladinStatus(user:string,_refresh=false){
  return withChrome(user,async page=>{
    const result=await page.read(loginScript);
    return {...result,pending:!result.connected};
  });
}
export async function readLocalAladin(user:string,url:string){
  if(!aladinNavigation(url))throw Error('알라딘 공개 조회 주소를 확인하세요.');
  return withChrome(user,async page=>{
    await page.navigate(url);
    const data=await page.read(`
      const root=document.querySelector('#Ere_prod_allwrap,#Ere_prod_middlewrap,#Search3_Result');
      return {url:location.href,title:document.title,fields:[],text:JSON.stringify({name:document.querySelector('meta[property="og:title"]')?.content,price:document.querySelector('meta[property="og:price"]')?.content,isbn:document.querySelector('meta[property="books:isbn"]')?.content})+'\\n'+(root?root.innerText.slice(0,8000):document.title),
      products:(${listCartProducts.toString()})(root||document),
      links:Array.from((root||document).querySelectorAll('a[href*="wproduct.aspx"]'),a=>({title:a.textContent.trim().slice(0,130),url:a.href}))};
    `);
    return {...data,links:[...new Map(data.links.filter((l:any)=>l.title&&aladinNavigation(l.url)).map((l:any)=>[l.url,l])).values()].slice(0,80)};
  });
}
export async function addLocalCart(user:string,raw:string,observed?:{url:string,title:string,text:string,cartUrl:string}){
  const id=cartProduct(raw);
  return withChrome(user,async page=>{
    await page.navigate(origin+'/shop/wbasket.aspx',true);
    const status=await page.read(loginScript);
    if(!status.connected)throw Error('연결된 Chrome의 알라딘 탭에서 먼저 로그인하세요.');
    const contains=()=>page.read(`return Array.from(document.querySelectorAll('a[href*="wproduct.aspx"]')).some(a=>new URL(a.href).searchParams.get('ItemId')===${JSON.stringify(id)})`);
    if(await contains())return {alreadyPresent:true};
    let product;
    if(observed&&cartProduct(observed.url)===id&&aladinNavigation(observed.cartUrl,true)&&new URL(observed.cartUrl).searchParams.get('AddBook')){
      product={title:observed.title,href:observed.cartUrl};
    }else{
      await page.navigate(origin+'/shop/wproduct.aspx?ItemId='+id);
      product=await page.read(`return {title:document.title,href:document.querySelector('.Ere_btn_cart a[href*="AddBook="]')?.href}`);
    }
    if(!product.href||!aladinNavigation(product.href,true)||!new URL(product.href).searchParams.get('AddBook'))throw Error('선택 상품의 장바구니 주소를 확인하지 못했습니다.');
    try{await page.navigate(product.href,true);}catch{await page.navigate(origin+'/shop/wbasket.aspx',true);}
    if(!await contains())throw Error('장바구니 반영을 확인하지 못했습니다. Chrome에서 직접 확인해 주세요.');
    return {added:true,title:product.title};
  });
}
export function cartProduct(raw:string){
  let url;
  try{url=new URL(raw);}catch{throw Error('알라딘 상품 상세 링크를 입력하세요.');}
  if(url.origin!==origin||url.username||url.password||url.pathname.toLowerCase()!=='/shop/wproduct.aspx'||!/^\d+$/.test(url.searchParams.get('ItemId')||''))throw Error('알라딘 상품 상세 링크를 입력하세요.');
  return url.searchParams.get('ItemId')!;
}
export const closeLocalAladin=disconnectChrome;

export function listCartProducts(root:any){
  return Array.from(root.querySelectorAll('.ss_book_box[itemid]')).flatMap((row:any)=>{
    const id=row.getAttribute('itemid');
    if(!/^\d+$/.test(id||''))return [];
    const links=Array.from(row.querySelectorAll('a[href*="wproduct.aspx"]')) as any[];
    const ids=new Set(links.map(a=>new URL(a.href).searchParams.get('ItemId')));
    const book=links.find(a=>new URL(a.href).searchParams.get('ItemId')===id&&a.textContent.trim());
    const cart=row.querySelector('a[href*="AddBook="]');
    if(ids.size!==1||!book||!cart)return [];
    return [{url:book.href,title:book.textContent.trim().slice(0,300),text:row.innerText.slice(0,1500),cartUrl:cart.href}];
  }).slice(0,80);
}
export function observedCartProduct(raw:string,pages:any[]){
  const id=cartProduct(raw);
  return pages.flatMap(p=>p.products||[]).find(p=>{
    try{return cartProduct(p.url)===id&&p.title&&p.text&&aladinNavigation(p.cartUrl,true)&&Boolean(new URL(p.cartUrl).searchParams.get('AddBook'));}
    catch{return false;}
  });
}
