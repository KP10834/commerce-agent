const day = 86400000;
const kst = 9 * 3600000;
export function plan(goal:string, now=Date.now(), timing:unknown='auto') {
  if (typeof goal !== 'string' || !goal.trim() || goal.length > 500) throw Error('요청을 500자 이내로 입력하세요.');
  const amounts = [...goal.matchAll(/([\d,]+)\s*(만|천)?\s*원/g)];
  if (amounts.length !== 1) throw Error('한도를 2만 원 또는 20,000원처럼 한 번 입력하세요.');
  const money = amounts[0];
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(money[1]) || /[\d.만천-]\s*$/.test(goal.slice(0,money.index))) throw Error('원 단위 한도를 확인하세요.');
  const maxAmount = Number(money[1].replaceAll(',','')) * (money[2]==='만'?10000:money[2]==='천'?1000:1);
  if(!Number.isSafeInteger(maxAmount)||maxAmount<=0) throw Error('한도는 양의 정수여야 합니다.');
  if(timing!=='auto'&&timing!=='now')throw Error('실행 시점 선택을 확인하세요.');
  const event=goal.match(/(?:(\d{4})년\s*)?(?<!\d)(1[0-2]|0?[1-9])월\s+(?:서울(?:의|에서)?\s+)(?:공연|뮤지컬|콘서트|연극)/);
  if(event && /비교|찾아|알아봐|조회/.test(goal)){
    const remaining=goal.replace(event[0],'');
    if(timing==='auto' && /매주|매일|매월|내일|모레|\d+시|오전|오후|요일/.test(remaining))throw Error('공연 비교는 지금 조회만 지원합니다.');
    const today=new Date(now+kst),month=Number(event[2]);
    const year=event[1]?Number(event[1]):today.getUTCFullYear()+Number(month<today.getUTCMonth()+1);
    return {goal:goal.trim(),maxAmount,when:now,interval:0,url:'ticketlink',year,month};
  }
  if(timing==='now')return {goal:goal.trim(),maxAmount,when:now,interval:0,url:'mock'};
  if(timing!=='auto')throw Error('실행 시점 선택을 확인하세요.');
  const pattern = /매주\s*([일월화수목금토])요일|매일|내일|오늘|지금|즉시/g;
  const schedules = [...goal.matchAll(pattern)];
  const clockPattern = /(오전|오후)?\s*(?<!\d)(\d{1,2})(?:\s*시(?!간)(?:\s*(?:(\d{1,2})분|(반)))?|:(\d{2})(?!\d))/g;
  const clocks=[...goal.matchAll(clockPattern)];
  const rest=goal.replace(clockPattern,'');
  if(schedules.length>1 || clocks.length>1 || /(?:매달|주말|평일|다음\s*(?:주|달|날)|모레|(?:(?:\d+|한|두|세)\s*(?:초|분|시간|일|주|달)|잠시|조금)\s*(?:후|뒤)|매월|격주|마다|\d+월|\d+일|\d+:\d+|시\s*반)/.test(rest)) throw Error('작업 실행 시점을 구분하기 어렵습니다. 날짜가 상품·공연의 조건이면 실행 시점을 ‘지금 한 번’으로 선택하세요.');
  const schedule=schedules[0], clock=clocks[0];
  if(/요일/.test(goal.replace(pattern,'')) || (/오전|오후|\d+시|\d+분/.test(goal.replace(clocks[0]?.[0]??'','')))) throw Error('실행 시각을 확인하세요.');
  const immediate=schedule?.[0]==='지금'||schedule?.[0]==='즉시';
  if(immediate && clock) throw Error('지금 또는 예약 시각 중 하나를 지정하세요.');
  const weekly=Boolean(schedule?.[1]),daily=schedule?.[0]==='매일';
  const interval=weekly?7*day:daily?day:0;
  let when=now;
  if(clock || (schedule && !immediate)) {
    let h=clock?Number(clock[2]):9;
    const m=Number(clock?.[3]??clock?.[5]??(clock?.[4]?30:0));
    if(clock?.[1]) {if(h<1||h>12) throw Error('오전·오후는 1~12시로 입력하세요.'); h=h%12+(clock[1]==='오후'?12:0);}
    if(h>23||m>59) throw Error('시각 범위를 확인하세요.');
    const d=new Date(now+kst);
    const offset=weekly?('일월화수목금토'.indexOf(schedule[1])-d.getUTCDay()+7)%7:schedule?.[0]==='내일'?1:0;
    when=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()+offset,h,m)-kst;
    if(when<=now){if(interval)when+=interval;else throw Error('미래 시각을 입력하세요.');}
  }
  return {goal:goal.trim(),maxAmount,when,interval,url:'mock'};
}