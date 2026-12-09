/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - AI 생성 및 6중 검증 엔진 (ai-engine.js)
 *
 * [역할]
 * - writing-rules.js(SSOT) 기반 6중 검증기(runSixGuards) 및 전체 재검증(revalidateAllTab2Rows)
 * - 2022 개정 교육과정·2026 기재요령·교사 서술어 변주 풀·성장 순화 가이드 동적 프롬프트 조립
 * - 문장 설계(Blueprint), 수업 활동 배정, 메모 키워드 추출, 학급 유사도 계산
 * - 학생별 순차 AI 일괄 생성 루프(runBatchGeneration) 및 응답 정제(extractCleanNarrative)
 */
(function (global) {
  'use strict';
/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - AI 생성 및 6중 검증 엔진 (ai-engine.js)
 *
 * [역할]
 * - writing-rules.js(SSOT) 기반 6중 검증기(runSixGuards) 및 전체 재검증(revalidateAllTab2Rows)
 * - 2022 개정 교육과정·2026 기재요령·교사 서술어 변주 풀·성장 순화 가이드 동적 프롬프트 조립
 * - 문장 설계(Blueprint), 수업 활동 배정, 메모 키워드 추출, 학급 유사도 계산
 * - 학생별 순차 AI 일괄 생성 루프(runBatchGeneration) 및 응답 정제(extractCleanNarrative)
 */
(function (global) {
  'use strict';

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
      HALLUCINATION_ROLES: WR.HALLUCINATION_ROLES || ['학급회장', '부회장', '상장', '수상', '대표'],
      REDUNDANT_PHRASES: WR.REDUNDANT_PHRASES || [
        '다양한 여러', '여러 다양한', '정확하게 바르게',
        '적극적으로 열심히', '충분히 잘', '하는 모습을 보임'
      ],
      DENSITY_RULES: WR.NARRATIVE_DENSITY_RULES || {
        compact: { maxChars: 110 },
        standard: { maxChars: 135 },
        detailed: { maxChars: 170 }
      },
      MODE_LENGTH_GUIDES: WR.MODE_LENGTH_GUIDES || {
        subject: { recommendedMax: 170 },
        creative_auto_club: { recommendedMax: 340 },
        creative_career: { recommendedMax: 280 },
        behavior: { recommendedMax: 450 }
      },
      MEMO_STOPWORDS: new Set(WR.MEMO_STOPWORDS || ['학생', '활동', '수업', '참여', '노력']),
      GUARDRAILS_2026: guardrails
    };
  }

  // =========================================================================
  // 2. 메모·활동·문장 설계·유사도 유틸리티
  // =========================================================================
  function defaultGetItemMemo(row, itemName) {
    if (!row || !itemName) return '';
    const newKey = `${itemName}_메모`;
    if (Object.prototype.hasOwnProperty.call(row, newKey)) {
      return String(row[newKey] == null ? '' : row[newKey]);
    }
    const legacyKey = `메모(${itemName})`;
    return String(row[legacyKey] == null ? '' : row[legacyKey]);
  }

  function isNonEvalMetaName(name) {
    const s = String(name == null ? '' : name).trim();
    if (!s) return true;
    return ['번호', '이름', '학년', '반', '개별고정활동', '종합관찰메모', '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시'].includes(s) ||
      /동기화/.test(s) || /_메모$/.test(s) || /^메모\(/.test(s);
  }

  function getCleanSubjectItems(meta) {
    const raw = (meta && Array.isArray(meta.items)) ? meta.items : [];
    const seen = new Set();
    return raw.filter((it) => {
      const n = String((it && it.name) || '').trim();
      if (!n || isNonEvalMetaName(n) || seen.has(n)) return false;
      seen.add(n);
      return true;
    });
  }

  function defaultCollectStudentMemos(ws, r1) {
    const m = (ws && ws.meta) || {};
    const out = [];
    if (!r1) return out;
    if (m.mode === 'subject') {
      (m.items || []).forEach((it) => {
        const txt = defaultGetItemMemo(r1, it.name).trim();
        if (txt) out.push({ label: `${it.name} 메모`, text: txt });
      });
    } else if (m.mode === 'creative_auto_club') {
      const t1 = String(r1['자율·자치 역할·메모'] || '').trim();
      if (t1) out.push({ label: '자율·자치 역할·메모', text: t1 });
    } else if (m.mode === 'creative_career') {
      const t1 = String(r1['진로 역할·메모'] || '').trim();
      if (t1) out.push({ label: '진로 역할·메모', text: t1 });
    } else {
      const t1 = String(r1['구체적 행동 사례'] || '').trim();
      const t2 = String(r1['성장·변화 메모'] || '').trim();
      if (t1) out.push({ label: '구체적 행동 사례', text: t1 });
      if (t2) out.push({ label: '성장·변화 메모', text: t2 });
    }
    const gen = String(r1['종합관찰메모'] || '').trim();
    if (gen) out.push({ label: '종합관찰메모', text: gen });
    return out;
  }

  function defaultBuildRowInputSummary(ws, r1) {
    const m = (ws && ws.meta) || {};
    if (!r1) return '';
    if (m.mode === 'subject') {
      const cleanItems = getCleanSubjectItems(m);
      const parts = cleanItems.map((it) => {
        const memo = defaultGetItemMemo(r1, it.name).trim();
        return `${it.name}:${r1[it.name] || '미입력'}${memo ? `(${memo})` : ''}`;
      });
      if (String(r1['개별고정활동'] || '').trim() && r1['개별고정활동'] !== '(자동 배정)') {
        parts.push(`활동:${String(r1['개별고정활동']).trim()}`);
      }
      if (String(r1['종합관찰메모'] || '').trim()) {
        parts.push(`종합:${String(r1['종합관찰메모']).trim()}`);
      }
      return parts.join(' | ');
    }
    if (m.mode === 'creative_auto_club') {
      return `자율[${r1['자율·자치 활동'] || '-'}/${r1['자율·자치 참여도'] || '-'}${r1['자율·자치 역할·메모'] ? '/' + r1['자율·자치 역할·메모'] : ''}] · 동아리[${r1['동아리명'] || m.clubName || '-'}]`;
    }
    if (m.mode === 'creative_career') {
      return `흥미[${r1['진로 흥미·특기'] || '-'}] · 활동[${r1['진로 활동'] || '-'}${r1['진로 역할·메모'] ? '/' + r1['진로 역할·메모'] : ''}]`;
    }
    return `사례[${r1['구체적 행동 사례'] || '-'}] · 성장[${r1['성장·변화 유형'] || '없음'} ${r1['성장·변화 메모'] || ''}]`;
  }

  function extractMemoKeywords(memos, itemNames = []) {
    const { MEMO_STOPWORDS } = getRules();
    const itemTokenSet = new Set(
      (itemNames || []).join(' ').replace(/[^가-힣\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 2)
    );
    const kws = new Set();
    (memos || []).forEach((m) => {
      const tokens = String(m.text || '').replace(/[^가-힣\s]/g, ' ').split(/\s+/);
      tokens.forEach((tok) => {
        const w = tok.trim();
        if (w.length < 2 || MEMO_STOPWORDS.has(w) || itemTokenSet.has(w)) return;
        kws.add(w);
      });
    });
    return Array.from(kws);
  }

  function computeSentenceBlueprint(itemCount, totalMemoChars, density = 'standard') {
    const { DENSITY_RULES } = getRules();
    const rule = DENSITY_RULES[density] || DENSITY_RULES.standard;
    const count = Math.max(1, Number(itemCount) || 1);
    const sentences = count >= 3 || totalMemoChars >= 45 ? 2 : 1;
    const groups = sentences === 2
      ? [Math.ceil(count / 2), Math.max(1, Math.floor(count / 2))]
      : [count];
    return {
      sentences,
      groups,
      pattern: sentences === 2 ? '활동·배움 + 성장·태도' : '활동·배움 통합 서술',
      maxChars: rule.maxChars || 135
    };
  }

  function assignActivitiesForStudent(meta, r1, idx) {
    // 개별고정활동이 지정되어 있으면 최우선 배정
    const fixedAct = r1 && String(r1['개별고정활동'] || '').trim();
    if (fixedAct && fixedAct !== '(자동 배정)') {
      return [fixedAct];
    }
    const pool = (meta && Array.isArray(meta.activities)) ? meta.activities.filter(Boolean) : [];
    if (!pool.length) return [];
    return [pool[idx % pool.length]];
  }

  function computeTextSimilarity(a, b) {
    const cleanA = String(a || '').replace(/\s+/g, '');
    const cleanB = String(b || '').replace(/\s+/g, '');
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
  function runSixGuards(ws, r1, text, spec = null, peerTexts = [], helpers = {}) {
    const {
      WR,
      FORBIDDEN_2026,
      SUBJECT_BANNED_WORDS,
      STIGMA_WORDS,
      HALLUCINATION_ROLES,
      REDUNDANT_PHRASES,
      MODE_LENGTH_GUIDES,
      GUARDRAILS_2026
    } = getRules();

    const collectMemos = helpers.collectStudentMemos || defaultCollectStudentMemos;
    const buildSummary = helpers.buildRowInputSummary || defaultBuildRowInputSummary;

    const errors = [];
    const warnings = [];
    const t = String(text || '').trim();
    const m = (ws && ws.meta) || {};

    if (!t) {
      return {
        status: 'fail',
        statusLabel: '대기',
        similarityLabel: '-',
        maxSim: 0,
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
    if (!GUARDRAILS_2026.validEndWithDotRegex.test(t)) errors.push('[A] 끝맺음 음슴체 미흡');
    if (GUARDRAILS_2026.politeEndingRegex && GUARDRAILS_2026.politeEndingRegex.test(t)) {
      errors.push('[A] 하십시오/해요체 혼입 감지');
    }
    if (GUARDRAILS_2026.forbiddenSymbolsRegex && GUARDRAILS_2026.forbiddenSymbolsRegex.test(t)) {
      warnings.push('[A] 기재 지양 특수기호 포함');
    }

    const memos = collectMemos(ws, r1);
    const bp = spec && spec.blueprint ? spec.blueprint : null;
    const cleanItems = getCleanSubjectItems(m);
    const modeGuide = MODE_LENGTH_GUIDES[m.mode] || MODE_LENGTH_GUIDES.subject;
    const maxChars = m.mode === 'subject'
      ? (bp ? bp.maxChars : 135)
      : (modeGuide ? modeGuide.recommendedMax : 340);
    if (t.length > maxChars + 30) warnings.push(`[A] 권장 글자수(${maxChars}자) 초과(${t.length}자)`);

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

    // [D] 활동 반영 & 원문 복사율
    let activityMissing = false;
    const missingActivities = [];
    const acts = (spec && spec.assignedActivities) || [];
    if (m.mode === 'subject' && acts.length) {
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
    if (m.mode === 'subject' && cleanItems.length) {
      const srcTokens = cleanItems.map((x) => x.name).join(' ').replace(/[^가-힣\s]/g, '').split(/\s+/).filter((w) => w.length >= 2);
      if (srcTokens.length >= 6) {
        const uniq = Array.from(new Set(srcTokens));
        const hitCnt = uniq.filter((w) => t.includes(w)).length;
        if (hitCnt / uniq.length >= 0.65) {
          sourceCopyHigh = true;
          warnings.push('[D] 원문 복사율 과다 (핵심어 압축 필요)');
        }
      }
    }

    // [B] 2026 기재금지어 & 교과 지양어 & 시제/부정어
    FORBIDDEN_2026.forEach((w) => { if (t.includes(w)) errors.push(`[B] 기재금지어 '${w}'`); });
    if (m.mode === 'subject') {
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
    if (m.mode === 'subject' && r1 && cleanItems.length && cleanItems.every((it) => r1[it.name] === '상') && /노력이 필요/.test(t)) {
      warnings.push("[C] 전체 '상'인데 '노력이 필요' 혼입");
    }

    // [D] 구문 구조
    if (m.mode === 'subject') {
      if (GUARDRAILS_2026.midClauseEndingRegex.test(t)) {
        errors.push('[D] 중간 절 종결형(~음, ~함,) 나열 → ~고, ~며로 연결 필요');
      }
      if (GUARDRAILS_2026.duplicateGoRegex.test(t)) warnings.push('[D] 한 문장 내 ~고, 중복');
      if (bp) {
        const sents = t.split(/\.\s*/).filter(Boolean);
        if (sents.length !== bp.sentences) warnings.push(`[D] 목표 ${bp.sentences}문장 ≠ 실제 ${sents.length}문장`);
      }
    }

    // [E] 겹말/번역투 & 학급 유사도
    REDUNDANT_PHRASES.forEach((p) => { if (t.includes(p)) warnings.push(`[E] 겹말/번역투 '${p}'`); });

    let maxSim = 0;
    (peerTexts || []).forEach((pt) => {
      if (pt && pt !== t) {
        const s = computeTextSimilarity(t, pt);
        if (s > maxSim) maxSim = s;
      }
    });
    const simPct = Math.round(maxSim * 100);
    const similarityLabel = simPct >= 75 ? `유사 ${simPct}%` : `양호 (${simPct}%)`;

    // [F] 미입력 직책/수상 환각 의심
    if (r1) {
      const inpStr = buildSummary(ws, r1);
      HALLUCINATION_ROLES.forEach((w) => {
        if (t.includes(w) && !inpStr.includes(w)) errors.push(`[F] 미입력 직책/수상('${w}') 환각 의심`);
      });
    }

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
      errors,
      warnings,
      needsRetry: errors.length > 0,
      memoMissing,
      missingMemoTexts,
      activityMissing,
      missingActivities,
      sourceCopyHigh
    };

    return global.PhaseH
      ? global.PhaseH.enrichGuardResult(ws, r1, t, spec || {}, baseGuard)
      : baseGuard;
  }

  function revalidateAllTab2Rows(ctx, silent = false) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') ctx.syncTab2RowsFromTab1();

    const ws = ctx.state.ws;
    const collectMemos = ctx.collectStudentMemos || defaultCollectStudentMemos;
    const peerTexts = (ws.tab2Rows || []).map((r2) => String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim());

    (ws.tab2Rows || []).forEach((r2, idx) => {
      const r1 = ws.tab1Rows[idx];
      const disp = peerTexts[idx];
      const memos = collectMemos(ws, r1);
      const totalMemoChars = memos.reduce((acc, x) => acc + x.text.length, 0);
      const bp = ws.meta.mode === 'subject'
        ? computeSentenceBlueprint((ws.meta.items || []).length, totalMemoChars, ws.meta.narrativeDensity || 'standard')
        : null;
      const acts = ws.meta.mode === 'subject' ? assignActivitiesForStudent(ws.meta, r1, idx) : [];
      r2._guardDetail = runSixGuards(ws, r1, disp, { blueprint: bp, assignedActivities: acts }, peerTexts, {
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
    const cleaned = String(rawText || '').replace(/```json|```/gi, '').trim();
    if (!cleaned) return '';
    if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
      try {
        const parsed = JSON.parse(cleaned);
        if (typeof parsed === 'string') return parsed.trim();
        if (Array.isArray(parsed) && parsed[0]) {
          return String(parsed[0].text || parsed[0].revised || parsed[0].narrative || '').trim();
        }
        if (parsed && typeof parsed === 'object') {
          return String(parsed.text || parsed.revised || parsed.narrative || parsed.result || '').trim();
        }
      } catch (_) {}
    }
    return cleaned.replace(/^["']|["']$/g, '').trim();
  }

  function buildAiPromptForStudent(ws, r1, idx, usedEndings = [], helpers = {}) {
    const {
      WR,
      FORBIDDEN_2026,
      SUBJECT_BANNED_WORDS,
      SUBJECT_BANNED_EXCEPTIONS,
      STIGMA_WORDS,
      DENSITY_RULES,
      MODE_LENGTH_GUIDES
    } = getRules();

    const collectMemos = helpers.collectStudentMemos || defaultCollectStudentMemos;
    const buildSummary = helpers.buildRowInputSummary || defaultBuildRowInputSummary;

    const m = (ws && ws.meta) || {};
    const grade = Number(m.grade) || 3;
    const mode = m.mode || 'subject';
    const memos = collectMemos(ws, r1);
    const totalMemoChars = memos.reduce((acc, x) => acc + x.text.length, 0);
    const cleanItems = getCleanSubjectItems(m);
    const bp = mode === 'subject'
      ? computeSentenceBlueprint(cleanItems.length, totalMemoChars, m.narrativeDensity || 'standard')
      : null;
    const acts = mode === 'subject' ? assignActivitiesForStudent(m, r1, idx) : [];
    const modeGuide = MODE_LENGTH_GUIDES[mode] || MODE_LENGTH_GUIDES.subject;
    const targetMaxChars = mode === 'subject'
      ? (bp ? bp.maxChars : (DENSITY_RULES[m.narrativeDensity] || DENSITY_RULES.standard).maxChars)
      : (modeGuide ? modeGuide.recommendedMax : 340);

    // 1) 2022 개정 교육과정 영역 조회 (사용자 설정 평가영역 우선, 없으면 공식 영역)
    const customDomain = String(m.domain || '').trim();
    const domains = customDomain
      ? [customDomain]
      : ((mode === 'subject' && typeof WR.getDomainsForSubjectAndGrade === 'function')
        ? WR.getDomainsForSubjectAndGrade(m.subject, grade)
        : []);

    // 2) 교과·모드별 교사 서술어 변주 풀 회전 추천 (학급 내 표현 중복 방지)
    const verbPool = typeof WR.getTeacherVerbs === 'function'
      ? WR.getTeacherVerbs(mode === 'subject' ? m.subject : mode)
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

    const modeLabelMap = {
      subject: `교과학습발달상황 (${m.subject || '교과'})`,
      creative_auto_club: '창의적 체험활동 (자율·자치 및 동아리활동)',
      creative_career: '창의적 체험활동 (진로활동)',
      behavior: '행동특성 및 종합의견'
    };

    const forbiddenSample = FORBIDDEN_2026.slice(0, 14).join(', ');
    const bannedSubjectRule = mode === 'subject'
      ? `\n- 교과 세특 지양어(${SUBJECT_BANNED_WORDS.join(', ')}) 사용 금지 (단, ${SUBJECT_BANNED_EXCEPTIONS.join('·')} 등 교육과정 복합어는 허용). 문두 '이는 ' 시작 금지.`
      : '';

    const systemInstruction = `당신은 대한민국 공립 초등학교 ${grade}학년 담임교사다.
[2026학년도 초등학교 학교생활기록부 기재요령 및 2022 개정 교육과정 준수]
- 영역: ${modeLabelMap[mode] || '수행평가'}${domains.length ? ` (2022 개정 영역: ${domains.join(', ')})` : ''}
- 문체: 자연스러운 초등 담임교사 관찰 서술, 표준 명사형 어미(음슴체: ~함, ~임, ~보임, ~나감, ~돋보임.)로 끝맺음. 하십시오/해요체 및 과거형(~했음, ~였음) 금지.
- 구문: 중간 절에 종결형+쉼표(~함, ~감,) 나열 금지, 한 문장 내 '~고,' 중복 금지, 특수기호(★, ※, ① 등) 금지.
- 기재 절대 금지어: ${forbiddenSample} 등 공인어학시험·사교육·교외수상·부모직업·영재/천재 표현 절대 금지.${bannedSubjectRule}
- 사실 기반: 입력되지 않은 직책(회장·대표)·수상·상장 창작(환각) 금지. 부정적 낙인 대신 성장 지향적·교육적 표현 사용.
- 출력 형식: 인사말·설명·따옴표·JSON 없이 오직 완성된 평가문 텍스트만 출력하라.`;

    const memoLines = memos.length
      ? memos.map((x) => `- ${x.label}: ${x.text}`).join('\n')
      : '- 별도 관찰 메모 없음 (입력된 성취 수준과 활동 맥락을 자연스럽게 반영)';

    const promptParts = [
      `[학생 정보] ${grade}학년 ${r1['이름'] || ''} (${r1['번호'] || idx + 1}번)`,
      `[입력 요약] ${buildSummary(ws, r1)}`,
      `[교사 관찰 메모]\n${memoLines}`
    ];

    // 2단계 평가 설정 마법사 확장 필드 지원 (성취기준·평가기준)
    if (mode === 'subject' && String(m.achievementStandard || '').trim()) {
      promptParts.push(`[성취기준]\n${String(m.achievementStandard).trim()}`);
    }
    if (mode === 'subject' && String(m.evalCriteria || '').trim()) {
      promptParts.push(`[평가기준 핵심] ${String(m.evalCriteria).trim()}`);
    }

    if (acts.length) promptParts.push(`[참고 수업 활동] ${acts.join(', ')}`);
    if (bp) promptParts.push(`[목표 문장 설계] 총 ${bp.sentences}문장, 가독성 권장 ${targetMaxChars}자 이내`);
    else promptParts.push(`[분량 가이드] 가독성 권장 ${targetMaxChars}자 이내 (초등 나이스 글자수 무제한)`);
    if (rotatedVerbs.length) promptParts.push(`[자연스러운 서술어 참고(변주용)] ${rotatedVerbs.join(' / ')}`);
    if (usedEndings.length) promptParts.push(`[직전 학생과 중복 회피할 종결 표현] ${usedEndings.slice(-3).join(', ')}`);
    if (growthGuides.length) promptParts.push(`[성장 지향 순화 가이드]\n- ${growthGuides.join('\n- ')}`);
    promptParts.push('위 내용을 자연스럽게 녹여 완성된 초등 생기부 평가문만 출력하라.');

    return {
      systemInstruction,
      prompt: promptParts.join('\n\n')
    };
  }

  // =========================================================================
  // 5. 선택 학생 순차 AI 일괄 생성 루프 (runBatchGeneration)
  // =========================================================================
  async function runBatchGeneration(ctx, selectedOnly = true) {
    if (!ctx || !ctx.state) return;
    const state = ctx.state;
    const { WR } = getRules();

    if (ctx.guardLocked && ctx.guardLocked('AI 생성')) return;
    if (state.isGeneratingAi) return ctx.showToast && ctx.showToast('이미 AI 작업이 진행 중입니다.', 'warn');

    const targets = (state.ws.tab1Rows || []).filter((r) => !selectedOnly || r._checked);
    if (!targets.length) return ctx.showToast && ctx.showToast('대상 학생을 선택해 주세요.', 'warn');

    const conn = state.conn || {};
    const engine = conn.aiEngine || 'gemini_gas';
    if (engine === 'gemini_neon_bridge') {
      if (typeof ctx.openNeonBatchPrompt === 'function') {
        ctx.openNeonBatchPrompt(targets);
      } else if (ctx.showToast) {
        ctx.showToast('Neon 브릿지 모드입니다. [🔑 GAS·AI 설정]에서 GAS 또는 직접 API 키를 선택해 주세요.', 'info');
      }
      return;
    }

    if (!conn.gasUrl && !conn.apiKey) {
      return ctx.showToast && ctx.showToast('먼저 [🔑 GAS·AI 설정]에서 GAS URL 또는 Gemini API Key를 입력해 주세요.', 'warn');
    }

    state.isGeneratingAi = true;
    state.abortAiRequested = false;
    const abortBtn = document.getElementById('abortAiGenBtn');
    if (abortBtn) abortBtn.classList.remove('hidden');

    const myEpoch = state.workspaceEpoch;
    const usedEndings = [];
    const cleanItems = getCleanSubjectItems(state.ws.meta);
    let successCount = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        if (myEpoch !== state.workspaceEpoch || state.abortAiRequested) break;
        const r1 = targets[i];
        const idx = state.ws.tab1Rows.findIndex((x) => x._id === r1._id);
        const r2 = state.ws.tab2Rows[idx];
        if (ctx.setProgress) {
          ctx.setProgress(Math.round((i / targets.length) * 100), `${r1['이름'] || `${idx + 1}번`} 생성 중... (${i + 1}/${targets.length})`);
        }

        const promptSpec = buildAiPromptForStudent(state.ws, r1, idx, usedEndings, {
          collectStudentMemos: ctx.collectStudentMemos,
          buildRowInputSummary: ctx.buildRowInputSummary
        });

        const res = await ctx.callGasApi('callGemini', {
          systemInstruction: promptSpec.systemInstruction,
          prompt: promptSpec.prompt
        });

        if (res && res.ok && res.text && r2) {
          const extracted = extractCleanNarrative(res.text);
          const collectMemos = ctx.collectStudentMemos || defaultCollectStudentMemos;
          const cleaned = typeof WR.polishTeacherNarrative === 'function'
            ? WR.polishTeacherNarrative(extracted, {
                mode: state.ws.meta.mode,
                grade: state.ws.meta.grade,
                subject: state.ws.meta.subject,
                memos: collectMemos(state.ws, r1),
                level: cleanItems[0] ? r1[cleanItems[0].name] : ''
              })
            : extracted;

          r2['AI 중간 결과값'] = cleaned;
          if (!r2['최종 출력본(교사 수정)']) r2['최종 출력본(교사 수정)'] = cleaned;
          r2['최종 수정일시'] = ctx.nowKst ? ctx.nowKst() : new Date().toLocaleString('ko-KR');

          const tailMatch = cleaned.match(/[가-힣]{2,6}\.$/);
          if (tailMatch) usedEndings.push(tailMatch[0]);
          successCount++;
        } else if (!res || !res.ok) {
          if (ctx.showToast) {
            ctx.showToast(`${r1['이름'] || `${idx + 1}번`} 생성 실패: ${(res && res.error) || '응답 오류'}`, 'error');
          }
        }

        if (ctx.setProgress) {
          ctx.setProgress(Math.round(((i + 1) / targets.length) * 100), `${r1['이름'] || `${idx + 1}번`} 완료 (${i + 1}/${targets.length})`);
        }
      }

      revalidateAllTab2Rows(ctx, true);
      if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(true);

      if (ctx.showToast) {
        ctx.showToast(
          state.abortAiRequested
            ? `AI 작업을 중단했습니다. (${successCount}/${targets.length}명 반영)`
            : `AI 생성 완료 (${successCount}/${targets.length}명 반영)`,
          state.abortAiRequested ? 'warn' : 'success'
        );
      }
    } finally {
      state.isGeneratingAi = false;
      state.abortAiRequested = false;
      if (abortBtn) abortBtn.classList.add('hidden');
    }
  }

  global.AiEngine = {
    extractMemoKeywords,
    computeSentenceBlueprint,
    assignActivitiesForStudent,
    computeTextSimilarity,
    runSixGuards,
    revalidateAllTab2Rows,
    extractCleanNarrative,
    buildAiPromptForStudent,
    runBatchGeneration
  };
})(window);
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
      HALLUCINATION_ROLES: WR.HALLUCINATION_ROLES || ['학급회장', '부회장', '상장', '수상', '대표'],
      REDUNDANT_PHRASES: WR.REDUNDANT_PHRASES || [
        '다양한 여러', '여러 다양한', '정확하게 바르게',
        '적극적으로 열심히', '충분히 잘', '하는 모습을 보임'
      ],
      DENSITY_RULES: WR.NARRATIVE_DENSITY_RULES || {
        compact: { maxChars: 110 },
        standard: { maxChars: 135 },
        detailed: { maxChars: 170 }
      },
      MODE_LENGTH_GUIDES: WR.MODE_LENGTH_GUIDES || {
        subject: { recommendedMax: 170 },
        creative_auto_club: { recommendedMax: 340 },
        creative_career: { recommendedMax: 280 },
        behavior: { recommendedMax: 450 }
      },
      MEMO_STOPWORDS: new Set(WR.MEMO_STOPWORDS || ['학생', '활동', '수업', '참여', '노력']),
      GUARDRAILS_2026: guardrails
    };
  }

  // =========================================================================
  // 2. 메모·활동·문장 설계·유사도 유틸리티
  // =========================================================================
  function defaultGetItemMemo(row, itemName) {
    if (!row || !itemName) return '';
    const newKey = `${itemName}_메모`;
    if (Object.prototype.hasOwnProperty.call(row, newKey)) {
      return String(row[newKey] == null ? '' : row[newKey]);
    }
    const legacyKey = `메모(${itemName})`;
    return String(row[legacyKey] == null ? '' : row[legacyKey]);
  }

  function isNonEvalMetaName(name) {
    const s = String(name == null ? '' : name).trim();
    if (!s) return true;
    return ['번호', '이름', '학년', '반', '개별고정활동', '종합관찰메모', '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시'].includes(s) ||
      /동기화/.test(s) || /_메모$/.test(s) || /^메모\(/.test(s);
  }

  function getCleanSubjectItems(meta) {
    const raw = (meta && Array.isArray(meta.items)) ? meta.items : [];
    const seen = new Set();
    return raw.filter((it) => {
      const n = String((it && it.name) || '').trim();
      if (!n || isNonEvalMetaName(n) || seen.has(n)) return false;
      seen.add(n);
      return true;
    });
  }

  function defaultCollectStudentMemos(ws, r1) {
    const m = (ws && ws.meta) || {};
    const out = [];
    if (!r1) return out;
    if (m.mode === 'subject') {
      (m.items || []).forEach((it) => {
        const txt = defaultGetItemMemo(r1, it.name).trim();
        if (txt) out.push({ label: `${it.name} 메모`, text: txt });
      });
    } else if (m.mode === 'creative_auto_club') {
      const t1 = String(r1['자율·자치 역할·메모'] || '').trim();
      if (t1) out.push({ label: '자율·자치 역할·메모', text: t1 });
    } else if (m.mode === 'creative_career') {
      const t1 = String(r1['진로 역할·메모'] || '').trim();
      if (t1) out.push({ label: '진로 역할·메모', text: t1 });
    } else {
      const t1 = String(r1['구체적 행동 사례'] || '').trim();
      const t2 = String(r1['성장·변화 메모'] || '').trim();
      if (t1) out.push({ label: '구체적 행동 사례', text: t1 });
      if (t2) out.push({ label: '성장·변화 메모', text: t2 });
    }
    const gen = String(r1['종합관찰메모'] || '').trim();
    if (gen) out.push({ label: '종합관찰메모', text: gen });
    return out;
  }

  function defaultBuildRowInputSummary(ws, r1) {
    const m = (ws && ws.meta) || {};
    if (!r1) return '';
    if (m.mode === 'subject') {
      const cleanItems = getCleanSubjectItems(m);
      const parts = cleanItems.map((it) => {
        const memo = defaultGetItemMemo(r1, it.name).trim();
        return `${it.name}:${r1[it.name] || '미입력'}${memo ? `(${memo})` : ''}`;
      });
      if (String(r1['개별고정활동'] || '').trim() && r1['개별고정활동'] !== '(자동 배정)') {
        parts.push(`활동:${String(r1['개별고정활동']).trim()}`);
      }
      if (String(r1['종합관찰메모'] || '').trim()) {
        parts.push(`종합:${String(r1['종합관찰메모']).trim()}`);
      }
      return parts.join(' | ');
    }
    if (m.mode === 'creative_auto_club') {
      return `자율[${r1['자율·자치 활동'] || '-'}/${r1['자율·자치 참여도'] || '-'}${r1['자율·자치 역할·메모'] ? '/' + r1['자율·자치 역할·메모'] : ''}] · 동아리[${r1['동아리명'] || m.clubName || '-'}]`;
    }
    if (m.mode === 'creative_career') {
      return `흥미[${r1['진로 흥미·특기'] || '-'}] · 활동[${r1['진로 활동'] || '-'}${r1['진로 역할·메모'] ? '/' + r1['진로 역할·메모'] : ''}]`;
    }
    return `사례[${r1['구체적 행동 사례'] || '-'}] · 성장[${r1['성장·변화 유형'] || '없음'} ${r1['성장·변화 메모'] || ''}]`;
  }

  function extractMemoKeywords(memos, itemNames = []) {
    const { MEMO_STOPWORDS } = getRules();
    const itemTokenSet = new Set(
      (itemNames || []).join(' ').replace(/[^가-힣\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 2)
    );
    const kws = new Set();
    (memos || []).forEach((m) => {
      const tokens = String(m.text || '').replace(/[^가-힣\s]/g, ' ').split(/\s+/);
      tokens.forEach((tok) => {
        const w = tok.trim();
        if (w.length < 2 || MEMO_STOPWORDS.has(w) || itemTokenSet.has(w)) return;
        kws.add(w);
      });
    });
    return Array.from(kws);
  }

  function computeSentenceBlueprint(itemCount, totalMemoChars, density = 'standard') {
    const { DENSITY_RULES } = getRules();
    const rule = DENSITY_RULES[density] || DENSITY_RULES.standard;
    const count = Math.max(1, Number(itemCount) || 1);
    const sentences = count >= 3 || totalMemoChars >= 45 ? 2 : 1;
    const groups = sentences === 2
      ? [Math.ceil(count / 2), Math.max(1, Math.floor(count / 2))]
      : [count];
    return {
      sentences,
      groups,
      pattern: sentences === 2 ? '활동·배움 + 성장·태도' : '활동·배움 통합 서술',
      maxChars: rule.maxChars || 135
    };
  }

  function assignActivitiesForStudent(meta, r1, idx) {
    // 개별고정활동이 지정되어 있으면 최우선 배정
    const fixedAct = r1 && String(r1['개별고정활동'] || '').trim();
    if (fixedAct && fixedAct !== '(자동 배정)') {
      return [fixedAct];
    }
    const pool = (meta && Array.isArray(meta.activities)) ? meta.activities.filter(Boolean) : [];
    if (!pool.length) return [];
    return [pool[idx % pool.length]];
  }

  function computeTextSimilarity(a, b) {
    const cleanA = String(a || '').replace(/\s+/g, '');
    const cleanB = String(b || '').replace(/\s+/g, '');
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
  function runSixGuards(ws, r1, text, spec = null, peerTexts = [], helpers = {}) {
    const {
      WR,
      FORBIDDEN_2026,
      SUBJECT_BANNED_WORDS,
      STIGMA_WORDS,
      HALLUCINATION_ROLES,
      REDUNDANT_PHRASES,
      MODE_LENGTH_GUIDES,
      GUARDRAILS_2026
    } = getRules();

    const collectMemos = helpers.collectStudentMemos || defaultCollectStudentMemos;
    const buildSummary = helpers.buildRowInputSummary || defaultBuildRowInputSummary;

    const errors = [];
    const warnings = [];
    const t = String(text || '').trim();
    const m = (ws && ws.meta) || {};

    if (!t) {
      return {
        status: 'fail',
        statusLabel: '대기',
        similarityLabel: '-',
        maxSim: 0,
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
    if (!GUARDRAILS_2026.validEndWithDotRegex.test(t)) errors.push('[A] 끝맺음 음슴체 미흡');
    if (GUARDRAILS_2026.politeEndingRegex && GUARDRAILS_2026.politeEndingRegex.test(t)) {
      errors.push('[A] 하십시오/해요체 혼입 감지');
    }
    if (GUARDRAILS_2026.forbiddenSymbolsRegex && GUARDRAILS_2026.forbiddenSymbolsRegex.test(t)) {
      warnings.push('[A] 기재 지양 특수기호 포함');
    }

    const memos = collectMemos(ws, r1);
    const bp = spec && spec.blueprint ? spec.blueprint : null;
    const cleanItems = getCleanSubjectItems(m);
    const modeGuide = MODE_LENGTH_GUIDES[m.mode] || MODE_LENGTH_GUIDES.subject;
    const maxChars = m.mode === 'subject'
      ? (bp ? bp.maxChars : 135)
      : (modeGuide ? modeGuide.recommendedMax : 340);
    if (t.length > maxChars + 30) warnings.push(`[A] 권장 글자수(${maxChars}자) 초과(${t.length}자)`);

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

    // [D] 활동 반영 & 원문 복사율
    let activityMissing = false;
    const missingActivities = [];
    const acts = (spec && spec.assignedActivities) || [];
    if (m.mode === 'subject' && acts.length) {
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
    if (m.mode === 'subject' && cleanItems.length) {
      const srcTokens = cleanItems.map((x) => x.name).join(' ').replace(/[^가-힣\s]/g, '').split(/\s+/).filter((w) => w.length >= 2);
      if (srcTokens.length >= 6) {
        const uniq = Array.from(new Set(srcTokens));
        const hitCnt = uniq.filter((w) => t.includes(w)).length;
        if (hitCnt / uniq.length >= 0.65) {
          sourceCopyHigh = true;
          warnings.push('[D] 원문 복사율 과다 (핵심어 압축 필요)');
        }
      }
    }

    // [B] 2026 기재금지어 & 교과 지양어 & 시제/부정어
    FORBIDDEN_2026.forEach((w) => { if (t.includes(w)) errors.push(`[B] 기재금지어 '${w}'`); });
    if (m.mode === 'subject') {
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
    if (m.mode === 'subject' && r1 && cleanItems.length && cleanItems.every((it) => r1[it.name] === '상') && /노력이 필요/.test(t)) {
      warnings.push("[C] 전체 '상'인데 '노력이 필요' 혼입");
    }

    // [D] 구문 구조
    if (m.mode === 'subject') {
      if (GUARDRAILS_2026.midClauseEndingRegex.test(t)) {
        errors.push('[D] 중간 절 종결형(~음, ~함,) 나열 → ~고, ~며로 연결 필요');
      }
      if (GUARDRAILS_2026.duplicateGoRegex.test(t)) warnings.push('[D] 한 문장 내 ~고, 중복');
      if (bp) {
        const sents = t.split(/\.\s*/).filter(Boolean);
        if (sents.length !== bp.sentences) warnings.push(`[D] 목표 ${bp.sentences}문장 ≠ 실제 ${sents.length}문장`);
      }
    }

    // [E] 겹말/번역투 & 학급 유사도
    REDUNDANT_PHRASES.forEach((p) => { if (t.includes(p)) warnings.push(`[E] 겹말/번역투 '${p}'`); });

    let maxSim = 0;
    (peerTexts || []).forEach((pt) => {
      if (pt && pt !== t) {
        const s = computeTextSimilarity(t, pt);
        if (s > maxSim) maxSim = s;
      }
    });
    const simPct = Math.round(maxSim * 100);
    const similarityLabel = simPct >= 75 ? `유사 ${simPct}%` : `양호 (${simPct}%)`;

    // [F] 미입력 직책/수상 환각 의심
    if (r1) {
      const inpStr = buildSummary(ws, r1);
      HALLUCINATION_ROLES.forEach((w) => {
        if (t.includes(w) && !inpStr.includes(w)) errors.push(`[F] 미입력 직책/수상('${w}') 환각 의심`);
      });
    }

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
      errors,
      warnings,
      needsRetry: errors.length > 0,
      memoMissing,
      missingMemoTexts,
      activityMissing,
      missingActivities,
      sourceCopyHigh
    };

    return global.PhaseH
      ? global.PhaseH.enrichGuardResult(ws, r1, t, spec || {}, baseGuard)
      : baseGuard;
  }

  function revalidateAllTab2Rows(ctx, silent = false) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') ctx.syncTab2RowsFromTab1();

    const ws = ctx.state.ws;
    const collectMemos = ctx.collectStudentMemos || defaultCollectStudentMemos;
    const peerTexts = (ws.tab2Rows || []).map((r2) => String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim());

    (ws.tab2Rows || []).forEach((r2, idx) => {
      const r1 = ws.tab1Rows[idx];
      const disp = peerTexts[idx];
      const memos = collectMemos(ws, r1);
      const totalMemoChars = memos.reduce((acc, x) => acc + x.text.length, 0);
      const bp = ws.meta.mode === 'subject'
        ? computeSentenceBlueprint((ws.meta.items || []).length, totalMemoChars, ws.meta.narrativeDensity || 'standard')
        : null;
      const acts = ws.meta.mode === 'subject' ? assignActivitiesForStudent(ws.meta, r1, idx) : [];
      r2._guardDetail = runSixGuards(ws, r1, disp, { blueprint: bp, assignedActivities: acts }, peerTexts, {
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
    const cleaned = String(rawText || '').replace(/```json|```/gi, '').trim();
    if (!cleaned) return '';
    if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
      try {
        const parsed = JSON.parse(cleaned);
        if (typeof parsed === 'string') return parsed.trim();
        if (Array.isArray(parsed) && parsed[0]) {
          return String(parsed[0].text || parsed[0].revised || parsed[0].narrative || '').trim();
        }
        if (parsed && typeof parsed === 'object') {
          return String(parsed.text || parsed.revised || parsed.narrative || parsed.result || '').trim();
        }
      } catch (_) {}
    }
    return cleaned.replace(/^["']|["']$/g, '').trim();
  }

  function buildAiPromptForStudent(ws, r1, idx, usedEndings = [], helpers = {}) {
    const {
      WR,
      FORBIDDEN_2026,
      SUBJECT_BANNED_WORDS,
      SUBJECT_BANNED_EXCEPTIONS,
      STIGMA_WORDS,
      DENSITY_RULES,
      MODE_LENGTH_GUIDES
    } = getRules();

    const collectMemos = helpers.collectStudentMemos || defaultCollectStudentMemos;
    const buildSummary = helpers.buildRowInputSummary || defaultBuildRowInputSummary;

    const m = (ws && ws.meta) || {};
    const grade = Number(m.grade) || 3;
    const mode = m.mode || 'subject';
    const memos = collectMemos(ws, r1);
    const totalMemoChars = memos.reduce((acc, x) => acc + x.text.length, 0);
    const cleanItems = getCleanSubjectItems(m);
    const bp = mode === 'subject'
      ? computeSentenceBlueprint(cleanItems.length, totalMemoChars, m.narrativeDensity || 'standard')
      : null;
    const acts = mode === 'subject' ? assignActivitiesForStudent(m, r1, idx) : [];
    const modeGuide = MODE_LENGTH_GUIDES[mode] || MODE_LENGTH_GUIDES.subject;
    const targetMaxChars = mode === 'subject'
      ? (bp ? bp.maxChars : (DENSITY_RULES[m.narrativeDensity] || DENSITY_RULES.standard).maxChars)
      : (modeGuide ? modeGuide.recommendedMax : 340);

    // 1) 2022 개정 교육과정 영역 조회 (사용자 설정 평가영역 우선, 없으면 공식 영역)
    const customDomain = String(m.domain || '').trim();
    const domains = customDomain
      ? [customDomain]
      : ((mode === 'subject' && typeof WR.getDomainsForSubjectAndGrade === 'function')
        ? WR.getDomainsForSubjectAndGrade(m.subject, grade)
        : []);

    // 2) 교과·모드별 교사 서술어 변주 풀 회전 추천 (학급 내 표현 중복 방지)
    const verbPool = typeof WR.getTeacherVerbs === 'function'
      ? WR.getTeacherVerbs(mode === 'subject' ? m.subject : mode)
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

    const modeLabelMap = {
      subject: `교과학습발달상황 (${m.subject || '교과'})`,
      creative_auto_club: '창의적 체험활동 (자율·자치 및 동아리활동)',
      creative_career: '창의적 체험활동 (진로활동)',
      behavior: '행동특성 및 종합의견'
    };

    const forbiddenSample = FORBIDDEN_2026.slice(0, 14).join(', ');
    const bannedSubjectRule = mode === 'subject'
      ? `\n- 교과 세특 지양어(${SUBJECT_BANNED_WORDS.join(', ')}) 사용 금지 (단, ${SUBJECT_BANNED_EXCEPTIONS.join('·')} 등 교육과정 복합어는 허용). 문두 '이는 ' 시작 금지.`
      : '';

    const systemInstruction = `당신은 대한민국 공립 초등학교 ${grade}학년 담임교사다.
[2026학년도 초등학교 학교생활기록부 기재요령 및 2022 개정 교육과정 준수]
- 영역: ${modeLabelMap[mode] || '수행평가'}${domains.length ? ` (2022 개정 영역: ${domains.join(', ')})` : ''}
- 문체: 자연스러운 초등 담임교사 관찰 서술, 표준 명사형 어미(음슴체: ~함, ~임, ~보임, ~나감, ~돋보임.)로 끝맺음. 하십시오/해요체 및 과거형(~했음, ~였음) 금지.
- 구문: 중간 절에 종결형+쉼표(~함, ~감,) 나열 금지, 한 문장 내 '~고,' 중복 금지, 특수기호(★, ※, ① 등) 금지.
- 기재 절대 금지어: ${forbiddenSample} 등 공인어학시험·사교육·교외수상·부모직업·영재/천재 표현 절대 금지.${bannedSubjectRule}
- 사실 기반: 입력되지 않은 직책(회장·대표)·수상·상장 창작(환각) 금지. 부정적 낙인 대신 성장 지향적·교육적 표현 사용.
- 출력 형식: 인사말·설명·따옴표·JSON 없이 오직 완성된 평가문 텍스트만 출력하라.`;

    const memoLines = memos.length
      ? memos.map((x) => `- ${x.label}: ${x.text}`).join('\n')
      : '- 별도 관찰 메모 없음 (입력된 성취 수준과 활동 맥락을 자연스럽게 반영)';

    const promptParts = [
      `[학생 정보] ${grade}학년 ${r1['이름'] || ''} (${r1['번호'] || idx + 1}번)`,
      `[입력 요약] ${buildSummary(ws, r1)}`,
      `[교사 관찰 메모]\n${memoLines}`
    ];

    // 2단계 평가 설정 마법사 확장 필드 지원 (성취기준·평가기준)
    if (mode === 'subject' && String(m.achievementStandard || '').trim()) {
      promptParts.push(`[성취기준]\n${String(m.achievementStandard).trim()}`);
    }
    if (mode === 'subject' && String(m.evalCriteria || '').trim()) {
      promptParts.push(`[평가기준 핵심] ${String(m.evalCriteria).trim()}`);
    }

    if (acts.length) promptParts.push(`[참고 수업 활동] ${acts.join(', ')}`);
    if (bp) promptParts.push(`[목표 문장 설계] 총 ${bp.sentences}문장, 가독성 권장 ${targetMaxChars}자 이내`);
    else promptParts.push(`[분량 가이드] 가독성 권장 ${targetMaxChars}자 이내 (초등 나이스 글자수 무제한)`);
    if (rotatedVerbs.length) promptParts.push(`[자연스러운 서술어 참고(변주용)] ${rotatedVerbs.join(' / ')}`);
    if (usedEndings.length) promptParts.push(`[직전 학생과 중복 회피할 종결 표현] ${usedEndings.slice(-3).join(', ')}`);
    if (growthGuides.length) promptParts.push(`[성장 지향 순화 가이드]\n- ${growthGuides.join('\n- ')}`);
    promptParts.push('위 내용을 자연스럽게 녹여 완성된 초등 생기부 평가문만 출력하라.');

    return {
      systemInstruction,
      prompt: promptParts.join('\n\n')
    };
  }

  // =========================================================================
  // 5. 선택 학생 순차 AI 일괄 생성 루프 (runBatchGeneration)
  // =========================================================================
  async function runBatchGeneration(ctx, selectedOnly = true) {
    if (!ctx || !ctx.state) return;
    const state = ctx.state;
    const { WR } = getRules();

    if (ctx.guardLocked && ctx.guardLocked('AI 생성')) return;
    if (state.isGeneratingAi) return ctx.showToast && ctx.showToast('이미 AI 작업이 진행 중입니다.', 'warn');

    const targets = (state.ws.tab1Rows || []).filter((r) => !selectedOnly || r._checked);
    if (!targets.length) return ctx.showToast && ctx.showToast('대상 학생을 선택해 주세요.', 'warn');

    const conn = state.conn || {};
    const engine = conn.aiEngine || 'gemini_gas';
    if (engine === 'gemini_neon_bridge') {
      if (typeof ctx.openNeonBatchPrompt === 'function') {
        ctx.openNeonBatchPrompt(targets);
      } else if (ctx.showToast) {
        ctx.showToast('Neon 브릿지 모드입니다. [🔑 GAS·AI 설정]에서 GAS 또는 직접 API 키를 선택해 주세요.', 'info');
      }
      return;
    }

    if (!conn.gasUrl && !conn.apiKey) {
      return ctx.showToast && ctx.showToast('먼저 [🔑 GAS·AI 설정]에서 GAS URL 또는 Gemini API Key를 입력해 주세요.', 'warn');
    }

    state.isGeneratingAi = true;
    state.abortAiRequested = false;
    const abortBtn = document.getElementById('abortAiGenBtn');
    if (abortBtn) abortBtn.classList.remove('hidden');

    const myEpoch = state.workspaceEpoch;
    const usedEndings = [];
    const cleanItems = getCleanSubjectItems(state.ws.meta);
    let successCount = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        if (myEpoch !== state.workspaceEpoch || state.abortAiRequested) break;
        const r1 = targets[i];
        const idx = state.ws.tab1Rows.findIndex((x) => x._id === r1._id);
        const r2 = state.ws.tab2Rows[idx];
        if (ctx.setProgress) {
          ctx.setProgress(Math.round((i / targets.length) * 100), `${r1['이름'] || `${idx + 1}번`} 생성 중... (${i + 1}/${targets.length})`);
        }

        const promptSpec = buildAiPromptForStudent(state.ws, r1, idx, usedEndings, {
          collectStudentMemos: ctx.collectStudentMemos,
          buildRowInputSummary: ctx.buildRowInputSummary
        });

        const res = await ctx.callGasApi('callGemini', {
          systemInstruction: promptSpec.systemInstruction,
          prompt: promptSpec.prompt
        });

        if (res && res.ok && res.text && r2) {
          const extracted = extractCleanNarrative(res.text);
          const collectMemos = ctx.collectStudentMemos || defaultCollectStudentMemos;
          const cleaned = typeof WR.polishTeacherNarrative === 'function'
            ? WR.polishTeacherNarrative(extracted, {
                mode: state.ws.meta.mode,
                grade: state.ws.meta.grade,
                subject: state.ws.meta.subject,
                memos: collectMemos(state.ws, r1),
                level: cleanItems[0] ? r1[cleanItems[0].name] : ''
              })
            : extracted;

          r2['AI 중간 결과값'] = cleaned;
          if (!r2['최종 출력본(교사 수정)']) r2['최종 출력본(교사 수정)'] = cleaned;
          r2['최종 수정일시'] = ctx.nowKst ? ctx.nowKst() : new Date().toLocaleString('ko-KR');

          const tailMatch = cleaned.match(/[가-힣]{2,6}\.$/);
          if (tailMatch) usedEndings.push(tailMatch[0]);
          successCount++;
        } else if (!res || !res.ok) {
          if (ctx.showToast) {
            ctx.showToast(`${r1['이름'] || `${idx + 1}번`} 생성 실패: ${(res && res.error) || '응답 오류'}`, 'error');
          }
        }

        if (ctx.setProgress) {
          ctx.setProgress(Math.round(((i + 1) / targets.length) * 100), `${r1['이름'] || `${idx + 1}번`} 완료 (${i + 1}/${targets.length})`);
        }
      }

      revalidateAllTab2Rows(ctx, true);
      if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
      if (typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(true);

      if (ctx.showToast) {
        ctx.showToast(
          state.abortAiRequested
            ? `AI 작업을 중단했습니다. (${successCount}/${targets.length}명 반영)`
            : `AI 생성 완료 (${successCount}/${targets.length}명 반영)`,
          state.abortAiRequested ? 'warn' : 'success'
        );
      }
    } finally {
      state.isGeneratingAi = false;
      state.abortAiRequested = false;
      if (abortBtn) abortBtn.classList.add('hidden');
    }
  }

  global.AiEngine = {
    extractMemoKeywords,
    computeSentenceBlueprint,
    assignActivitiesForStudent,
    computeTextSimilarity,
    runSixGuards,
    revalidateAllTab2Rows,
    extractCleanNarrative,
    buildAiPromptForStudent,
    runBatchGeneration
  };
})(window);
