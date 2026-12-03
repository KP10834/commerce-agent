import type {Item} from './orders.ts';
export function shopPage(url:URL, linked:boolean,catalog:Item[],approval?:string) {
  const item=catalog.find(p=>p.id===url.searchParams.get('id'));
  const q=url.searchParams.get('q')||'';
  let body='';
  switch(url.pathname){
    case '/shop':
      body='<h1>상품 검색</h1><form action="/shop"><input aria-label="상품 검색어" name="q"><button>검색</button></form>';
      for(const p of catalog.filter(p=>p.name.includes(q))) body+='<article><a href="/shop/product?id='+p.id+'">'+p.name+'</a><p>'+p.amount.toLocaleString('ko-KR')+'원</p></article>';
      break;
    case '/shop/product':
      if(!item)return;
      body='<h1>'+item.name+'</h1><p>'+item.amount.toLocaleString('ko-KR')+'원</p><a href="/shop/checkout?id='+item.id+'">주문서 열기</a>';break;
    case '/shop/checkout':
      if(!item)return;
      body=linked?'<h1>주문서</h1><section data-product="'+item.id+'" data-amount="'+(item.amount+item.shipping)+'"><h2>'+item.name+'</h2><p>상품 '+item.amount.toLocaleString('ko-KR')+'원 + 배송비 '+item.shipping.toLocaleString('ko-KR')+'원</p><p>합계 '+(item.amount+item.shipping).toLocaleString('ko-KR')+'원</p><small>에이전트에서 모의 결제를 승인하세요.</small></section>':'<h1>상점 계정을 연결하세요</h1>';
      if(linked&&approval)body=body.replace('<small>에이전트에서 모의 결제를 승인하세요.</small>', '<form method="post" action="/shop/submit"><input type="hidden" name="approval" value="'+approval+'"><label>일회용 테스트 결제수단 <input type="password" name="method" required autocomplete="off"></label><button>주문하고 결제하기</button></form>');
      break;
    default:return;
  }
  return '<!doctype html><html lang="ko"><meta charset="utf-8"><title>생활상점</title><style>body{margin:0;background:#faf6ec;color:#303c31;font:18px system-ui}header{background:#304837;color:white;padding:16px 36px}main{padding:16px 36px}article,section{background:white;border:1px solid #d4d8ca;border-radius:12px;padding:14px;margin:8px 0}a{color:#245644;font-weight:bold}p{margin:6px 0}input,button{padding:8px}</style><header>생활상점 · 테스트 가맹점</header><main>'+body+'</main></html>';
}