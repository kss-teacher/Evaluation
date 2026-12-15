/**
 * Phase H: 6중 검증 기반 지능형 2-Tier 교정 및 상시 다듬기 엔진 (repair-engine.js)
 * - H-1: 구조화 진단(Structured Diagnostics) 및 정규식 사각지대 보완
 * - H-2: Tier 1 결정론적 즉시 규칙 교정 + Tier 2 AI 최소 편집(Minimal-Edit) 정밀 교정
 * - H-3: 단어 단위 LCS Inline Diff 미리보기(글자수 증감 배지 포함) 및 상시 4종 다듬기 바
 * - H-4: 교정 후 즉시 재검증 및 행별 1-Click Undo 안전망
 */
(function (global) {
  'use strict';

  // 3단계 SSOT 통합: writing-rules.js 단일 규칙 저장소 동적 참조 (미로드 시 안전한 폴백 유지)
  const FALLBACK_PHRASE_MAP = {
    '다양한 여러': '다양한',
    '여러 다양한': '다양한',
    '정확하게 바르게': '정확하게',
    '적극적으로 열심히': '적극적으로',
    '충분히 잘': '충분히',
    '이해도가 높': '깊이 이해하',
    '참여가 이루어짐': '성실히 참여함',
    '하는 모습을 보임': '함',
    '경향이 있음': '모습이 나타남'
  };
  // 5-1단계 동기화: '모음,', '자음,', '사물함,' 등 일반 명사+쉼표 오탐 방지
  const FALLBACK_MID_CLAUSE_END_RE = /(?:[가-힣]{1,3}\s+(?:감|함|임|됨|봄|옴|냄|씀)|(?!(?:사물함|보관함|우편함|교구함|준비물함|도서함|포함),)[가-힣]*(?:[가-힣]함|[가-힣]됨|나감|보임|지님|읽음|여김|익힘|이룸|갖춤|돋보임|기대됨|뛰어남|우수함|두드러짐|알아냄|나타냄|드러냄|있음|없음|높음|낮음|많음|적음|좋음|깊음|넓음|바름|다름|같음)),\s+/;
  const FALLBACK_VALID_END_NO_DOT_RE = /[가-힣](?:함|임|음|짐|됨|봄|감|옴|냄|씀|읽음|보임|지님|나감|참여함|노력함|수행함|여김|익힘|나타냄|드러냄)$/;

  // 100% 확정 오타 7종 사전 (ai-engine.js와 동기화)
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

  // 5-2단계: 상시 AI 다듬기 4종 모드 메타 정의
  const POLISH_MODES = Object.freeze({
    shorten: {
      label: '✂️ 줄이기',
      title: '핵심 사실만 남기고 20~35% 간결하게 압축',
      cls: 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200',
      temp: 0.32
    },
    expand: {
      label: '➕ 늘리기',
      title: '환각 없이 관찰 메모·활동 맥락을 바탕으로 25~40% 풍부하게 확장',
      cls: 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200',
      temp: 0.42
    },
    refine: {
      label: '🪄 다듬기',
      title: '분량과 사실은 유지하고 어휘·용어를 자연스러운 교사체로 순화',
      cls: 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-200',
      temp: 0.38
    },
    vary: {
      label: '🔄 변주',
      title: '다른 학생과 겹치지 않게 문장 틀과 서술어를 새롭게 변주',
      cls: 'bg-violet-50 hover:bg-violet-100 text-violet-800 border-violet-200',
      temp: 0.68
    }
  });

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escAttr(s) {
    return esc(s);
  }

  function getRulePhraseMap() {
    const wr = global.WritingRules;
    if (wr && wr.REDUNDANT_REPLACE_MAP && typeof wr.REDUNDANT_REPLACE_MAP === 'object') {
      return { ...FALLBACK_PHRASE_MAP, ...wr.REDUNDANT_REPLACE_MAP };
    }
    return FALLBACK_PHRASE_MAP;
  }

  function getMidClauseEndRe() {
    const wr = global.WritingRules;
    if (wr && wr.RECORD_GUARDRAILS_2026 && wr.RECORD_GUARDRAILS_2026.midClauseEndingRegex) {
      return wr.RECORD_GUARDRAILS_2026.midClauseEndingRegex;
    }
    return FALLBACK_MID_CLAUSE_END_RE;
  }

  function findMidClauseHit(text) {
    const wr = global.WritingRules;
    if (wr && typeof wr.findMidClauseEnding === 'function') {
      return wr.findMidClauseEnding(text);
    }
    return String(text || '').trim().match(getMidClauseEndRe());
  }

  function isValidEumseumWithoutDot(text) {
    const src = String(text || '').trim();
    if (!src) return false;
    const wr = global.WritingRules;
    if (wr && typeof wr.isValidEumseumEnding === 'function') {
      return wr.isValidEumseumEnding(`${src}.`);
    }
    return FALLBACK_VALID_END_NO_DOT_RE.test(src);
  }

  function normalizeRepairedText(text) {
    const src = String(text || '').trim();
    if (!src) return '';
    const wr = global.WritingRules;
    if (wr && typeof wr.normalizeGoMyeoComma === 'function') {
      return wr.normalizeGoMyeoComma(src);
    }
    return src.replace(/,\s*,+/g, ', ').replace(/\s+/g, ' ').trim();
  }

  function normalizeModeLocal(rawMode) {
    const wc = global.WorkspaceCommon;
    if (wc && typeof wc.normalizeWorkspaceMode === 'function') {
      return wc.normalizeWorkspaceMode(rawMode);
    }
    const m = String(rawMode || 'subject').trim();
    if (m === 'creative' || m === 'creative_auto_club' || m === 'creative_career') return 'creative';
    if (m === 'behavior') return 'behavior';
    return 'subject';
  }

  /**
   * 모드(교과 · 창체 · 행특) 및 서술 밀도별 교정·다듬기 목표 글자수·문장 수 규격 조회
   * - 교과 · 창체: 기존 하한 80자 / 기본 100자 / 상한 120자 (±10자 완충) 유지
   * - 행동특성·종합의견(행특): 하한 180자 / 기본 220자 / 상한 280자 (±20자 완충, 3~4문장) 연동
   */
  function resolveRepairLengthSpec(ws, spec = null) {
    const m = (ws && ws.meta) || {};
    const normMode = normalizeModeLocal(m.mode);
    const density = String(m.narrativeDensity || 'standard').trim() || 'standard';
    const bp = spec && spec.blueprint ? spec.blueprint : null;
    const wr = global.WritingRules;

    if (bp && (!bp.mode || bp.mode === normMode)) {
      return {
        mode: normMode,
        density,
        minChars: Number(bp.minChars) || (normMode === 'behavior' ? 180 : 80),
        defaultChars: Number(bp.defaultChars) || (normMode === 'behavior' ? 220 : 100),
        maxChars: Number(bp.maxChars) || (normMode === 'behavior' ? 280 : 120),
        warnBuffer: Number(bp.warnBuffer) || (normMode === 'behavior' ? 20 : 10),
        minSentences: Number(bp.minSentences) || (normMode === 'behavior' ? 3 : 1),
        maxSentences: Number(bp.maxSentences) || (normMode === 'behavior' ? 4 : 2)
      };
    }

    if (wr && typeof wr.getLengthBoundsForMode === 'function') {
      const b = wr.getLengthBoundsForMode(normMode, density);
      return {
        mode: normMode,
        density,
        minChars: Number(b.minChars) || (normMode === 'behavior' ? 180 : 80),
        defaultChars: Number(b.defaultChars) || (normMode === 'behavior' ? 220 : 100),
        maxChars: Number(b.maxChars) || (normMode === 'behavior' ? 280 : 120),
        warnBuffer: Number(b.warnBuffer) || (normMode === 'behavior' ? 20 : 10),
        minSentences: Number(b.minSentences) || (normMode === 'behavior' ? 3 : 1),
        maxSentences: Number(b.maxSentences) || (normMode === 'behavior' ? 4 : 2)
      };
    }

    if (normMode === 'behavior') {
      const byDensity = {
        compact: { minChars: 150, defaultChars: 180, maxChars: 220, warnBuffer: 20, minSentences: 2, maxSentences: 3 },
        standard: { minChars: 180, defaultChars: 220, maxChars: 280, warnBuffer: 20, minSentences: 3, maxSentences: 4 },
        detailed: { minChars: 220, defaultChars: 260, maxChars: 320, warnBuffer: 20, minSentences: 3, maxSentences: 4 }
      };
      const picked = byDensity[density] || byDensity.standard;
      return { mode: 'behavior', density, ...picked };
    }

    return {
      mode: normMode,
      density,
      minChars: 80,
      defaultChars: 100,
      maxChars: density === 'compact' ? 110 : 120,
      warnBuffer: 10,
      minSentences: 1,
      maxSentences: 2
    };
  }

  // =========================================================================
  // H-1. 구조화 진단(Structured Diagnostics) 생성
  // =========================================================================
  function enrichGuardResult(ws, r1, text, spec = {}, baseGuard = {}) {
    const t = String(text || '').trim();
    const m = (ws && ws.meta) || {};
    const errors = Array.isArray(baseGuard.errors) ? [...baseGuard.errors] : [];
    const warnings = Array.isArray(baseGuard.warnings) ? [...baseGuard.warnings] : [];
    const issues = [];

    if (!t) {
      return {
        ...baseGuard,
        errors,
        warnings,
        issues,
        status: baseGuard.status || 'fail',
        statusLabel: baseGuard.statusLabel || '대기',
        needsRetry: false
      };
    }

    const midMatch = m.mode === 'subject' ? findMidClauseHit(t) : null;
    if (midMatch) {
      const alreadyErr = errors.some((e) => e.includes('중간 절 종결형'));
      if (!alreadyErr) errors.push('[D] 중간 절 종결형(~음, ~함,) 나열 → ~고, ~며로 연결 필요');
      issues.push({
        id: 'err_mid_clause',
        severity: 'error',
        fixType: 'rule',
        ruleKey: 'split_comma',
        message: `중간 종결형 '${midMatch[0].trim()}' 감지`,
        btnLabel: '⚡ 즉시 문장 분리'
      });
    }

    if (m.mode === 'subject' && /^이는\s+/.test(t)) {
      if (!errors.some((e) => e.includes("'이는~' 시작 금지"))) {
        errors.push("[B] '이는~' 시작 금지");
      }
      issues.push({
        id: 'err_leading_ineun',
        severity: 'error',
        fixType: 'rule',
        ruleKey: 'strip_ineun',
        message: "문두 '이는 ' 시작 표현",
        btnLabel: '⚡ 문두 제거'
      });
    }

    if (!/[.!?]$/.test(t) && isValidEumseumWithoutDot(t)) {
      issues.push({
        id: 'err_missing_period',
        severity: 'error',
        fixType: 'rule',
        ruleKey: 'add_period',
        message: '문장 끝 마침표(.) 누락',
        btnLabel: '⚡ 마침표 추가'
      });
    }

    const wr = global.WritingRules;
    const symRe = (wr && wr.RECORD_GUARDRAILS_2026 && wr.RECORD_GUARDRAILS_2026.forbiddenSymbolsRegex)
      ? new RegExp(wr.RECORD_GUARDRAILS_2026.forbiddenSymbolsRegex.source, 'g')
      : /[①-⑮★☆♥♡※◆◇■□●○▲△▶▷☞☎]/g;
    if (symRe.test(t)) {
      issues.push({
        id: 'warn_symbols',
        severity: 'warn',
        fixType: 'rule',
        ruleKey: 'strip_symbols',
        message: '기재 지양 특수기호 포함',
        btnLabel: '⚡ 기호 제거'
      });
    }

    const phraseMap = getRulePhraseMap();
    Object.keys(phraseMap).forEach((span, idx) => {
      if (t.includes(span)) {
        issues.push({
          id: `warn_phrase_${idx}`,
          severity: 'warn',
          fixType: 'rule',
          ruleKey: 'replace_phrase',
          span,
          message: `겹말/표현 '${span}' → '${phraseMap[span]}'`,
          btnLabel: '⚡ 즉시 순화'
        });
      }
    });

    // 확정 오타 7종 즉시 규칙 교정 등록
    Object.keys(DEFINITE_TYPO_MAP).forEach((badWord, idx) => {
      if (t.includes(badWord)) {
        issues.push({
          id: `warn_typo_${idx}`,
          severity: 'warn',
          fixType: 'rule',
          ruleKey: 'fix_typo',
          span: badWord,
          replacement: DEFINITE_TYPO_MAP[badWord],
          message: `확정 오타 '${badWord}' → '${DEFINITE_TYPO_MAP[badWord]}'`,
          btnLabel: '⚡ 즉시 교정'
        });
      }
    });

    // 기계적 중복 부호·공백 즉시 규칙 교정 등록
    if (DUPLICATE_PUNCT_OR_SPACE_RE.test(t)) {
      issues.push({
        id: 'warn_dup_punct',
        severity: 'warn',
        fixType: 'rule',
        ruleKey: 'fix_dup_punct',
        message: '중복 부호·공백 감지 (.. / ,, / 이중 공백)',
        btnLabel: '⚡ 부호 정리'
      });
    }

    errors.forEach((msg, idx) => {
      if (msg.includes('중간 절 종결형') || msg.includes("'이는~' 시작 금지")) return;
      issues.push({
        id: `ai_err_${idx}`,
        severity: 'error',
        fixType: 'ai',
        message: msg,
        btnLabel: msg.includes('100% 동일') ? '🪄 AI 표현 변주' : '🪄 AI 교정'
      });
    });

    warnings.forEach((msg, idx) => {
      const coveredByRule = issues.some((it) => it.fixType === 'rule' && (
        (msg.includes('기재 지양 특수기호') && it.ruleKey === 'strip_symbols') ||
        (msg.includes('겹말/번역투') && it.ruleKey === 'replace_phrase' && msg.includes(it.span || '')) ||
        (msg.includes('확정 오타') && it.ruleKey === 'fix_typo' && msg.includes(`'${it.span || ''}'`)) ||
        (msg.includes('중복 부호·공백') && it.ruleKey === 'fix_dup_punct')
      ));
      if (!coveredByRule) {
        issues.push({
          id: `ai_warn_${idx}`,
          severity: 'warn',
          fixType: 'ai',
          message: msg,
          btnLabel: msg.includes('유사도 높음') ? '🪄 AI 표현 변주' : '🪄 AI 보완'
        });
      }
    });

    const status = errors.length ? 'fail' : warnings.length ? 'warn' : 'pass';
    const statusLabel = status === 'pass'
      ? '✅ 통과(6/6)'
      : status === 'warn'
        ? `⚠️ 보완(${warnings.length})`
        : `❌ 위반(${errors.length})`;

    return {
      ...baseGuard,
      errors,
      warnings,
      issues,
      status,
      statusLabel,
      needsRetry: errors.length > 0
    };
  }

  // =========================================================================
  // H-2. Tier 1 결정론적 즉시 규칙 교정기 (API 비용 0원, 0.01초)
  // =========================================================================
  function applyRuleQuickFix(text, issue) {
    const src = String(text || '').trim();
    if (!src || !issue || issue.fixType !== 'rule') return null;

    if (issue.ruleKey === 'split_comma') {
      const m = findMidClauseHit(src);
      if (!m) return null;
      const replaced = m[0].replace(/,\s+$/, '. ');
      const revised = normalizeRepairedText(src.replace(m[0], replaced));
      return {
        revised,
        changeNote: `중간 종결형 '${m[0].trim()}'의 쉼표를 마침표로 분리하여 목표 문장 수를 맞췄습니다.`
      };
    }

    if (issue.ruleKey === 'strip_ineun') {
      const revised = src.replace(/^이는\s*/, '');
      return { revised, changeNote: "문두 금지 표현 '이는'을 제거했습니다." };
    }

    if (issue.ruleKey === 'add_period') {
      const revised = src.endsWith('.') ? src : `${src}.`;
      return { revised, changeNote: '문장 끝 마침표(.)를 보완했습니다.' };
    }

    if (issue.ruleKey === 'strip_symbols') {
      const wr = global.WritingRules;
      const symRe = (wr && wr.RECORD_GUARDRAILS_2026 && wr.RECORD_GUARDRAILS_2026.forbiddenSymbolsRegex)
        ? new RegExp(wr.RECORD_GUARDRAILS_2026.forbiddenSymbolsRegex.source, 'g')
        : /[①-⑮★☆♥♡※◆◇■□●○▲△▶▷☞☎]/g;
      const revised = src.replace(symRe, '').replace(/\s+/g, ' ').trim();
      return { revised, changeNote: '기재요령 지양 특수기호를 제거했습니다.' };
    }

    const phraseMap = getRulePhraseMap();
    if (issue.ruleKey === 'replace_phrase' && issue.span && phraseMap[issue.span]) {
      const target = phraseMap[issue.span];
      const revised = src.split(issue.span).join(target);
      return { revised, changeNote: `겹말/번역투 '${issue.span}' → '${target}'(으)로 다듬었습니다.` };
    }

    if (issue.ruleKey === 'fix_typo' && issue.span && DEFINITE_TYPO_MAP[issue.span]) {
      const target = DEFINITE_TYPO_MAP[issue.span];
      const revised = src.split(issue.span).join(target);
      return { revised, changeNote: `확정 오타 '${issue.span}' → '${target}'(으)로 즉시 교정했습니다.` };
    }

    if (issue.ruleKey === 'fix_dup_punct') {
      const revised = src
        .replace(/,\s*\./g, '.')
        .replace(/\.\s*,/g, '.')
        .replace(/\.{2,}/g, '.')
        .replace(/,{2,}/g, ',')
        .replace(/\s{2,}/g, ' ')
        .trim();
      return { revised, changeNote: '중복된 문장부호와 연속 공백을 깔끔하게 정리했습니다.' };
    }

    return null;
  }

  // =========================================================================
  // H-2. Tier 2 AI 최소 편집(Minimal-Edit) 정밀 교정 프롬프트
  // =========================================================================
  function buildTargetedRepairPrompt(ws, r1, currentText, targetIssues, spec, ctx) {
    const m = (ws && ws.meta) || {};
    const memos = ctx.collectStudentMemos(ws, r1);
    const acts = (spec && spec.assignedActivities) || [];
    const bp = spec && spec.blueprint ? spec.blueprint : null;
    const wr = global.WritingRules || {};
    const lenSpec = resolveRepairLengthSpec(ws, spec);
    const isBehavior = lenSpec.mode === 'behavior';
    const isCreative = lenSpec.mode === 'creative';

    const issueLines = targetIssues.map((it, i) => `${i + 1}. ${it.message}`).join('\n');
    const memoLines = memos.length
      ? memos.map((x) => `- ${x.label}: "${x.text}"`).join('\n')
      : '없음';

    // 낙인 표현 감지 시 writing-rules.js의 성장 지향 순화 사전 참고 가이드 자동 주입
    const growthHints = [];
    if (typeof wr.getGrowthAlternative === 'function') {
      targetIssues.forEach((it) => {
        if (it.message.includes('낙인 표현')) {
          const sm = it.message.match(/'([^']+)'/);
          if (sm) {
            const alt = wr.getGrowthAlternative(sm[1]);
            if (alt) growthHints.push(`- '${sm[1]}' → "${alt}" 방향으로 순화`);
          }
        }
      });
    }
    const growthHintBlock = growthHints.length
      ? `\n- 성장 지향 순화 참고:\n${growthHints.join('\n')}`
      : '';

    const lengthGuideline = isBehavior
      ? `- 권장 분량 기준: 행동특성·종합의견 기준 기본 ${lenSpec.defaultChars}자(하한 ${lenSpec.minChars}자 ~ 상한 ${lenSpec.maxChars}자, ±${lenSpec.warnBuffer}자 완충, ${lenSpec.minSentences}~${lenSpec.maxSentences}문장) 범위 내에서 생활 태도·교우 관계·성장 변화가 균형 있게 드러나도록 서술하라.`
      : `- 권장 분량 기준: 기본 ${lenSpec.defaultChars}자(하한 ${lenSpec.minChars}자 ~ 상한 ${lenSpec.maxChars}자, ±${lenSpec.warnBuffer}자 완충) 범위 내에서 간결하게 작성하라.`;

    const modeExtraRule = (isBehavior || isCreative)
      ? `\n- 창체·행발 작성 원칙: 결과 문장에 "상", "중", "등급", "수준" 같은 평가 등급 단어를 직접 쓰지 말고, 보완점은 낙인 없이 변화 가능성과 성장 방향을 담아 서술하라.`
      : '';

    const systemInstruction = `당신은 대한민국 공립 초등학교 ${m.grade || '1'}학년 담임교사이자 생기부 문장 정밀 교정 전문가다.
[핵심 원칙: 최소 편집(Minimal-Edit Surgical Repair)]
- 기존 문장에서 잘 쓰인 구체적 사실, 관찰 내용, 활동은 최대한 그대로 보존하라.
- 오직 [지적된 오류 목록]에 해당하는 구간만 외과적으로 최소 수정하라. (유사도 중복 지적 시 사실은 유지하되 서술어·문장 골격·표현을 새롭게 변주하라.)
- 2026 초등 생기부 기재요령(기재금지어·낙인어·환각 금지, 표준국어대사전 명사형 전성어미 '-(으)ㅁ' 종결 '~함/~임/~남/~듦/~보임/~나감.', 현재형, 긍정 성장 표현)을 100% 준수하라.
${lengthGuideline}${modeExtraRule}
- 문장 수 및 연결 구조: 1~3문장은 긴 절 경계의 연결 구간마다 '-고'와 '-며'를 활용하되 '-고' 뒤에 쉼표(,)를 붙여 '-고,' 형태로 이어 주고('그리고·하고·참고' 및 '읽고 쓰며·듣고 말하며' 같은 짧은 밀착 구문 쉼표·중복 쉼표 ',,' 금지), 4문장은 2+2, 5문장은 3+2, 6문장 이상은 3+3 묶음 흐름을 유지하라.`;

    const blueprintLine = bp
      ? `\n- 목표 구문 설계도: 총 ${bp.sentences}문장, 연결 구조(${bp.groupingLabel || bp.groups.join('+')}), 패턴(${bp.pattern}), 기본 ${lenSpec.defaultChars}자(하한 ${lenSpec.minChars}자 ~ 상한 ${lenSpec.maxChars}자, ±${lenSpec.warnBuffer}자 완충)`
      : `\n- 목표 분량: 기본 ${lenSpec.defaultChars}자(하한 ${lenSpec.minChars}자 ~ 상한 ${lenSpec.maxChars}자, ±${lenSpec.warnBuffer}자 완충)`;

    const prompt = `[현재 평가문 (보존 기반)]
"${currentText}"

[지적된 오류 목록 (반드시 모두 해결)]
${issueLines}

[참고 원본 정보 (누락 보강 시 활용)]
- 입력 요약: ${ctx.buildRowInputSummary(ws, r1)}
- 교사 관찰 메모:
${memoLines}
- 배정 수업 활동: ${acts.length ? acts.join(', ') : '없음'}${blueprintLine}${growthHintBlock}

반드시 아래 JSON 형식으로만 응답하라:
{"revised":"최소 편집으로 교정된 최종 평가문","changeNote":"무엇을 어떻게 고쳤는지 1줄 요약"}`;

    return {
      systemInstruction,
      prompt,
      responseMimeType: 'application/json'
    };
  }

  function parseRepairJson(rawText, fallbackText) {
    const cleaned = String(rawText || '').replace(/```json|```/gi, '').trim();
    try {
      const parsed = JSON.parse(cleaned);
      if (parsed && parsed.revised) {
        return {
          revised: normalizeRepairedText(parsed.revised),
          changeNote: String(parsed.changeNote || 'AI 정밀 교정 완료').trim()
        };
      }
    } catch (_) {
      const m = cleaned.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          const parsed = JSON.parse(m[0]);
          if (parsed && parsed.revised) {
            return {
              revised: normalizeRepairedText(parsed.revised),
              changeNote: String(parsed.changeNote || 'AI 정밀 교정 완료').trim()
            };
          }
        } catch (__) {}
      }
    }
    return {
      revised: normalizeRepairedText(cleaned) || fallbackText,
      changeNote: 'AI 정밀 교정 완료'
    };
  }

  // =========================================================================
  // 5-2. 상시 4종 AI 다듬기(줄이기·늘리기·다듬기·변주) 프롬프트 빌더
  // =========================================================================
  function buildPolishPrompt(ws, r1, currentText, modeKey, spec, ctx) {
    const m = (ws && ws.meta) || {};
    const memos = ctx.collectStudentMemos(ws, r1);
    const acts = (spec && spec.assignedActivities) || [];
    const wr = global.WritingRules || {};
    const curLen = currentText.length;
    const lenSpec = resolveRepairLengthSpec(ws, spec);
    const isBehavior = lenSpec.mode === 'behavior';
    const isCreative = lenSpec.mode === 'creative';
    const upperWarnLimit = lenSpec.maxChars + lenSpec.warnBuffer;
    const sentRangeHint = isBehavior ? `, ${lenSpec.minSentences}~${lenSpec.maxSentences}문장` : '';

    const memoLines = memos.length
      ? memos.map((x) => `- ${x.label}: "${x.text}"`).join('\n')
      : '없음';
    const verbKey = lenSpec.mode === 'subject'
      ? m.subject
      : (isCreative ? (m.creativeArea || 'creative') : 'behavior');
    const verbs = typeof wr.getTeacherVerbs === 'function'
      ? wr.getTeacherVerbs(verbKey).slice(0, 4)
      : [];

    let modeInstruction = '';
    if (modeKey === 'shorten') {
      if (isBehavior) {
        const targetMin = Math.max(lenSpec.minChars - 10, Math.round(curLen * 0.75));
        const targetMax = Math.min(lenSpec.defaultChars, Math.max(lenSpec.minChars, Math.round(curLen * 0.88)));
        modeInstruction = `[작업 목표: ✂️ 핵심 압축 (줄이기)]
- 현재 ${curLen}자 행동특성·종합의견 문장을 하한 ${lenSpec.minChars}자~기본 ${lenSpec.defaultChars}자 수준(약 ${targetMin}~${targetMax}자, ${lenSpec.minSentences}문장 내외)으로 간결하게 압축하라.
- 중복 수식어와 장황한 부연만 덜어내고, 관찰 메모에 담긴 핵심 사실과 학생의 강점·성장은 반드시 보존하라.`;
      } else {
        const targetMin = Math.max(75, Math.round(curLen * 0.72));
        const targetMax = Math.min(105, Math.max(80, Math.round(curLen * 0.85)));
        modeInstruction = `[작업 목표: ✂️ 핵심 압축 (줄이기)]
- 현재 ${curLen}자 문장을 하한 80자~기본 100자 수준(약 ${targetMin}~${targetMax}자)으로 간결하게 압축하라.
- 중복 수식어와 장황한 부연만 덜어내고, 관찰 메모에 담긴 핵심 사실과 학생의 강점·성장은 반드시 보존하라.`;
      }
    } else if (modeKey === 'expand') {
      if (isBehavior) {
        const targetMin = Math.max(lenSpec.defaultChars, Math.min(lenSpec.maxChars - 15, Math.round(curLen * 1.18)));
        const targetMax = Math.min(upperWarnLimit - 5, Math.max(lenSpec.defaultChars + 20, Math.round(curLen * 1.32)));
        modeInstruction = `[작업 목표: ➕ 사실 기반 풍부화 (늘리기)]
- 현재 ${curLen}자 행동특성·종합의견 문장을 기본 ${lenSpec.defaultChars}자~상한 ${lenSpec.maxChars}자 권장 기준(약 ${targetMin}~${targetMax}자, 최대 ${upperWarnLimit}자 이내${sentRangeHint})에 맞추어 자연스럽게 확장하라.
- [환각 절대 금지] 입력되지 않은 사건·대회·수상·직책·사교육 내용을 절대로 지어내지 마라.
- 아래 [참고 원본 정보]의 관찰 메모, 행동 영역, 활동 사례를 바탕으로 생활 태도·교우 관계·성장 변화와 발전 방향을 구체적인 초등 교사 언어로 풀어써서 풍성하게 만들라.
- 문장 수 증가 시 1~3문장은 '-고' 뒤에 쉼표(,)를 붙여 '-고,'로 잇고 '-며'와 함께 연결하며, 4문장은 2+2, 5문장은 3+2, 6문장 이상은 3+3 묶음 구조로 자연스럽게 이어 주라.`;
      } else {
        const targetMin = Math.max(95, Math.min(110, Math.round(curLen * 1.2)));
        const targetMax = Math.min(125, Math.max(105, Math.round(curLen * 1.35)));
        modeInstruction = `[작업 목표: ➕ 사실 기반 풍부화 (늘리기)]
- 현재 ${curLen}자 문장을 기본 100자~상한 120자 권장 기준(약 ${targetMin}~${targetMax}자, 최대 130자 이내)에 맞추어 자연스럽게 확장하라.
- [환각 절대 금지] 입력되지 않은 사건·대회·수상·직책·사교육 내용을 절대로 지어내지 마라.
- 아래 [참고 원본 정보]의 관찰 메모, 성취기준, 평가기준, 배정 활동과 학습 과정(이해·탐구 → 표현·실천 → 태도·성장 맥락)을 구체적인 초등 교사 언어로 풀어써서 풍성하게 만들라.
- 문장 수 증가 시 1~3문장은 '-고' 뒤에 쉼표(,)를 붙여 '-고,'로 잇고 '-며'와 함께 연결하며, 4문장은 2+2, 5문장은 3+2, 6문장 이상은 3+3 묶음 구조로 자연스럽게 이어 주라.`;
      }
    } else if (modeKey === 'vary') {
      modeInstruction = `[작업 목표: 🔄 표현·문장 틀 변주]
- 현재 문장의 사실과 권장 분량(하한 ${lenSpec.minChars}자 ~ 기본 ${lenSpec.defaultChars}자 ~ 상한 ${lenSpec.maxChars}자${sentRangeHint})을 유지하되, 학급 내 다른 학생과 겹치지 않도록 문장 시작 방식·연결 어미('-고,' + '-며' 또는 2+2/3+2/3+3 묶음 흐름)·종결 서술어를 새롭게 재구성하라.${verbs.length ? `\n- 참고 교사 관찰 서술어: ${verbs.join(' / ')}` : ''}`;
    } else {
      modeInstruction = `[작업 목표: 🪄 어휘·문체 매끄럽게 다듬기]
- 현재 문장의 핵심 사실과 권장 분량(하한 ${lenSpec.minChars}자 ~ 기본 ${lenSpec.defaultChars}자 ~ 상한 ${lenSpec.maxChars}자${sentRangeHint})을 유지하면서, 어색한 용어나 AI 번역투·겹말을 자연스러운 초등 담임교사 관찰 문체로 정밀 순화하라.`;
    }

    const extraCriteria = [];
    if (lenSpec.mode === 'subject' && String(m.achievementStandard || '').trim()) {
      extraCriteria.push(`- 성취기준: ${String(m.achievementStandard).trim()}`);
    }
    if (lenSpec.mode === 'subject' && String(m.evalCriteria || '').trim()) {
      extraCriteria.push(`- 평가기준: ${String(m.evalCriteria).trim()}`);
    }
    if (isBehavior && String(m.behaviorFocus || '').trim()) {
      extraCriteria.push(`- 학급 생활지도 초점: ${String(m.behaviorFocus).trim()}`);
    }

    const polishLengthLine = isBehavior
      ? `- 권장 분량 기준: 행동특성·종합의견 기준 기본 ${lenSpec.defaultChars}자(하한 ${lenSpec.minChars}자 ~ 상한 ${lenSpec.maxChars}자, ±${lenSpec.warnBuffer}자 완충, ${lenSpec.minSentences}~${lenSpec.maxSentences}문장) 범위를 지켜 생활 태도·교우 관계·성장 변화가 균형 있게 드러나도록 서술하라.`
      : `- 권장 분량 기준: 기본 ${lenSpec.defaultChars}자(하한 ${lenSpec.minChars}자 ~ 상한 ${lenSpec.maxChars}자, ±${lenSpec.warnBuffer}자 완충) 범위를 지켜 간결하고 명확하게 서술하라.`;

    const polishModeRule = (isBehavior || isCreative)
      ? `\n- 창체·행발에서는 결과 문장에 "상", "중", "등급", "수준" 같은 평가 등급 단어를 직접 쓰지 말고, 보완점은 낙인 없이 변화 가능성과 성장 방향을 담아 서술하라.`
      : `\n- 교과 세특에서는 문두 '이는 ' 시작과 '성취/학생/평가(자기평가·동료평가 예외)' 단어를 피하고, 중간 절 종결형+쉼표('~함, ')를 쓰지 마라.`;

    const systemInstruction = `당신은 대한민국 공립 초등학교 ${m.grade || '1'}학년 담임교사이자 생기부 문장 정밀 다듬기 전문가다.
[필수 준수 규칙]
- 2026 초등 생기부 기재요령(기재금지어·낙인어·환각·특수기호 금지, 표준국어대사전 명사형 종결 어미 '-(으)ㅁ' 기반 '~함/~임/~남/~듦/~보임/~나감.' 사용, 현재형, 긍정·성장 지향 표현)을 100% 준수하라.
${polishLengthLine}
- 문장 수 및 연결 구조: 1~3문장은 긴 절 경계의 연결 구간마다 '-고'와 '-며'를 사용하고 '-고' 뒤에 쉼표(,)를 붙여 '-고,' 형태로 이어 주며('그리고·하고·참고' 및 '읽고 쓰며·듣고 말하며' 같은 짧은 밀착 구문 쉼표·중복 쉼표 ',,' 금지), 4문장은 2+2, 5문장은 3+2, 6문장 이상은 3+3 묶음으로 연결하라.${polishModeRule}`;

    const prompt = `[현재 평가문 (${curLen}자)]
"${currentText}"

${modeInstruction}

[참고 원본 정보 (사실 근거)]
- 입력 요약: ${ctx.buildRowInputSummary(ws, r1)}
- 교사 관찰 메모:
${memoLines}
- 배정 수업 활동: ${acts.length ? acts.join(', ') : '없음'}${extraCriteria.length ? `\n${extraCriteria.join('\n')}` : ''}

반드시 아래 JSON 형식으로만 응답하라:
{"revised":"다듬어진 최종 평가문","changeNote":"어떻게 다듬었는지 1줄 요약"}`;

    return {
      systemInstruction,
      prompt,
      responseMimeType: 'application/json'
    };
  }

  // =========================================================================
  // H-3. 단어(어절) 단위 LCS Inline Diff 렌더링
  // =========================================================================
  function renderWordDiffHtml(before, after) {
    const a = String(before || '').trim().split(/\s+/).filter(Boolean);
    const b = String(after || '').trim().split(/\s+/).filter(Boolean);
    const n = a.length;
    const m = b.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    const out = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        out.push(esc(a[i]));
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push(`<del class="bg-rose-100 text-rose-700 line-through px-1 rounded">${esc(a[i])}</del>`);
        i++;
      } else {
        out.push(`<ins class="bg-emerald-100 text-emerald-800 font-bold no-underline px-1 rounded">${esc(b[j])}</ins>`);
        j++;
      }
    }
    while (i < n) {
      out.push(`<del class="bg-rose-100 text-rose-700 line-through px-1 rounded">${esc(a[i++])}</del>`);
    }
    while (j < m) {
      out.push(`<ins class="bg-emerald-100 text-emerald-800 font-bold no-underline px-1 rounded">${esc(b[j++])}</ins>`);
    }
    return out.join(' ');
  }

  // =========================================================================
  // H-3. 탭 2 UI 렌더러 (상시 4종 다듬기 바 + 액션 진단 카드 + Inline Diff 카드)
  // =========================================================================
  function renderAlwaysOnPolishBar(r2) {
    if (!r2) return '';
    const disp = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim();
    if (!disp) return '';

    const btns = Object.keys(POLISH_MODES).map((modeKey) => {
      const cfg = POLISH_MODES[modeKey];
      return `<button type="button" data-row-id="${escAttr(r2._id)}" data-polish-mode="${modeKey}" title="${escAttr(cfg.title)}" class="btn-h-polish px-1.5 py-0.5 rounded border text-[10px] font-extrabold whitespace-nowrap transition ${cfg.cls}">${cfg.label}</button>`;
    }).join('');

    return `<div class="mt-1 pt-1 border-t border-slate-100 flex flex-wrap items-center gap-1" title="통과 상태에서도 언제든 AI로 줄이기·늘리기·다듬기·변주 가능">${btns}</div>`;
  }

  function renderActionableDiagnostics(r2, g) {
    const polishBarHtml = renderAlwaysOnPolishBar(r2);
    const hasIssues = Boolean(g && Array.isArray(g.issues) && g.issues.length);
    if (!hasIssues) return polishBarHtml;

    const itemsHtml = g.issues.map((it) => {
      const textCls = it.severity === 'error' ? 'text-rose-700' : 'text-amber-700';
      const btnCls = it.fixType === 'rule'
        ? 'btn-h-quickfix bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
        : 'btn-h-airepair bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border-indigo-300';
      return `<div class="flex items-start justify-between gap-1.5 py-0.5 border-b border-slate-100 last:border-b-0">
        <span class="${textCls} leading-snug break-keep">• ${esc(it.message)}</span>
        <button type="button" data-row-id="${escAttr(r2._id)}" data-issue-id="${escAttr(it.id)}" class="${btnCls} shrink-0 px-1.5 py-0.5 rounded border text-[10px] font-extrabold whitespace-nowrap transition">${esc(it.btnLabel)}</button>
      </div>`;
    }).join('');

    const batchBtn = g.issues.length >= 2
      ? `<button type="button" data-row-id="${escAttr(r2._id)}" class="btn-h-rowrepair mt-1 w-full py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[10px] font-extrabold transition">🛠️ 이 학생 오류 일괄 보완 (${g.issues.length}건)</button>`
      : '';

    return `${polishBarHtml}<div class="mt-1 pt-1 border-t border-slate-100 text-[10px] space-y-0.5">${itemsHtml}${batchBtn}</div>`;
  }

  function renderInlineDiffCard(rowId, pendingDiff, hasUndo) {
    let html = '';
    if (pendingDiff) {
      const beforeLen = String(pendingDiff.before || '').trim().length;
      const afterLen = String(pendingDiff.after || '').trim().length;
      const delta = afterLen - beforeLen;
      const deltaSign = delta > 0 ? `+${delta}` : `${delta}`;
      const deltaCls = delta < 0
        ? 'bg-sky-100 text-sky-800 border-sky-200'
        : delta > 0
          ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
          : 'bg-slate-100 text-slate-700 border-slate-200';
      const modeTag = pendingDiff.modeLabel
        ? `<span class="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-extrabold">${esc(pendingDiff.modeLabel)}</span>`
        : '';

      const diffHtml = renderWordDiffHtml(pendingDiff.before, pendingDiff.after);
      html += `<div class="mt-2 p-2.5 rounded-xl bg-indigo-50/90 border-2 border-indigo-300 space-y-1.5 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
          <div class="flex flex-wrap items-center gap-1.5">
            ${modeTag}
            <span class="font-extrabold text-indigo-900">🔍 교정 미리보기</span>
            <span class="px-1.5 py-0.5 rounded-full border font-extrabold tabular-nums ${deltaCls}">${beforeLen}자 → ${afterLen}자 (${delta === 0 ? '유지' : `${deltaSign}자`})</span>
          </div>
          <span class="text-indigo-700 font-semibold truncate max-w-[260px]" title="${escAttr(pendingDiff.changeNote || '')}">${esc(pendingDiff.changeNote || '')}</span>
        </div>
        <div class="p-2 rounded-lg bg-white border border-indigo-100 text-xs leading-relaxed text-slate-800">${diffHtml}</div>
        <div class="flex items-center justify-end gap-1.5">
          <button type="button" data-row-id="${escAttr(rowId)}" class="btn-h-cancel-diff px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 text-[10px] font-bold">✕ 유지</button>
          <button type="button" data-row-id="${escAttr(rowId)}" class="btn-h-apply-diff px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold shadow-sm">✓ 교정본 적용</button>
        </div>
      </div>`;
    } else if (hasUndo) {
      html += `<div class="mt-1 flex justify-end">
        <button type="button" data-row-id="${escAttr(rowId)}" class="btn-h-undo-repair px-2 py-0.5 rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold">↩ 교정 전으로 되돌리기</button>
      </div>`;
    }
    return html;
  }

  // =========================================================================
  // H-2 ~ H-4. 실행 컨트롤러 (단건 규칙 / 단건 AI / 상시 4종 다듬기 / 일괄 / Undo)
  // =========================================================================
  function getRowContext(ctx, rowId) {
    const idx = ctx.state.ws.tab2Rows.findIndex((r) => r._id === rowId);
    if (idx === -1) return null;
    const r2 = ctx.state.ws.tab2Rows[idx];
    const r1 = ctx.state.ws.tab1Rows[idx];
    const ws = ctx.state.ws;
    const normMode = normalizeModeLocal(ws.meta && ws.meta.mode);
    const memos = ctx.collectStudentMemos(ws, r1);
    const totalMemoChars = memos.reduce((acc, x) => acc + x.text.length, 0);
    const wc = global.WorkspaceCommon;
    const cleanItems = (wc && typeof wc.getEffectiveItems === 'function')
      ? wc.getEffectiveItems(ws.meta)
      : (Array.isArray(ws.meta && ws.meta.items) ? ws.meta.items : []);
    const activeItemCount = normMode === 'subject'
      ? Math.max(1, cleanItems.length)
      : Math.max(1, cleanItems.filter((it) => {
          const lv = String((r1 && r1[it.name]) || '').trim();
          const mm = (wc && typeof wc.getItemMemo === 'function')
            ? wc.getItemMemo(r1, it.name).trim()
            : String((r1 && r1[`${it.name}_메모`]) || '').trim();
          return Boolean(lv || mm);
        }).length);
    const bp = typeof ctx.computeSentenceBlueprint === 'function'
      ? ctx.computeSentenceBlueprint(activeItemCount, totalMemoChars, (ws.meta && ws.meta.narrativeDensity) || 'standard', normMode)
      : null;
    const acts = typeof ctx.assignActivitiesForStudent === 'function'
      ? ctx.assignActivitiesForStudent(ws.meta, r1, idx)
      : [];
    const currentText = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim();
    return { idx, r1, r2, ws, spec: { blueprint: bp, assignedActivities: acts }, currentText };
  }

  function applyFinalTextWithUndo(ctx, rowId, newText, noteMsg) {
    const rc = getRowContext(ctx, rowId);
    if (!rc) return false;
    const prevText = String(rc.r2['최종 출력본(교사 수정)'] || rc.r2['AI 중간 결과값'] || '');
    ctx.state.repairUndoMap[rowId] = prevText;
    rc.r2['최종 출력본(교사 수정)'] = newText;
    rc.r2['글자수'] = newText.length;
    rc.r2['나이스 바이트'] = ctx.calcNeisBytes(newText);
    rc.r2['최종 수정일시'] = ctx.nowKst();
    delete ctx.state.pendingRepairDiffs[rowId];
    ctx.revalidateAllTab2Rows(true);
    if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
    ctx.markDirtyAndScheduleSync(rowId);
    if (noteMsg) ctx.showToast(noteMsg, 'success');
    return true;
  }

  function runRuleQuickFix(ctx, rowId, issueId) {
    if (ctx.guardLocked('즉시 교정')) return;
    const rc = getRowContext(ctx, rowId);
    if (!rc || !rc.r2._guardDetail) return;
    const issue = (rc.r2._guardDetail.issues || []).find((x) => x.id === issueId);
    if (!issue) return;
    const patched = applyRuleQuickFix(rc.currentText, issue);
    if (!patched || patched.revised === rc.currentText) {
      ctx.showToast('즉시 규칙으로 적용할 패턴을 찾지 못해 AI 교정을 권장합니다.', 'warn');
      return;
    }
    applyFinalTextWithUndo(ctx, rowId, patched.revised, `⚡ ${patched.changeNote}`);
  }

  async function runAiTargetedRepair(ctx, rowId, specificIssueId = null, autoApply = false) {
    if (ctx.guardLocked('AI 정밀 교정')) return false;
    // 헛바퀴 방지: AI 호출 전 최신 형태론(SSOT) 규칙으로 재검증하여 과거 오탐('자라남.' 등) 즉시 해소
    if (typeof ctx.revalidateAllTab2Rows === 'function') {
      ctx.revalidateAllTab2Rows(true);
    }
    const rc = getRowContext(ctx, rowId);
    if (!rc || !rc.currentText) {
      ctx.showToast('교정할 문장이 비어 있습니다.', 'warn');
      return false;
    }
    const allIssues = (rc.r2._guardDetail && rc.r2._guardDetail.issues) || [];
    const targetIssues = specificIssueId
      ? allIssues.filter((x) => x.id === specificIssueId)
      : allIssues;
    if (!targetIssues.length) {
      if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
      ctx.showToast('✅ 최신 한국어 형태론 기준으로 이미 검증을 통과한 문장입니다.', 'success');
      return false;
    }

    const promptSpec = buildTargetedRepairPrompt(rc.ws, rc.r1, rc.currentText, targetIssues, rc.spec, ctx);

    if (ctx.state.conn.aiEngine === 'gemini_neon_bridge') {
      const neonPrompt = `${promptSpec.systemInstruction}\n\n${promptSpec.prompt}\n\n[중요] 반드시 JSON 배열로 응답하라: [{"id":"S1","text":"수정된 문장"}]`;
      ctx.copyTextSafe(neonPrompt);
      ctx.openNeonRepairForSingle(rc.r1, rc.r2, rc.idx);
      ctx.showToast(`✨ ${rc.r1['이름']} 학생 정밀 교정 프롬프트를 복사했습니다. Neon에 붙여넣고 응답을 입력해 주세요.`, 'success');
      return true;
    }

    if (!ctx.state.conn.gasUrl && !ctx.state.conn.apiKey) {
      ctx.showToast('GAS URL 또는 Gemini API Key가 설정되지 않았습니다. [🔑 GAS·AI 설정]에서 입력해 주세요.', 'warn');
      return false;
    }

    const isSim = targetIssues.some((x) => x.message.includes('유사도'));
    if (!autoApply) ctx.showToast(`🪄 ${rc.r1['이름'] || ''} 학생 문장을 최소 편집으로 정밀 교정 중...`, 'info');
    const res = await ctx.callGasApi('callGemini', {
      systemInstruction: promptSpec.systemInstruction,
      prompt: promptSpec.prompt,
      responseMimeType: promptSpec.responseMimeType,
      temperature: isSim ? 0.72 : 0.35
    });

    if (!res.ok) {
      ctx.showToast(`AI 교정 실패: ${res.error || '알 수 없는 오류'}`, 'error');
      return false;
    }

    const parsed = parseRepairJson(res.text, rc.currentText);
    if (!parsed.revised || parsed.revised === rc.currentText) {
      const wr = global.WritingRules;
      const rulePolished = (wr && typeof wr.polishTeacherNarrative === 'function')
        ? wr.polishTeacherNarrative(rc.currentText)
        : '';
      if (rulePolished && rulePolished !== rc.currentText) {
        parsed.revised = rulePolished;
        parsed.changeNote = '한국어 구문·쉼표 규칙 정제 적용';
      } else {
        ctx.showToast('AI가 원문과 동일한 문장을 반환했습니다. 직접 더블클릭 수정하거나 [🔄 변주]·[🪄 다듬기]를 이용해 보세요.', 'info');
        return false;
      }
    }

    if (autoApply) {
      applyFinalTextWithUndo(ctx, rowId, parsed.revised, '');
      return true;
    }

    ctx.state.pendingRepairDiffs[rowId] = {
      before: rc.currentText,
      after: parsed.revised,
      changeNote: parsed.changeNote,
      modeLabel: '🪄 정밀 교정'
    };
    ctx.renderTab2();
    ctx.showToast(`🔍 ${rc.r1['이름'] || ''} 교정 미리보기가 준비되었습니다. 비교 후 [✓ 교정본 적용]을 눌러주세요.`, 'success');
    return true;
  }

  // 5-2단계: 통과 상태 포함 상시 4종 AI 다듬기 (줄이기 · 늘리기 · 다듬기 · 변주)
  async function runAiPolishMode(ctx, rowId, modeKey = 'refine') {
    if (ctx.guardLocked('AI 문장 다듬기')) return false;
    const rc = getRowContext(ctx, rowId);
    if (!rc || !rc.currentText) {
      ctx.showToast('다듬을 문장이 비어 있습니다.', 'warn');
      return false;
    }

    const cfg = POLISH_MODES[modeKey] || POLISH_MODES.refine;
    const promptSpec = buildPolishPrompt(rc.ws, rc.r1, rc.currentText, modeKey, rc.spec, ctx);

    if (ctx.state.conn.aiEngine === 'gemini_neon_bridge') {
      const neonPrompt = `${promptSpec.systemInstruction}\n\n${promptSpec.prompt}\n\n[중요] 반드시 JSON 배열로 응답하라: [{"id":"S1","text":"수정된 문장"}]`;
      ctx.copyTextSafe(neonPrompt);
      ctx.openNeonRepairForSingle(rc.r1, rc.r2, rc.idx);
      ctx.showToast(`✨ ${rc.r1['이름'] || ''} 학생 [${cfg.label}] 프롬프트를 복사했습니다.`, 'success');
      return true;
    }

    if (!ctx.state.conn.gasUrl && !ctx.state.conn.apiKey) {
      ctx.showToast('GAS URL 또는 Gemini API Key가 설정되지 않았습니다. [🔑 GAS·AI 설정]에서 입력해 주세요.', 'warn');
      return false;
    }

    ctx.showToast(`${cfg.label} · ${rc.r1['이름'] || ''} 학생 문장을 다듬는 중...`, 'info');
    const res = await ctx.callGasApi('callGemini', {
      systemInstruction: promptSpec.systemInstruction,
      prompt: promptSpec.prompt,
      responseMimeType: promptSpec.responseMimeType,
      temperature: cfg.temp
    });

    if (!res.ok) {
      ctx.showToast(`AI 다듬기 실패: ${res.error || '알 수 없는 오류'}`, 'error');
      return false;
    }

    const parsed = parseRepairJson(res.text, rc.currentText);
    if (!parsed.revised || parsed.revised === rc.currentText) {
      ctx.showToast('수정된 변경 사항이 없습니다. 다른 모드를 시도해 보세요.', 'info');
      return false;
    }

    ctx.state.pendingRepairDiffs[rowId] = {
      before: rc.currentText,
      after: parsed.revised,
      changeNote: parsed.changeNote,
      modeLabel: cfg.label
    };
    ctx.renderTab2();
    ctx.showToast(`🔍 ${rc.r1['이름'] || ''} [${cfg.label}] 미리보기가 준비되었습니다. 비교 후 적용해 주세요.`, 'success');
    return true;
  }

  // 행 단위 하이브리드 교정 (Tier 1 먼저 → 남은 오류만 Tier 2 AI)
  async function runRowHybridRepair(ctx, rowId, autoApplyAi = false) {
    if (ctx.guardLocked('일괄 보완')) return false;
    if (typeof ctx.revalidateAllTab2Rows === 'function') {
      ctx.revalidateAllTab2Rows(true);
    }
    let rc = getRowContext(ctx, rowId);
    if (!rc || !rc.r2._guardDetail) return false;

    let text = rc.currentText;
    let ruleFixedCount = 0;
    const ruleIssues = (rc.r2._guardDetail.issues || []).filter((x) => x.fixType === 'rule');

    for (const iss of ruleIssues) {
      const patched = applyRuleQuickFix(text, iss);
      if (patched && patched.revised !== text) {
        text = patched.revised;
        ruleFixedCount++;
      }
    }

    if (ruleFixedCount > 0) {
      applyFinalTextWithUndo(ctx, rowId, text, autoApplyAi ? '' : `⚡ 규칙 교정 ${ruleFixedCount}건 즉시 적용 완료!`);
      rc = getRowContext(ctx, rowId);
    }

    const remaining = (rc && rc.r2._guardDetail && rc.r2._guardDetail.issues) || [];
    if (!remaining.length) {
      if (!autoApplyAi && ruleFixedCount > 0) ctx.showToast('✅ 규칙 교정만으로 6중 검증을 모두 통과했습니다!', 'success');
      return ruleFixedCount > 0;
    }

    return await runAiTargetedRepair(ctx, rowId, null, autoApplyAi);
  }

  // 전체 보완·위반 학생 일괄 자동 교정
  async function runAutoRepairAll(ctx) {
    if (ctx.guardLocked('전체 자동 교정')) return;
    if (ctx.state.isGeneratingAi) return ctx.showToast('이미 AI 작업이 진행 중입니다.', 'warn');

    ctx.revalidateAllTab2Rows(true);
    const targets = ctx.state.ws.tab2Rows.filter((r2) => {
      const issues = (r2._guardDetail && r2._guardDetail.issues) || [];
      return issues.length > 0 && Boolean(String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim());
    });

    if (!targets.length) {
      return ctx.showToast('✅ 교정이 필요한 보완·위반 학생이 없습니다!', 'success');
    }

    const myEpoch = ctx.state.workspaceEpoch;
    let fixedCount = 0;
    ctx.state.isGeneratingAi = true;
    ctx.state.abortAiRequested = false;
    const abortBtn = document.getElementById('abortAiGenBtn');
    if (abortBtn) abortBtn.classList.remove('hidden');

    try {
      for (let i = 0; i < targets.length; i++) {
        if (myEpoch !== ctx.state.workspaceEpoch || ctx.state.abortAiRequested) break;
        const r2 = targets[i];
        const pct = Math.round(((i + 1) / targets.length) * 100);
        ctx.setProgress(pct, `🛠️ ${i + 1}/${targets.length}명 자동 교정 중... (${r2['이름'] || ''})`);
        const ok = await runRowHybridRepair(ctx, r2._id, true);
        if (ok) fixedCount++;
        if (i < targets.length - 1) await new Promise((r) => setTimeout(r, 900));
      }
    } finally {
      ctx.state.isGeneratingAi = false;
      if (abortBtn) abortBtn.classList.add('hidden');
    }

    if (myEpoch === ctx.state.workspaceEpoch) {
      ctx.revalidateAllTab2Rows(true);
      if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
      ctx.setProgress(100, `자동 교정 완료 (${fixedCount}/${targets.length}명 보완)`);
      ctx.showToast(`🛠️ ${fixedCount}/${targets.length}명 자동 교정 완료! 필요 시 각 행의 [↩ 교정 전으로]로 복구할 수 있습니다.`, 'success');
    }
  }

  function applyPendingDiff(ctx, rowId) {
    const diff = ctx.state.pendingRepairDiffs[rowId];
    if (!diff) return;
    applyFinalTextWithUndo(ctx, rowId, diff.after, '✅ 교정본을 최종 출력본에 적용하고 재검증했습니다.');
  }

  function cancelPendingDiff(ctx, rowId) {
    delete ctx.state.pendingRepairDiffs[rowId];
    ctx.renderTab2();
  }

  function undoLastRepair(ctx, rowId) {
    if (ctx.guardLocked('교정 되돌리기')) return;
    if (ctx.state.repairUndoMap[rowId] === undefined) return;
    const prev = ctx.state.repairUndoMap[rowId];
    delete ctx.state.repairUndoMap[rowId];
    const rc = getRowContext(ctx, rowId);
    if (!rc) return;
    rc.r2['최종 출력본(교사 수정)'] = prev;
    rc.r2['글자수'] = prev.length;
    rc.r2['나이스 바이트'] = ctx.calcNeisBytes(prev);
    rc.r2['최종 수정일시'] = ctx.nowKst();
    ctx.revalidateAllTab2Rows(true);
    if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
    ctx.markDirtyAndScheduleSync(rowId);
    ctx.showToast('↩ 교정 직전 문장으로 복구했습니다.', 'info');
  }

  global.PhaseH = {
    enrichGuardResult,
    applyRuleQuickFix,
    renderWordDiffHtml,
    renderAlwaysOnPolishBar,
    renderActionableDiagnostics,
    renderInlineDiffCard,
    runRuleQuickFix,
    runAiTargetedRepair,
    runAiPolishMode,
    runRowHybridRepair,
    runAutoRepairAll,
    applyPendingDiff,
    cancelPendingDiff,
    undoLastRepair
  };
})(window);
