/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - AI 생성 및 6중 검증 엔진 (ai-engine.js)
 *
 * [역할]
 * - writing-rules.js(SSOT) 기반 6중 검증기(runSixGuards) 및 전체 재검증(revalidateAllTab2Rows)
 * - 2022 개정 교육과정·2026 기재요령·교사 서술어 변주 풀·성장 순화 가이드 동적 프롬프트 조립
 * - 교과 · 창의적 체험활동(자율·자치 / 동아리 / 진로) · 행동특성·종합의견(기본 220자 · 180~280자 · 3~4문장) 일원화 지원
 * - 창체·행발 빈칸(미참여·미관찰) 셀 자동 제외 프롬프트 및 입력 요약 조립
 * - 메모 내 '[지시: 내용]' 대괄호 AI 작성 지침 분리 및 6중 검증 키워드 오탐 제외
 * - 학급 유사도 정밀 계산, 확정 오타 7종·중복 부호·타 학생 성명(3글자 이상) 혼입 차단
 * - 학생별 순차 AI 일괄 생성 루프(runBatchGeneration) 및 응답 정제(extractCleanNarrative)
 */
(function (global) {
  'use strict';

  const NON_EVAL_ITEM_NAMES = new Set([
    '번호', '이름', '학년', '반', '개별고정활동', '개별고정활동_메모', '자동배정개수', '종합관찰메모',
    '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시',
    '자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명',
    '진로 흥미·특기', '진로 활동', '진로 역할·메모',
    '구체적 행동 사례', '성장·변화 유형', '성장·변화 메모'
  ]);

  function getWC() {
    return global.WorkspaceCommon || null;
  }

  function calcNeisBytesLocal(text) {
    const wc = getWC();
    if (wc && typeof wc.calcNeisBytes === 'function') {
      return wc.calcNeisBytes(text);
    }
    const s = String(text || '');
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
      bytes += s.charCodeAt(i) <= 0x7f ? 1 : 3;
    }
    return bytes;
  }

  // =========================================================================
  // 1. writing-rules.js (SSOT) 동적 참조 및 안전 폴백
  // =========================================================================
  function getRules() {
    const WR = global.WritingRules || {};
    const eumseum = WR.EUMSEUM_ENDINGS || ['함', '임', '음', '짐', '됨', '봄', '감', '옴', '냄', '씀'];
    const guardrails = WR.RECORD_GUARDRAILS_2026 || {
      awardAndInstitutionTerms: WR.CAUTION_TERMS_2026 || ['수상', '상장', '인증시험', '영재교육원', '영재학급'],
      forbiddenSymbolsRegex: /[①-⑮★☆♥♡※◆◇■□●○▲△▶▷☞☎]/,
      midClauseEndingRegex: /[가-힣](?:음|함|임|감|됨),\s/,
      validEndWithDotRegex: new RegExp(`[가-힣](?:${eumseum.join('|')})\\.$`),
      pastTenseEndingRegex: /(?:이었음|였음|했음|되었음)(?:[.,\s]|$)/,
      politeEndingRegex: /(?:합니다|습니다|해요|이에요|예요|입니다)(?:[.!?\s]|$)/,
      negativePhraseRegex: /(?:못함|부족함|미흡함)/,
      duplicateGoRegex: /고,\s*[^.]+고,/
    };

    return {
      WR,
      FORBIDDEN_2026: WR.FORBIDDEN_2026 || ['영재', '발명', '천재', '수재', '신동'],
      SUBJECT_BANNED_WORDS: WR.SUBJECT_BANNED_WORDS || ['성취', '평가', '학생'],
      SUBJECT_BANNED_EXCEPTIONS: WR.SUBJECT_BANNED_EXCEPTIONS || ['자기평가', '동료평가'],
      STIGMA_WORDS: WR.STIGMA_WORDS || ['산만함', '부진함', '열등함', '무기력함', '문제행동'],
      HALLUCINATION_ROLES: WR.HALLUCINATION_ROLES || ['학급회장', '부회장', '상장', '수상', '표창', '최우수상', '우수상', '장려상'],
      REDUNDANT_PHRASES: WR.REDUNDANT_PHRASES || [
        '다양한 여러', '여러 다양한', '정확하게 바르게',
        '적극적으로 열심히', '충분히 잘', '하는 모습을 보임'
      ],
      LENGTH_BOUNDS: WR.SUBJECT_LENGTH_BOUNDS || {
        minChars: 80,
        defaultChars: 100,
        maxChars: 120,
        warnBuffer: 10,
        warnMinChars: 70,
        warnMaxChars: 130
      },
      DENSITY_RULES: WR.NARRATIVE_DENSITY_RULES || {
        compact: { label: '간결', minChars: 80, defaultChars: 100, maxChars: 110, warnBuffer: 10 },
        standard: { label: '표준', minChars: 80, defaultChars: 100, maxChars: 120, warnBuffer: 10 },
        detailed: { label: '상세', minChars: 80, defaultChars: 100, maxChars: 120, warnBuffer: 10 }
      },
      BEHAVIOR_LENGTH_BOUNDS: WR.BEHAVIOR_LENGTH_BOUNDS || {
        minChars: 180,
        defaultChars: 220,
        maxChars: 280,
        warnBuffer: 20,
        warnMinChars: 160,
        warnMaxChars: 300,
        minSentences: 3,
        maxSentences: 4
      },
      BEHAVIOR_DENSITY_RULES: WR.BEHAVIOR_DENSITY_RULES || {
        compact: { label: '간결', minChars: 150, defaultChars: 180, maxChars: 220, warnBuffer: 20, minSentences: 2, maxSentences: 3 },
        standard: { label: '표준', minChars: 180, defaultChars: 220, maxChars: 280, warnBuffer: 20, minSentences: 3, maxSentences: 4 },
        detailed: { label: '상세', minChars: 220, defaultChars: 260, maxChars: 320, warnBuffer: 20, minSentences: 3, maxSentences: 4 }
      },
      MODE_LENGTH_GUIDES: WR.MODE_LENGTH_GUIDES || {
        subject: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10 },
        creative: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10 },
        creative_auto_club: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10 },
        creative_career: { recommendedMin: 80, recommendedDefault: 100, recommendedMax: 120, warnBuffer: 10 },
        behavior: { recommendedMin: 180, recommendedDefault: 220, recommendedMax: 280, warnBuffer: 20, minSentences: 3, maxSentences: 4 }
      },
      MEMO_STOPWORDS: new Set(WR.MEMO_STOPWORDS || ['학생', '활동', '수업', '참여', '노력']),
      GUARDRAILS_2026: guardrails
    };
  }

  // 100% 확정 오타 7종 사전 (표준어에 존재하지 않는 명백한 오타만 포함)
  const DEFINITE_TYPO_MAP = Object.freeze({
    '역활': '역할',
    '되요': '돼요',
    '않됨': '안 됨',
    '어떻해': '어떻게',
    '문안하': '무난하',
    '금새': '금세',
    '몇일': '며칠'
  });

  const DUPLICATE_PUNCT_OR_SPACE_RE = /\s{2,}|\.\.+|,,+|\.,|,\./;

  // =========================================================================
  // 2. 모드 정규화 · 메모 · 활동 · 문장 설계 · 유사도 유틸리티
  // =========================================================================
  function normalizeWorkspaceMode(rawMode) {
    const wc = getWC();
    if (wc && typeof wc.normalizeWorkspaceMode === 'function') {
      return wc.normalizeWorkspaceMode(rawMode);
    }
    const m = String(rawMode || 'subject').trim();
    if (m === 'creative' || m === 'creative_auto_club' || m === 'creative_career') return 'creative';
    if (m === 'behavior') return 'behavior';
    return 'subject';
  }

  function inferCreativeArea(meta) {
    const wc = getWC();
    if (wc && typeof wc.inferCreativeArea === 'function') {
      return wc.inferCreativeArea(meta);
    }
    const m = meta || {};
    if (m.creativeArea === 'autonomy' || m.creativeArea === 'club' || m.creativeArea === 'career') {
      return m.creativeArea;
    }
    if (m.mode === 'creative_career') return 'career';
    return 'autonomy';
  }

  function normalizeLevelVal(rawLvl) {
    const wc = getWC();
    if (wc && typeof wc.normalizeLevelVal === 'function') {
      return wc.normalizeLevelVal(rawLvl);
    }
    const s = String(rawLvl == null ? '' : rawLvl).trim();
    return s === '하' ? '성장' : s;
  }

  function defaultGetItemMemo(row, itemName) {
    const wc = getWC();
    if (wc && typeof wc.getItemMemo === 'function') {
      return wc.getItemMemo(row, itemName);
    }
    if (!row || !itemName) return '';
    const newKey = `${itemName}_메모`;
    if (Object.prototype.hasOwnProperty.call(row, newKey)) {
      return String(row[newKey] == null ? '' : row[newKey]);
    }
    const legacyKey = `메모(${itemName})`;
    return String(row[legacyKey] == null ? '' : row[legacyKey]);
  }

  function isNonEvalMetaName(name) {
    const wc = getWC();
    if (wc && typeof wc.isValidEvalItemName === 'function') {
      return !wc.isValidEvalItemName(name);
    }
    const s = String(name == null ? '' : name).trim();
    if (!s) return true;
    return NON_EVAL_ITEM_NAMES.has(s) ||
      /동기화/.test(s) || /_메모$/.test(s) || /^메모\(/.test(s);
  }

  function getCleanSubjectItems(meta) {
    const wc = getWC();
    if (wc && typeof wc.getEffectiveItems === 'function') {
      return wc.getEffectiveItems(meta);
    }
    const raw = (meta && Array.isArray(meta.items)) ? meta.items : [];
    const seen = new Set();
    return raw.filter((it) => {
      const n = String((it && it.name) || '').trim();
      if (!n || isNonEvalMetaName(n) || seen.has(n)) return false;
      seen.add(n);
      return true;
    });
  }

  /**
   * 메모 문자열에서 '[지시: 내용]' (또는 '[지시 내용]', '[지시] 내용') 구간만 AI 작성 지침으로 분리하고
   * 대괄호 바깥쪽 텍스트는 일반 관찰 메모(memoText)로 반환
   */
  function splitMemoAndDirectives(rawText) {
    const src = String(rawText == null ? '' : rawText).trim();
    if (!src) return { memoText: '', directives: [] };

    const directives = [];
    let remaining = src.replace(/\[\s*지시(?:\s*[:：]\s*|\s+)([^\]]+?)\s*\]/g, (_, body) => {
      const cleanDir = String(body || '').trim();
      if (cleanDir) directives.push(cleanDir);
      return ' ';
    });

    // 닫는 대괄호 없이 맨 앞에 '[지시] 내용' 형태로 적은 경우 하위 호환 처리
    const legacyPrefixMatch = remaining.match(/^\[\s*지시\s*\]\s*[:：]?\s*(.+)$/);
    if (legacyPrefixMatch) {
      const cleanDir = String(legacyPrefixMatch[1] || '').trim();
      if (cleanDir) directives.push(cleanDir);
      remaining = '';
    }

    const memoText = remaining.replace(/\s{2,}/g, ' ').trim();
    return {
      memoText,
      directives: Array.from(new Set(directives))
    };
  }

  /**
   * 학생 행 전체 메모 칸에서 '[지시: ...]' AI 작성 지침만 중복 없이 추출
   */
  function collectStudentDirectives(ws, r1) {
    const m = (ws && ws.meta) || {};
    const normMode = normalizeWorkspaceMode(m.mode);
    const out = new Set();
    if (!r1) return [];

    const pushFromRaw = (rawVal) => {
      const parsed = splitMemoAndDirectives(rawVal);
      parsed.directives.forEach((d) => out.add(d));
    };

    pushFromRaw(r1['종합관찰메모']);
    getCleanSubjectItems(m).forEach((it) => {
      pushFromRaw(defaultGetItemMemo(r1, it.name));
    });
    pushFromRaw(r1['개별고정활동_메모']);

    if (normMode !== 'subject') {
      ['자율·자치 역할·메모', '진로 역할·메모', '구체적 행동 사례', '성장·변화 메모'].forEach((k) => {
        pushFromRaw(r1[k]);
      });
    }

    return Array.from(out);
  }

  /**
   * 학생별 관찰 메모 수집 (전 모드 일원화 · '[지시: ...]' 제외 순수 관찰 사실만 수집)
   * - 교과 · 창체(자율·동아리·진로) · 행발 모두 가변 항목 중 실제 메모가 작성된 열만 수집 (빈칸 자동 제외)
   * - 개별고정활동_메모 및 종합관찰메모 전 모드 공통 수집
   */
  function defaultCollectStudentMemos(ws, r1) {
    const m = (ws && ws.meta) || {};
    const normMode = normalizeWorkspaceMode(m.mode);
    const out = [];
    if (!r1) return out;

    const itemSuffix = normMode === 'subject' ? '메모' : '관찰';
    getCleanSubjectItems(m).forEach((it) => {
      const { memoText } = splitMemoAndDirectives(defaultGetItemMemo(r1, it.name));
      if (memoText) out.push({ label: `${it.name} ${itemSuffix}`, text: memoText });
    });

    // 구버전 창체·행발 시트 하위 호환 폴백 (가변 항목 메모가 전혀 없을 때만 확인)
    if (normMode !== 'subject' && !out.length) {
      const legacyFields = [
        { key: '자율·자치 역할·메모', label: '자율·자치 역할·메모' },
        { key: '진로 역할·메모', label: '진로 역할·메모' },
        { key: '구체적 행동 사례', label: '구체적 행동 사례' },
        { key: '성장·변화 메모', label: '성장·변화 메모' }
      ];
      legacyFields.forEach((f) => {
        const { memoText } = splitMemoAndDirectives(r1[f.key]);
        if (memoText) out.push({ label: f.label, text: memoText });
      });
    }

    const { memoText: actMemo } = splitMemoAndDirectives(r1['개별고정활동_메모']);
    if (actMemo) {
      const actLabel = normMode === 'subject' ? '수업 활동 관찰 메모' : '체험·활동 관찰 메모';
      out.push({ label: actLabel, text: actMemo });
    }

    const { memoText: genMemo } = splitMemoAndDirectives(r1['종합관찰메모']);
    if (genMemo) out.push({ label: '종합관찰메모', text: genMemo });
    return out;
  }

  /**
   * 탭 2 입력 요약 및 AI 프롬프트용 [입력 요약] 생성 (전 모드 일원화)
   * - 창체·행발 모드에서는 수준과 메모가 모두 비어 있는 열(미참여·미관찰)을 완전히 제외
   * - options.semanticLevels === true 일 때 창체·행발의 '상·중·성장·지원'을 NEIS 안전 의미 서술어로 변환
   */
  function defaultBuildRowInputSummary(ws, r1, options = {}) {
    const { WR } = getRules();
    const m = (ws && ws.meta) || {};
    const normMode = normalizeWorkspaceMode(m.mode);
    const useSemanticLevels = Boolean(options && options.semanticLevels);
    if (!r1) return '';

    const cleanItems = getCleanSubjectItems(m);
    const parts = [];

    if (normMode === 'subject') {
      cleanItems.forEach((it) => {
        const lvl = normalizeLevelVal(r1[it.name]);
        const { memoText } = splitMemoAndDirectives(defaultGetItemMemo(r1, it.name));
        parts.push(`${it.name}:${lvl || '미입력'}${memoText ? `(${memoText})` : ''}`);
      });
    } else {
      // 창체 · 행발: 실제 입력된 항목(수준 또는 메모)만 추려서 조립 (빈칸 100% 자동 제외)
      cleanItems.forEach((it) => {
        const lvl = normalizeLevelVal(r1[it.name]);
        const { memoText } = splitMemoAndDirectives(defaultGetItemMemo(r1, it.name));
        if (!lvl && !memoText) return;

        const lvlText = (lvl && useSemanticLevels && typeof WR.getLevelSemanticLabel === 'function')
          ? WR.getLevelSemanticLabel(normMode, lvl)
          : lvl;

        if (lvlText && memoText) {
          parts.push(`${it.name}:${lvlText}(${memoText})`);
        } else if (memoText) {
          parts.push(`${it.name}(${memoText})`);
        } else if (lvlText) {
          parts.push(`${it.name}:${lvlText}`);
        }
      });

      // 구버전 시트 하위 호환 폴백
      if (!parts.length) {
        if (String(r1['자율·자치 활동'] || '').trim() || String(r1['자율·자치 역할·메모'] || '').trim()) {
          const { memoText: autoMemo } = splitMemoAndDirectives(r1['자율·자치 역할·메모']);
          const autoAct = String(r1['자율·자치 활동'] || '').trim();
          const autoLvl = String(r1['자율·자치 참여도'] || '').trim();
          parts.push(`자율·자치:${[autoAct, autoLvl, autoMemo].filter(Boolean).join(' ')}`);
        }
        if (String(r1['진로 흥미·특기'] || '').trim() || String(r1['진로 활동'] || '').trim() || String(r1['진로 역할·메모'] || '').trim()) {
          const { memoText: careerMemo } = splitMemoAndDirectives(r1['진로 역할·메모']);
          parts.push(`진로:${[r1['진로 흥미·특기'], r1['진로 활동'], careerMemo].map((x) => String(x || '').trim()).filter(Boolean).join(' ')}`);
        }
        if (String(r1['구체적 행동 사례'] || '').trim() || String(r1['성장·변화 메모'] || '').trim()) {
          const { memoText: behCase } = splitMemoAndDirectives(r1['구체적 행동 사례']);
          const { memoText: behGrow } = splitMemoAndDirectives(r1['성장·변화 메모']);
          parts.push(`행동관찰:${[behCase, behGrow].filter(Boolean).join(' / ')}`);
        }
      }
    }

    const fixedAct = String(r1['개별고정활동'] || '').trim();
    const { memoText: fixedActMemo } = splitMemoAndDirectives(r1['개별고정활동_메모']);
    if (fixedAct && !/^\(자동 배정/.test(fixedAct)) {
      parts.push(`활동:${fixedAct}${fixedActMemo ? `(${fixedActMemo})` : ''}`);
    } else if (fixedActMemo) {
      parts.push(`활동메모:${fixedActMemo}`);
    }

    const { memoText: genMemo } = splitMemoAndDirectives(r1['종합관찰메모']);
    if (genMemo) {
      parts.push(`종합:${genMemo}`);
    }

    return parts.length ? parts.join(' | ') : '관찰 기록 없음';
  }

  /**
   * 관찰 메모에서 고유 핵심어 추출 ('[지시: ...]' 제외 · 불용어·항목명 제외)
   */
  function extractMemoKeywords(memos, itemNames = []) {
    const { MEMO_STOPWORDS } = getRules();
    const itemTokens = new Set();
    (itemNames || []).forEach((n) => {
      String(n || '')
        .replace(/[^가-힣a-zA-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2)
        .forEach((w) => itemTokens.add(w));
    });

    const out = new Set();
    (memos || []).forEach((m) => {
      const { memoText } = splitMemoAndDirectives(m && m.text);
      if (!memoText) return;
      memoText
        .replace(/[^가-힣a-zA-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2)
        .forEach((w) => {
          const stem = w.replace(/(?:을|를|이|가|은|는|에|에서|으로|로|와|과|의|도|만|까지|부터|하며|하고|하여|해서|함|임|됨|음)$/, '');
          const cand = stem.length >= 2 ? stem : w;
          if (!MEMO_STOPWORDS.has(cand) && !itemTokens.has(cand)) {
            out.add(cand);
          }
        });
    });

    return Array.from(out).slice(0, 6);
  }

  /**
   * 모드 및 서술 밀도별 문장·글자수 설계도 계산
   * - 교과(subject) · 창체(creative): 하한 80자 / 기본 100자 / 상한 120자 (±10자 완충)
   * - 행동특성·종합의견(behavior): 하한 180자 / 기본 220자 / 상한 280자 (±20자 완충, 3~4문장)
   */
  function computeSentenceBlueprint(itemCount, totalMemoChars, density = 'standard', mode = 'subject') {
    const { WR, LENGTH_BOUNDS, DENSITY_RULES, BEHAVIOR_DENSITY_RULES } = getRules();
    const normMode = normalizeWorkspaceMode(mode);
    const count = Math.max(1, Number(itemCount) || 1);
    const chars = Math.max(0, Number(totalMemoChars) || 0);

    // 행동특성·종합의견(행특) 전용 설계도: 기본 220자 (180~280자, ±20자 완충, 3~4문장)
    if (normMode === 'behavior') {
      const rule = (typeof WR.getLengthBoundsForMode === 'function')
        ? WR.getLengthBoundsForMode('behavior', density)
        : (BEHAVIOR_DENSITY_RULES[density] || BEHAVIOR_DENSITY_RULES.standard);

      const minSentences = Number(rule.minSentences) || (density === 'compact' ? 2 : 3);
      const maxSentences = Number(rule.maxSentences) || (density === 'compact' ? 3 : 4);
      const sentences = density === 'compact'
        ? (chars >= 90 || count >= 4 ? 3 : 2)
        : (chars >= 140 || count >= 5 ? 4 : 3);
      const sentRangeText = minSentences !== maxSentences ? `${minSentences}~${maxSentences}` : `${sentences}`;

      const groupingSpec = typeof WR.getSentenceGroupingSpec === 'function'
        ? WR.getSentenceGroupingSpec(sentences)
        : {
            sentenceCount: sentences,
            mode: sentences <= 3 ? 'go_myeo_chain' : 'grouped_2_2',
            groups: sentences <= 3 ? [sentences] : [2, 2],
            label: sentences <= 3 ? `${sentRangeText}문장 ('~고, ~며' 자연 연결)` : '4문장 (2 + 2 묶음 연결)',
            guide: sentences <= 3
              ? "1~3문장 구간이므로 '-고' 뒤에 쉼표(,)를 붙여 '-고,' 형태로 이어 주고 '-며'와 함께 자연스럽게 연결하되 한 문장 내 '-고,' 중복은 피함"
              : '4문장을 앞 2문장 + 뒤 2문장 묶음으로 나누어 자연스럽게 연결'
          };

      const resolvedGroupingLabel = sentences === 4
        ? `${sentRangeText}문장 (2 + 2 의미 묶음 연결)`
        : `${sentRangeText}문장 ('~고, ~며' 자연 연결)`;
      const resolvedGroupingGuide = sentences === 4
        ? '총 3~4문장으로 구성하되 앞 2문장(기본 생활·학습 태도) + 뒤 2문장(교우 관계·성장 변화 및 기대)의 2+2 묶음 흐름으로 자연스럽게 연결'
        : groupingSpec.guide;

      return {
        mode: 'behavior',
        sentences,
        minSentences,
        maxSentences,
        groups: [...groupingSpec.groups],
        groupingMode: groupingSpec.mode,
        groupingLabel: resolvedGroupingLabel,
        groupingGuide: resolvedGroupingGuide,
        pattern: resolvedGroupingLabel,
        minChars: Number(rule.minChars) || 180,
        defaultChars: Number(rule.defaultChars) || 220,
        maxChars: Number(rule.maxChars) || 280,
        warnBuffer: Number(rule.warnBuffer) || 20,
        densityLabel: rule.label || density
      };
    }

    // 교과 · 창의적 체험활동 기존 설계도 (하한 80 / 기본 100 / 상한 120자, ±10자 완충)
    const rule = DENSITY_RULES[density] || DENSITY_RULES.standard;

    let sentences = 1;
    if (chars >= 180 || count >= 6) {
      sentences = 3;
    } else if (chars >= 65 || count >= 3) {
      sentences = 2;
    } else {
      sentences = 1;
    }

    const minSentences = sentences >= 3 ? 2 : 1;
    const maxSentences = sentences >= 3 ? 3 : 2;
    const sentRangeText = minSentences !== maxSentences ? `${minSentences}~${maxSentences}` : `${sentences}`;

    const groupingSpec = typeof WR.getSentenceGroupingSpec === 'function'
      ? WR.getSentenceGroupingSpec(sentences)
      : {
          sentenceCount: sentences,
          mode: sentences <= 3 ? 'go_myeo_chain' : (sentences === 4 ? 'grouped_2_2' : (sentences === 5 ? 'grouped_3_2' : 'grouped_3_3')),
          groups: sentences <= 3 ? [sentences] : (sentences === 4 ? [2, 2] : (sentences === 5 ? [3, 2] : [3, 3])),
          label: sentences <= 3 ? `${sentRangeText}문장 ('~고, ~며' 자연 연결)` : `${sentences}문장 묶음 연결`,
          guide: sentences <= 3
            ? "1~3문장 구간이므로 '-고' 뒤에 쉼표(,)를 붙여 '-고,' 형태로 이어 주고 '-며'와 함께 자연스럽게 연결하되 한 문장 내 '-고,' 중복은 피함"
            : `${sentences}문장을 의미 단락 묶음으로 나누어 자연스럽게 연결`
        };

    const resolvedGroupingLabel = sentences <= 3
      ? `${sentRangeText}문장 ('~고, ~며' 자연 연결)`
      : groupingSpec.label;

    const minChars = Number(rule.minChars || LENGTH_BOUNDS.minChars) || 80;
    const defaultChars = Number(rule.defaultChars || LENGTH_BOUNDS.defaultChars) || 100;
    const maxChars = Number(rule.maxChars || LENGTH_BOUNDS.maxChars) || 120;
    const warnBuffer = Number(rule.warnBuffer || LENGTH_BOUNDS.warnBuffer) || 10;

    return {
      mode: normMode,
      sentences,
      minSentences,
      maxSentences,
      groups: [...groupingSpec.groups],
      groupingMode: groupingSpec.mode,
      groupingLabel: resolvedGroupingLabel,
      groupingGuide: groupingSpec.guide,
      pattern: resolvedGroupingLabel,
      minChars,
      defaultChars,
      maxChars,
      warnBuffer,
      densityLabel: rule.label || density
    };
  }

  function assignActivitiesForStudent(meta, r1, idx) {
    const rawFixed = r1 && String(r1['개별고정활동'] || '').trim();
    if (rawFixed && !/^\(자동 배정/.test(rawFixed)) {
      const parsedFixed = Array.from(new Set(
        rawFixed
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s && !/^\(자동 배정/.test(s))
      ));
      if (parsedFixed.length > 0) {
        return parsedFixed;
      }
    }

    const pool = (meta && Array.isArray(meta.activities))
      ? Array.from(new Set(meta.activities.map((a) => String(a || '').trim()).filter(Boolean)))
      : [];
    if (!pool.length) return [];

    // 학생별 자동배정개수(1 ~ pool.length)에 따라 중복 없는 균등 분산 배정
    const rawCount = Number((r1 && r1['자동배정개수']) || (meta && meta.defaultAutoAssignCount) || 1);
    const count = Math.max(1, Math.min(pool.length, Number.isFinite(rawCount) ? Math.floor(rawCount) : 1));

    if (count === 1) {
      return [pool[idx % pool.length]];
    }

    const poolLen = pool.length;
    const baseOffset = idx * count;
    const phaseShift = (poolLen % count === 0) ? Math.floor(baseOffset / poolLen) : 0;
    const startIdx = (baseOffset + phaseShift) % poolLen;

    const picked = [];
    for (let k = 0; k < count; k++) {
      picked.push(pool[(startIdx + k) % poolLen]);
    }
    return picked;
  }

  function normalizeForSimilarity(str) {
    return String(str || '')
      .replace(/[\s.,!?'"‘’“”()\[\]{}:;·~-]+/g, '')
      .trim();
  }

  function computeTextSimilarity(a, b) {
    const cleanA = normalizeForSimilarity(a);
    const cleanB = normalizeForSimilarity(b);
    if (!cleanA || !cleanB) return 0;
    if (cleanA === cleanB) return 1;
    if (cleanA.length < 2 || cleanB.length < 2) return 0;

    const setA = new Set();
    const setB = new Set();
    for (let i = 0; i < cleanA.length - 1; i++) setA.add(cleanA.slice(i, i + 2));
    for (let i = 0; i < cleanB.length - 1; i++) setB.add(cleanB.slice(i, i + 2));

    let inter = 0;
    setA.forEach((g) => { if (setB.has(g)) inter++; });
    const union = setA.size + setB.size - inter;
    return union ? inter / union : 0;
  }

  // =========================================================================
  // 3. 6중 검증기 (runSixGuards) & 전체 재검증 (revalidateAllTab2Rows)
  // =========================================================================
  function runSixGuards(ws, r1, text, spec = null, peerEntries = [], helpers = {}) {
    const {
      WR,
      FORBIDDEN_2026,
      SUBJECT_BANNED_WORDS,
      STIGMA_WORDS,
      HALLUCINATION_ROLES,
      REDUNDANT_PHRASES,
      LENGTH_BOUNDS,
      MODE_LENGTH_GUIDES,
      GUARDRAILS_2026
    } = getRules();

    const collectMemos = helpers.collectStudentMemos || defaultCollectStudentMemos;
    const buildSummary = helpers.buildRowInputSummary || defaultBuildRowInputSummary;

    const errors = [];
    const warnings = [];
    const t = String(text || '').trim();
    const m = (ws && ws.meta) || {};
    const normMode = normalizeWorkspaceMode(m.mode);

    if (!t) {
      return {
        status: 'fail',
        statusLabel: '대기',
        similarityLabel: '-',
        maxSim: 0,
        matchedPeerLabel: '',
        errors: ['문장이 비어 있음'],
        warnings: [],
        needsRetry: false,
        memoMissing: false,
        missingMemoTexts: [],
        activityMissing: false,
        missingActivities: [],
        sourceCopyHigh: false,
        issues: []
      };
    }

    // [A] 형식·어미·분량·메모 반영
    const isValidEnding = typeof WR.isValidEumseumEnding === 'function'
      ? WR.isValidEumseumEnding(t)
      : GUARDRAILS_2026.validEndWithDotRegex.test(t);
    if (!isValidEnding) errors.push('[A] 끝맺음 음슴체 미흡');
    if (GUARDRAILS_2026.politeEndingRegex && GUARDRAILS_2026.politeEndingRegex.test(t)) {
      errors.push('[A] 하십시오/해요체 혼입 감지');
    }
    if (GUARDRAILS_2026.forbiddenSymbolsRegex && GUARDRAILS_2026.forbiddenSymbolsRegex.test(t)) {
      warnings.push('[A] 기재 지양 특수기호 포함');
    }

    // [A] 100% 확정 오타 7종 및 기계적 중복 부호·공백 검수
    Object.keys(DEFINITE_TYPO_MAP).forEach((badWord) => {
      if (t.includes(badWord)) {
        warnings.push(`[A] 확정 오타 '${badWord}' → '${DEFINITE_TYPO_MAP[badWord]}' 수정 필요`);
      }
    });
    if (DUPLICATE_PUNCT_OR_SPACE_RE.test(t)) {
      warnings.push('[A] 중복 부호·공백 감지 (.. / ,, / 이중 공백 정리 필요)');
    }

    const memos = collectMemos(ws, r1);
    const rawBp = spec && spec.blueprint ? spec.blueprint : null;
    const cleanItems = getCleanSubjectItems(m);
    const bp = (normMode === 'behavior' && (!rawBp || rawBp.mode !== 'behavior'))
      ? computeSentenceBlueprint(
          Math.max(1, cleanItems.length),
          memos.reduce((acc, x) => acc + x.text.length, 0),
          m.narrativeDensity || 'standard',
          'behavior'
        )
      : rawBp;
    const modeGuide = MODE_LENGTH_GUIDES[m.mode] || MODE_LENGTH_GUIDES[normMode] || MODE_LENGTH_GUIDES.subject;
    const boundsByMode = (!bp && typeof WR.getLengthBoundsForMode === 'function')
      ? WR.getLengthBoundsForMode(normMode, m.narrativeDensity || 'standard')
      : null;
    const minChars = bp ? bp.minChars : (boundsByMode ? boundsByMode.minChars : (modeGuide.recommendedMin || LENGTH_BOUNDS.minChars || 80));
    const defaultChars = bp ? bp.defaultChars : (boundsByMode ? boundsByMode.defaultChars : (modeGuide.recommendedDefault || LENGTH_BOUNDS.defaultChars || 100));
    const maxChars = bp ? bp.maxChars : (boundsByMode ? boundsByMode.maxChars : (modeGuide.recommendedMax || LENGTH_BOUNDS.maxChars || 120));
    const warnBuffer = bp ? bp.warnBuffer : (boundsByMode ? boundsByMode.warnBuffer : (modeGuide.warnBuffer || LENGTH_BOUNDS.warnBuffer || 10));

    if (t.length < minChars - warnBuffer) {
      errors.push(`[A] 글자수 부족 (${t.length}자 / 하한 ${minChars}자, 기본 ${defaultChars}자)`);
    } else if (t.length < minChars) {
      warnings.push(`[A] 하한 완충 경고 (${t.length}자 / 하한 ${minChars}자, 기본 ${defaultChars}자)`);
    } else if (t.length > maxChars + warnBuffer) {
      errors.push(`[A] 글자수 초과 (${t.length}자 / 상한 ${maxChars}자, 기본 ${defaultChars}자)`);
    } else if (t.length > maxChars) {
      warnings.push(`[A] 상한 완충 경고 (${t.length}자 / 상한 ${maxChars}자, 기본 ${defaultChars}자)`);
    }

    let memoMissing = false;
    let missingMemoTexts = [];
    if (memos.length) {
      const itemNames = cleanItems.map((x) => x.name);
      const kws = extractMemoKeywords(memos, itemNames);
      if (kws.length && !kws.some((kw) => t.includes(kw) || (kw.length >= 3 && t.includes(kw.slice(0, 2))))) {
        memoMissing = true;
        missingMemoTexts = memos.map((x) => `${x.label}: "${x.text}"`);
        warnings.push(`[A] 고유 관찰 메모 반영 미흡 (${memos[0].text.slice(0, 18)}${memos[0].text.length > 18 ? '…' : ''})`);
      }
    }

    // [D] 활동 반영 & 원문 복사율 (전 모드 공통)
    let activityMissing = false;
    const missingActivities = [];
    const acts = (spec && spec.assignedActivities) || [];
    if (acts.length) {
      acts.forEach((act) => {
        const coreWords = String(act).replace(/활동|놀이|하기|수업/g, '').trim().split(/\s+/).filter((w) => w.length >= 2);
        const hit = t.includes(act) || (coreWords.length > 0 && coreWords.some((w) => t.includes(w)));
        if (!hit) missingActivities.push(act);
      });
      if (missingActivities.length) {
        activityMissing = true;
        warnings.push(`[D] 배정 활동 누락 (${missingActivities.join(', ')})`);
      }
    }

    let sourceCopyHigh = false;
    if (normMode === 'subject' && cleanItems.length) {
      const srcTokens = cleanItems
        .map((x) => x.name)
        .join(' ')
        .replace(/[^가-힣\s]/g, '')
        .split(/\s+/)
        .filter((w) => w.length >= 2);
      const uniq = Array.from(new Set(srcTokens));
      if (uniq.length >= 12) {
        const hitCnt = uniq.filter((w) => t.includes(w)).length;
        if (hitCnt / uniq.length >= 0.75) {
          sourceCopyHigh = true;
          warnings.push('[D] 원문 복사율 과다 (핵심어 압축 필요)');
        }
      }
    }

    // [B] 2026 기재금지어 & 교과 지양어 & 시제/부정어
    FORBIDDEN_2026.forEach((w) => { if (t.includes(w)) errors.push(`[B] 기재금지어 '${w}'`); });
    if (normMode === 'subject') {
      if (/^이는\s?/.test(t)) errors.push("[B] '이는~' 시작 금지");
      const bannedHits = typeof WR.findSubjectBannedWords === 'function'
        ? WR.findSubjectBannedWords(t)
        : SUBJECT_BANNED_WORDS.filter((w) => t.includes(w));
      bannedHits.forEach((w) => errors.push(`[B] 금지어 '${w}'`));
      if (GUARDRAILS_2026.pastTenseEndingRegex.test(t)) errors.push('[B] 과거형 어미 감지');
      if (GUARDRAILS_2026.negativePhraseRegex.test(t)) errors.push('[B] 부정적 표현 감지');
    }

    // [C] 낙인 표현 및 성취 불일치
    STIGMA_WORDS.forEach((w) => { if (t.includes(w)) errors.push(`[C] 낙인 표현 '${w}'`); });
    if (normMode === 'subject' && r1 && cleanItems.length && cleanItems.every((it) => r1[it.name] === '상') && /노력이 필요/.test(t)) {
      warnings.push("[C] 전체 '상'인데 '노력이 필요' 혼입");
    }

    // [D] 구문 구조
    if (normMode === 'subject') {
      const midHit = typeof WR.findMidClauseEnding === 'function'
        ? WR.findMidClauseEnding(t)
        : t.match(GUARDRAILS_2026.midClauseEndingRegex);
      if (midHit) {
        errors.push('[D] 중간 절 종결형(~음, ~함,) 나열 → ~고, ~며로 연결 필요');
      }
      if (GUARDRAILS_2026.duplicateGoRegex.test(t)) warnings.push('[D] 한 문장 내 ~고, 중복');
      if (bp) {
        const sents = t.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
        const minSents = bp.minSentences || 1;
        const maxSents = bp.maxSentences || Math.max(2, bp.sentences || 2);

        if (t.length <= 130) {
          if (sents.length > maxSents) {
            warnings.push(`[D] 문장이 너무 잘게 나뉨 (${sents.length}문장 · ${minSents}~${maxSents}문장 권장)`);
          }
        } else if (sents.length < minSents || sents.length > maxSents) {
          warnings.push(`[D] 권장 ${minSents}~${maxSents}문장 ≠ 실제 ${sents.length}문장`);
        }
      }
    } else if (normMode === 'behavior' && bp) {
      const sents = t.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
      const minSents = bp.minSentences || 3;
      const maxSents = bp.maxSentences || 4;
      if (sents.length < minSents || sents.length > maxSents + 1) {
        warnings.push(`[D] 행특 권장 ${minSents}~${maxSents}문장 ≠ 실제 ${sents.length}문장`);
      }
    }

    // [E] 겹말/번역투 & 학급 유사도
    REDUNDANT_PHRASES.forEach((p) => { if (t.includes(p)) warnings.push(`[E] 겹말/번역투 '${p}'`); });

    let maxSim = 0;
    let matchedPeer = null;
    const normalizedPeers = (peerEntries || []).map((entry, i) => {
      if (typeof entry === 'string') return { text: entry, label: `${i + 1}번 학생`, name: '' };
      return entry || { text: '', label: `${i + 1}번 학생`, name: '' };
    });

    normalizedPeers.forEach((peer) => {
      const pt = String(peer.text || '').trim();
      if (!pt) return;
      const s = computeTextSimilarity(t, pt);
      if (s > maxSim) {
        maxSim = s;
        matchedPeer = peer;
      }
    });

    const simPct = Math.round(maxSim * 100);
    const peerName = matchedPeer ? String(matchedPeer.label || '').trim() : '';
    const similarityLabel = simPct >= 75
      ? `유사 ${simPct}%${peerName ? ` (${peerName})` : ''}`
      : `양호 (${simPct}%)`;

    if (simPct >= 100 && peerName) {
      errors.push(`[E] ${peerName}와(과) 문장 100% 동일`);
    } else if (simPct >= 75 && peerName) {
      warnings.push(`[E] ${peerName}와(과) 유사도 높음 (${simPct}%)`);
    }

    // [F] 미입력 직책/수상 환각 의심 & 타 학생 전체 성명(3글자 이상) 혼입 검수
    if (r1) {
      const inpStr = buildSummary(ws, r1);
      if (typeof WR.findHallucinationRoles === 'function') {
        WR.findHallucinationRoles(t, inpStr).forEach((w) => {
          errors.push(`[F] 미입력 직책/수상('${w}') 환각 의심`);
        });
      } else {
        const sanitizedForPrize = t.replace(/수상\s*(?:안전|구조|활동|레저|스포츠|체험)/g, ' ');
        HALLUCINATION_ROLES.forEach((w) => {
          if (w === '대상') return;
          const hay = w === '수상' ? sanitizedForPrize : t;
          if (hay.includes(w) && !inpStr.includes(w)) {
            errors.push(`[F] 미입력 직책/수상('${w}') 환각 의심`);
          }
        });
      }
    }

    const ownNameClean = r1 && r1['이름'] ? String(r1['이름']).replace(/\s+/g, '').trim() : '';
    const peerFullNames = new Set();
    normalizedPeers.forEach((peer) => {
      const rawPeerName = String(peer.name || '').replace(/\s+/g, '').trim();
      if (/^[가-힣]{3,}$/.test(rawPeerName) && rawPeerName !== ownNameClean) {
        peerFullNames.add(rawPeerName);
      }
    });
    peerFullNames.forEach((otherFullName) => {
      if (t.includes(otherFullName)) {
        errors.push(`[F] 타 학생 성명('${otherFullName}') 혼입 의심`);
      }
    });

    const status = errors.length ? 'fail' : warnings.length ? 'warn' : 'pass';
    const statusLabel = status === 'pass'
      ? '✅ 통과(6/6)'
      : status === 'warn'
        ? `⚠️ 보완(${warnings.length})`
        : `❌ 위반(${errors.length})`;

    const baseGuard = {
      status,
      statusLabel,
      similarityLabel,
      maxSim,
      matchedPeerLabel: peerName,
      errors,
      warnings,
      needsRetry: errors.length > 0,
      memoMissing,
      missingMemoTexts,
      activityMissing,
      missingActivities,
      sourceCopyHigh
    };

    return global.PhaseH && typeof global.PhaseH.enrichGuardResult === 'function'
      ? global.PhaseH.enrichGuardResult(ws, r1, t, spec || {}, baseGuard)
      : { ...baseGuard, issues: [] };
  }

  function revalidateAllTab2Rows(ctx, silent = false) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') ctx.syncTab2RowsFromTab1();

    const ws = ctx.state.ws;
    const normMode = normalizeWorkspaceMode(ws.meta && ws.meta.mode);
    const collectMemos = ctx.collectStudentMemos || defaultCollectStudentMemos;
    const peerEntries = (ws.tab2Rows || []).map((r2, i) => {
      const no = r2['번호'] !== undefined && r2['번호'] !== '' ? r2['번호'] : (i + 1);
      const rawName = String(r2['이름'] || '').trim();
      const name = rawName || '이름 없음';
      return {
        id: r2._id,
        name: rawName,
        label: `${no}번 ${name}`,
        text: String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim()
      };
    });

    (ws.tab2Rows || []).forEach((r2, idx) => {
      const r1 = ws.tab1Rows[idx];
      const disp = peerEntries[idx] ? peerEntries[idx].text : '';
      const otherPeers = peerEntries.filter((_, i) => i !== idx);
      const memos = collectMemos(ws, r1);
      const totalMemoChars = memos.reduce((acc, x) => acc + x.text.length, 0);
      const cleanItems = getCleanSubjectItems(ws.meta);
      const activeItemCount = normMode === 'subject'
        ? cleanItems.length
        : Math.max(1, cleanItems.filter((it) => Boolean(normalizeLevelVal(r1 && r1[it.name]) || defaultGetItemMemo(r1, it.name).trim())).length);
      const bp = computeSentenceBlueprint(activeItemCount, totalMemoChars, ws.meta.narrativeDensity || 'standard', normMode);
      const acts = assignActivitiesForStudent(ws.meta, r1, idx);
      r2._guardDetail = runSixGuards(ws, r1, disp, { blueprint: bp, assignedActivities: acts }, otherPeers, {
        collectStudentMemos: ctx.collectStudentMemos,
        buildRowInputSummary: ctx.buildRowInputSummary
      });
    });

    if (!silent && ctx.state.activeTab === 'tab2' && typeof ctx.renderTab2 === 'function') {
      ctx.renderTab2();
    }
  }

  // =========================================================================
  // 4. AI 프롬프트 빌더 & 응답 정제
  // =========================================================================
  function extractCleanNarrative(rawText) {
    const { WR } = getRules();
    let cleaned = String(rawText || '').replace(/```json|```/gi, '').trim();
    if (!cleaned) return '';
    if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
      try {
        const parsed = JSON.parse(cleaned);
        if (typeof parsed === 'string') cleaned = parsed.trim();
        else if (Array.isArray(parsed) && parsed[0]) {
          cleaned = String(parsed[0].text || parsed[0].revised || parsed[0].narrative || '').trim();
        } else if (parsed && typeof parsed === 'object') {
          cleaned = String(parsed.text || parsed.revised || parsed.narrative || parsed.result || '').trim();
        }
      } catch (_) {}
    }
    cleaned = cleaned.replace(/^["']|["']$/g, '').trim();
    if (!cleaned) return '';

    if (typeof WR.normalizeGoMyeoComma === 'function') {
      cleaned = WR.normalizeGoMyeoComma(cleaned);
    } else {
      cleaned = cleaned.replace(/([가-힣]{2,8}고)(?!,)\s+(?=[가-힣]{2,})/g, (match, conn, offset, fullStr) => {
        const prevChar = offset > 0 ? fullStr[offset - 1] : '';
        if (prevChar === ',' || /^(?:그리고|하고|라고|이라고|다고|냐고|자고|참고|최고|사고|창고|학교|말고|빼고)$/.test(conn)) {
          return match;
        }
        return `${conn}, `;
      });
      cleaned = cleaned.replace(/,\s*,+/g, ', ');
    }

    return cleaned.trim();
  }

  function buildAiPromptForStudent(ws, r1, idx, usedEndings = [], helpers = {}) {
    const {
      WR,
      FORBIDDEN_2026,
      SUBJECT_BANNED_WORDS,
      SUBJECT_BANNED_EXCEPTIONS,
      STIGMA_WORDS,
      LENGTH_BOUNDS,
      MODE_LENGTH_GUIDES
    } = getRules();

    const collectMemos = helpers.collectStudentMemos || defaultCollectStudentMemos;
    const buildSummary = helpers.buildRowInputSummary || defaultBuildRowInputSummary;

    const m = (ws && ws.meta) || {};
    const grade = Number(m.grade) || 3;
    const normMode = normalizeWorkspaceMode(m.mode);
    const creativeArea = inferCreativeArea(m);
    const memos = collectMemos(ws, r1);
    const totalMemoChars = memos.reduce((acc, x) => acc + x.text.length, 0);
    const cleanItems = getCleanSubjectItems(m);
    const activeItemCount = normMode === 'subject'
      ? cleanItems.length
      : Math.max(1, cleanItems.filter((it) => Boolean(normalizeLevelVal(r1 && r1[it.name]) || defaultGetItemMemo(r1, it.name).trim())).length);
    const bp = computeSentenceBlueprint(activeItemCount, totalMemoChars, m.narrativeDensity || 'standard', normMode);
    const acts = assignActivitiesForStudent(m, r1, idx);
    const modeGuide = MODE_LENGTH_GUIDES[m.mode] || MODE_LENGTH_GUIDES[normMode] || MODE_LENGTH_GUIDES.subject;
    const minChars = bp ? bp.minChars : (modeGuide.recommendedMin || LENGTH_BOUNDS.minChars || 80);
    const defaultChars = bp ? bp.defaultChars : (modeGuide.recommendedDefault || LENGTH_BOUNDS.defaultChars || 100);
    const maxChars = bp ? bp.maxChars : (modeGuide.recommendedMax || LENGTH_BOUNDS.maxChars || 120);
    const warnBuffer = bp ? bp.warnBuffer : (modeGuide.warnBuffer || LENGTH_BOUNDS.warnBuffer || 10);

    // 1) 2022 개정 교육과정 영역 조회
    const customDomain = String(m.domain || '').trim();
    const domains = customDomain
      ? [customDomain]
      : ((normMode === 'subject' && typeof WR.getDomainsForSubjectAndGrade === 'function')
        ? WR.getDomainsForSubjectAndGrade(m.subject, grade)
        : []);

    // 2) 교과·창체 영역·행발별 교사 서술어 변주 풀 회전 추천
    const verbKey = normMode === 'subject'
      ? m.subject
      : (normMode === 'creative' ? creativeArea : 'behavior');
    const verbPool = typeof WR.getTeacherVerbs === 'function'
      ? WR.getTeacherVerbs(verbKey)
      : [];
    const rotatedVerbs = verbPool.length
      ? verbPool.map((_, i) => verbPool[(i + idx) % verbPool.length]).slice(0, 3)
      : [];

    // 3) 관찰 메모 속 낙인어·부정 표현 감지 시 성장 지향 순화 가이드 자동 추출
    const memoJoined = memos.map((x) => x.text).join(' ');
    const growthGuides = [];
    if (typeof WR.getGrowthAlternative === 'function' && memoJoined) {
      STIGMA_WORDS.forEach((sw) => {
        const stem = sw.replace(/함$|임$/, '');
        if (memoJoined.includes(sw) || (stem.length >= 2 && memoJoined.includes(stem))) {
          const alt = WR.getGrowthAlternative(sw);
          if (alt) growthGuides.push(`'${sw}' 관련 메모 → "${alt}" 방향으로 교육적 순화`);
        }
      });
    }

    const creativeAreaLabelMap = {
      autonomy: '창의적 체험활동 (자율·자치활동)',
      club: '창의적 체험활동 (동아리활동)',
      career: '창의적 체험활동 (진로활동)'
    };
    const domainLabel = normMode === 'subject'
      ? `교과학습발달상황 (${m.subject || '교과'})`
      : normMode === 'creative'
        ? (creativeAreaLabelMap[creativeArea] || '창의적 체험활동')
        : '행동특성 및 종합의견';

    const forbiddenSample = FORBIDDEN_2026.slice(0, 14).join(', ');
    const bannedSubjectRule = normMode === 'subject'
      ? `\n- 교과 세특 지양어(${SUBJECT_BANNED_WORDS.join(', ')}) 사용 금지 (단, ${SUBJECT_BANNED_EXCEPTIONS.join('·')} 등 교육과정 복합어는 허용). 문두 '이는 ' 시작 금지.`
      : '';

    // 학년군 및 모드별 수준 서술 결 가이드 생성
    const firstLevelItem = normMode === 'subject'
      ? cleanItems[0]
      : cleanItems.find((it) => Boolean(normalizeLevelVal(r1[it.name])));
    const primaryLevel = firstLevelItem ? normalizeLevelVal(r1[firstLevelItem.name]) : '';
    const gradeLevelGuidance = typeof WR.buildGradeAndLevelGuidance === 'function'
      ? WR.buildGradeAndLevelGuidance(grade, primaryLevel, normMode)
      : '';

    const lengthInstructionLine = normMode === 'behavior'
      ? `- 길이 및 호흡: 행동특성·종합의견 기준 기본 ${defaultChars}자(하한 ${minChars}자 ~ 상한 ${maxChars}자, ±${warnBuffer}자 완충, ${bp.minSentences}~${bp.maxSentences}문장)에 맞추어 학생의 생활 태도·교우 관계·성장 변화와 발전 방향이 균형 있게 드러나도록 서술.`
      : `- 길이 및 호흡: 기본 ${defaultChars}자(하한 ${minChars}자 ~ 상한 ${maxChars}자, ±${warnBuffer}자 완충)에 맞추어 한 문장을 짧고 간결하게 작성.`;

    const systemInstruction = `당신은 대한민국 공립 초등학교 ${grade}학년 담임교사다.
[2026학년도 초등학교 학교생활기록부 기재요령 및 2022 개정 교육과정 준수]
- 영역: ${domainLabel}${domains.length ? ` (2022 개정 영역: ${domains.join(', ')})` : ''}
- 문체: 자연스러운 초등 담임교사 관찰 서술, 표준 명사형 어미(음슴체: ~함, ~임, ~보임, ~나감, ~돋보임.)로 끝맺음. 하십시오/해요체 및 과거형(~했음, ~였음) 금지.
${lengthInstructionLine}
- 문장 수 및 연결 방식 규칙:
  - 1~3문장일 때: 긴 절 경계의 연결 구간마다 '-고'와 '-며'를 사용하고, '-고' 뒤에 쉼표(,)를 붙여 '-고,' 형태로 이어 줄 것(예: "자료를 꼼꼼히 살펴보고, 핵심을 정리하며 자신의 생각을 발표함."). 단, '그리고·하고·참고' 같은 비연결어미나 '읽고 쓰며·듣고 말하며' 같은 짧은 밀착 동사구 사이에는 쉼표를 넣지 말며, 쉼표 중복(,,) 및 한 문장 내 '-고,' 반복을 피할 것.
  - 4문장일 때: '2 + 2' 구조(앞 2문장 + 뒤 2문장)로 묶어 자연스럽게 연결.
  - 5문장일 때: '3 + 2' 구조(앞 3문장 + 뒤 2문장)로 묶어 자연스럽게 연결.
  - 6문장 이상일 때: '3 + 3' 구조(앞 3문장 + 뒤 3문장 중심)로 묶어 자연스럽게 연결.
- 구문: 중간 절에 종결형+쉼표(~함, ~감,) 나열 금지, 특수기호(★, ※, ① 등) 금지.
- 기재 절대 금지어: ${forbiddenSample} 등 공인어학시험·사교육·교외수상·부모직업·영재/천재 표현 절대 금지.${bannedSubjectRule}
- 사실 기반: 입력되지 않은 직책(회장·대표)·수상·상장 창작(환각) 금지. 부정적 낙인 대신 성장 지향적·교육적 표현 사용.
- 출력 형식: 인사말·설명·따옴표·JSON 없이 오직 완성된 평가문 텍스트만 출력하라.`;

    const summaryText = buildSummary === defaultBuildRowInputSummary
      ? defaultBuildRowInputSummary(ws, r1, { semanticLevels: true })
      : buildSummary(ws, r1);
    const memoLines = memos.length
      ? memos.map((x) => `- ${x.label}: ${x.text}`).join('\n')
      : '- 별도 관찰 메모 없음 (입력된 참여·행동 수준과 활동 맥락을 자연스럽게 반영)';
    const directives = collectStudentDirectives(ws, r1);

    const promptParts = [
      `[학생 정보] ${grade}학년 ${r1['이름'] || ''} (${r1['번호'] || idx + 1}번)`,
      `[입력 요약] ${summaryText}`,
      `[교사 관찰 메모]\n${memoLines}`
    ];

    if (directives.length) {
      promptParts.push(`[교사 추가 작성 지침 (우선 반영)]\n${directives.map((d) => `- ${d}`).join('\n')}\n※ 위 지침은 문장 구성·반영 방식에 대한 교사의 요청이므로 결과 문장에 지시문 자체를 그대로 복사하지 말고 자연스럽게 반영하라.`);
    }

    if (normMode === 'subject') {
      if (String(m.achievementStandard || '').trim()) {
        promptParts.push(`[성취기준]\n${String(m.achievementStandard).trim()}`);
      }
      if (String(m.evalCriteria || '').trim()) {
        promptParts.push(`[평가기준 핵심] ${String(m.evalCriteria).trim()}`);
      }
    } else if (normMode === 'creative') {
      const subCfg = (m.creativeSubConfigs && m.creativeSubConfigs[creativeArea]) || {};
      if (creativeArea === 'club') {
        const clubName = String(m.clubName || subCfg.topic || m.creativeTopic || '').trim();
        const clubIntro = String(m.clubActivityDesc || subCfg.clubIntro || '').trim();
        const clubType = String(m.clubType || subCfg.clubType || '').trim();
        if (clubName) {
          promptParts.push(`[동아리명] ${clubName}${clubType ? ` (${clubType})` : ''}`);
        }
        if (clubIntro) {
          promptParts.push(`[동아리 활동 소개] ${clubIntro}`);
        }
      } else {
        const topic = String(m.creativeTopic || subCfg.topic || '').trim();
        if (topic) {
          promptParts.push(`[${creativeArea === 'career' ? '진로 중점 활동' : '학기 중점 주제'}] ${topic}`);
        }
      }
      promptParts.push('[미입력 제외 · 등급어 금지 원칙] 위에 제시된 활동·관찰 기록만 바탕으로 자연스럽게 서술하며, 제시되지 않은 빈칸(미참여·미관찰)은 절대 언급하거나 추측하지 마라. 또한 결과 문장에 "상", "중", "등급", "수준" 같은 평가 등급 단어를 직접 표기하지 마라.');
    } else if (normMode === 'behavior') {
      if (String(m.behaviorFocus || '').trim()) {
        promptParts.push(`[학급 생활지도 · 핵심 관찰 초점] ${String(m.behaviorFocus).trim()}`);
      }
      promptParts.push('[미입력 제외 · 등급어 금지 · 성장 순화 원칙] 위에 제시된 관찰 영역과 메모만 바탕으로 학생의 행동특성을 종합 서술하며, 제시되지 않은 빈칸 영역은 언급하지 마라. 결과 문장에 "상", "중", "등급", "수준" 같은 평가 등급 단어를 직접 쓰지 말고, 보완이 필요한 행동 특성은 낙인 없이 변화 가능성과 성장 방향을 함께 담아 교육적으로 서술하라.');
    }

    if (acts.length) promptParts.push(`[참고 활동] ${acts.join(', ')}`);
    if (gradeLevelGuidance) promptParts.push(`[학년·수준 서술 가이드] ${gradeLevelGuidance}`);
    if (bp) {
      const styleTone = normMode === 'behavior' ? '충실하고 균형 있게' : '간결하게';
      promptParts.push(`[목표 문장 설계] ${bp.groupingLabel} · ${bp.groupingGuide} · 기본 ${bp.defaultChars}자(하한 ${bp.minChars}자 ~ 상한 ${bp.maxChars}자, ±${bp.warnBuffer}자 완충) 범위 내로 ${styleTone} 작성`);
    } else {
      promptParts.push(`[목표 문장 설계] 기본 ${defaultChars}자(하한 ${minChars}자 ~ 상한 ${maxChars}자, ±${warnBuffer}자 완충) 범위 내로 간결하게 작성`);
    }

    if (rotatedVerbs.length) {
      promptParts.push(`[추천 교사 관찰 서술어 변주] ${rotatedVerbs.join(' / ')}`);
    }
    if (growthGuides.length) {
      promptParts.push(`[성장 지향 표현 순화 가이드]\n${growthGuides.join('\n')}`);
    }
    if (Array.isArray(usedEndings) && usedEndings.length) {
      const recentEnds = Array.from(new Set(usedEndings.slice(-4)));
      promptParts.push(`[문장 끝맺음 중복 회피] 직전 학생들과 겹치지 않도록 다음 종결 표현은 가급적 피하라: ${recentEnds.join(', ')}`);
    }

    return {
      systemInstruction,
      prompt: promptParts.join('\n\n'),
      blueprint: bp,
      assignedActivities: acts
    };
  }

  // =========================================================================
  // 5. 선택 학생 순차 AI 일괄 생성 루프 (runBatchGeneration)
  // =========================================================================
  async function runBatchGeneration(ctx, onlyChecked = true) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('AI 일괄 생성')) return;
    if (ctx.state.isGeneratingAi) {
      if (ctx.showToast) ctx.showToast('이미 AI 생성 작업이 진행 중입니다.', 'warn');
      return;
    }

    const ws = ctx.state.ws;
    const rows1 = ws.tab1Rows || [];
    const targetIndices = [];
    rows1.forEach((r1, idx) => {
      if (!onlyChecked || r1._checked) targetIndices.push(idx);
    });

    if (!targetIndices.length) {
      if (ctx.showToast) ctx.showToast('AI를 생성할 학생을 먼저 선택(체크)해 주세요.', 'warn');
      return;
    }

    const conn = ctx.state.conn || {};
    const helpers = {
      collectStudentMemos: ctx.collectStudentMemos || defaultCollectStudentMemos,
      buildRowInputSummary: ctx.buildRowInputSummary || defaultBuildRowInputSummary
    };

    // Gemini Neon 브릿지(프롬프트 일괄 복사 모드) 지원
    if (conn.aiEngine === 'gemini_neon_bridge') {
      const bundle = targetIndices.map((idx) => {
        const spec = buildAiPromptForStudent(ws, rows1[idx], idx, [], helpers);
        return `### [${rows1[idx]['번호'] || idx + 1}번 ${rows1[idx]['이름'] || ''}]\n${spec.systemInstruction}\n\n${spec.prompt}`;
      }).join('\n\n====================\n\n');

      if (global.ApiIO && typeof global.ApiIO.copyTextSafe === 'function') {
        global.ApiIO.copyTextSafe(bundle);
      }
      if (ctx.showToast) {
        ctx.showToast(`📋 선택 학생 ${targetIndices.length}명의 AI 프롬프트를 클립보드에 복사했습니다.`, 'success');
      }
      return;
    }

    if (!conn.gasUrl && !conn.apiKey) {
      if (ctx.showToast) {
        ctx.showToast('GAS URL 또는 Gemini API Key가 설정되지 않았습니다. 상단 [🔑 GAS·AI]에서 입력해 주세요.', 'warn');
      }
      return;
    }

    const { WR } = getRules();
    const myEpoch = ctx.state.workspaceEpoch;
    const usedEndings = [];
    let successCount = 0;
    let failCount = 0;

    ctx.state.isGeneratingAi = true;
    ctx.state.abortAiRequested = false;
    const abortBtn = document.getElementById('abortAiGenBtn');
    if (abortBtn) abortBtn.classList.remove('hidden');

    try {
      for (let step = 0; step < targetIndices.length; step++) {
        if (myEpoch !== ctx.state.workspaceEpoch || ctx.state.abortAiRequested) break;

        const idx = targetIndices[step];
        const r1 = rows1[idx];
        const r2 = ws.tab2Rows[idx];
        if (!r1 || !r2) continue;

        const pct = Math.round(((step + 1) / targetIndices.length) * 100);
        const stuLabel = `${r1['번호'] || idx + 1}번 ${r1['이름'] || ''}`.trim();
        if (typeof ctx.setProgress === 'function') {
          ctx.setProgress(pct, `✨ ${step + 1}/${targetIndices.length}명 AI 생성 중... (${stuLabel})`);
        }

        const promptSpec = buildAiPromptForStudent(ws, r1, idx, usedEndings, helpers);
        const res = await ctx.callGasApi('callGemini', {
          systemInstruction: promptSpec.systemInstruction,
          prompt: promptSpec.prompt,
          temperature: 0.45
        });

        if (myEpoch !== ctx.state.workspaceEpoch) break;

        if (res && res.ok && res.text) {
          let cleanText = extractCleanNarrative(res.text);
          if (typeof WR.polishTeacherNarrative === 'function') {
            cleanText = WR.polishTeacherNarrative(cleanText) || cleanText;
          }

          r2['AI 중간 결과값'] = cleanText;
          r2['최종 출력본(교사 수정)'] = cleanText;
          r2['글자수'] = cleanText.length;
          r2['나이스 바이트'] = calcNeisBytesLocal(cleanText);
          r2['최종 수정일시'] = typeof ctx.nowKst === 'function' ? ctx.nowKst() : '';

          const endMatch = cleanText.match(/([가-힣]+\.)$/);
          if (endMatch) usedEndings.push(endMatch[1]);

          successCount++;
          revalidateAllTab2Rows(ctx, true);
          if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
        } else {
          failCount++;
          if (step === 0 && targetIndices.length === 1 && ctx.showToast) {
            ctx.showToast(`AI 생성 실패 (${stuLabel}): ${(res && res.error) || '응답 오류'}`, 'error');
          }
        }

        if (step < targetIndices.length - 1 && !ctx.state.abortAiRequested) {
          await new Promise((resolve) => setTimeout(resolve, 650));
        }
      }
    } finally {
      ctx.state.isGeneratingAi = false;
      if (abortBtn) abortBtn.classList.add('hidden');
    }

    if (myEpoch === ctx.state.workspaceEpoch) {
      revalidateAllTab2Rows(ctx, true);
      if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(false);

      const stopped = Boolean(ctx.state.abortAiRequested);
      const summaryMsg = stopped
        ? `⏹️ AI 작업 중단됨 (완료 ${successCount}명 / 미완료 ${targetIndices.length - successCount}명)`
        : failCount > 0
          ? `✨ AI 생성 완료: 성공 ${successCount}명 · 실패 ${failCount}명`
          : `✨ 선택 학생 ${successCount}명 AI 평가문 생성 및 6중 검증 완료!`;

      if (typeof ctx.setProgress === 'function') {
        ctx.setProgress(100, summaryMsg);
      }
      if (ctx.showToast) {
        ctx.showToast(summaryMsg, failCount > 0 ? 'warn' : 'success');
      }
    }
  }

  global.AiEngine = Object.freeze({
    normalizeWorkspaceMode,
    inferCreativeArea,
    splitMemoAndDirectives,
    collectStudentDirectives,
    collectStudentMemos: defaultCollectStudentMemos,
    buildRowInputSummary: defaultBuildRowInputSummary,
    extractMemoKeywords,
    computeSentenceBlueprint,
    assignActivitiesForStudent,
    computeTextSimilarity,
    runSixGuards,
    revalidateAllTab2Rows,
    extractCleanNarrative,
    buildAiPromptForStudent,
    runBatchGeneration
  });
})(window);
