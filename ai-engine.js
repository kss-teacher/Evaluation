/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - AI 생성·프롬프트·6중 검증 모듈 (ai-engine.js)
 *
 * [역할]
 * - 1-3단계 분리: 프롬프트 조립, 응답 정제, 6중 검증(runSixGuards), 배치 생성 루프
 * - 제안서 기준 반영: 글자수 하한 80자 / 기본값 100자 / 상한 120자 (±10자 완충 경고)
 * - 학급 내 유사도 정밀 판별: 공백·문장부호 정규화 후 100% 동일 포함 유사도 계산 및 대상 학생 이름 명시
 */
(function (global) {
  'use strict';

  const NON_EVAL_ITEM_NAMES = new Set([
    '번호', '이름', '학년', '반', '개별고정활동', '종합관찰메모',
    '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시',
    '자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명',
    '진로 흥미·특기', '진로 활동', '진로 역할·메모',
    '구체적 행동 사례', '성장·변화 유형', '성장·변화 메모'
  ]);

  function getRules() {
    const WR = global.WritingRules || {};
    return {
      WR,
      FORBIDDEN_2026: WR.FORBIDDEN_2026 || [],
      SUBJECT_BANNED_WORDS: WR.SUBJECT_BANNED_WORDS || [],
      STIGMA_WORDS: WR.STIGMA_WORDS || [],
      HALLUCINATION_ROLES: WR.HALLUCINATION_ROLES || [],
      REDUNDANT_PHRASES: WR.REDUNDANT_PHRASES || [],
      MODE_LENGTH_GUIDES: WR.MODE_LENGTH_GUIDES || {},
      DENSITY_RULES: WR.NARRATIVE_DENSITY_RULES || {
        compact: { label: '간결', maxChars: 110 },
        standard: { label: '표준', maxChars: 120 },
        detailed: { label: '상세', maxChars: 120 }
      },
      GUARDRAILS_2026: WR.RECORD_GUARDRAILS_2026 || {
        awardAndInstitutionTerms: [],
        forbiddenSymbolsRegex: /[①-⑮★☆♥♡※◆◇■□●○▲△▶▷☞☎]/,
        validEndWithDotRegex: /[가-힣](?:함|임|음|짐|됨|봄|감|옴|냄|씀|읽음|보임|지님|나감|참여함|노력함|수행함)\.$|\.$/
      }
    };
  }

  function isValidEvalItem(it) {
    const name = String((it && it.name) || '').trim();
    if (!name || NON_EVAL_ITEM_NAMES.has(name) || /동기화/.test(name)) return false;
    if (/_메모$/.test(name) || /^메모\(/.test(name)) return false;
    return true;
  }

  function getCleanSubjectItems(meta) {
    const raw = (meta && Array.isArray(meta.items)) ? meta.items : [];
    const seen = new Set();
    return raw.filter((it) => {
      const n = String((it && it.name) || '').trim();
      if (!isValidEvalItem(it) || seen.has(n)) return false;
      seen.add(n);
      return true;
    });
  }

  function defaultGetItemMemo(row, itemName) {
    if (!row || !itemName) return '';
    const k1 = `${itemName}_메모`;
    if (Object.prototype.hasOwnProperty.call(row, k1)) return String(row[k1] == null ? '' : row[k1]);
    const k2 = `메모(${itemName})`;
    return String(row[k2] == null ? '' : row[k2]);
  }

  function defaultCollectStudentMemos(ws, r1) {
    const m = (ws && ws.meta) || {};
    const out = [];
    if (!r1) return out;
    if (m.mode === 'subject') {
      getCleanSubjectItems(m).forEach((it) => {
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

  function buildRowInputSummary(ws, r1) {
    const m = (ws && ws.meta) || {};
    if (!r1) return '';
    if (m.mode === 'subject') {
      const parts = getCleanSubjectItems(m).map((it) => {
        const memo = defaultGetItemMemo(r1, it.name).trim();
        return `${it.name}:${r1[it.name] || '미입력'}${memo ? `(${memo})` : ''}`;
      });
      if (String(r1['종합관찰메모'] || '').trim()) parts.push(`종합:${String(r1['종합관찰메모']).trim()}`);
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

  // =========================================================================
  // 1. 문장 설계(하한 80 / 기본 100 / 상한 120) & 활동 분산 배정
  // =========================================================================
  function computeSentenceBlueprint(itemCount, totalMemoChars, density = 'standard') {
    const { WR, DENSITY_RULES } = getRules();
    const rule = DENSITY_RULES[density] || DENSITY_RULES.standard;
    const count = Math.max(1, Number(itemCount) || 1);
    const chars = Math.max(0, Number(totalMemoChars) || 0);

    let sentences = 1;
    if (chars >= 180 || count >= 6) {
      sentences = 3;
    } else if (chars >= 65 || count >= 3) {
      sentences = 2;
    } else {
      sentences = 1;
    }

    const groupingSpec = typeof WR.getSentenceGroupingSpec === 'function'
      ? WR.getSentenceGroupingSpec(sentences)
      : {
          sentenceCount: sentences,
          mode: sentences <= 3 ? 'go_myeo_chain' : (sentences === 4 ? 'grouped_2_2' : (sentences === 5 ? 'grouped_3_2' : 'grouped_3_3')),
          groups: sentences <= 3 ? [sentences] : (sentences === 4 ? [2, 2] : (sentences === 5 ? [3, 2] : [3, 3])),
          label: sentences <= 3 ? `${sentences}문장 ('~고, ~며' 자연 연결)` : `${sentences}문장 묶음 연결`,
          guide: sentences <= 3
            ? "1~3문장 구간이므로 '-고' 뒤에 쉼표(,)를 붙여 '-고,' 형태로 이어 주고 '-며'와 함께 자연스럽게 연결하되 한 문장 내 '-고,' 중복은 피함"
            : `${sentences}문장을 의미 단락 묶음으로 나누어 자연스럽게 연결`
        };

    // 하한 80자, 기본값 100자, 상한 120자 기준 (±10자 완충 구간은 검증 단계에서 경고로 처리)
    const minChars = 80;
    const defaultChars = 100;
    const maxChars = 120;

    return {
      sentences,
      groups: [...groupingSpec.groups],
      mode: groupingSpec.mode,
      groupingLabel: groupingSpec.label,
      groupingGuide: groupingSpec.guide,
      pattern: groupingSpec.label,
      minChars,
      defaultChars,
      maxChars,
      densityLabel: rule.label || density
    };
  }

  function assignActivitiesForStudent(meta, r1, idx) {
    const pool = (meta && Array.isArray(meta.activities)) ? meta.activities.map((a) => String(a || '').trim()).filter(Boolean) : [];
    if (!pool.length) return [];
    const fixed = r1 && String(r1['개별고정활동'] || '').trim();
    if (fixed) {
      const others = pool.filter((a) => a !== fixed);
      return [fixed].concat(others.slice(0, 1));
    }
    const start = (Math.max(0, Number(idx) || 0)) % pool.length;
    const picked = [pool[start]];
    if (pool.length >= 2) {
      picked.push(pool[(start + 1) % pool.length]);
    }
    return picked;
  }

  function getRotatedVerbs(subjectOrMode, idx) {
    const { WR } = getRules();
    const bank = typeof WR.getTeacherVerbs === 'function' ? WR.getTeacherVerbs(subjectOrMode) : [];
    if (!bank.length) return [];
    const safeIdx = Math.max(0, Number(idx) || 0);
    const out = [];
    for (let i = 0; i < Math.min(3, bank.length); i++) {
      out.push(bank[(safeIdx + i) % bank.length]);
    }
    return out;
  }

  // =========================================================================
  // 2. 유사도 계산 (공백·구두점 정규화 후 100% 동일 포함 정밀 판별)
  // =========================================================================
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
    setA.forEach((g) => {
      if (setB.has(g)) inter++;
    });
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
      MODE_LENGTH_GUIDES,
      GUARDRAILS_2026
    } = getRules();

    const collectMemos = helpers.collectStudentMemos || defaultCollectStudentMemos;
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

    // [A] 형식·어미·분량(하한 80 / 기본 100 / 상한 120, ±10자 완충 경고)·메모 반영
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
    const minChars = m.mode === 'subject' ? (bp ? bp.minChars : 80) : 80;
    const defaultChars = m.mode === 'subject' ? (bp ? bp.defaultChars : 100) : 100;
    const maxChars = m.mode === 'subject'
      ? (bp ? bp.maxChars : 120)
      : Math.min(120, modeGuide ? modeGuide.recommendedMax : 120);

    // ±10자 완충 구간(70~79자, 121~130자)은 경고, 70자 미만 또는 130자 초과는 오류로 판정
    if (t.length < minChars - 10) {
      errors.push(`[A] 글자수 부족 (${t.length}자 / 하한 ${minChars}자, 기본 ${defaultChars}자)`);
    } else if (t.length < minChars) {
      warnings.push(`[A] 하한 완충 경고 (${t.length}자 / 하한 ${minChars}자, 기본 ${defaultChars}자)`);
    } else if (t.length > maxChars + 10) {
      errors.push(`[A] 글자수 초과 (${t.length}자 / 상한 ${maxChars}자, 기본 ${defaultChars}자)`);
    } else if (t.length > maxChars) {
      warnings.push(`[A] 상한 완충 경고 (${t.length}자 / 상한 ${maxChars}자, 기본 ${defaultChars}자)`);
    }

    let memoMissing = false;
    let missingMemoTexts = [];
    if (memos.length) {
      const compactText = t.replace(/\s+/g, '');
      memos.forEach((mm) => {
        const keywords = String(mm.text || '')
          .split(/[^가-힣A-Za-z0-9]+/)
          .filter((w) => w.length >= 2 && !(WR.MEMO_STOPWORDS || []).includes(w));
        if (keywords.length) {
          const hit = keywords.some((kw) => compactText.includes(kw));
          if (!hit) {
            memoMissing = true;
            missingMemoTexts.push(mm.text);
          }
        }
      });
      if (memoMissing) {
        errors.push('[A] 교사 관찰 메모 미반영');
      }
    }

    // [B] 교과 세특 금지어·문두 표현 및 2026 기재금지어
    if (m.mode === 'subject') {
      if (/^이는\s+/.test(t)) errors.push("[B] '이는~' 시작 금지");
      const bannedHits = typeof WR.findSubjectBannedWords === 'function'
        ? WR.findSubjectBannedWords(t)
        : SUBJECT_BANNED_WORDS.filter((w) => t.includes(w));
      if (bannedHits.length) {
        errors.push(`[B] 교과 세특 금지어(${bannedHits.join(', ')})`);
      }
    }

    FORBIDDEN_2026.forEach((w) => {
      if (t.includes(w)) errors.push(`[B] 2026 기재금지어 '${w}'`);
    });

    // [C] 낙인 표현·기재 유의어
    STIGMA_WORDS.forEach((w) => {
      if (t.includes(w)) errors.push(`[C] 낙인 표현 '${w}'`);
    });

    const cautionTerms = GUARDRAILS_2026.awardAndInstitutionTerms || [];
    cautionTerms.forEach((w) => {
      if (t.includes(w)) warnings.push(`[C] 기재 유의어 '${w}' (맥락 확인)`);
    });

    // [D] 목표 문장 수 & 중간 절 종결형(쉼표 나열)
    const sentencesCount = t.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean).length;
    if (bp && bp.sentences && Math.abs(sentencesCount - bp.sentences) >= 2) {
      warnings.push(`[D] 목표 ${bp.sentences}문장 ≠ 실제 ${sentencesCount}문장`);
    }
    if (m.mode === 'subject') {
      const midHit = typeof WR.findMidClauseEnding === 'function'
        ? WR.findMidClauseEnding(t)
        : (GUARDRAILS_2026.midClauseEndingRegex && t.match(GUARDRAILS_2026.midClauseEndingRegex));
      if (midHit) {
        errors.push('[D] 중간 절 종결형(~음, ~함,) 나열 → ~고, ~며로 연결 필요');
      }
    }

    // [E] 겹말/번역투 & 학급 유사도 (유사 대상 학생 이름·번호 명시)
    REDUNDANT_PHRASES.forEach((p) => {
      if (t.includes(p)) warnings.push(`[E] 겹말/번역투 '${p}'`);
    });

    let maxSim = 0;
    let matchedPeer = null;
    const normalizedPeers = (peerEntries || []).map((entry, i) => {
      if (typeof entry === 'string') return { text: entry, label: `${i + 1}번 학생` };
      return entry || { text: '', label: `${i + 1}번 학생` };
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

    // [F] 미입력 직책/수상 환각 의심
    const rawAllText = JSON.stringify(r1 || {}) + JSON.stringify(m || {});
    HALLUCINATION_ROLES.forEach((role) => {
      if (t.includes(role) && !rawAllText.includes(role)) {
        warnings.push(`[F] 미입력 직책/수상 환각 의심 '${role}'`);
      }
    });

    let activityMissing = false;
    let missingActivities = [];
    const assignedActs = (spec && Array.isArray(spec.assignedActivities)) ? spec.assignedActivities : [];
    if (m.mode === 'subject' && assignedActs.length && cleanItems.length) {
      const compactT = t.replace(/\s+/g, '');
      assignedActs.forEach((act) => {
        const kw = String(act || '').replace(/\s+/g, '').slice(0, 4);
        if (kw.length >= 2 && !compactT.includes(kw)) {
          activityMissing = true;
          missingActivities.push(act);
        }
      });
    }

    const sourceCopyHigh = memos.some((mm) => computeTextSimilarity(t, mm.text) >= 0.85);

    const status = errors.length ? 'fail' : warnings.length ? 'warn' : 'pass';
    const statusLabel = status === 'pass'
      ? '✅ 통과(6/6)'
      : status === 'warn'
        ? `⚠️ 보완(${warnings.length})`
        : `❌ 위반(${errors.length})`;

    const baseResult = {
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

    if (global.PhaseH && typeof global.PhaseH.enrichGuardResult === 'function') {
      return global.PhaseH.enrichGuardResult(ws, r1, t, spec || {}, baseResult);
    }
    return { ...baseResult, issues: [] };
  }

  function revalidateAllTab2Rows(ctx, silent = false) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') ctx.syncTab2RowsFromTab1();

    const ws = ctx.state.ws;
    const collectMemos = ctx.collectStudentMemos || defaultCollectStudentMemos;
    const peerEntries = (ws.tab2Rows || []).map((r2, i) => {
      const no = r2['번호'] !== undefined && r2['번호'] !== '' ? r2['번호'] : (i + 1);
      const name = String(r2['이름'] || '').trim() || '이름 없음';
      return {
        id: r2._id,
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
      const bp = ws.meta.mode === 'subject'
        ? computeSentenceBlueprint(getCleanSubjectItems(ws.meta).length, totalMemoChars, ws.meta.narrativeDensity || 'standard')
        : null;
      const acts = ws.meta.mode === 'subject' ? assignActivitiesForStudent(ws.meta, r1, idx) : [];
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
  function buildAiPromptForStudent(ws, r1, idx, spec, ctx) {
    const { WR } = getRules();
    const m = (ws && ws.meta) || {};
    const memos = (ctx.collectStudentMemos || defaultCollectStudentMemos)(ws, r1);
    const bp = spec && spec.blueprint ? spec.blueprint : null;
    const acts = (spec && spec.assignedActivities) || [];
    const rotatedVerbs = getRotatedVerbs(m.mode === 'subject' ? m.subject : m.mode, idx);
    const gradeLevelGuide = typeof WR.buildGradeAndLevelGuidance === 'function'
      ? WR.buildGradeAndLevelGuidance(m.grade, m.mode === 'subject' ? (r1[getCleanSubjectItems(m)[0] && getCleanSubjectItems(m)[0].name] || '') : '')
      : '';

    const promptParts = [
      `당신은 대한민국 공립 초등학교 ${m.grade || 3}학년 담임교사입니다.`,
      `2026 초등 학교생활기록부 기재요령과 2022 개정 교육과정에 맞춰 학생의 관찰 사실에 기반한 평가문을 1개 작성하세요.`,
      `[필수 규칙] 음슴체(~함., ~임., ~보임., ~나감.) 종결, 현재형 서술, 환각·낙인·특수기호 금지, 학급 내 다른 학생과 중복되지 않는 자연스러운 표현 사용.`,
      `[연결·문장 구조] 1~3문장일 때는 연결 구간마다 '-고'와 '-며'를 활용하되 반드시 '-고' 뒤에 쉼표(,)를 붙여 '-고,' 형태로 자연스럽게 이어 주고(쉼표 중복 ',,' 및 한 문장 내 '-고,' 반복 금지), 4문장은 2+2, 5문장은 3+2, 6문장 이상은 3+3 묶음 호흡을 유지하세요.`
    ];

    if (m.mode === 'subject') {
      promptParts.push(`[과목/영역] ${m.subject || '교과'}${m.domain ? ` (${m.domain})` : ''}`);
      if (m.achievementStandard) promptParts.push(`[성취기준] ${m.achievementStandard}`);
      if (m.evalCriteria) promptParts.push(`[평가기준] ${m.evalCriteria}`);
    }
    if (gradeLevelGuide) promptParts.push(`[학년·수준 가이드] ${gradeLevelGuide}`);
    promptParts.push(`[학생 입력 요약] ${(ctx.buildRowInputSummary || buildRowInputSummary)(ws, r1)}`);
    if (memos.length) {
      promptParts.push(`[교사 관찰 메모]\n${memos.map((x) => `- ${x.label}: ${x.text}`).join('\n')}`);
    }
    if (acts.length) {
      promptParts.push(`[배정 활동] ${acts.join(', ')}`);
    }
    if (bp) {
      promptParts.push(`[목표 문장 설계] 총 ${bp.sentences}문장 · 연결 구조(${bp.groupingLabel}) · ${bp.groupingGuide} · 문장당 35~50자 내외로 짧고 간결하게, 기본 ${bp.defaultChars || 100}자(하한 ${bp.minChars || 80}자 ~ 상한 ${bp.maxChars || 120}자, ±10자 완충) 이내로 작성`);
    } else {
      promptParts.push(`[분량 가이드] 기본 100자 내외(하한 80자 ~ 상한 120자, ±10자 완충)로 짧고 간결하게 작성`);
    }
    if (rotatedVerbs.length) {
      promptParts.push(`[서술어 참고] ${rotatedVerbs.join(' / ')}`);
    }
    promptParts.push('출력은 부가 설명 없이 완성된 평가문 본문만 한 덩어리로 제시하세요.');

    return promptParts.join('\n\n');
  }

  function extractCleanNarrative(rawText) {
    const { WR } = getRules();
    let cleaned = String(rawText || '')
      .replace(/```[a-zA-Z]*\n?/g, '')
      .replace(/```/g, '')
      .replace(/^(?:결과|평가문|작성 결과|답변)\s*[:：]\s*/i, '')
      .trim();

    if (typeof WR.polishTeacherNarrative === 'function') {
      cleaned = WR.polishTeacherNarrative(cleaned);
    }
    return cleaned;
  }

  // =========================================================================
  // 5. 일괄 생성 루프 (runBatchGeneration)
  // =========================================================================
  async function runBatchGeneration(ctx, onlyChecked = true) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('AI 생성')) return;
    if (ctx.state.isGeneratingAi) {
      if (ctx.showToast) ctx.showToast('이미 AI 작업이 진행 중입니다.', 'warn');
      return;
    }

    const ws = ctx.state.ws;
    const rows1 = ws.tab1Rows || [];
    const targets = [];
    rows1.forEach((r1, idx) => {
      if (!onlyChecked || r1._checked) targets.push({ r1, idx });
    });

    if (!targets.length) {
      if (ctx.showToast) ctx.showToast('AI 생성할 학생을 먼저 선택해 주세요.', 'warn');
      return;
    }

    if (typeof ctx.syncTab2RowsFromTab1 === 'function') ctx.syncTab2RowsFromTab1();

    const myEpoch = ctx.state.workspaceEpoch;
    ctx.state.isGeneratingAi = true;
    ctx.state.abortAiRequested = false;
    const abortBtn = document.getElementById('abortAiGenBtn');
    if (abortBtn) abortBtn.classList.remove('hidden');

    let doneCount = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        if (myEpoch !== ctx.state.workspaceEpoch || ctx.state.abortAiRequested) break;
        const { r1, idx } = targets[i];
        const r2 = ws.tab2Rows[idx];
        if (!r2) continue;

        const pct = Math.round(((i + 1) / targets.length) * 100);
        if (typeof ctx.setProgress === 'function') {
          ctx.setProgress(pct, `✨ ${i + 1}/${targets.length}명 AI 생성 중... (${r1['이름'] || `${idx + 1}번`})`);
        }

        const memos = (ctx.collectStudentMemos || defaultCollectStudentMemos)(ws, r1);
        const totalMemoChars = memos.reduce((acc, x) => acc + x.text.length, 0);
        const bp = ws.meta.mode === 'subject'
          ? computeSentenceBlueprint(getCleanSubjectItems(ws.meta).length, totalMemoChars, ws.meta.narrativeDensity || 'standard')
          : null;
        const acts = ws.meta.mode === 'subject' ? assignActivitiesForStudent(ws.meta, r1, idx) : [];
        const prompt = buildAiPromptForStudent(ws, r1, idx, { blueprint: bp, assignedActivities: acts }, ctx);

        const res = await ctx.callGasApi('callGemini', {
          prompt,
          temperature: 0.45
        });

        if (myEpoch !== ctx.state.workspaceEpoch) break;

        if (res && res.ok && res.text) {
          const clean = extractCleanNarrative(res.text);
          r2['입력요약'] = (ctx.buildRowInputSummary || buildRowInputSummary)(ws, r1);
          r2['AI 중간 결과값'] = clean;
          if (!String(r2['최종 출력본(교사 수정)'] || '').trim()) {
            r2['최종 출력본(교사 수정)'] = clean;
          }
          const disp = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '');
          r2['글자수'] = disp.length;
          if (typeof ctx.calcNeisBytes === 'function') {
            r2['나이스 바이트'] = ctx.calcNeisBytes(disp);
          }
          r2['최종 수정일시'] = typeof ctx.nowKst === 'function' ? ctx.nowKst() : '';
          doneCount++;
        } else if (ctx.showToast) {
          ctx.showToast(`${r1['이름'] || `${idx + 1}번`} 생성 실패: ${(res && res.error) || '응답 오류'}`, 'error');
        }

        if (i < targets.length - 1 && !ctx.state.abortAiRequested) {
          await new Promise((resolve) => setTimeout(resolve, 600));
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
      if (ctx.showToast) {
        ctx.showToast(`✨ AI 생성 완료 (${doneCount}/${targets.length}명 반영)`, 'success');
      }
    }
  }

  global.AiEngine = {
    buildRowInputSummary,
    computeSentenceBlueprint,
    assignActivitiesForStudent,
    computeTextSimilarity,
    runSixGuards,
    revalidateAllTab2Rows,
    buildAiPromptForStudent,
    extractCleanNarrative,
    runBatchGeneration
  };
})(window);
