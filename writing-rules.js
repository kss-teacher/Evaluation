/**
 * 초등 수행평가·창체·행발 한국어 규칙 및 교육과정 상수 모음 (writing-rules.js)
 * - 화면·흐름 제어(index.html) 및 교정 엔진(repair-engine.js)과 분리된 규칙/기준 상수 저장소
 */
(function (global) {
  'use strict';

  const SUBJECTS_BY_GRADE = Object.freeze({
    '1-2': ['국어', '수학', '바른 생활', '슬기로운 생활', '즐거운 생활'],
    '3-4': ['국어', '사회', '도덕', '수학', '과학', '실과', '체육', '음악', '미술', '영어'],
    '5-6': ['국어', '사회', '도덕', '수학', '과학', '실과', '체육', '음악', '미술', '영어']
  });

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
    '바른 생활': {
      '1-2': ['나를 알고 지키기', '서로 존중하며 살아가기', '함께 어울려 살아가기']
    },
    '슬기로운 생활': {
      '1-2': ['우리 주변 탐색하기', '궁금한 점 해결하기', '생활 속 문제 풀기']
    },
    '즐거운 생활': {
      '1-2': ['몸과 마음 표현하기', '놀이와 예술 즐기기', '함께 나누는 즐거움']
    },
    '사회': {
      '3-4': ['우리가 살아가는 곳', '이동과 의사소통 수단', '경제생활과 바람직한 선택', '사회의 변화와 다양성'],
      '5-6': ['국토와 우리 생활', '인권과 정의가 살아 숨 쉬는 사회', '우리 경제의 성장과 발전', '세계 여러 나라의 자연과 문화']
    },
    '도덕': {
      '3-4': ['자신과의 관계', '타인과의 관계', '사회·공동체와의 관계', '자연과의 관계'],
      '5-6': ['자신과의 관계', '타인과의 관계', '사회·공동체와의 관계', '자연과의 관계']
    },
    '과학': {
      '3-4': ['과학 탐구와 생활', '물질과 에너지', '생명과 지구'],
      '5-6': ['과학 탐구와 생활', '물질과 에너지', '생명과 지구']
    },
    '실과': {
      '5-6': ['나와 가정생활', '생활과 기술', '지속가능한 미래와 기술']
    },
    '체육': {
      '3-4': ['건강', '도전', '경쟁', '표현', '안전'],
      '5-6': ['건강', '도전', '경쟁', '표현', '안전']
    },
    '음악': {
      '3-4': ['연주', '감상', '생활화'],
      '5-6': ['연주', '감상', '생활화']
    },
    '미술': {
      '3-4': ['체험', '표현', '감상'],
      '5-6': ['체험', '표현', '감상']
    },
    '영어': {
      '3-4': ['듣기', '말하기', '읽기', '쓰기'],
      '5-6': ['듣기', '말하기', '읽기', '쓰기']
    }
  });

  const FORBIDDEN_2026 = Object.freeze([
    '영재', '발명', '천재', '수재', '신동'
  ]);

  const SUBJECT_BANNED_WORDS = Object.freeze([
    '성취', '평가', '학생'
  ]);

  const STIGMA_WORDS = Object.freeze([
    '산만함', '부진함', '열등함', '무기력함', '문제행동'
  ]);

  const HALLUCINATION_ROLES = Object.freeze([
    '학급회장', '부회장', '상장', '수상', '대표'
  ]);

  const REDUNDANT_PHRASES = Object.freeze([
    '다양한 여러',
    '여러 다양한',
    '정확하게 바르게',
    '적극적으로 열심히',
    '충분히 잘',
    '하는 모습을 보임',
    '경향이 있음'
  ]);

  const NARRATIVE_DENSITY_RULES = Object.freeze({
    compact: { label: '간결', maxChars: 110, desc: '핵심 관찰과 성장을 짧고 간명하게 정리' },
    standard: { label: '표준', maxChars: 135, desc: '활동 맥락과 배움·성장을 균형 있게 서술' },
    detailed: { label: '상세', maxChars: 170, desc: '구체적 활동 과정과 변화 모습을 풍부하게 서술' }
  });

  const MEMO_STOPWORDS = Object.freeze([
    '학생', '활동', '수업', '시간', '모습', '부분', '정도', '내용',
    '항목', '평가', '성취', '기준', '결과', '경우', '관련', '참여',
    '노력', '이해', '표현', '작성', '확인', '연습', '학습', '진행'
  ]);

  const EUMSEUM_ENDINGS = Object.freeze([
    '함', '임', '음', '짐', '됨', '봄', '감', '옴', '냄', '씀',
    '읽음', '보임', '지님', '나감', '참여함', '노력함', '수행함',
    '여김', '익힘', '나타냄', '드러냄'
  ]);

  const CREATIVE_DEFAULTS = Object.freeze({
    clubName: '창의탐구동아리',
    clubActivityDesc: '주제 탐구 및 협력 활동 참여',
    autonomyLevels: ['적극 참여', '성실 참여', '참여'],
    careerLevels: ['적극 탐색', '성실 탐색', '탐색'],
    behaviorChips: ['협동심', '배려', '책임감', '성실성', '정직', '자기주도성'],
    growthTypes: ['없음', '태도 변화', '관계 개선', '자기주도 성장', '학습 습관 형성']
  });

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
    return [...(bySub[band] || bySub['3-4'] || bySub['1-2'] || [])];
  }

  global.WritingRules = Object.freeze({
    SUBJECTS_BY_GRADE,
    CURRICULUM_2022,
    FORBIDDEN_2026,
    SUBJECT_BANNED_WORDS,
    STIGMA_WORDS,
    HALLUCINATION_ROLES,
    REDUNDANT_PHRASES,
    NARRATIVE_DENSITY_RULES,
    MEMO_STOPWORDS,
    EUMSEUM_ENDINGS,
    CREATIVE_DEFAULTS,
    getSubjectsForGrade,
    getDomainsForSubjectAndGrade
  });
})(window);
