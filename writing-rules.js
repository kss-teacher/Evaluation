/**
 * 초등 수행평가·창체·행발 한국어 규칙 및 교육과정 상수 모음 (writing-rules.js)
 * - 기준: 2022 개정 초등학교 교육과정(1~6학년 전 학년 적용, 국교위 고시 제2026-1호 수시개정 반영) & 2026학년도 초등학교 학교생활기록부 기재요령
 * - 규범: 국립국어원 표준국어대사전 · 한글 맞춤법(문장 부호·보조용언 띄어쓰기 규정) 형태론적 판별·정제 엔진
 * - 역할: 화면·흐름 제어(index.html/app.js), 생성 엔진(ai-engine.js), 교정 엔진(repair-engine.js)이 공통 참조하는 단일 규칙 저장소(SSOT)
 */
(function (global) {
  'use strict';

  // =========================================================================
  // 1. 2022 개정 초등학교 학년군별 편제 교과 및 공식 영역
  // =========================================================================
  const SUBJECTS_BY_GRADE = Object.freeze({
    '1-2': ['국어', '수학', '바른 생활', '슬기로운 생활', '즐거운 생활'],
    '3-4': ['국어', '도덕', '사회', '수학', '과학', '체육', '음악', '미술', '영어'],
    '5-6': ['국어', '도덕', '사회', '수학', '과학', '실과', '체육', '음악', '미술', '영어']
  });

  // 2022 개정 1~2학년 통합교과(바른 생활·슬기로운 생활·즐거운 생활) 공식 4대 영역
  const INTEGRATED_2022_DOMAINS = Object.freeze([
    '우리는 누구로 살아갈까',
    '우리는 어디서 살아갈까',
    '우리는 지금 어떻게 살아갈까',
    '우리는 무엇을 하며 살아갈까'
  ]);

  const CURRICULUM_2022 = Object.freeze({
    '국어': {
      '1-2': ['듣기·말하기', '읽기', '쓰기', '문법', '문학', '매체'],
      '3-4': ['듣기·말하기', '읽기', '쓰기', '문법', '문학', '매체'],
      '5-6': ['듣기·말하기', '읽기', '쓰기', '문법', '문학', '매체']
    },
    '수학': {
      '1-2': ['수와 연산', '변화와 관계', '도형과 측정', '자료와 가능성'],
      '3-4': ['수와 연산', '변화와 관계', '도형과 측정', '자료와 가능성'],
      '5-6': ['수와 연산', '변화와 관계', '도형과 측정', '자료와 가능성']
    },
    '사회': {
      '3-4': ['지리 인식', '장소와 지역', '자연환경과 인간생활', '인문환경과 인간생활', '지속가능한 세계', '역사 일반', '지역사', '한국사', '세계사', '정치', '법', '경제', '사회·문화'],
      '5-6': ['지리 인식', '장소와 지역', '자연환경과 인간생활', '인문환경과 인간생활', '지속가능한 세계', '역사 일반', '지역사', '한국사', '세계사', '정치', '법', '경제', '사회·문화']
    },
    '도덕': {
      '3-4': ['자신과의 관계', '타인과의 관계', '사회·공동체와의 관계', '자연과의 관계'],
      '5-6': ['자신과의 관계', '타인과의 관계', '사회·공동체와의 관계', '자연과의 관계']
    },
    '과학': {
      '3-4': ['운동과 에너지', '물질', '생명', '지구와 우주', '과학과 사회'],
      '5-6': ['운동과 에너지', '물질', '생명', '지구와 우주', '과학과 사회']
    },
    '실과': {
      '5-6': ['인간 발달과 주도적 삶', '생활환경과 지속가능한 선택', '기술적 문제해결과 혁신', '지속가능한 기술과 융합', '디지털 사회와 인공지능']
    },
    '체육': {
      '3-4': ['운동', '스포츠', '표현'],
      '5-6': ['운동', '스포츠', '표현']
    },
    '음악': {
      '3-4': ['연주', '감상', '창작'],
      '5-6': ['연주', '감상', '창작']
    },
    '미술': {
      '3-4': ['미적 체험', '표현', '감상'],
      '5-6': ['미적 체험', '표현', '감상']
    },
    '영어': {
      '3-4': ['이해', '표현'],
      '5-6': ['이해', '표현']
    },
    '바른 생활': { '1-2': INTEGRATED_2022_DOMAINS },
    '슬기로운 생활': { '1-2': INTEGRATED_2022_DOMAINS },
    '즐거운 생활': { '1-2': INTEGRATED_2022_DOMAINS },
    // 국교위 고시 제2026-1호(2028학년도 1~2학년 적용 예정) 신설 교과 사전 대비
    '건강한 생활': { '1-2': ['건강한 몸', '활기찬 움직임', '창의적 표현'] }
  });

  // =========================================================================
  // 2. 2026학년도 초등학교 학교생활기록부 기재금지어 및 지양어
  // =========================================================================
  const FORBIDDEN_2026 = Object.freeze([
    'TOEIC', 'TOEFL', 'TEPS', 'DELF', 'DELE', 'JLPT', 'HSK', 'TOPIK',
    '교외상', '교외대회', '교외 수상', '논문', '특허', '도서출간',
    '영재', '발명', '천재', '수재', '신동',
    '학원', '과외', '사교육', '선행학습', '어학연수', '해외봉사',
    '장학금', '모의고사', '올림피아드', '경시대회'
  ]);

  const CAUTION_TERMS_2026 = Object.freeze([
    '수상', '상장', '인증시험', '영재교육원', '영재학급', '기부', '캠페인'
  ]);

  const SUBJECT_BANNED_WORDS = Object.freeze([
    '성취', '평가', '학생'
  ]);

  const SUBJECT_BANNED_EXCEPTIONS = Object.freeze([
    '자기평가', '동료평가', '상호평가', '포트폴리오평가'
  ]);

  // =========================================================================
  // 3. 낙인 표현 및 성장 지향 순화 사전
  // =========================================================================
  const STIGMA_WORDS = Object.freeze([
    '산만함', '부진함', '열등함', '무기력함', '문제행동', '주의산만',
    '게으름', '이기적', '충동적', '불성실', '따돌림', '부적응'
  ]);

  const STIGMA_TO_GROWTH_MAP = Object.freeze({
    '산만함': '호기심이 풍부하며 차분히 집중하는 힘을 길러 가고 있음',
    '주의산만': '주변에 관심이 많으며 단계별 안내를 통해 과제에 몰입하는 습관을 다져 감',
    '부진함': '기초 개념을 차근차근 다지며 배움의 속도를 넓혀 가고 있음',
    '열등함': '자신만의 속도로 기초를 익히며 꾸준히 성장하는 모습을 보임',
    '무기력함': '작은 성취 경험을 바탕으로 학습에 흥미를 느끼며 점차 참여 폭을 넓힘',
    '문제행동': '또래와의 약속을 이해하고 긍정적 소통 방식을 실천하려 노력함',
    '게으름': '스스로 할 일을 계획하고 끝까지 완수하려는 책임감을 길러 감',
    '이기적': '친구의 입장을 헤아리며 양보하고 협력하는 태도를 익혀 감',
    '충동적': '자신의 감정을 돌아보며 차분하게 표현하는 힘을 키워 감',
    '불성실': '교사의 격려 속에 과제 수행의 꾸준함을 점차 쌓아 감',
    '부적응': '학급 구성원과 어울리며 안정적인 학교생활 습관을 형성해 감'
  });

  // =========================================================================
  // 4. 환각 방지 직책·수상 키워드 및 겹말/번역투 정제 사전
  // =========================================================================
  // ('대상'은 일반 명사 '대상을 관찰/표현/배열' 오탐 방지를 위해 findHallucinationRoles에서 문맥 판별)
  const HALLUCINATION_ROLES = Object.freeze([
    '학급회장', '학급부회장', '전교회장', '전교부회장', '반장', '부반장',
    '상장', '수상', '표창', '최우수상', '우수상', '장려상', '모둠장', '팀장'
  ]);

  const REDUNDANT_REPLACE_MAP = Object.freeze({
    '다양한 여러': '다양한',
    '여러 다양한': '다양한',
    '정확하게 바르게': '정확하게',
    '적극적으로 열심히': '적극적으로',
    '충분히 잘': '충분히',
    '이해도가 높': '깊이 이해하',
    '참여가 이루어짐': '성실히 참여함',
    '하는 모습을 보임': '함',
    '경향이 있음': '모습이 나타남'
  });

  const REDUNDANT_PHRASES = Object.freeze(Object.keys(REDUNDANT_REPLACE_MAP));

  // =========================================================================
  // 5. 초등학교 권장 분량 기준
  //    - 교과·창체: 하한 80자 / 기본값 100자 / 상한 120자 (±10자 경고 완충)
  //    - 행동특성·종합의견(행특): 하한 180자 / 기본값 220자 / 상한 280자 (±20자 경고 완충, 3~4문장)
  // =========================================================================
  const SUBJECT_LENGTH_BOUNDS = Object.freeze({
    minChars: 80,
    defaultChars: 100,
    maxChars: 120,
    warnBuffer: 10,
    warnMinChars: 70,
    warnMaxChars: 130
  });

  const NARRATIVE_DENSITY_RULES = Object.freeze({
    compact: {
      label: '간결',
      minChars: 80,
      defaultChars: 100,
      maxChars: 110,
      warnBuffer: 10,
      isSystemLimit: false,
      desc: '핵심 관찰과 성장을 짧고 간명하게 정리 (80~110자 권장)'
    },
    standard: {
      label: '표준',
      minChars: 80,
      defaultChars: 100,
      maxChars: 120,
      warnBuffer: 10,
      isSystemLimit: false,
      desc: '기본값 100자를 중심으로 활동 맥락과 성장을 균형 있게 서술 (80~120자 권장)'
    },
    detailed: {
      label: '상세',
      minChars: 80,
      defaultChars: 100,
      maxChars: 120,
      warnBuffer: 10,
      isSystemLimit: false,
      desc: '구체적 활동 과정과 변화 모습을 80~120자 범위 내에서 충실히 서술'
    }
  });

  // 행동특성·종합의견(행특) 전용 권장 분량 기준 (하한 180자 / 기본값 220자 / 상한 280자, ±20자 경고 완충)
  const BEHAVIOR_LENGTH_BOUNDS = Object.freeze({
    minChars: 180,
    defaultChars: 220,
    maxChars: 280,
    warnBuffer: 20,
    warnMinChars: 160,
    warnMaxChars: 300,
    minSentences: 3,
    maxSentences: 4
  });

  const BEHAVIOR_DENSITY_RULES = Object.freeze({
    compact: {
      label: '간결',
      minChars: 150,
      defaultChars: 180,
      maxChars: 220,
      warnBuffer: 20,
      minSentences: 2,
      maxSentences: 3,
      isSystemLimit: false,
      desc: '핵심 생활·교우·성장을 간명하게 종합 (150~220자 권장, 2~3문장)'
    },
    standard: {
      label: '표준',
      minChars: 180,
      defaultChars: 220,
      maxChars: 280,
      warnBuffer: 20,
      minSentences: 3,
      maxSentences: 4,
      isSystemLimit: false,
      desc: '기본값 220자를 중심으로 행동특성과 종합의견을 균형 있게 서술 (180~280자 권장, 3~4문장)'
    },
    detailed: {
      label: '상세',
      minChars: 220,
      defaultChars: 260,
      maxChars: 320,
      warnBuffer: 20,
      minSentences: 3,
      maxSentences: 4,
      isSystemLimit: false,
      desc: '다양한 관찰 영역과 성장 변화 과정을 풍부하게 종합 서술 (220~320자 권장, 3~4문장)'
    }
  });

  const MODE_LENGTH_GUIDES = Object.freeze({
    subject: {
      recommendedMin: 80,
      recommendedDefault: 100,
      recommendedMax: 120,
      warnBuffer: 10,
      isSystemLimit: false,
      note: '교과 서술 권장 기준: 하한 80자 · 기본값 100자 · 상한 120자 (±10자 경고 완충)'
    },
    creative: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10, isSystemLimit: false, note: '창의적 체험활동 권장 기준: 80~120자 (±10자 경고 완충)' },
    creative_auto_club: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10, isSystemLimit: false, note: '창체(자율·동아리) 권장 기준: 80~120자 (±10자 경고 완충)' },
    creative_career: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10, isSystemLimit: false, note: '창체(진로) 권장 기준: 80~120자 (±10자 경고 완충)' },
    behavior: {
      recommendedMin: 180,
      recommendedDefault: 220,
      recommendedMax: 280,
      warnBuffer: 20,
      minSentences: 3,
      maxSentences: 4,
      isSystemLimit: false,
      note: '행동특성·종합의견 권장 기준: 하한 180자 · 기본값 220자 · 상한 280자 (±20자 경고 완충)'
    }
  });

  // =========================================================================
  // 6. 한국어 구문·형태론적 예외 사전 및 교사 관찰 서술어 변주 풀
  // =========================================================================
  const MEMO_STOPWORDS = Object.freeze([
    '학생', '활동', '수업', '시간', '모습', '부분', '정도', '내용',
    '항목', '평가', '성취', '기준', '결과', '경우', '관련', '참여',
    '노력', '이해', '표현', '작성', '확인', '연습', '학습', '진행'
  ]);

  // 하위 호환용 참고 목록 (실제 종결 판별은 유니코드 종성 분해 함수 isValidEumseumEnding이 전담)
  const EUMSEUM_ENDINGS = Object.freeze([
    '함', '임', '음', '짐', '됨', '봄', '감', '옴', '냄', '씀', '남', '듦', '끎', '풂',
    '읽음', '보임', '지님', '나감', '이룸', '키움', '갖춤', '배움', '세움', '나눔', '살핌',
    '돋보임', '기대됨', '뛰어남', '우수함', '두드러짐', '알아냄', '자라남', '만듦', '이끎',
    '참여함', '노력함', '수행함', '여김', '익힘', '나타냄', '드러냄', '가꿈', '빛남',
    '해결함', '탐구함', '실천함', '표현함', '협력함', '소통함', '경청함'
  ]);

  // 1음절 본용언·보조용언 명사형 종결 허용 목록 (예: '깨달아 감.', '읽고 씀.', '알게 됨.', '살펴 봄.')
  const SINGLE_CHAR_EUMSEUM_ENDINGS = Object.freeze([
    '함', '임', '됨', '짐', '감', '옴', '봄', '냄', '씀', '줌', '둠', '남',
    '앎', '듦', '끎', '풂', '뜀', '쥼', '섬', '탐', '쉼', '폄', '켬', '끔',
    '침', '낌', '띰', '걺', '돎', '붊', '욺', '놂'
  ]);

  // 종성이 ㅁ/ㄻ이지만 문장 끝 단독 종결 시 용언 명사형이 아닌 순수 체언(명사) 예외 목록
  const NON_PREDICATE_M_NOUNS = Object.freeze([
    '마음', '이름', '그림', '모음', '자음', '사물함', '보관함', '우편함', '교구함',
    '준비물함', '도서함', '포함', '소감', '느낌', '기쁨', '슬픔', '아픔', '외로움',
    '즐거움', '고마움', '미안함', '어려움', '도움', '걸음', '음식', '사람', '바람',
    '구름', '여름', '가을', '밤', '꿈', '힘', '몸', '점', '글감', '말씀', '삶'
  ]);

  // '-고'로 끝나지만 연결어미가 아닌 접속부사·조사·명사 목록 (뒤에 쉼표 삽입 금지)
  const NON_CONNECTIVE_GO_WORDS = Object.freeze([
    '그리고', '하고', '라고', '이라고', '다고', '냐고', '자고',
    '참고', '최고', '사고', '창고', '학교', '말고', '빼고',
    '수고', '재고', '원고', '광고', '경고', '충고', '아이고', '에고'
  ]);

  // 하나의 밀착된 서술 단위로 쓰이는 짧은 병렬 동사구 (중간에 쉼표 삽입 금지)
  const TIGHT_PARALLEL_GO_PAIRS = Object.freeze([
    '읽고 쓰며', '읽고 씀', '읽고 쓰기',
    '듣고 말하며', '듣고 말함', '듣고 말하기',
    '보고 느끼며', '보고 느낌', '보고 들으며', '보고 들음',
    '알고 이해하며', '알고 이해함',
    '찾고 정리하며', '찾고 정리함',
    '익히고 적용하며', '익히고 적용함',
    '세우고 실천하며', '세우고 실천함',
    '나누고 협력하며', '나누고 협력함',
    '살피고 탐구하며', '살피고 탐구함',
    '생각하고 표현하며', '생각하고 표현함',
    '관찰하고 기록하며', '관찰하고 기록함'
  ]);

  // 빠른 O(1) 조회용 Set
  const SINGLE_CHAR_EUMSEUM_SET = new Set(SINGLE_CHAR_EUMSEUM_ENDINGS);
  const NON_PREDICATE_NOUN_SET = new Set(NON_PREDICATE_M_NOUNS);
  const NON_CONNECTIVE_GO_SET = new Set(NON_CONNECTIVE_GO_WORDS);

  // 교과·영역별 자연스러운 교사 관찰 서술어 변주 풀 (반복 어미 방지)
  const TEACHER_VERB_BANK = Object.freeze({
    '국어': ['끝까지 경청하며 소통함', '근거를 들어 조리 있게 표현함', '중심 내용을 정확히 파악하여 정리함', '바른 문장으로 자신의 생각을 씀'],
    '수학': ['풀이 원리를 탐구하여 해결함', '다양한 전략을 비교하며 설명함', '도형과 수의 규칙을 바르게 찾아냄', '단계적으로 식을 세워 차근차근 계산함'],
    '사회': ['우리 고장의 모습을 자료로 탐색함', '생활 속 문제를 토의하며 대안을 모색함', '다양한 관점을 존중하며 의견을 나눔'],
    '도덕': ['일상 속 도덕적 가치를 성찰하고 실천함', '친구의 입장을 헤아리며 바르게 행동함', '공동체 약속을 책임감 있게 지킴'],
    '과학': ['관찰과 실험 결과를 객관적으로 기록함', '궁금한 현상을 가설을 세워 탐구함', '생활 속 과학 원리를 흥미롭게 발견함'],
    '실과': ['생활 속 문제를 디지털·기술 도구로 해결함', '안전을 지키며 계획적으로 실습을 수행함', '지속가능한 생활 습관을 꾸준히 실천함'],
    '체육': ['경기 규칙을 지키며 모둠원과 협력함', '기초 움직임을 안정적으로 익혀 적용함', '서로 응원하며 즐겁게 신체활동에 참여함'],
    '음악': ['리듬과 가락의 흐름을 느끼며 연주함', '곡의 분위기를 살려 자연스럽게 표현함', '다양한 소리를 탐색하며 창의적으로 창작함'],
    '미술': ['재료의 특성을 살려 개성 있게 표현함', '주변 사물을 세밀히 관찰하여 작품에 담아냄', '친구의 작품을 존중하며 느낀 점을 나눔'],
    '영어': ['기초 표현을 듣고 의미를 바르게 이해함', '상황에 맞는 낱말과 문장으로 자신 있게 말함', '흥미를 가지고 짝 활동에 적극적으로 참여함'],
    '통합교과': ['주변 환경에 호기심을 가지고 즐겁게 탐색함', '친구와 어울리며 바른 생활 습관을 다져 감', '몸과 마음으로 느낀 점을 풍부하게 표현함'],
    '창체': ['맡은 역할을 끝까지 책임감 있게 수행함', '모둠원과 의견을 조율하며 협력적 분위기를 이끌어 냄', '자신의 흥미와 적성을 꾸준히 탐색해 나감'],
    '자율·자치': ['학급 회의에서 친구의 의견을 경청하며 합리적인 대안을 제시함', '학급 규칙과 공동체 약속을 스스로 실천하며 모범을 보임', '학교 행사와 계기교육의 의미를 이해하고 적극적으로 참여함'],
    '동아리': ['동아리 활동 주제에 호기심을 가지고 친구들과 협력하여 탐구함', '자신의 재능과 흥미를 살려 동아리 활동에 꾸준히 참여함', '모둠원과 역할을 나누어 창의적인 결과물을 완성함'],
    '진로': ['자신의 강점과 흥미를 탐색하며 미래의 꿈을 구체화해 나감', '다양한 직업의 세계를 이해하고 자신의 적성과 연결 지어 생각함', '진로 체험 활동에 적극적으로 참여하며 배운 점을 성실히 정리함'],
    '행발': ['또래를 배려하며 원만한 교우 관계를 형성함', '스스로 할 일을 계획하고 성실히 실천함', '어려운 과제에도 포기하지 않고 도전하는 태도가 돋보임']
  });

  // =========================================================================
  // 6-1. 2022 개정 창의적 체험활동 3영역(자율·자치 / 동아리 / 진로) & 행발 프리셋
  // =========================================================================
  const CREATIVE_2022_AREAS = Object.freeze({
    autonomy: Object.freeze({
      id: 'autonomy',
      label: '자율·자치활동',
      shortLabel: '자율·자치',
      icon: '🌱',
      recommendedDomains: Object.freeze([
        '자치·적응활동',
        '주제 탐구활동',
        '행사·안전·계기교육',
        '프로젝트 봉사활동'
      ]),
      defaultItems: Object.freeze([
        Object.freeze({ name: '학급 자치·역할 수행', category: '가치·태도' }),
        Object.freeze({ name: '학급 행사·계기교육 참여', category: '과정·기능' })
      ]),
      neisOutputOptions: Object.freeze([
        '자율·자치 단독 서술',
        '동아리활동과 통합 서술'
      ]),
      topicLabel: '학기 중점 주제 · 학급 특색 목표 (선택)',
      topicPlaceholder: '예: 서로 존중하는 학급 문화 만들기, 안전·생명존중 계기교육'
    }),
    club: Object.freeze({
      id: 'club',
      label: '동아리활동',
      shortLabel: '동아리',
      icon: '🎨',
      recommendedDomains: Object.freeze([
        '예술·문화·스포츠',
        '학술·과학·탐구',
        '생활실습·노작',
        '정보통신·AI·디지털',
        '교내·지역사회 봉사'
      ]),
      defaultItems: Object.freeze([
        Object.freeze({ name: '동아리 주제 탐구·실습', category: '과정·기능' }),
        Object.freeze({ name: '모둠 협력 및 역할 수행', category: '가치·태도' })
      ]),
      clubTypes: Object.freeze([
        '교육과정 내 동아리',
        '자율동아리'
      ]),
      clubIntroMaxChars: 30, // 2026 초등 NEIS 기재요령: 동아리명 및 소개 30자 이내 권장
      topicLabel: '동아리명 (빈칸 기본 · 필요 시 입력)',
      topicPlaceholder: '동아리명을 입력하세요 (미입력 시 활동 내용 중심으로 서술)',
      introLabel: '동아리 활동 소개 (NEIS 30자 이내 권장)',
      introPlaceholder: '예: 생활 속 과학 원리를 실험으로 탐구하는 활동'
    }),
    career: Object.freeze({
      id: 'career',
      label: '진로활동',
      shortLabel: '진로',
      icon: '🧭',
      recommendedDomains: Object.freeze([
        '자기 이해 활동',
        '진로 인식·탐색',
        '진로 체험·계획'
      ]),
      defaultItems: Object.freeze([
        Object.freeze({ name: '자기 이해·흥미 탐색', category: '지식·이해' }),
        Object.freeze({ name: '진로 체험·직업 탐색', category: '과정·기능' })
      ]),
      topicLabel: '진로 중점 활동 · 학년 진로 목표 (선택)',
      topicPlaceholder: '예: 나의 강점과 가치관 탐색, 다양한 직업 세계 이해'
    })
  });

  // 행동특성 및 종합의견 추천 행동영역 프리셋 칩 (클릭 시 가변 관찰항목에 즉시 추가/해제)
  const BEHAVIOR_DOMAIN_PRESETS = Object.freeze([
    '기본 생활 습관',
    '기초 학습 습관',
    '기초 학습 능력',
    '수업 태도·발표',
    '교우 관계·배려',
    '공동체·책임감',
    '성장·변화',
    '앞으로의 기대'
  ]);

  const BEHAVIOR_DEFAULT_ITEMS = Object.freeze([
    Object.freeze({ name: '기본 생활 습관', category: '가치·태도' }),
    Object.freeze({ name: '수업 태도·발표', category: '과정·기능' }),
    Object.freeze({ name: '교우 관계·배려', category: '가치·태도' })
  ]);

  // =========================================================================
  // 7. 문장 연결 규칙 & 2026 생기부 검증 가드레일 상수 (SSOT)
  // =========================================================================
  // 전 모드(교과 · 창체 · 행발) 공통 4색 칩(상·중·성장·지원)의 NEIS 안전 의미 변환 사전
  const LEVEL_SEMANTICS_BY_MODE = Object.freeze({
    subject: Object.freeze({
      '상': '성취수준 상(핵심 개념을 깊이 이해하고 주도적으로 응용·수행)',
      '중': '성취수준 중(학습 목표를 성실히 이해하고 안정적으로 수행)',
      '성장': '성장 단계(안내와 연습을 바탕으로 개념을 익히며 점차 발전)',
      '지원': '지원 단계(기초 원리를 단계별로 익히며 과제에 끝까지 참여)'
    }),
    creative: Object.freeze({
      '상': '매우 적극적·주도적 참여(스스로 탐구하며 모둠·학급의 협력 분위기를 이끔)',
      '중': '성실·꾸준한 참여(활동 목적을 이해하고 맡은 역할을 충실히 수행함)',
      '성장': '점진적 성장·적응(교사와 또래의 격려 속에 참여 폭과 태도를 넓혀 감)',
      '지원': '기초 참여·격려 지원(단계별 안내를 바탕으로 활동에 끝까지 참여하려 노력함)'
    }),
    behavior: Object.freeze({
      '상': '모범적·자기주도적 발현(일관되게 실천하며 공동체에 긍정적 영향을 줌)',
      '중': '안정적·성실한 발현(학교생활 약속을 잘 지키며 원만하게 행동함)',
      '성장': '긍정적 변화·성장 과정(스스로 다짐하고 실천하며 점차 발전하는 모습을 보임)',
      '지원': '지속적 관심·격려를 통한 성장 지원(교사의 안내 속에 바른 습관을 길러 감)'
    })
  });

  const SENTENCE_CONNECTION_RULES = Object.freeze({
    shortChainMaxSentences: 3,
    guidanceByGradeBand: Object.freeze({
      '1-2': '1~2학년군: 기초 학습 습관과 학교생활 적응, 구체적 활동 참여 모습을 따뜻하고 명료하게 서술',
      '3-4': '3~4학년군: 교과 핵심 개념 이해와 탐구 과정, 또래와의 협력적 태도를 균형 있게 서술',
      '5-6': '5~6학년군: 자기주도적 탐구 역량, 근거 기반 표현력, 성찰과 성장 과정을 구체적으로 서술'
    }),
    guidanceByLevel: Object.freeze({
      '상': '성취수준 상: 핵심 개념을 깊이 이해하고 스스로 응용·확장하며 주도적으로 수행하는 강점 중심 서술',
      '중': '성취수준 중: 학습 목표를 성실히 이해하고 활동 과정에 꾸준히 참여하며 안정적으로 수행하는 모습 서술',
      '성장': '성장 단계: 교사의 안내와 연습을 바탕으로 개념을 차근차근 익히며 점차 발전하는 변화 과정 중심 서술',
      '지원': '지원 단계: 기초 원리를 단계별로 익히며 교사의 격려 속에 과제에 끝까지 참여하려는 긍정적 태도 중심 서술'
    }),
    guidanceByModeAndLevel: Object.freeze({
      creative: Object.freeze({
        '상': '창체 적극·주도 참여: 활동 주제를 깊이 탐색하고 주도적으로 참여하며 협력적 태도가 돋보이는 강점 중심 서술 (등급 단어 상·중 표기 금지)',
        '중': '창체 성실·꾸준 참여: 활동 과정을 성실히 이해하고 맡은 역할을 책임감 있게 수행하는 모습 서술 (등급 단어 상·중 표기 금지)',
        '성장': '창체 점진적 성장: 안내와 또래 협력을 바탕으로 활동에 적응하며 점차 발전하는 변화 과정 중심 서술',
        '지원': '창체 기초 참여 지원: 단계별 안내와 격려 속에서 활동에 흥미를 느끼고 끝까지 참여하려는 긍정적 태도 중심 서술'
      }),
      behavior: Object.freeze({
        '상': '행발 모범·자기주도 발현: 바른 생활 습관과 공동체 의식을 일관되게 실천하며 모범을 보이는 강점 중심 서술 (등급 단어 상·중 표기 금지)',
        '중': '행발 안정·성실 발현: 학교생활 규칙을 성실히 지키고 또래와 원만하게 어울리는 모습 서술 (등급 단어 상·중 표기 금지)',
        '성장': '행발 긍정적 변화·성장: 학기 초에 비해 스스로 노력하며 바람직한 태도로 발전해 가는 변화 과정 중심 서술',
        '지원': '행발 성장 가능성·격려: 교사의 세심한 안내와 격려 속에 바른 생활·학습 습관을 차근차근 형성해 가는 과정 중심 서술'
      })
    })
  });

  const RECORD_GUARDRAILS_2026 = Object.freeze({
    awardAndInstitutionTerms: CAUTION_TERMS_2026,
    forbiddenSymbolsRegex: /[①-⑮★☆♥♡※◆◇■□●○▲△▶▷☞☎]/,
    midClauseEndingRegex: /(?:[가-힣]{1,3}\s+(?:감|함|임|됨|봄|옴|냄|씀)|(?!(?:사물함|보관함|우편함|교구함|준비물함|도서함|포함),)[가-힣]*(?:[가-힣]함|[가-힣]됨|나감|보임|지님|읽음|여김|익힘|이룸|갖춤|돋보임|기대됨|뛰어남|우수함|두드러짐|알아냄|나타냄|드러냄|있음|없음|높음|낮음|많음|적음|좋음|깊음|넓음|바름|다름|같음)),\s+/,
    validEndWithDotRegex: new RegExp(`(?:[가-힣]|\\s)(?:${EUMSEUM_ENDINGS.join('|')})\\.$`),
    pastTenseEndingRegex: /(?:이었음|였음|했음|되었음)(?:[.,\s]|$)/,
    politeEndingRegex: /(?:합니다|습니다|해요|이에요|예요|입니다)(?:[.!?\s]|$)/,
    negativePhraseRegex: /(?:못함|부족함|미흡함)/,
    duplicateGoRegex: /고,\s*[^.]+고,/
  });

  // =========================================================================
  // 8. 형태론적 음슴체 종결 판별 · 구문 정제 · 교육과정 조회 함수
  // =========================================================================
  /**
   * 유니코드 한글 음절 분해: 종성이 'ㅁ'(16) 또는 'ㄻ'(10)인지 판별
   */
  function hasEumseumJongseong(ch) {
    const s = String(ch || '');
    if (!s) return false;
    const code = s.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) return false;
    const jong = code % 28;
    return jong === 16 || jong === 10;
  }

  /**
   * 표준국어대사전 명사형 전성어미 '-(으)ㅁ' 기반 음슴체 문장 종결 판별
   * - 본용언+보조용언 띄어쓰기 1음절 종결('깨달아 감.', '다져 감.', '알게 됨.', '살펴 봄.') 완벽 지원
   */
  function isValidEumseumEnding(text) {
    const s = String(text || '').trim();
    if (!s || !s.endsWith('.')) return false;
    const body = s.slice(0, -1).trim();
    if (!body) return false;

    const m = body.match(/([가-힣]+)$/);
    if (!m) return false;
    const lastWord = m[1];
    if (NON_PREDICATE_NOUN_SET.has(lastWord)) return false;

    const lastChar = lastWord.charAt(lastWord.length - 1);
    if (!hasEumseumJongseong(lastChar)) return false;

    if (lastWord.length === 1) {
      return SINGLE_CHAR_EUMSEUM_SET.has(lastChar);
    }
    if (/(?:이었음|였음|했음|되었음)$/.test(lastWord)) {
      return false;
    }
    return true;
  }

  /**
   * 3단 필터 기반 '-고,' 연결어미 쉼표 보정 (비연결어미·밀착 병렬구 보호 + 중복 쉼표 방지)
   */
  function normalizeGoMyeoComma(rawText) {
    let text = String(rawText || '').trim();
    if (!text) return '';

    const tokens = [];
    TIGHT_PARALLEL_GO_PAIRS.forEach((pair, idx) => {
      if (text.includes(pair)) {
        const marker = `\uE000${idx}\uE001`;
        tokens.push({ marker, pair });
        text = text.split(pair).join(marker);
      }
    });

    text = text.replace(/([가-힣]{2,10}고)(?!,)\s+(?=[가-힣]{2,})/g, (match, conn, offset, fullStr) => {
      const prevChar = offset > 0 ? fullStr[offset - 1] : '';
      if (prevChar === ',' || NON_CONNECTIVE_GO_SET.has(conn)) {
        return match;
      }
      return `${conn}, `;
    });

    tokens.forEach(({ marker, pair }) => {
      text = text.split(marker).join(pair);
    });

    return text
      .replace(/,\s*,+/g, ', ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function getSubjectsForGrade(gradeNum) {
    const g = Number(gradeNum) || 3;
    const band = g <= 2 ? '1-2' : g <= 4 ? '3-4' : '5-6';
    return [...(SUBJECTS_BY_GRADE[band] || SUBJECTS_BY_GRADE['3-4'])];
  }

  function getDomainsForSubjectAndGrade(subjectName, gradeNum) {
    const g = Number(gradeNum) || 3;
    const band = g <= 2 ? '1-2' : g <= 4 ? '3-4' : '5-6';
    const subjMap = CURRICULUM_2022[String(subjectName || '').trim()];
    if (!subjMap) return [];
    const list = subjMap[band] || subjMap['3-4'] || subjMap['1-2'] || subjMap['5-6'] || [];
    return [...list];
  }

  function findSubjectBannedWords(text) {
    let src = String(text || '');
    SUBJECT_BANNED_EXCEPTIONS.forEach((ex) => {
      src = src.split(ex).join(' ');
    });
    return SUBJECT_BANNED_WORDS.filter((w) => src.includes(w));
  }

  /**
   * 미입력 직책·수상 환각 문맥 정밀 판별
   * - 일반 명사 '대상(대상을 관찰/표현/배열)'과 '수상 안전/수상 활동' 오탐 방지
   */
  function findHallucinationRoles(text, inputSummary = '') {
    const t = String(text || '');
    const inp = String(inputSummary || '');
    if (!t) return [];
    const hits = [];

    const sanitizedForPrize = t.replace(/수상\s*(?:안전|구조|활동|레저|스포츠|체험)/g, ' ');

    HALLUCINATION_ROLES.forEach((w) => {
      if (w === '수상') {
        if (sanitizedForPrize.includes('수상') && !inp.includes('수상')) {
          hits.push(w);
        }
        return;
      }
      if (t.includes(w) && !inp.includes(w)) {
        hits.push(w);
      }
    });

    const prizeDaesangRe = /(?:대회|공모전|전시회|경연|축제)\s*대상|대상(?:을\s*(?:수상|받|차지)|에\s*(?:선정|입상)|으로\s*선정|\s*수상)/;
    if (prizeDaesangRe.test(t) && !inp.includes('대상')) {
      hits.push('대상');
    }

    return hits;
  }

  function findMidClauseEnding(text) {
    const src = String(text || '').trim();
    const m = src.match(RECORD_GUARDRAILS_2026.midClauseEndingRegex);
    if (!m) return null;
    const token = m[0].replace(/,\s+$/, '').trim();
    const lastWord = token.split(/\s+/).pop() || '';
    if (NON_PREDICATE_NOUN_SET.has(lastWord)) return null;
    return m;
  }

  function getGrowthAlternative(stigmaWord) {
    const key = String(stigmaWord || '').trim();
    return STIGMA_TO_GROWTH_MAP[key] || '';
  }

  function getTeacherVerbs(subjectOrMode) {
    const raw = String(subjectOrMode || '국어').trim();
    let key = raw;
    if (raw === 'autonomy') key = '자율·자치';
    else if (raw === 'club') key = '동아리';
    else if (raw === 'career') key = '진로';
    else if (raw === 'creative' || raw === 'creative_auto_club' || raw === 'creative_career') key = '창체';
    else if (raw === 'behavior') key = '행발';
    else if (raw === '바른 생활' || raw === '슬기로운 생활' || raw === '즐거운 생활' || raw === '건강한 생활') key = '통합교과';
    const pool = TEACHER_VERB_BANK[key] || TEACHER_VERB_BANK['국어'] || [];
    return [...pool];
  }

  function getCreativeAreaSpec(areaKey) {
    const key = Object.prototype.hasOwnProperty.call(CREATIVE_2022_AREAS, areaKey) ? areaKey : 'autonomy';
    const raw = CREATIVE_2022_AREAS[key];
    return {
      ...raw,
      recommendedDomains: [...raw.recommendedDomains],
      defaultItems: raw.defaultItems.map((it) => ({ ...it })),
      neisOutputOptions: raw.neisOutputOptions ? [...raw.neisOutputOptions] : [],
      clubTypes: raw.clubTypes ? [...raw.clubTypes] : []
    };
  }

  function getBehaviorDomainPresets() {
    return [...BEHAVIOR_DOMAIN_PRESETS];
  }

  /**
   * 모드(subject | creative | behavior) 및 서술 밀도(compact | standard | detailed)별 권장 분량·문장 수 반환
   * - 교과(subject) · 창체(creative): 기존 80~120자 (기본 100자, ±10자 완충) 100% 유지
   * - 행동특성·종합의견(behavior): 전용 180~280자 (기본 220자, ±20자 완충, 3~4문장) 적용
   */
  function getLengthBoundsForMode(mode = 'subject', density = 'standard') {
    const normMode = String(mode || 'subject').trim();
    const normDensity = Object.prototype.hasOwnProperty.call(BEHAVIOR_DENSITY_RULES, density)
      ? density
      : 'standard';

    if (normMode === 'behavior') {
      const rule = BEHAVIOR_DENSITY_RULES[normDensity] || BEHAVIOR_DENSITY_RULES.standard;
      return {
        mode: 'behavior',
        label: rule.label || '표준',
        minChars: rule.minChars,
        defaultChars: rule.defaultChars,
        maxChars: rule.maxChars,
        warnBuffer: rule.warnBuffer,
        minSentences: rule.minSentences || 3,
        maxSentences: rule.maxSentences || 4
      };
    }

    const rule = NARRATIVE_DENSITY_RULES[normDensity] || NARRATIVE_DENSITY_RULES.standard;
    return {
      mode: normMode,
      label: rule.label || '표준',
      minChars: rule.minChars,
      defaultChars: rule.defaultChars,
      maxChars: rule.maxChars,
      warnBuffer: rule.warnBuffer,
      minSentences: 1,
      maxSentences: 2
    };
  }

  function getSentenceGroupingSpec(sentenceCount) {
    const n = Math.max(1, Math.min(6, Number(sentenceCount) || 1));
    if (n <= 3) {
      return {
        sentenceCount: n,
        mode: 'go_myeo_chain',
        groups: [n],
        label: `${n}문장 ('~고, ~며' 자연 연결)`,
        guide: "1~3문장 구간이므로 '-고' 뒤에 쉼표(,)를 붙여 '-고,' 형태로 이어 주고 '-며'와 함께 자연스럽게 연결하되 한 문장 내 '-고,' 중복은 피함"
      };
    }
    if (n === 4) {
      return {
        sentenceCount: 4,
        mode: 'grouped_2_2',
        groups: [2, 2],
        label: '4문장 (2 + 2 묶음 연결)',
        guide: '4문장을 앞 2문장 + 뒤 2문장 묶음으로 나누어 자연스럽게 연결'
      };
    }
    if (n === 5) {
      return {
        sentenceCount: 5,
        mode: 'grouped_3_2',
        groups: [3, 2],
        label: '5문장 (3 + 2 묶음 연결)',
        guide: '5문장을 앞 3문장 + 뒤 2문장 묶음으로 나누어 자연스럽게 연결'
      };
    }
    return {
      sentenceCount: n,
      mode: 'grouped_3_3',
      groups: [3, 3],
      label: `${n}문장 (3 + 3 묶음 연결)`,
      guide: `${n}문장을 3문장 단위 의미 묶음으로 나누어 자연스럽게 연결`
    };
  }

  /**
   * 모드(교과 · 창체 · 행발)와 수준 칩(상·중·성장·지원)을 NEIS 안전 서술 의미로 변환
   */
  function getLevelSemanticLabel(mode, levelValue) {
    const rawMode = String(mode || 'subject').trim();
    const normMode = (rawMode === 'creative' || rawMode === 'creative_auto_club' || rawMode === 'creative_career')
      ? 'creative'
      : rawMode === 'behavior'
        ? 'behavior'
        : 'subject';
    const normLvl = String(levelValue || '').trim() === '하' ? '성장' : String(levelValue || '').trim();
    if (!normLvl) return '';
    const map = LEVEL_SEMANTICS_BY_MODE[normMode] || LEVEL_SEMANTICS_BY_MODE.subject;
    return map[normLvl] || normLvl;
  }

  /**
   * 학년군 및 모드별 수준 서술 가이드 문자열 생성
   */
  function buildGradeAndLevelGuidance(gradeNum, levelValue, mode = 'subject') {
    const g = Number(gradeNum) || 3;
    const band = g <= 2 ? '1-2' : g <= 4 ? '3-4' : '5-6';
    const rawMode = String(mode || 'subject').trim();
    const normMode = (rawMode === 'creative' || rawMode === 'creative_auto_club' || rawMode === 'creative_career')
      ? 'creative'
      : rawMode === 'behavior'
        ? 'behavior'
        : 'subject';
    const normLvl = String(levelValue || '').trim() === '하' ? '성장' : String(levelValue || '').trim();
    const lines = [];
    if (SENTENCE_CONNECTION_RULES.guidanceByGradeBand[band]) {
      lines.push(SENTENCE_CONNECTION_RULES.guidanceByGradeBand[band]);
    }
    if (normLvl) {
      const modeLevelMap = (normMode !== 'subject' && SENTENCE_CONNECTION_RULES.guidanceByModeAndLevel[normMode])
        ? SENTENCE_CONNECTION_RULES.guidanceByModeAndLevel[normMode]
        : SENTENCE_CONNECTION_RULES.guidanceByLevel;
      if (modeLevelMap && modeLevelMap[normLvl]) {
        lines.push(modeLevelMap[normLvl]);
      }
    }
    return lines.join(' / ');
  }

  /**
   * 생성된 평가문 구문·겹말 정제 도우미
   * - 관찰 근거 없는 상투적 자동 생성 제거 (빈 입력 시 빈 문자열 반환)
   * - 3단 필터 기반 normalizeGoMyeoComma 및 명시적 치환 사전(REDUNDANT_REPLACE_MAP) 적용
   */
  function polishTeacherNarrative(rawText) {
    let text = String(rawText || '').trim();
    if (!text) return '';

    // 1) 문두 금지 표현('이는 ') 제거
    text = text.replace(/^이는\s+/, '');

    // 2) 3단 필터 기반 '-고'/'-며' 정밀 쉼표 보정 (비연결어미·밀착 병렬구 보호 + 중복 쉼표 방지)
    text = normalizeGoMyeoComma(text);

    // 3) 중간 절 종결형 쉼표('다져 감, ') → 마침표 문장 분리 (순수 명사+쉼표는 보호)
    if (findMidClauseEnding(text)) {
      text = text.replace(RECORD_GUARDRAILS_2026.midClauseEndingRegex, (match) => {
        const token = match.replace(/,\s+$/, '').trim();
        const lastWord = token.split(/\s+/).pop() || '';
        if (NON_PREDICATE_NOUN_SET.has(lastWord)) return match;
        return match.replace(/,\s+$/, '. ');
      });
    }

    // 4) 명시적 치환 사전 기반 겹말·AI 번역투 정제
    Object.keys(REDUNDANT_REPLACE_MAP).forEach((bad) => {
      if (text.includes(bad)) {
        text = text.split(bad).join(REDUNDANT_REPLACE_MAP[bad]);
      }
    });

    text = text.replace(/\s+/g, ' ').trim();
    if (text && !/[.!?]$/.test(text) && isValidEumseumEnding(`${text}.`)) {
      text = `${text}.`;
    }
    return text;
  }

  global.WritingRules = Object.freeze({
    SUBJECTS_BY_GRADE,
    INTEGRATED_2022_DOMAINS,
    CURRICULUM_2022,
    FORBIDDEN_2026,
    CAUTION_TERMS_2026,
    SUBJECT_BANNED_WORDS,
    SUBJECT_BANNED_EXCEPTIONS,
    STIGMA_WORDS,
    STIGMA_TO_GROWTH_MAP,
    HALLUCINATION_ROLES,
    REDUNDANT_REPLACE_MAP,
    REDUNDANT_PHRASES,
    SUBJECT_LENGTH_BOUNDS,
    NARRATIVE_DENSITY_RULES,
    BEHAVIOR_LENGTH_BOUNDS,
    BEHAVIOR_DENSITY_RULES,
    MODE_LENGTH_GUIDES,
    MEMO_STOPWORDS,
    EUMSEUM_ENDINGS,
    SINGLE_CHAR_EUMSEUM_ENDINGS,
    NON_PREDICATE_M_NOUNS,
    NON_CONNECTIVE_GO_WORDS,
    TIGHT_PARALLEL_GO_PAIRS,
    TEACHER_VERB_BANK,
    LEVEL_SEMANTICS_BY_MODE,
    CREATIVE_2022_AREAS,
    BEHAVIOR_DOMAIN_PRESETS,
    BEHAVIOR_DEFAULT_ITEMS,
    SENTENCE_CONNECTION_RULES,
    RECORD_GUARDRAILS_2026,
    hasEumseumJongseong,
    isValidEumseumEnding,
    normalizeGoMyeoComma,
    getSubjectsForGrade,
    getDomainsForSubjectAndGrade,
    findSubjectBannedWords,
    findHallucinationRoles,
    findMidClauseEnding,
    getGrowthAlternative,
    getTeacherVerbs,
    getCreativeAreaSpec,
    getBehaviorDomainPresets,
    getLengthBoundsForMode,
    getLevelSemanticLabel,
    getSentenceGroupingSpec,
    buildGradeAndLevelGuidance,
    polishTeacherNarrative
  });
})(window);
