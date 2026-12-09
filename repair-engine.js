/**
 * Phase H: 6중 검증 기반 지능형 2-Tier 교정 엔진 (repair-engine.js)
 * - H-1: 구조화 진단(Structured Diagnostics) 및 정규식 사각지대 보완
 * - H-2: Tier 1 결정론적 즉시 규칙 교정 + Tier 2 AI 최소 편집(Minimal-Edit) 정밀 교정
 * - H-3: 단어 단위 LCS Inline Diff 미리보기 및 원클릭 액션 진단 카드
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
  const FALLBACK_MID_CLAUSE_END_RE = /(?:[가-힣]{1,3}\s+(?:감|함|임|됨|봄|옴|냄|씀)|[가-힣]{2,}(?:음|함|임|감|됨|봄|옴|냄|씀|나감|보임|지님|읽음|여김|익힘)),\s+/;
  const FALLBACK_VALID_END_NO_DOT_RE = /[가-힣](?:함|임|음|짐|됨|봄|감|옴|냄|씀|읽음|보임|지님|나감|참여함|노력함|수행함|여김|익힘|나타냄|드러냄)$/;

  function getRulePhraseMap() {
    const wr = global.WritingRules;
    return (wr && wr.REDUNDANT_REPLACE_MAP) ? wr.REDUNDANT_REPLACE_MAP : FALLBACK_PHRASE_MAP;
  }

  function getMidClauseEndRe() {
    const wr = global.WritingRules;
    return (wr && wr.RECORD_GUARDRAILS_2026 && wr.RECORD_GUARDRAILS_2026.midClauseEndingRegex)
      ? wr.RECORD_GUARDRAILS_2026.midClauseEndingRegex
      : FALLBACK_MID_CLAUSE_END_RE;
  }

  function getValidEndNoDotRe() {
    const wr = global.WritingRules;
    return (wr && wr.RECORD_GUARDRAILS_2026 && wr.RECORD_GUARDRAILS_2026.validEndNoDotRegex)
      ? wr.RECORD_GUARDRAILS_2026.validEndNoDotRegex
      : FALLBACK_VALID_END_NO_DOT_RE;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escAttr(s) {
    return esc(s).replace(/`/g, '&#96;');
  }

  // =========================================================================
  // H-1. 구조화 진단(Structured Diagnostics) 확장
  // =========================================================================
  function enrichGuardResult(ws, r1, text, spec, baseGuard) {
    if (!baseGuard) return baseGuard;
    const t = String(text || '').trim();
    const m = (ws && ws.meta) || {};
    const issues = [];
    const errors = [...(baseGuard.errors || [])];
    const warnings = [...(baseGuard.warnings || [])];

    if (!t) {
      return { ...baseGuard, issues };
    }

    const bp = spec && spec.blueprint ? spec.blueprint : null;
    const sents = t.split(/\.\s*/).filter(Boolean);
    const midClauseRe = getMidClauseEndRe();
    const validEndNoDotRe = getValidEndNoDotRe();
    const phraseMap = getRulePhraseMap();
    const commaMatch = m.mode === 'subject' ? t.match(midClauseRe) : null;
    const canSplitByComma = Boolean(commaMatch && bp && sents.length < bp.sentences);

    // 1) 정규식 사각지대 보완: 공백 뒤 1음절 보조용언 종결형('다져 감,') 추가 포착
    if (commaMatch && !errors.some((e) => e.includes('중간 절 종결형'))) {
      const spanTxt = commaMatch[0].trim();
      errors.push(`[D] 중간 절 종결형('${spanTxt}') 나열 감지`);
    }

    let seq = 1;
    const pushIssue = (severity, rawMsg) => {
      const id = `I_${seq++}`;
      const codeMatch = rawMsg.match(/^\[([A-F])\]/);
      const code = codeMatch ? codeMatch[1] : 'G';
      const item = {
        id,
        code,
        severity,
        message: rawMsg,
        span: '',
        fixType: 'ai',
        ruleKey: '',
        btnLabel: '🪄 AI 교정'
      };

      // Tier 1 결정론적 규칙 매핑
      if (rawMsg.includes("'이는~' 시작 금지")) {
        item.fixType = 'rule';
        item.ruleKey = 'strip_ineun';
        item.span = '이는 ';
        item.btnLabel = '⚡ 즉시 제거';
      } else if (rawMsg.includes('끝맺음 음슴체 미흡') && validEndNoDotRe.test(t)) {
        item.fixType = 'rule';
        item.ruleKey = 'add_period';
        item.span = t.slice(-4);
        item.btnLabel = '⚡ 마침표 추가';
      } else if (rawMsg.includes('중간 절 종결형') && canSplitByComma) {
        item.fixType = 'rule';
        item.ruleKey = 'split_comma';
        item.span = commaMatch[0].trim();
        item.btnLabel = '⚡ 즉시 문장 분리';
      } else if (rawMsg.includes('목표') && rawMsg.includes('실제') && canSplitByComma) {
        item.fixType = 'rule';
        item.ruleKey = 'split_comma';
        item.span = commaMatch[0].trim();
        item.btnLabel = '⚡ 즉시 문장 분리';
      } else if (rawMsg.includes('겹말/번역투')) {
        const pm = rawMsg.match(/'([^']+)'/);
        if (pm && phraseMap[pm[1]]) {
          item.fixType = 'rule';
          item.ruleKey = 'replace_phrase';
          item.span = pm[1];
          item.btnLabel = '⚡ 즉시 다듬기';
        }
      } else if (rawMsg.includes('기재 지양 특수기호')) {
        item.fixType = 'rule';
        item.ruleKey = 'strip_symbols';
        item.btnLabel = '⚡ 기호 제거';
      } else if (rawMsg.includes('고유 관찰 메모 반영 미흡')) {
        item.btnLabel = '🪄 메모 보강';
      } else if (rawMsg.includes('배정 활동 누락')) {
        item.btnLabel = '🪄 활동 반영';
      } else if (rawMsg.includes('원문 복사율 과다')) {
        item.btnLabel = '🪄 압축 재서술';
      } else if (rawMsg.includes('권장 글자수')) {
        item.btnLabel = '🪄 분량 압축';
      }
      issues.push(item);
    };

    errors.forEach((e) => pushIssue('error', e));
    warnings.forEach((w) => pushIssue('warn', w));

    // 유사도 75%↑ 별도 액션 이슈 추가
    if ((baseGuard.maxSim || 0) >= 0.75) {
      issues.push({
        id: `I_${seq++}`,
        code: 'E',
        severity: 'warn',
        message: `[E] 학급 유사도 ${Math.round(baseGuard.maxSim * 100)}% (표현 중복)`,
        span: '',
        fixType: 'ai',
        ruleKey: '',
        btnLabel: '🪄 AI 변주'
      });
    }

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
      const m = src.match(getMidClauseEndRe());
      if (!m) return null;
      const replaced = m[0].replace(/,\s+$/, '. ');
      const revised = src.replace(m[0], replaced);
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

    const systemInstruction = `당신은 대한민국 공립 초등학교 ${m.grade || '1'}학년 담임교사이자 생기부 문장 정밀 교정 전문가다.
[핵심 원칙: 최소 편집(Minimal-Edit Surgical Repair)]
- 기존 문장에서 잘 쓰인 구체적 사실, 관찰 내용, 활동은 최대한 그대로 보존하라.
- 오직 [지적된 오류 목록]에 해당하는 구간만 외과적으로 최소 수정하라.
- 2026 초등 생기부 기재요령(기재금지어·낙인어·환각 금지, 표준국어대사전 음슴체 '~함/~임/~보임/~나감.', 현재형, 긍정 성장 표현)을 100% 준수하라.`;

    const prompt = `[현재 평가문 (보존 기반)]
"${currentText}"

[지적된 오류 목록 (반드시 모두 해결)]
${issueLines}

[참고 원본 정보 (누락 보강 시 활용)]
- 입력 요약: ${ctx.buildRowInputSummary(ws, r1)}
- 교사 관찰 메모:
${memoLines}
- 배정 수업 활동: ${acts.length ? acts.join(', ') : '없음'}${bp ? `\n- 목표 구문 설계도: 총 ${bp.sentences}문장, 절 배분 [${bp.groups.join('+')}], 패턴(${bp.pattern}), 권장 ${bp.maxChars}자 이내` : ''}${growthHintBlock}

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
          revised: String(parsed.revised).trim(),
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
              revised: String(parsed.revised).trim(),
              changeNote: String(parsed.changeNote || 'AI 정밀 교정 완료').trim()
            };
          }
        } catch (__) {}
      }
    }
    return {
      revised: cleaned || fallbackText,
      changeNote: 'AI 정밀 교정 완료'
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
  // H-3. 탭 2 UI 렌더러 (액션 진단 카드 + Inline Diff 카드 + 1-Click Undo)
  // =========================================================================
  function renderActionableDiagnostics(r2, g) {
    if (!g || !Array.isArray(g.issues) || !g.issues.length) return '';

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

    return `<div class="mt-1 pt-1 border-t border-slate-100 text-[10px] space-y-0.5">${itemsHtml}${batchBtn}</div>`;
  }

  function renderInlineDiffCard(rowId, pendingDiff, hasUndo) {
    let html = '';
    if (pendingDiff) {
      const diffHtml = renderWordDiffHtml(pendingDiff.before, pendingDiff.after);
      html += `<div class="mt-2 p-2.5 rounded-xl bg-indigo-50/90 border-2 border-indigo-300 space-y-1.5 shadow-sm">
        <div class="flex items-center justify-between gap-2 text-[10px]">
          <span class="font-extrabold text-indigo-900">🔍 교정 미리보기 (Inline Diff)</span>
          <span class="text-indigo-700 font-semibold truncate">${esc(pendingDiff.changeNote || '')}</span>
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
  // H-2 ~ H-4. 실행 컨트롤러 (단건 규칙 / 단건 AI / 행 일괄 / 전체 일괄 / Undo)
  // =========================================================================
  function getRowContext(ctx, rowId) {
    const idx = ctx.state.ws.tab2Rows.findIndex((r) => r._id === rowId);
    if (idx === -1) return null;
    const r2 = ctx.state.ws.tab2Rows[idx];
    const r1 = ctx.state.ws.tab1Rows[idx];
    const ws = ctx.state.ws;
    const memos = ctx.collectStudentMemos(ws, r1);
    const totalMemoChars = memos.reduce((acc, x) => acc + x.text.length, 0);
    const bp = ws.meta.mode === 'subject'
      ? ctx.computeSentenceBlueprint((ws.meta.items || []).length, totalMemoChars, ws.meta.narrativeDensity || 'standard')
      : null;
    const acts = ws.meta.mode === 'subject' ? ctx.assignActivitiesForStudent(ws.meta, r1, idx, bp) : [];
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
    // 규칙 교정은 바로 Diff 미리보기를 띄워 교사가 1클릭 확정 또는 즉시 적용 가능하게 함
    applyFinalTextWithUndo(ctx, rowId, patched.revised, `⚡ ${patched.changeNote}`);
  }

  async function runAiTargetedRepair(ctx, rowId, specificIssueId = null, autoApply = false) {
    if (ctx.guardLocked('AI 정밀 교정')) return false;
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
      ctx.showToast('교정할 오류·보완 사항이 없습니다.', 'info');
      return false;
    }

    const promptSpec = buildTargetedRepairPrompt(rc.ws, rc.r1, rc.currentText, targetIssues, rc.spec, ctx);

    // Neon 브릿지 모드 호환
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
      ctx.showToast('수정된 변경 사항이 없습니다.', 'info');
      return false;
    }

    if (autoApply) {
      applyFinalTextWithUndo(ctx, rowId, parsed.revised, '');
      return true;
    }

    ctx.state.pendingRepairDiffs[rowId] = {
      before: rc.currentText,
      after: parsed.revised,
      changeNote: parsed.changeNote
    };
    ctx.renderTab2();
    ctx.showToast(`🔍 ${rc.r1['이름'] || ''} 교정 미리보기가 준비되었습니다. 비교 후 [✓ 교정본 적용]을 눌러주세요.`, 'success');
    return true;
  }

  // 행 단위 하이브리드 교정 (Tier 1 먼저 → 남은 오류만 Tier 2 AI)
  async function runRowHybridRepair(ctx, rowId, autoApplyAi = false) {
    if (ctx.guardLocked('일괄 보완')) return false;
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
    renderActionableDiagnostics,
    renderInlineDiffCard,
    runRuleQuickFix,
    runAiTargetedRepair,
    runRowHybridRepair,
    runAutoRepairAll,
    applyPendingDiff,
    cancelPendingDiff,
    undoLastRepair
  };
})(window);
