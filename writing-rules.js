/**
 * 초등 수행평가·창체·행발 한국어 규칙 및 교육과정 상수 모음 (writing-rules.js)
 * - 기준: 2022 개정 초등학교 교육과정(1~6학년 전 학년 적용) & 2026학년도 초등학교 학교생활기록부 기재요령
 * - 역할: 화면·흐름 제어(index.html), 생성 엔진(ai-engine.js), 교정 엔진(repair-engine.js)이 공통 참조하는 단일 규칙 저장소(SSOT)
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

  // 2022 개정 1~2학년 통합교과 대주제 영역
  const INTEGRATED_2022_DOMAINS = Object.freeze([
    '우리는 누구일까', '어디서 살까', '지금 무엇을 할까', '무엇을 하며 살까',
    '자연과 함께', '생각을 넓히며', '기억을 담으며', '세상을 향해'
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
    '즐거운 생활': { '1-2': INTEGRATED_2022_DOMAINS }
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
  const HALLUCINATION_ROLES = Object.freeze([
    '학급회장', '학급부회장', '전교회장', '전교부회장', '반장', '부반장',
    '상장', '수상', '표창', '대상', '최우수상', '우수상', '장려상', '모둠장', '팀장'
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
  // 5. 초등학교 권장 분량 기준 (하한 80자 / 기본값 100자 / 상한 120자, ±10자 경고 완충)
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

  const MODE_LENGTH_GUIDES = Object.freeze({
    subject: {
      recommendedMin: 80,
      recommendedDefault: 100,
      recommendedMax: 120,
      warnBuffer: 10,
      isSystemLimit: false,
      note: '교과 서술 권장 기준: 하한 80자 · 기본값 100자 · 상한 120자 (±10자 경고 완충)'
    },
    creative_auto_club: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10, isSystemLimit: false, note: '창체(자율·동아리) 권장 기준: 80~120자 (±10자 경고 완충)' },
    creative_career: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10, isSystemLimit: false, note: '창체(진로) 권장 기준: 80~120자 (±10자 경고 완충)' },
    behavior: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10, isSystemLimit: false, note: '행동특성·종합의견 권장 기준: 80~120자 (±10자 경고 완충)' }
  });

  // =========================================================================
  // 6. 한국어 구문·어미 통제 및 교사 관찰 서술어 변주 풀
  // =========================================================================
  const MEMO_STOPWORDS = Object.freeze([
    '학생', '활동', '수업', '시간', '모습', '부분', '정도', '내용',
    '항목', '평가', '성취', '기준', '결과', '경우', '관련', '참여',
    '노력', '이해', '표현', '작성', '확인', '연습', '학습', '진행'
  ]);

  // 자연스러운 초등 담임교사 명사형 종결 어미(음슴체) 확장
  const EUMSEUM_ENDINGS = Object.freeze([
    '함', '임', '음', '짐', '됨', '봄', '감', '옴', '냄', '씀',
    '읽음', '보임', '지님', '나감', '이룸', '키움', '갖춤', '배움', '세움',
    '돋보임', '기대됨', '뛰어남', '우수함', '두드러짐', '알아냄',
    '참여함', '노력함', '수행함', '여김', '익힘', '나타냄', '드러냄',
    '해결함', '탐구함', '실천함', '표현함', '협력함', '소통함', '경청함'
  ]);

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
    '행발': ['또래를 배려하며 원만한 교우 관계를 형성함', '스스로 할 일을 계획하고 성실히 실천함', '어려운 과제에도 포기하지 않고 도전하는 태도가 돋보임']
  });

  const CREATIVE_DEFAULTS = Object.freeze({
    clubName: '창의탐구동아리',
    clubActivityDesc: '주제 탐구 및 협력 활동 참여',
    autonomyLevels: ['적극 참여', '성실 참여', '참여'],
    careerLevels: ['적극 탐색', '성실 탐색', '탐색'],
    behaviorChips: ['협동심', '배려', '책임감', '성실성', '정직', '자기주도성'],
    growthTypes: ['없음', '태도 변화', '관계 개선', '자기주도 성장', '학습 습관 형성']
  });

  // =========================================================================
  // 6-2. 문장 수·연결 방식 규칙 (1~3문장 '~고, ~며' / 4문장 2+2 / 5문장 3+2 / 6+문장 3+3)
  // =========================================================================
  const SENTENCE_CONNECTION_RULES = Object.freeze({
    shortChainMaxSentences: 3,
    shortChainConnectors: Object.freeze(['~고,', '~며']),
    groupingByCount: Object.freeze({
      4: Object.freeze([2, 2]),
      5: Object.freeze([3, 2]),
      6: Object.freeze([3, 3])
    }),
    defaultLongGroup: Object.freeze([3, 3]),
    guidanceByGradeBand: Object.freeze({
      '1-2': '1~2학년 저학년군: 구체적 감각·활동·기초 습관 중심의 쉽고 따뜻한 교사 관찰 언어 사용',
      '3-4': '3~4학년 중학년군: 활동 과정과 이해·표현의 연결, 모둠 협력 모습을 균형 있게 서술',
      '5-6': '5~6학년 고학년군: 탐구 과정·근거 활용·자기주도적 역할 수행과 성장 맥락을 자연스럽게 서술'
    }),
    guidanceByLevel: Object.freeze({
      '상': '성취수준 상: 핵심 내용의 안정적 이해·적용과 심화·확장 모습을 강조',
      '중': '성취수준 중: 주요 학습 내용 이해와 활동 수행의 꾸준함을 균형 있게 서술',
      '성장': '성취수준 성장: 배워 가는 과정에서의 긍정적 변화와 시도·노력을 중심으로 서술',
      '지원': '성취수준 지원: 구체적 안내·도움 속에서의 참여와 기초 다지기 과정을 비난 없이 성장 언어로 서술'
    })
  });

  // 구문 통제 정규식 및 2026 기재요령 가드레일 (index.html & repair-engine.js 공용 SSOT)
  // 5-1단계: '모음,', '자음,', '도움,', '어려움,', '사물함,' 등 일반 명사+쉼표 오탐 원천 차단
  //          실제 용언 명사형 종결 어미(~함, ~됨, ~보임, ~나감, ~읽음, ~다져 감 등)+쉼표만 정밀 탐지
  const RECORD_GUARDRAILS_2026 = Object.freeze({
    awardAndInstitutionTerms: CAUTION_TERMS_2026,
    forbiddenSymbolsRegex: /[①-⑮★☆♥♡※◆◇■□●○▲△▶▷☞☎]/,
    midClauseEndingRegex: /(?:[가-힣]{1,3}\s+(?:감|함|임|됨|봄|옴|냄|씀)|(?!(?:사물함|보관함|우편함|교구함|준비물함|도서함|포함),)[가-힣]*(?:[가-힣]함|[가-힣]됨|나감|보임|지님|읽음|여김|익힘|이룸|갖춤|돋보임|기대됨|뛰어남|우수함|두드러짐|알아냄|나타냄|드러냄|있음|없음|높음|낮음|많음|적음|좋음|깊음|넓음|바름|다름|같음)),\s+/,
    validEndNoDotRegex: new RegExp(`[가-힣](?:${EUMSEUM_ENDINGS.join('|')})$`),
    validEndWithDotRegex: new RegExp(`[가-힣](?:${EUMSEUM_ENDINGS.join('|')})\\.$`),
    pastTenseEndingRegex: /(?:이었음|였음|했음|되었음|보였음|나타냈음)(?:[.,\s]|$)/,
    politeEndingRegex: /(?:합니다|습니다|해요|이에요|예요|입니다)(?:[.!?\s]|$)/,
    negativePhraseRegex: /(?:못함|부족함|미흡함)/,
    duplicateGoRegex: /고,\s*[^.]+고,/
  });

  // =========================================================================
  // 7. 공용 도우미 함수
  // =========================================================================
  function getSubjectsForGrade(gradeNum) {
    const g = Number(gradeNum) || 1;
    if (g <= 2) return [...SUBJECTS_BY_GRADE['1-2']];
    if (g <= 4) return [...SUBJECTS_BY_GRADE['3-4']];
    return [...SUBJECTS_BY_GRADE['5-6']];
  }

  function getDomainsForSubjectAndGrade(subject, gradeNum) {
    const g = Number(gradeNum) || 1;
    const band = g <= 2 ? '1-2' : g <= 4 ? '3-4' : '5-6';
    const bySub = CURRICULUM_2022[subject];
    if (!bySub) return [];
    const domains = bySub[band] || bySub['3-4'] || bySub['5-6'] || bySub['1-2'] || [];
    return [...domains];
  }

  /**
   * 교과 세특 금지어 검사 (자기평가·동료평가 등 허용 복합어 오탐 방지)
   */
  function findSubjectBannedWords(text) {
    let masked = String(text || '');
    SUBJECT_BANNED_EXCEPTIONS.forEach((allowed) => {
      masked = masked.split(allowed).join(' ');
    });
    return SUBJECT_BANNED_WORDS.filter((word) => masked.includes(word));
  }

  /**
   * 문장 중간 절 종결형+쉼표('~함, ', '~다져 감, ') 정밀 탐지
   * - 일반 명사('모음,', '자음,', '도움,', '사물함,' 등)는 오탐하지 않음
   */
  function findMidClauseEnding(text) {
    const src = String(text || '').trim();
    if (!src) return null;
    return src.match(RECORD_GUARDRAILS_2026.midClauseEndingRegex);
  }

  /**
   * 낙인어에 대한 성장 지향 순화 표현 조회
   */
  function getGrowthAlternative(stigmaWord) {
    return STIGMA_TO_GROWTH_MAP[stigmaWord] || '';
  }

  /**
   * 교과·모드별 추천 교사 관찰 서술어 목록 반환
   */
  function getTeacherVerbs(subjectOrMode) {
    if (TEACHER_VERB_BANK[subjectOrMode]) {
      return [...TEACHER_VERB_BANK[subjectOrMode]];
    }
    if (subjectOrMode === '바른 생활' || subjectOrMode === '슬기로운 생활' || subjectOrMode === '즐거운 생활') {
      return [...TEACHER_VERB_BANK['통합교과']];
    }
    if (subjectOrMode === 'creative_auto_club' || subjectOrMode === 'creative_career') {
      return [...TEACHER_VERB_BANK['창체']];
    }
    if (subjectOrMode === 'behavior') {
      return [...TEACHER_VERB_BANK['행발']];
    }
    return [...TEACHER_VERB_BANK['창체']];
  }

  /**
   * 문장 수에 따른 묶음 구조([2,2], [3,2], [3,3]) 및 연결 방식 가이드 반환
   * - 1~3문장: '~고, ~며' 연결 권장
   * - 4문장: 2+2 묶음 연결
   * - 5문장: 3+2 묶음 연결
   * - 6문장 이상: 3+3 묶음 연결
   */
  function getSentenceGroupingSpec(sentenceCount) {
    const n = Math.max(1, Number(sentenceCount) || 1);
    if (n <= SENTENCE_CONNECTION_RULES.shortChainMaxSentences) {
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
        label: '4문장 (2 + 2 연결)',
        guide: '4문장을 앞 2문장 + 뒤 2문장(2+2) 흐름으로 묶어 자연스럽게 연결'
      };
    }
    if (n === 5) {
      return {
        sentenceCount: 5,
        mode: 'grouped_3_2',
        groups: [3, 2],
        label: '5문장 (3 + 2 연결)',
        guide: '5문장을 앞 3문장 + 뒤 2문장(3+2) 흐름으로 묶어 자연스럽게 연결'
      };
    }
    return {
      sentenceCount: n,
      mode: 'grouped_3_3',
      groups: [3, 3],
      label: `${n}문장 (3 + 3 연결)`,
      guide: '6문장 이상이므로 앞 3문장 + 뒤 3문장(3+3) 중심으로 호흡을 나누어 연결'
    };
  }

  /**
   * 학년군 및 성취수준별 교사 서술 가이드 문자열 생성
   */
  function buildGradeAndLevelGuidance(gradeNum, levelValue) {
    const g = Number(gradeNum) || 3;
    const band = g <= 2 ? '1-2' : g <= 4 ? '3-4' : '5-6';
    const normLvl = String(levelValue || '').trim() === '하' ? '성장' : String(levelValue || '').trim();
    const lines = [];
    if (SENTENCE_CONNECTION_RULES.guidanceByGradeBand[band]) {
      lines.push(SENTENCE_CONNECTION_RULES.guidanceByGradeBand[band]);
    }
    if (normLvl && SENTENCE_CONNECTION_RULES.guidanceByLevel[normLvl]) {
      lines.push(SENTENCE_CONNECTION_RULES.guidanceByLevel[normLvl]);
    }
    return lines.join(' / ');
  }

  /**
   * 생성된 평가문 구문·겹말 정제 도우미
   * - 1단계 수정: 관찰 근거 없는 상투적 자동 생성 제거 (빈 입력 시 빈 문자열 반환)
   * - 1단계 수정: 명시적 치환 사전(REDUNDANT_REPLACE_MAP)으로 문장 훼손 방지
   */
  function polishTeacherNarrative(rawText, options = {}) {
    let text = String(rawText || '').trim();
    if (!text) return '';

    // 1) 문두 금지 표현('이는 ') 제거
    text = text.replace(/^이는\s+/, '');

    // 2) '-고' 또는 '-며' 뒤에 이어지는 절 연결 시 쉼표(,)가 빠진 경우 자연스럽게 보완 (중복 쉼표 방지)
    text = text.replace(/([가-힣]{1,6}(?:고|며))(?!,)\s+(?=[가-힣]{2,})/g, (match, conn, offset, fullStr) => {
      const prevChar = offset > 0 ? fullStr[offset - 1] : '';
      if (prevChar === ',') return match;
      return `${conn}, `;
    });
    text = text.replace(/,\s*,+/g, ', ');

    // 3) 중간 절 종결형 쉼표('다져 감, ') → 마침표 문장 분리
    text = text.replace(RECORD_GUARDRAILS_2026.midClauseEndingRegex, (match) => match.replace(/,\s+$/, '. '));

    // 4) 명시적 치환 사전 기반 겹말·AI 번역투 정제
    Object.keys(REDUNDANT_REPLACE_MAP).forEach((bad) => {
      if (text.includes(bad)) {
        text = text.split(bad).join(REDUNDANT_REPLACE_MAP[bad]);
      }
    });

    text = text.replace(/\s+/g, ' ').trim();
    if (text && !/[.!?]$/.test(text) && RECORD_GUARDRAILS_2026.validEndNoDotRegex.test(text)) {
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
    MODE_LENGTH_GUIDES,
    MEMO_STOPWORDS,
    EUMSEUM_ENDINGS,
    TEACHER_VERB_BANK,
    CREATIVE_DEFAULTS,
    SENTENCE_CONNECTION_RULES,
    RECORD_GUARDRAILS_2026,
    getSubjectsForGrade,
    getDomainsForSubjectAndGrade,
    findSubjectBannedWords,
    findMidClauseEnding,
    getGrowthAlternative,
    getTeacherVerbs,
    getSentenceGroupingSpec,
    buildGradeAndLevelGuidance,
    polishTeacherNarrative
  });
})(window);
