/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 탭 2 검수·출력 표 전담 모듈 (tab2-review.js)
 *
 * [역할]
 * - 탭 2 검수·출력 테이블(renderTab2) 및 상단 6중 검증 상태 요약 바(renderTab2GuardSummaryBar) 렌더링
 * - 엑셀형 열 너비 드래그 리사이즈 · AI 결과 열 숨김 토글 · 4줄 접기/펼치기 레이아웃 제어(initTab2LayoutControls)
 * - 행 숨김 없는 '다음 보완·위반으로 이동' 중앙 스크롤 점프(jumpToNextTab2Issue)
 * - 최종 출력본 더블클릭 · F2 단축키 인라인 편집(startInlineEdit / commitInlineEdit) 및 포커스 테두리 강조
 * - 편집창 유동적 높이 자동 확장(autoResizeT2Textarea), 실시간 글자수·바이트 카운터, 내부 마우스 휠 스크롤 보호
 * - 상단 [📖 국어 문법 교열] 클릭 시 편집 중인 수정창 자동 저장 후 독립 모달(SpellCheck.open) 호출 연결
 * - 탭 2 전용 버튼(AI 일괄 생성·중단·6중 재검증·자동 교정·결과 지우기·나이스 복사·엑셀 출력) 및 Phase H 교정 이벤트 관리
 */
