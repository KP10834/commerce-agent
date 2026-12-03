export const origin='https://www.ticketlink.co.kr';
// Public home cards for these Seoul venues identify both the title and the venue.
const venues=['디큐브 링크아트센터','두산아트센터 연강홀','샤롯데씨어터','이화여자대학교 ECC 삼성홀','연세대학교 대강당','링크아트센터 페이코홀','GS아트센터','이화여자대학교 대강당'];
export function prices(text,year,month,max){
  const date=text.match(/기간\s*(\d{4})\.(\d{2})\.\d{2}\s*~\s*(\d{4})\.(\d{2})\.\d{2}/);
  const target=year*100+month;
  if(!date||target<Number(date[1])*100+Number(date[2])||target>Number(date[3])*100+Number(date[4]))return;
  const feeText=text.match(/예매수수료\s*(?:장당\s*)?(무료|[\d,]+원)/);
  if(!feeText)return;
  const fee=feeText[1]==='무료'?0:Number(feeText[1].replace(/[,원]/g,''));
  const block=text.match(/\n가격\s*\n([\s\S]*?)(?:가격정보 더보기|\n할인\n|상품 예매)/)?.[1];
  if(!block)return;
  const seats=[...block.matchAll(/^([^\n]+?)\s+([\d,]+)원\s*$/gm)].map(m=>({seat:m[1].trim(),price:Number(m[2].replaceAll(',',''))})).filter(s=>s.price+fee<=max).sort((a,b)=>a.price-b.price);
  if(seats.length)return {...seats[0],fee,total:seats[0].price+fee,period:date[0].replace(/기간\s*/,'')};
}

export function candidates(cards){
  const available=cards.filter(c=>/^\/product\/\d+$/.test(c.path)&&venues.includes(c.lines[1]));
  return [...new Map(available.map(c=>[c.path,c])).values()].slice(0,8);
}
