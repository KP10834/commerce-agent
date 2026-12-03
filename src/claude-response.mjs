export function browseError(error){
  const message=error?.message;
  if(error?.code==='ERR_INVALID_URL')return '조회 주소가 올바르지 않습니다. 검색 결과에 표시된 상품 상세 주소를 사용하세요.';
  if([
    '먼저 화면에서 확인한 상세 주소를 선택하세요.',
    '같은 페이지를 이미 읽었습니다. 기존 결과를 사용하거나 다른 상세 페이지를 읽으세요.',
    '알라딘 조회에는 앱 로그인이 필요합니다.',
    '알라딘 공개 조회 주소를 확인하세요.',
    '공개 상세 주소만 열 수 있습니다.',
    '사이트가 조회를 제한했습니다.',
    '다른 앱 계정이 Chrome에 연결 중입니다. 먼저 해당 계정에서 로그아웃하세요.',
    'Chrome에서 이전 작업을 처리 중입니다.',
    'Chrome의 연결 승인 창에서 허용을 눌러 주세요.',
    'Chrome 연결이 종료됐습니다. 연결 상태를 확인하세요.',
    'Chrome에서 원격 연결 허용을 확인하세요.',
    'Chrome 연결 도구를 시작하지 못했습니다.',
    '연결된 Chrome의 알라딘 탭을 확인하지 못했습니다.',
    'Chrome 페이지 응답을 읽지 못했습니다.',
    '요청한 페이지의 본문 로드를 확인하지 못했습니다.',
    'ego-lite 화면을 읽지 못했습니다.',
    '브라우저 창을 확인할 수 없습니다.',
    'Kernel 공개 페이지 조회에 실패했습니다.'
  ].includes(message))return message;
  if(/^Chrome(?:에서)? (?:list_pages|new_page|select_page|evaluate_script|navigate_page) (?:응답 제한 시간을 초과했습니다\.|작업을 완료하지 못했습니다\.)$/.test(message||''))return message;
  if(/^Kernel 실행 API HTTP \d{3}$/.test(message||''))return message;
  if(error?.code==='ENOENT')return '공개 브라우저 실행 파일을 찾을 수 없습니다.';
  if(error?.killed||error?.name==='TimeoutError')return '공개 브라우저 조회 제한 시간을 초과했습니다.';
  if(Number.isInteger(error?.status)&&error.status>=400&&error.status<=599)return '공개 브라우저 API HTTP '+error.status;
  return '공개 페이지 조회 중 오류가 발생했습니다. Chrome 연결 또는 공개 브라우저 상태를 확인하세요.';
}
export function executionError(error){
  if(error.stdout){
    try{
      const response=JSON.parse(error.stdout);
      if(response.api_error_status===429)return 'Claude Code 사용 한도에 도달했습니다.';
      if(response.is_error)return 'Claude Code가 실행 오류를 반환했습니다.';
    }catch{}
  }
  if(error.killed)return 'Claude Code 작업 제한 시간(240초)을 초과했습니다.';
  if(error.code==='ENOENT')return 'Claude Code 실행 파일을 찾을 수 없습니다.';
  return 'Claude Code 프로세스 실행에 실패했습니다.';
}
export function finishAnswer(answer,partial,evidence,{cartRequired=false,cartDone=false,toolFailure}={}){
  if(cartRequired&&!cartDone){
    if(!partial||!toolFailure)throw Error('이번 실행에서 상품 목록 또는 상세를 확인하고 장바구니 도구를 실행하세요. 과거 실패는 현재 실행의 실패 근거가 아닙니다.');
    return '부분 조회 결과 · 장바구니 반영을 확인하지 못했습니다.\n이번 실행의 도구 오류 · '+toolFailure;
  }
  if(!evidence.length&&partial&&toolFailure)return '부분 조회 결과 · 이번 실행의 도구 오류 · '+toolFailure;
  if(!evidence.length)throw Error('먼저 브라우저로 공개 정보를 조회해야 합니다.');
  const details=evidence.filter(p=>p.action==='open'||(cartDone&&p.action==='cart'));
  if(!partial&&(!details.length||!details.some(p=>answer.includes(p.url))))throw Error('상세 페이지를 읽고 확인한 출처 주소를 답변에 포함하세요.');
  return (partial?'부분 조회 결과 · ':'')+answer;
}