(function (global) {
  'use strict';

  const TAB2_COL_STORAGE_KEY = 'ELEM_ASSESS_TAB2_COL_LAYOUT_V1';
  const TAB2_DEFAULT_WIDTHS = Object.freeze({
    summary: 220,
    ai: 260,
    final: 420,
    guard: 270
  });

  const tab2ExpandedCells = {};
  let tab2IssueJumpCursor = -1;
  let tab2JumpFlashTimer = null;
  let lastScrolledDiffKeys = new Set();

  let ctxResolver = null;
  let lastKnownCtx = null;
  let boundEvents = false;

  // =========================================================================
  // 1. 공용 헬퍼 및 컨텍스트 유틸리티
  // =========================================================================
  function $(id) {
    return document.getElementById(id);
  }

  function resolveCtx(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      const resolved = ctxOrGetter();
      if (resolved) lastKnownCtx = resolved;
      return resolved;
    }
    if (ctxOrGetter) {
      lastKnownCtx = ctxOrGetter;
      return ctxOrGetter;
    }
    if (typeof ctxResolver === 'function') {
      const resolved = ctxResolver();
      if (resolved) lastKnownCtx = resolved;
      return resolved;
    }
    return lastKnownCtx;
  }

  function escapeHtml(s) {
    if (global.ApiIO && typeof global.ApiIO.escapeHtml === 'function') {
      return global.ApiIO.escapeHtml(s);
    }
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function calcNeisBytes(ctx, text) {
    if (ctx && typeof ctx.calcNeisBytes === 'function') {
      return ctx.calcNeisBytes(text);
    }
    if (global.ApiIO && typeof global.ApiIO.calcNeisBytes === 'function') {
      return global.ApiIO.calcNeisBytes(text);
    }
    const s = String(text || '');
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
      bytes += s.charCodeAt(i) <= 0x7f ? 1 : 3;
    }
    return bytes;
  }

  function nowKst(ctx) {
    if (ctx && typeof ctx.nowKst === 'function') {
      return ctx.nowKst();
    }
    if (global.ApiIO && typeof global.ApiIO.nowKst === 'function') {
      return global.ApiIO.nowKst();
    }
    return new Date().toLocaleString('ko-KR');
  }

  function notify(ctx, msg, type = 'info') {
    if (ctx && typeof ctx.showToast === 'function') {
      ctx.showToast(msg, type);
      return;
    }
    if (global.ApiIO && typeof global.ApiIO.showToast === 'function') {
      global.ApiIO.showToast(msg, type);
    }
  }

  function checkLocked(ctx, actionName) {
    if (ctx && typeof ctx.guardLocked === 'function') {
      return ctx.guardLocked(actionName);
    }
    if (ctx && ctx.state && ctx.state.ws && ctx.state.ws.locked) {
      notify(ctx, `🔒 평가가 잠금 상태입니다. (${actionName} 불가)`, 'warn');
      return true;
    }
    return false;
  }

  function scheduleSync(ctx, immediate = false) {
    if (ctx && typeof ctx.markDirtyAndScheduleSync === 'function') {
      ctx.markDirtyAndScheduleSync(immediate);
      return;
    }
    if (global.SheetsSync && ctx && typeof ctx.getSyncContext === 'function') {
      global.SheetsSync.scheduleAutoSave(ctx.getSyncContext(), { immediate });
    } else if (ctx && typeof ctx.saveLocal === 'function') {
      ctx.saveLocal();
    }
  }

  function getFrameCtx(ctx) {
    if (ctx && typeof ctx.getFrameContext === 'function') {
      return ctx.getFrameContext();
    }
    return ctx;
  }

  function getRepairCtx(ctx) {
    if (ctx && typeof ctx.getRepairContext === 'function') {
      return ctx.getRepairContext();
    }
    return {
      state: ctx && ctx.state,
      guardLocked: (act) => checkLocked(ctx, act),
      showToast: (m, t) => notify(ctx, m, t),
      setProgress: ctx && ctx.setProgress,
      copyTextSafe: (global.ApiIO && global.ApiIO.copyTextSafe) || (() => false),
      collectStudentMemos: ctx && ctx.collectStudentMemos,
      computeSentenceBlueprint: global.AiEngine && global.AiEngine.computeSentenceBlueprint,
      assignActivitiesForStudent: global.AiEngine && global.AiEngine.assignActivitiesForStudent,
      buildRowInputSummary: ctx && ctx.buildRowInputSummary,
      calcNeisBytes: (t) => calcNeisBytes(ctx, t),
      nowKst: () => nowKst(ctx),
      callGasApi: ctx && ctx.callGasApi,
      revalidateAllTab2Rows: ctx && ctx.revalidateAllTab2Rows,
      renderTab2: () => renderTab2(ctx),
      markDirtyAndScheduleSync: (imm) => scheduleSync(ctx, Boolean(imm))
    };
  }

  function moveFocusInTab2(ctx, currentEl, dir) {
    if (ctx && typeof ctx.moveGridFocus === 'function') {
      return ctx.moveGridFocus('#tab2Tbody', '.t2-final-cell', currentEl, dir);
    }
    const host = $('tab2Tbody');
    if (!host || !currentEl) return false;
    const rows = Array.from(host.querySelectorAll('tr'));
    const curTr = currentEl.closest('tr');
    const rIdx = rows.indexOf(curTr);
    if (rIdx === -1) return false;

    const rowControls = Array.from(curTr.querySelectorAll('.t2-final-cell'));
    const cIdx = rowControls.indexOf(currentEl);
    if (cIdx === -1) return false;

    let target = null;
    if (dir === 'nextCol') {
      if (cIdx + 1 < rowControls.length) target = rowControls[cIdx + 1];
      else if (rIdx + 1 < rows.length) {
        target = rows[rIdx + 1].querySelectorAll('.t2-final-cell')[0] || null;
      }
    } else if (dir === 'prevCol') {
      if (cIdx - 1 >= 0) target = rowControls[cIdx - 1];
      else if (rIdx - 1 >= 0) {
        const prevCtrls = rows[rIdx - 1].querySelectorAll('.t2-final-cell');
        target = prevCtrls[prevCtrls.length - 1] || null;
      }
    } else if (dir === 'downRow') {
      for (let nr = rIdx + 1; nr < rows.length; nr++) {
        const cand = rows[nr].querySelectorAll('.t2-final-cell')[cIdx];
        if (cand) { target = cand; break; }
      }
    } else if (dir === 'upRow') {
      for (let pr = rIdx - 1; pr >= 0; pr--) {
        const cand = rows[pr].querySelectorAll('.t2-final-cell')[cIdx];
        if (cand) { target = cand; break; }
      }
    }

    if (target) {
      target.focus();
      const scrollBox = target.closest('.sheet-scroll-box');
      const targetRow = target.closest('tr');
      if (scrollBox && targetRow) {
        const theadHeight = scrollBox.querySelector('thead') ? scrollBox.querySelector('thead').offsetHeight : 0;
        const visibleHeight = Math.max(80, scrollBox.clientHeight - theadHeight);
        const desiredTop = targetRow.offsetTop - theadHeight - (visibleHeight - targetRow.offsetHeight) / 2;
        scrollBox.scrollTo({
          top: Math.max(0, desiredTop),
          behavior: 'smooth'
        });
      } else {
        target.scrollIntoView({ block: 'center', inline: 'nearest' });
      }
      return true;
    }
    return false;
  }

  // =========================================================================
  // 2. 탭 2 열 너비 드래그 리사이즈 · AI 열 토글 · 4줄 접기/펼치기 컨트롤러
  // =========================================================================
  function loadTab2LayoutPref() {
    try {
      const raw = localStorage.getItem(TAB2_COL_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        widths: { ...TAB2_DEFAULT_WIDTHS, ...(parsed.widths || {}) },
        hideAiCol: Boolean(parsed.hideAiCol)
      };
    } catch (_) {
      return { widths: { ...TAB2_DEFAULT_WIDTHS }, hideAiCol: false };
    }
  }

  function saveTab2LayoutPref(pref) {
    try {
      localStorage.setItem(TAB2_COL_STORAGE_KEY, JSON.stringify(pref));
    } catch (_) {}
  }

  function applyTab2LayoutPref(pref) {
    const table = $('tab2Table');
    if (!table) return;

    Object.keys(TAB2_DEFAULT_WIDTHS).forEach((key) => {
      const col = table.querySelector(`col[data-col-key="${key}"]`);
      const w = Math.max(130, Math.min(900, Number(pref.widths[key]) || TAB2_DEFAULT_WIDTHS[key]));
      if (col) col.style.width = `${w}px`;
    });

    table.classList.toggle('hide-ai-col', Boolean(pref.hideAiCol));
    const toggleBtn = $('toggleAiColBtn');
    if (toggleBtn) {
      toggleBtn.textContent = pref.hideAiCol ? '👁️ AI 결과 열 보이기' : '👁️ AI 결과 열 숨기기';
      toggleBtn.classList.toggle('bg-indigo-50', pref.hideAiCol);
      toggleBtn.classList.toggle('text-indigo-700', pref.hideAiCol);
      toggleBtn.classList.toggle('border-indigo-300', pref.hideAiCol);
    }
  }

  function initTab2LayoutControls(ctxOrGetter) {
    const pref = loadTab2LayoutPref();
    applyTab2LayoutPref(pref);

    const table = $('tab2Table');
    if (table && table.dataset.resizeBound !== '1') {
      table.dataset.resizeBound = '1';
      // 1) 엑셀형 열 경계 드래그 리사이즈
      table.querySelectorAll('.col-resizer').forEach((handle) => {
        handle.addEventListener('mousedown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const colKey = handle.dataset.resizeCol;
          const colEl = table.querySelector(`col[data-col-key="${colKey}"]`);
          const thEl = handle.closest('th');
          if (!colEl || !thEl) return;

          const startX = e.clientX;
          const startWidth = thEl.getBoundingClientRect().width;
          handle.classList.add('is-resizing');
          document.body.classList.add('is-col-resizing');

          const onMouseMove = (ev) => {
            const nextW = Math.max(130, Math.min(900, Math.round(startWidth + (ev.clientX - startX))));
            colEl.style.width = `${nextW}px`;
            pref.widths[colKey] = nextW;
          };

          const onMouseUp = () => {
            handle.classList.remove('is-resizing');
            document.body.classList.remove('is-col-resizing');
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            saveTab2LayoutPref(pref);
          };

          document.addEventListener('mousemove', onMouseMove);
          document.addEventListener('mouseup', onMouseUp);
        });
      });
    }

    // 2) AI 결과 열 숨기기 / 보이기 토글
    const toggleBtn = $('toggleAiColBtn');
    if (toggleBtn && toggleBtn.dataset.bound !== '1') {
      toggleBtn.dataset.bound = '1';
      toggleBtn.addEventListener('click', () => {
        pref.hideAiCol = !pref.hideAiCol;
        applyTab2LayoutPref(pref);
        saveTab2LayoutPref(pref);
      });
    }

    // 3) 열 너비 초기화
    const resetBtn = $('resetTab2ColWidthBtn');
    if (resetBtn && resetBtn.dataset.bound !== '1') {
      resetBtn.dataset.bound = '1';
      resetBtn.addEventListener('click', () => {
        pref.widths = { ...TAB2_DEFAULT_WIDTHS };
        pref.hideAiCol = false;
        applyTab2LayoutPref(pref);
        saveTab2LayoutPref(pref);
        notify(resolveCtx(ctxOrGetter), '↔ 탭 2 열 너비를 기본 비율로 초기화했습니다.', 'info');
      });
    }

    // 4) 입력 요약 · AI 결과 [▼ 전체보기 / ▲ 접기] 이벤트 위임
    const tbody = $('tab2Tbody');
    if (tbody && tbody.dataset.expandBound !== '1') {
      tbody.dataset.expandBound = '1';
      tbody.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-tab2-expand');
        if (!btn) return;
        const key = btn.dataset.expandKey;
        if (!key) return;
        tab2ExpandedCells[key] = !tab2ExpandedCells[key];
        const box = btn.closest('td') && btn.closest('td').querySelector('.tab2-clamp-box');
        if (box) box.classList.toggle('is-expanded', tab2ExpandedCells[key]);
        btn.textContent = tab2ExpandedCells[key] ? '▲ 접기' : '▼ 전체보기';
      });
    }
  }

  // =========================================================================
  // 3. 인라인 직접 편집 (더블클릭 · F2 · 유동적 높이 자동 확장) & 검증 요약
  // =========================================================================
  function autoResizeT2Textarea(ta) {
    if (!ta) return;
    const minH = 76;
    const maxH = 260;
    ta.style.height = 'auto';
    const scrollH = ta.scrollHeight || minH;
    const nextH = Math.max(minH, Math.min(maxH, scrollH + 4));
    ta.style.height = `${nextH}px`;
    ta.style.overflowY = scrollH > maxH ? 'auto' : 'hidden';
  }

  function startInlineEdit(ctxOrGetter, rowId) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !rowId) return false;
    if (checkLocked(ctx, '최종 출력본 수정')) return false;

    ctx.state.inlineEditId = rowId;
    renderTab2(ctx);

    setTimeout(() => {
      const tbody = $('tab2Tbody');
      const ta = tbody && Array.from(tbody.querySelectorAll('[data-t2-edit-id]')).find(
        (el) => el.dataset.t2EditId === rowId
      );
      if (ta) {
        autoResizeT2Textarea(ta);
        ta.focus();
        const len = ta.value.length;
        try { ta.setSelectionRange(len, len); } catch (_) {}
        const editCell = ta.closest('td') || ta;
        if (typeof editCell.scrollIntoView === 'function') {
          editCell.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        }
      }
    }, 0);
    return true;
  }

  function commitInlineEdit(ctxOrGetter, rowId, newVal, moveDir = null) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;

    const idx = (ctx.state.ws.tab2Rows || []).findIndex((r) => r._id === rowId);
    if (idx === -1) return;
    const r2 = ctx.state.ws.tab2Rows[idx];
    const trimmed = String(newVal == null ? '' : newVal).trim();
    r2['최종 출력본(교사 수정)'] = trimmed;
    r2['글자수'] = trimmed.length;
    r2['나이스 바이트'] = calcNeisBytes(ctx, trimmed);
    r2['최종 수정일시'] = nowKst(ctx);
    ctx.state.inlineEditId = null;

    if (typeof ctx.revalidateAllTab2Rows === 'function') {
      ctx.revalidateAllTab2Rows(true);
    }
    renderTab2(ctx);
    scheduleSync(ctx, false);

    if (moveDir) {
      setTimeout(() => {
        const tbody = $('tab2Tbody');
        const curCell = tbody && Array.from(tbody.querySelectorAll('[data-t2-final-id]')).find(
          (el) => el.dataset.t2FinalId === rowId
        );
        if (curCell) {
          let moved = false;
          if (moveDir === 'next') moved = moveFocusInTab2(ctx, curCell, 'nextCol');
          else if (moveDir === 'prev') moved = moveFocusInTab2(ctx, curCell, 'prevCol');
          else if (moveDir === 'down') moved = moveFocusInTab2(ctx, curCell, 'downRow');
          else if (moveDir === 'up') moved = moveFocusInTab2(ctx, curCell, 'upRow');
          if (!moved) curCell.focus();
        }
      }, 0);
    }
  }

  function getTab2IssueRows(rows) {
    return (rows || []).filter((r2) => {
      const disp = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim();
      const st = r2._guardDetail && r2._guardDetail.status;
      return Boolean(disp) && (st === 'fail' || st === 'warn');
    });
  }

  function renderTab2GuardSummaryBar(rows) {
    const badgesEl = $('tab2GuardSummaryBadges');
    const jumpBtn = $('jumpNextIssueBtn');
    const list = Array.isArray(rows) ? rows : [];

    let passCount = 0;
    let warnCount = 0;
    let failCount = 0;
    let waitCount = 0;

    list.forEach((r2) => {
      const disp = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '').trim();
      if (!disp || !r2._guardDetail) {
        waitCount++;
        return;
      }
      if (r2._guardDetail.status === 'pass') passCount++;
      else if (r2._guardDetail.status === 'warn') warnCount++;
      else failCount++;
    });

    const issueCount = warnCount + failCount;
    if (tab2IssueJumpCursor >= issueCount) {
      tab2IssueJumpCursor = -1;
    }

    if (badgesEl) {
      if (!list.length) {
        badgesEl.innerHTML = '<span class="text-slate-500">표시할 학생이 없습니다</span>';
      } else {
        const failBadgeCls = failCount > 0
          ? 'bg-rose-100 text-rose-800 border-rose-200'
          : 'bg-slate-100 text-slate-400 border-slate-200';
        const warnBadgeCls = warnCount > 0
          ? 'bg-amber-100 text-amber-800 border-amber-200'
          : 'bg-slate-100 text-slate-400 border-slate-200';

        badgesEl.innerHTML = `
          <span class="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">전체 ${list.length}명</span>
          <span class="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800">✅ 통과 ${passCount}</span>
          <span class="px-2 py-0.5 rounded-full border ${warnBadgeCls}">⚠️ 보완 ${warnCount}</span>
          <span class="px-2 py-0.5 rounded-full border ${failBadgeCls}">❌ 위반 ${failCount}</span>
          ${waitCount > 0 ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-500">⏳ 대기 ${waitCount}</span>` : ''}
        `;
      }
    }

    if (jumpBtn) {
      jumpBtn.disabled = issueCount === 0;
      if (issueCount === 0) {
        jumpBtn.textContent = list.length > 0 && waitCount === 0
          ? '✅ 모든 학생 통과'
          : '⚠️ 보완·위반 없음';
      } else {
        jumpBtn.textContent = `⚠️ 다음 보완·위반으로 이동 (${issueCount}명)`;
      }
    }
  }

  function jumpToNextTab2Issue(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;

    const issueRows = getTab2IssueRows(ctx.state.ws.tab2Rows || []);
    if (!issueRows.length) {
      notify(ctx, '✅ 이동할 보완·위반 학생이 없습니다.', 'success');
      return;
    }

    tab2IssueJumpCursor = (tab2IssueJumpCursor + 1) % issueRows.length;
    const targetRowData = issueRows[tab2IssueJumpCursor];
    const tbody = $('tab2Tbody');
    const scrollBox = $('tab2ScrollBox');
    if (!tbody || !targetRowData) return;

    const tr = Array.from(tbody.querySelectorAll('tr[data-t2-row-id]')).find(
      (el) => el.dataset.t2RowId === targetRowData._id
    );
    if (!tr) return;

    if (scrollBox) {
      const thead = scrollBox.querySelector('thead');
      const theadHeight = thead ? thead.offsetHeight : 0;
      const visibleHeight = Math.max(80, scrollBox.clientHeight - theadHeight);
      const desiredTop = tr.offsetTop - theadHeight - (visibleHeight - tr.offsetHeight) / 2;
      scrollBox.scrollTo({
        top: Math.max(0, desiredTop),
        behavior: 'smooth'
      });
    } else {
      tr.scrollIntoView({ block: 'center', inline: 'nearest' });
    }

    tbody.querySelectorAll('tr.tab2-jump-flash').forEach((el) => el.classList.remove('tab2-jump-flash'));
    void tr.offsetWidth;
    tr.classList.add('tab2-jump-flash');
    if (tab2JumpFlashTimer) clearTimeout(tab2JumpFlashTimer);
    tab2JumpFlashTimer = setTimeout(() => {
      tr.classList.remove('tab2-jump-flash');
      tab2JumpFlashTimer = null;
    }, 1400);

    const jumpBtn = $('jumpNextIssueBtn');
    if (jumpBtn) {
      jumpBtn.textContent = `⚠️ 다음 보완·위반 (${tab2IssueJumpCursor + 1}/${issueRows.length} · ${targetRowData['번호']}번 ${targetRowData['이름'] || ''})`;
    }
  }

  // =========================================================================
  // 4. 탭 2 검수·출력 테이블 메인 렌더링
  // =========================================================================
  function renderTab2(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    const tbody = $('tab2Tbody');
    if (!ctx || !ctx.state || !ctx.state.ws || !tbody) return;

    const state = ctx.state;
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') {
      ctx.syncTab2RowsFromTab1();
    }
    const rows = state.ws.tab2Rows || [];

    const allChecked = (state.ws.tab1Rows || []).length > 0 && (state.ws.tab1Rows || []).every((r) => Boolean(r._checked));
    if ($('selectAllTab2Chk')) $('selectAllTab2Chk').checked = allChecked;

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="px-4 py-8 text-center text-slate-400 font-semibold">표시할 학생 데이터가 없습니다. 탭 1에서 학생을 먼저 추가해 주세요.</td></tr>`;
      renderTab2GuardSummaryBar([]);
      return;
    }

    const PH = global.PhaseH || {};
    tbody.innerHTML = rows.map((r2, idx) => {
      const r1 = (state.ws.tab1Rows || [])[idx] || {};
      const checked = Boolean(r1._checked);
      const summaryRaw = String(r2['입력요약'] || '').trim();
      const aiTxt = String(r2['AI 중간 결과값'] || '').trim();
      const finalTxt = String(r2['최종 출력본(교사 수정)'] || '');
      const dispTxt = finalTxt || aiTxt;
      const bytes = calcNeisBytes(ctx, dispTxt);
      const g = r2._guardDetail || { status: 'fail', statusLabel: '대기', similarityLabel: '-', errors: [], warnings: [], issues: [] };

      const isSummaryExp = Boolean(tab2ExpandedCells[`${r2._id}::summary`]);
      const isAiExp = Boolean(tab2ExpandedCells[`${r2._id}::ai`]);

      const badgeCls = g.status === 'pass'
        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
        : g.status === 'warn'
          ? 'bg-amber-100 text-amber-800 border-amber-200'
          : 'bg-rose-100 text-rose-800 border-rose-200';

      const isEditing = state.inlineEditId === r2._id;
      const finalCellHtml = isEditing
        ? `<div class="space-y-1.5">
            <textarea data-t2-edit-id="${escapeHtml(r2._id)}" rows="4" class="t2-inline-ta w-full min-h-[76px] max-h-[260px] resize-y border-2 border-indigo-500 rounded-xl p-2.5 text-xs leading-relaxed bg-white focus:outline-none shadow-inner">${escapeHtml(finalTxt || aiTxt)}</textarea>
            <div class="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-slate-500">
              <span>Enter: 저장·아래칸 · F2: 바로 수정 · Shift+Enter: 줄바꿈 · Esc: 저장·종료</span>
              <button type="button" data-t2-save-id="${escapeHtml(r2._id)}" class="t2-inline-save px-2.5 py-0.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shadow-sm">저장</button>
            </div>
          </div>`
        : `<div data-t2-final-id="${escapeHtml(r2._id)}" tabindex="0" title="더블클릭 또는 클릭 후 F2 키로 수정 · Enter/방향키로 칸 이동" class="t2-final-cell min-h-[34px] p-1.5 rounded-lg border border-transparent hover:bg-indigo-50/50 focus:outline-none focus:ring-2 focus:ring-indigo-400 focus:border-indigo-300 focus:bg-indigo-50/35 cursor-text text-xs leading-snug text-slate-800 whitespace-pre-wrap transition">${
            dispTxt
              ? escapeHtml(dispTxt)
              : '<span class="text-slate-400">아직 작성된 평가문이 없습니다. (더블클릭 또는 F2 키로 직접 입력)</span>'
          }</div>`;

      const aiToFinalBtn = aiTxt
        ? `<button type="button" data-t2-promote-id="${escapeHtml(r2._id)}" class="t2-promote-btn px-2 py-0.5 rounded bg-slate-100 hover:bg-indigo-100 text-indigo-700 text-[10px] font-extrabold">→ 최종본으로 옮기기</button>`
        : '';

      const actionPanelHtml = typeof PH.renderActionableDiagnostics === 'function'
        ? PH.renderActionableDiagnostics(r2, g)
        : (typeof PH.renderAlwaysOnPolishBar === 'function' ? PH.renderAlwaysOnPolishBar(r2) : '');

      const diffHtml = typeof PH.renderInlineDiffCard === 'function'
        ? PH.renderInlineDiffCard(r2._id, state.pendingRepairDiffs[r2._id], state.repairUndoMap[r2._id] !== undefined)
        : '';

      return `<tr data-t2-row-id="${escapeHtml(r2._id)}" class="align-top hover:bg-slate-50/60">
        <td class="px-1.5 py-1.5 text-center sticky left-0 z-10 bg-white"><input type="checkbox" data-t2-chk-id="${escapeHtml(r2._id)}" class="t2-row-chk accent-indigo-600 cursor-pointer" ${checked ? 'checked' : ''} /></td>
        <td class="px-1.5 py-1.5 text-right sticky left-9 z-10 bg-white font-bold text-slate-500 tabular-nums">${escapeHtml(r2['번호'])}</td>
        <td class="px-2 py-1.5 sticky left-[80px] z-10 bg-white sticky-col-shadow border-r border-slate-200 font-extrabold text-slate-800 truncate">${escapeHtml(r2['이름'] || '(이름 없음)')}</td>
        <td class="px-2.5 py-1.5 border-r border-slate-200 text-[11px] text-slate-600">
          <div class="tab2-clamp-box ${isSummaryExp ? 'is-expanded' : ''}">${escapeHtml(summaryRaw || '-')}</div>
          ${summaryRaw.length > 68 ? `<button type="button" data-expand-key="${escapeHtml(r2._id)}::summary" class="btn-tab2-expand mt-1 text-[10px] font-extrabold text-indigo-600 hover:underline">${isSummaryExp ? '▲ 접기' : '▼ 전체보기'}</button>` : ''}
        </td>
        <td class="col-ai-result px-2.5 py-1.5 border-r border-slate-200 text-xs text-slate-700">
          <div class="tab2-clamp-box whitespace-pre-wrap ${isAiExp ? 'is-expanded' : ''}">${escapeHtml(aiTxt || '-')}</div>
          <div class="mt-1 flex flex-wrap items-center gap-1.5">
            ${aiTxt.length > 72 ? `<button type="button" data-expand-key="${escapeHtml(r2._id)}::ai" class="btn-tab2-expand text-[10px] font-extrabold text-indigo-600 hover:underline">${isAiExp ? '▲ 접기' : '▼ 전체보기'}</button>` : ''}
            ${aiToFinalBtn}
          </div>
        </td>
        <td class="px-2.5 py-1.5 border-r border-slate-200">
          ${finalCellHtml}
          <div class="mt-0.5 flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
            <span data-t2-live-count="${escapeHtml(r2._id)}" class="${isEditing ? 'font-extrabold text-indigo-600' : ''}">${dispTxt.length}자 · ${bytes}B</span>
            <span>${escapeHtml(r2['최종 수정일시'] || '')}</span>
          </div>
          ${diffHtml}
        </td>
        <td class="px-2.5 py-1.5">
          <div class="flex flex-wrap items-center gap-1">
            <span class="px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${badgeCls}">${escapeHtml(g.statusLabel)}</span>
            <span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">${escapeHtml(g.similarityLabel || '-')}</span>
          </div>
          ${actionPanelHtml}
        </td>
      </tr>`;
    }).join('');

    if (state.inlineEditId) {
      const activeTa = tbody.querySelector('.t2-inline-ta');
      if (activeTa) autoResizeT2Textarea(activeTa);
    }

    const pendingDiffs = state.pendingRepairDiffs || {};
    const activeDiffIds = Object.keys(pendingDiffs).filter((id) => Boolean(pendingDiffs[id]));
    const newlyOpenedDiffIds = activeDiffIds.filter((id) => !lastScrolledDiffKeys.has(id));
    lastScrolledDiffKeys = new Set(activeDiffIds);

    if (newlyOpenedDiffIds.length > 0) {
      const targetDiffId = newlyOpenedDiffIds[newlyOpenedDiffIds.length - 1];
      setTimeout(() => {
        const applyBtn = tbody && Array.from(tbody.querySelectorAll('.btn-h-apply-diff')).find(
          (el) => el.dataset.rowId === targetDiffId
        );
        const diffCard = (applyBtn && applyBtn.closest('.border-indigo-300')) || applyBtn;
        if (diffCard && typeof diffCard.scrollIntoView === 'function') {
          diffCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        }
      }, 20);
    }

    renderTab2GuardSummaryBar(rows);
  }

  // =========================================================================
  // 5. 탭 2 전용 이벤트 바인딩 (1회 안전 등록)
  // =========================================================================
  function bindEvents(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      ctxResolver = ctxOrGetter;
    } else if (ctxOrGetter) {
      ctxResolver = () => ctxOrGetter;
    }

    initTab2LayoutControls(ctxResolver);

    if (boundEvents) return;
    boundEvents = true;

    const on = (id, ev, fn, opts) => {
      const el = $(id);
      if (el) el.addEventListener(ev, fn, opts);
    };

    // 탭 2 상단 액션 버튼
    on('genSelectedAiBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx || !global.AiEngine || typeof global.AiEngine.runBatchGeneration !== 'function') return;
      global.AiEngine.runBatchGeneration({
        state: ctx.state,
        guardLocked: (act) => checkLocked(ctx, act),
        showToast: (m, t) => notify(ctx, m, t),
        setProgress: ctx.setProgress,
        collectStudentMemos: ctx.collectStudentMemos,
        buildRowInputSummary: ctx.buildRowInputSummary,
        callGasApi: ctx.callGasApi,
        nowKst: () => nowKst(ctx),
        renderTab2: () => renderTab2(ctx),
        markDirtyAndScheduleSync: (imm) => scheduleSync(ctx, Boolean(imm))
      }, true);
    });

    on('abortAiGenBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state) return;
      ctx.state.abortAiRequested = true;
      notify(ctx, '⏹️ AI 작업 중단을 요청했습니다...', 'warn');
    });

    on('revalidateAllBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;
      if (typeof ctx.revalidateAllTab2Rows === 'function') {
        ctx.revalidateAllTab2Rows(false);
      }
      notify(ctx, '🛡️ 6중 재검증을 완료했습니다.', 'success');
    });

    on('autoRepairAllBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx || !global.PhaseH || typeof global.PhaseH.runAutoRepairAll !== 'function') return;
      global.PhaseH.runAutoRepairAll(getRepairCtx(ctx));
    });

    on('clearSelectedResultsBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;
      if (checkLocked(ctx, '결과 지우기')) return;

      let cleared = 0;
      (ctx.state.ws.tab1Rows || []).forEach((r1, idx) => {
        if (r1._checked && ctx.state.ws.tab2Rows[idx]) {
          ctx.state.ws.tab2Rows[idx]['AI 중간 결과값'] = '';
          ctx.state.ws.tab2Rows[idx]['최종 출력본(교사 수정)'] = '';
          ctx.state.ws.tab2Rows[idx]['글자수'] = 0;
          ctx.state.ws.tab2Rows[idx]['나이스 바이트'] = 0;
          ctx.state.ws.tab2Rows[idx]['최종 수정일시'] = '';
          cleared++;
        }
      });

      if (typeof ctx.revalidateAllTab2Rows === 'function') {
        ctx.revalidateAllTab2Rows(true);
      }
      renderTab2(ctx);
      scheduleSync(ctx, false);
      notify(ctx, `🗑️ 선택 학생 ${cleared}명의 결과를 지웠습니다.`, 'info');
    });

    // 3단계 추가: [📖 국어 문법 교열] 클릭 시 편집 중인 수정창 자동 저장 후 독립 모달(SpellCheck.open) 호출
    on('openSpellCheckBtn', 'click', () => {
      const ctx = resolveCtx();
      if (!ctx) return;

      // 인라인 편집 중이면 수정분 유실 방지를 위해 먼저 저장 처리
      if (ctx.state && ctx.state.inlineEditId) {
        const activeId = ctx.state.inlineEditId;
        const tbody = $('tab2Tbody');
        const ta = tbody && Array.from(tbody.querySelectorAll('[data-t2-edit-id]')).find(
          (el) => el.dataset.t2EditId === activeId
        );
        if (ta) {
          commitInlineEdit(ctx, activeId, ta.value, null);
        } else {
          ctx.state.inlineEditId = null;
        }
      }

      if (global.SpellCheck && typeof global.SpellCheck.open === 'function') {
        global.SpellCheck.open(ctxResolver);
      } else {
        notify(
          ctx,
          '국어 문법 교열 모듈(spell-check.js)이 로드되지 않았습니다. 파일 저장 후 새로고침(Ctrl+Shift+R)해 주세요.',
          'error'
        );
      }
    });

    on('copyNeisAllBtn', 'click', () => {
      const ctx = resolveCtx();
      if (ctx && typeof ctx.copyNeisAll === 'function') {
        ctx.copyNeisAll();
      } else if (global.NeisHelper && typeof global.NeisHelper.open === 'function') {
        global.NeisHelper.open(ctxResolver);
      } else if (global.ApiIO && typeof global.ApiIO.copyNeisAll === 'function') {
        global.ApiIO.copyNeisAll(ctx);
      }
    });

    on('exportExcelBtn', 'click', () => {
      const ctx = resolveCtx();
      if (ctx && typeof ctx.exportExcel === 'function') {
        ctx.exportExcel();
      } else if (global.ApiIO && typeof global.ApiIO.exportExcel === 'function') {
        global.ApiIO.exportExcel(ctx);
      }
    });

    on('jumpNextIssueBtn', 'click', () => jumpToNextTab2Issue(resolveCtx()));

    // 탭 2 전체선택 및 개별 행 체크박스
    on('selectAllTab2Chk', 'change', (e) => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;
      const checked = Boolean(e.target.checked);
      (ctx.state.ws.tab1Rows || []).forEach((r) => { r._checked = checked; });
      renderTab2(ctx);
    });

    on('tab2Tbody', 'change', (e) => {
      const chk = e.target.closest('.t2-row-chk');
      if (!chk) return;
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;
      const r1 = (ctx.state.ws.tab1Rows || []).find((x) => x._id === chk.dataset.t2ChkId);
      if (r1) {
        r1._checked = chk.checked;
        if (global.AppFrame && typeof global.AppFrame.refreshBatchBar === 'function') {
          global.AppFrame.refreshBatchBar(getFrameCtx(ctx));
        }
      }
    });

    // 탭 2 최종 출력본 더블클릭 인라인 편집 진입
    on('tab2Tbody', 'dblclick', (e) => {
      const cell = e.target.closest('.t2-final-cell');
      if (!cell) return;
      startInlineEdit(resolveCtx(), cell.dataset.t2FinalId);
    });

    // 탭 2 인라인 편집창 실시간 유동 높이 확장 + 실시간 글자수·바이트 갱신
    on('tab2Tbody', 'input', (e) => {
      const editTa = e.target.closest('.t2-inline-ta');
      if (!editTa) return;
      autoResizeT2Textarea(editTa);

      const ctx = resolveCtx();
      const rowId = editTa.dataset.t2EditId;
      const tbody = $('tab2Tbody');
      const countEl = rowId && tbody && Array.from(tbody.querySelectorAll('[data-t2-live-count]')).find(
        (el) => el.dataset.t2LiveCount === rowId
      );
      if (countEl) {
        const val = editTa.value || '';
        countEl.textContent = `${val.length}자 · ${calcNeisBytes(ctx, val)}B`;
        countEl.className = 'font-extrabold text-indigo-600';
      }
    });

    // 탭 2 인라인 편집창 내부 마우스 휠 스크롤 보호 (바깥 테이블로 휠 뺏김 방지)
    on('tab2Tbody', 'wheel', (e) => {
      const editTa = e.target.closest('.t2-inline-ta');
      if (!editTa) return;
      const canScrollY = editTa.scrollHeight > editTa.clientHeight + 1;
      if (!canScrollY) return;
      const atTop = editTa.scrollTop <= 0 && e.deltaY < 0;
      const atBottom = editTa.scrollTop + editTa.clientHeight >= editTa.scrollHeight - 1 && e.deltaY > 0;
      if (!atTop && !atBottom) {
        e.stopPropagation();
      }
    }, { passive: true });

    // 탭 2 키보드 네비게이션 및 F2 · Enter · Tab · Esc 인라인 편집 단축키
    on('tab2Tbody', 'keydown', (e) => {
      const ctx = resolveCtx();
      const finalCell = e.target.closest('.t2-final-cell');
      if (finalCell) {
        if (e.key === 'F2') {
          e.preventDefault();
          startInlineEdit(ctx, finalCell.dataset.t2FinalId);
        } else if (e.key === 'Tab') {
          e.preventDefault();
          moveFocusInTab2(ctx, finalCell, e.shiftKey ? 'prevCol' : 'nextCol');
        } else if (e.key === 'Enter' || (e.key === 'ArrowDown' && !e.altKey && !e.ctrlKey && !e.metaKey)) {
          e.preventDefault();
          moveFocusInTab2(ctx, finalCell, 'downRow');
        } else if (e.key === 'ArrowUp' && !e.altKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          moveFocusInTab2(ctx, finalCell, 'upRow');
        }
        return;
      }

      const editTa = e.target.closest('.t2-inline-ta');
      if (!editTa) return;
      const rowId = editTa.dataset.t2EditId;
      if (e.key === 'F2') {
        e.preventDefault();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        commitInlineEdit(ctx, rowId, editTa.value, null);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        commitInlineEdit(ctx, rowId, editTa.value, e.shiftKey ? 'prev' : 'next');
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        commitInlineEdit(ctx, rowId, editTa.value, 'down');
      }
    });

    // 탭 2 본문 클릭 위임 (인라인 저장 · AI→최종본 반영 · Phase H 4종 다듬기 & 정밀 교정)
    on('tab2Tbody', 'click', (e) => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;

      const saveBtn = e.target.closest('.t2-inline-save');
      if (saveBtn) {
        const rowId = saveBtn.dataset.t2SaveId;
        const tbody = $('tab2Tbody');
        const ta = tbody && Array.from(tbody.querySelectorAll('[data-t2-edit-id]')).find(
          (el) => el.dataset.t2EditId === rowId
        );
        commitInlineEdit(ctx, rowId, ta ? ta.value : '', null);
        return;
      }

      const promoteBtn = e.target.closest('.t2-promote-btn');
      if (promoteBtn) {
        if (checkLocked(ctx, '최종본 반영')) return;
        const rowId = promoteBtn.dataset.t2PromoteId;
        const r2 = (ctx.state.ws.tab2Rows || []).find((x) => x._id === rowId);
        if (!r2) return;
        const aiTxt = String(r2['AI 중간 결과값'] || '').trim();
        if (!aiTxt) return;
        commitInlineEdit(ctx, rowId, aiTxt, null);
        notify(ctx, '↩ AI 중간 결과값을 최종 출력본으로 옮겼습니다.', 'info');
        return;
      }

      const PH = global.PhaseH;
      if (!PH) return;
      const repairCtx = getRepairCtx(ctx);

      const polishBtn = e.target.closest('.btn-h-polish');
      if (polishBtn && typeof PH.runAiPolishMode === 'function') {
        PH.runAiPolishMode(repairCtx, polishBtn.dataset.rowId, polishBtn.dataset.polishMode || 'refine');
        return;
      }

      const quickBtn = e.target.closest('.btn-h-quickfix');
      if (quickBtn && typeof PH.runRuleQuickFix === 'function') {
        PH.runRuleQuickFix(repairCtx, quickBtn.dataset.rowId, quickBtn.dataset.issueId);
        return;
      }

      const aiBtn = e.target.closest('.btn-h-airepair');
      if (aiBtn && typeof PH.runAiTargetedRepair === 'function') {
        PH.runAiTargetedRepair(repairCtx, aiBtn.dataset.rowId, aiBtn.dataset.issueId, false);
        return;
      }

      const rowBtn = e.target.closest('.btn-h-rowrepair');
      if (rowBtn && typeof PH.runRowHybridRepair === 'function') {
        PH.runRowHybridRepair(repairCtx, rowBtn.dataset.rowId, false);
        return;
      }

      const applyDiffBtn = e.target.closest('.btn-h-apply-diff');
      if (applyDiffBtn && typeof PH.applyPendingDiff === 'function') {
        PH.applyPendingDiff(repairCtx, applyDiffBtn.dataset.rowId);
        return;
      }

      const cancelDiffBtn = e.target.closest('.btn-h-cancel-diff');
      if (cancelDiffBtn && typeof PH.cancelPendingDiff === 'function') {
        PH.cancelPendingDiff(repairCtx, cancelDiffBtn.dataset.rowId);
        return;
      }

      const undoBtn = e.target.closest('.btn-h-undo-repair');
      if (undoBtn && typeof PH.undoLastRepair === 'function') {
        PH.undoLastRepair(repairCtx, undoBtn.dataset.rowId);
      }
    });

    // 탭 2 인라인 편집 중 입력칸 바깥 빈 영역 더블클릭 시 자동 저장 후 종료
    document.addEventListener('dblclick', (e) => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.inlineEditId) return;
      if (
        e.target.closest('.t2-inline-ta') ||
        e.target.closest('.t2-final-cell') ||
        e.target.closest('.t2-inline-save') ||
        e.target.closest('#spellCheckModal')
      ) {
        return;
      }
      const activeId = ctx.state.inlineEditId;
      const tbody = $('tab2Tbody');
      const ta = tbody && Array.from(tbody.querySelectorAll('[data-t2-edit-id]')).find(
        (el) => el.dataset.t2EditId === activeId
      );
      commitInlineEdit(ctx, activeId, ta ? ta.value : '', null);
    });
  }

  global.Tab2Review = {
    bindEvents,
    initTab2LayoutControls,
    renderTab2,
    renderTab2GuardSummaryBar,
    jumpToNextTab2Issue,
    startInlineEdit,
    commitInlineEdit
  };
})(window);
