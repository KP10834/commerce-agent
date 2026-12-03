export const hosts=['sema.seoul.go.kr','www.mmca.go.kr','mmca.go.kr','www.sac.or.kr','sac.or.kr','www.leeumhoam.org','leeumhoam.org','www.leeum.org','leeum.org','culture.seoul.go.kr','www.ticketlink.co.kr','ko.wikipedia.org','www.aladin.co.kr','aladin.co.kr'];
export function publicPage(raw){
  let url;
  try{url=new URL(raw);}catch{return false;}
  return url.protocol==='https:'&&!url.username&&!url.password&&(!url.port||url.port==='443')&&hosts.includes(url.hostname)&&
    !/login|logout|signin|signup|auth|account|member|reserve|reservation|booking|checkout|payment|purchase|order|basket|cart|addbook|delete|submit|cancel/i.test(url.pathname+url.search);
}