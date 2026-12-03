export function cartGrant(goal,history=[]){
  const text=goal.trim();
  if(/(?:담|넣|추가).{0,5}(?:말|마|않)|하지\s*마|취소|아니|don't|do not/i.test(text))return null;
  const last=history.at(-1)?.context;
  const direct=/담아(?:줘|주세요)?|넣어(?:줘|주세요)?|추가해|add.{0,30}(?:cart|basket)/i.test(text);
  if(direct){
    if(last?.nextAction==='CONFIRM_CART'&&/^(?:응|네)?\s*(?:그거|그\s*책)?\s*(?:장바구니에)?\s*(?:담아줘|넣어줘|추가해줘)[.!\s]*$/.test(text))return last.selectedUrl||null;
    const index=text.match(/(\d+)\s*번/);
    if(index){
      const choices=[...history].reverse().find(h=>h.context?.products?.length)?.context.products;
      return choices?.[Number(index[1])-1]?.url||null;
    }
    return '*';
  }
  if(/^(?:응|네|예|좋아|그래|진행해|담아줘|넣어줘)[.!\s]*$/.test(text)&&last?.nextAction==='CONFIRM_CART')return last.selectedUrl||null;
  if(((/로그인|인증/.test(text)&&/했|완료|됐/.test(text))||/^(?:이어서|계속)\s*(?:해줘|진행해줘)[.!\s]*$/.test(text))&&last?.nextAction==='LOGIN'&&last.cartGranted)return last.selectedUrl||last.pendingGrant||null;
  return null;
}
export function verifyChoices(products,selectedUrl,sources){
  const known=new Set(sources.map(p=>p.url));
  if(products.some(p=>!known.has(p.url))||(selectedUrl&&!known.has(selectedUrl)))throw Error('읽은 상품의 출처를 다시 확인하세요.');
}