/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 활동 선택·메모 서브 테이블 모듈 (activity-table.js)
 *
 * [역할]
 * - 전 모드(교과 · 창의적 체험활동 · 행동특성·종합의견) 공용 '개별고정활동' 셀 서브 테이블 팝오버(#fixedActPopover) 전담
 *   · 열 구성: [선택 체크박스 | 활동명 | 활동별 관찰 메모]
 * - 팝오버 하단 '자동배정 [1~Max]개' 드롭다운 제어:
 *   · 활동 풀 최대 개수(Max) 이하 범위(1 ~ Max개)에서 학생별 자동 분산 배정 개수 선택
 *   · 선택 즉시 수동 체크를 초기화하고 '자동배정개수'를 저장하여 탭 1 셀에 실시간 반영
 * - 상단 3단 상태(Tri-state) '전체 선택 / 해제' 토글, 메모 입력 시 자동 체크(☑), Enter·Alt+방향키 그리드 이동
 * - 상단 일괄 적용 줄 전용 공용 서브 테이블 팝오버(openBatchPopover) 지원
 */
(function (global) {
  'use strict';

  const popoverState = {
    targetType: null,   // 'row' | 'batch'
    rowId: null,
    batchDraft: null,   // { mode: 'keep'|'auto'|'manual', autoCount: number, activities: string[], memos: {} }
    onBatchChange: null,
    triggerEl: null,
    draftMemos: {}      // 팝오버 세션 내 활동별 메모 임시 보존 { [activityName]: memoText }
  };

  let ctxResolver = null;
  let lastKnownCtx = null;
  let boundGlobalEvents = false;

  // =========================================================================
  // 1. WorkspaceCommon 위임 및 안전 폴백 헬퍼
  // =========================================================================
  function getWC() {
    return global.WorkspaceCommon || null;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function resolveCtx(ctxOrGetter) {
    const wc = getWC();
    const resolved = (wc && typeof wc.resolveCtx === 'function')
      ? wc.resolveCtx(ctxOrGetter, ctxResolver)
      : (typeof ctxOrGetter === 'function' ? ctxOrGetter() : (ctxOrGetter || (typeof ctxResolver === 'function' ? ctxResolver() : null)));
    if (resolved) lastKnownCtx = resolved;
    return resolved || lastKnownCtx;
  }

  function escapeHtml(s) {
    const wc = getWC();
    if (wc && typeof wc.escapeHtml === 'function') return wc.escapeHtml(s);
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function notify(ctx, msg, type = 'info') {
    const wc = getWC();
    if (wc && typeof wc.notify === 'function') return wc.notify(ctx, msg, type);
    if (ctx && typeof ctx.showToast === 'function') ctx.showToast(msg, type);
  }

  function checkLocked(ctx, actionName) {
    const wc = getWC();
    if (wc && typeof wc.checkLocked === 'function') return wc.checkLocked(ctx, actionName);
    if (ctx && ctx.state && ctx.state.ws && ctx.state.ws.locked) {
      notify(ctx, `🔒 평가가 잠금 상태입니다. (${actionName} 불가)`, 'warn');
      return true;
    }
    return false;
  }

  function scheduleSync(ctx, immediate = false) {
    const wc = getWC();
    if (wc && typeof wc.scheduleSync === 'function') return wc.scheduleSync(ctx, immediate);
    if (ctx && typeof ctx.markDirtyAndScheduleSync === 'function') ctx.markDirtyAndScheduleSync(immediate);
  }

  function getModeCopyLabels(ctx) {
    const wc = getWC();
    const rawMode = ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta && ctx.state.ws.meta.mode;
    const normMode = (wc && typeof wc.normalizeWorkspaceMode === 'function')
      ? wc.normalizeWorkspaceMode(rawMode)
      : (rawMode === 'behavior' ? 'behavior' : (String(rawMode || '').startsWith('creative') ? 'creative' : 'subject'));

    if (normMode === 'creative') {
      return {
        baseTitle: '체험·활동 선택 · 메모',
        colHeader: '체험·활동명',
        emptyMsg: '등록된 공통 체험 활동 풀이 없습니다. 평가 설정에서 활동 풀을 등록해 주세요.',
        emptyBtn: '⚙️ 공통 체험 활동 풀 등록하러 가기'
      };
    }
    if (normMode === 'behavior') {
      return {
        baseTitle: '활동·사례 선택 · 메모',
        colHeader: '활동·사례명',
        emptyMsg: '등록된 활동 풀이 없습니다. 평가 설정에서 활동 풀을 등록해 주세요.',
        emptyBtn: '⚙️ 활동 풀 등록하러 가기'
      };
    }
    return {
      baseTitle: '수업 활동 선택 · 메모',
      colHeader: '수업 활동',
      emptyMsg: '등록된 수업 활동 풀이 없습니다. 먼저 평가 설정에서 수업 활동을 등록해 주세요.',
      emptyBtn: '⚙️ 수업 활동 풀 등록하러 가기'
    };
  }

  function clampAutoAssignCount(rawCount, maxPoolSize) {
    const maxVal = Math.max(1, Number(maxPoolSize) || 1);
    const parsed = Number(rawCount);
    if (!Number.isFinite(parsed) || parsed < 1) return 1;
    return Math.min(maxVal, Math.floor(parsed));
  }

  // =========================================================================
  // 2. 활동 및 활동별 관찰 메모 직렬화 / 역직렬화 유틸리티
  // =========================================================================
  function parseFixedActivities(rawVal) {
    const raw = String(rawVal == null ? '' : rawVal).trim();
    if (!raw || /^\(자동 배정/.test(raw)) return [];
    return Array.from(new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && !/^\(자동 배정/.test(s))
    ));
  }

  function formatFixedActivities(list) {
    return Array.from(new Set(
      (Array.isArray(list) ? list : [])
        .map((s) => String(s == null ? '' : s).trim())
        .filter((s) => s && !/^\(자동 배정/.test(s))
    )).join(', ');
  }

  /**
   * '개별고정활동_메모' 문자열("활동1: 메모1 | 활동2: 메모2")을 객체 맵으로 파싱
   */
  function parseActivityMemos(rawMemoStr) {
    const map = {};
    const raw = String(rawMemoStr == null ? '' : rawMemoStr).trim();
    if (!raw) return map;

    raw.split(/\s*\|\s*/).forEach((entry) => {
      const seg = String(entry || '').trim();
      if (!seg) return;
      const colonIdx = seg.indexOf(':');
      if (colonIdx <= 0) return;
      const actName = seg.slice(0, colonIdx).trim();
      const memoText = seg.slice(colonIdx + 1).trim();
      if (actName && memoText) {
        map[actName] = memoText;
      }
    });

    return map;
  }

  /**
   * 현재 선택된 활동 목록(selectedActivities)에 해당하는 메모만 직렬화
   */
  function formatActivityMemos(selectedActivities, memoMap) {
    const selected = Array.isArray(selectedActivities) ? selectedActivities : [];
    const safeMap = (memoMap && typeof memoMap === 'object') ? memoMap : {};
    const parts = [];

    selected.forEach((act) => {
      const name = String(act || '').trim();
      if (!name) return;
      const rawText = String(safeMap[name] == null ? '' : safeMap[name]).trim();
      if (!rawText) return;
      const cleanText = rawText.replace(/\|/g, '｜').replace(/\s+/g, ' ').trim();
      if (cleanText) {
        parts.push(`${name}: ${cleanText}`);
      }
    });

    return parts.join(' | ');
  }

  /**
   * 탭 1 셀 내부에 표시할 배지 HTML 생성
   * - 수동 선택 시: 선택된 활동 칩 목록 ([활동명 📝 ×])
   * - 자동 배정 시: (자동배정 1개) / (자동배정 N개) 표시
   */
  function buildTriggerInnerHtml(rowOrActVal, rawMemoVal, poolMaxSize = null) {
    const isRowObj = rowOrActVal && typeof rowOrActVal === 'object';
    const actStr = isRowObj ? rowOrActVal['개별고정활동'] : rowOrActVal;
    const memoStr = isRowObj ? rowOrActVal['개별고정활동_메모'] : rawMemoVal;

    const selected = parseFixedActivities(actStr);
    if (!selected.length) {
      const rawAutoCnt = isRowObj ? Number(rowOrActVal['자동배정개수']) : 1;
      const baseCnt = Number.isFinite(rawAutoCnt) && rawAutoCnt >= 1 ? Math.floor(rawAutoCnt) : 1;
      const autoCnt = poolMaxSize ? Math.min(Math.max(1, Number(poolMaxSize)), baseCnt) : baseCnt;
      const autoLabel = `(자동배정 ${autoCnt}개)`;
      const textCls = autoCnt > 1 ? 'text-indigo-700 font-extrabold' : 'text-slate-500 font-semibold';
      return `<div class="flex items-center justify-between gap-1 ${textCls}">
        <span class="truncate">${autoLabel}</span>
        <span class="text-[10px] text-slate-400 shrink-0">▾</span>
      </div>`;
    }

    const memoMap = parseActivityMemos(memoStr);
    const chips = selected.map((act) => {
      const memo = memoMap[act] || '';
      const hasMemo = Boolean(memo);
      const tooltip = hasMemo ? `${act}: ${memo}` : act;
      const chipCls = hasMemo
        ? 'bg-indigo-100/80 border-indigo-300 text-indigo-900'
        : 'bg-indigo-50 border-indigo-200 text-indigo-800';
      return `
        <span class="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border text-[11px] font-bold max-w-[144px] ${chipCls}">
          <span class="truncate" title="${escapeHtml(tooltip)}">${escapeHtml(act)}${hasMemo ? ' 📝' : ''}</span>
          <span role="button" tabindex="-1" data-remove-fixed-act="${escapeHtml(act)}" title="이 활동 해제" class="t1-remove-fixed-chip text-indigo-400 hover:text-rose-600 font-extrabold px-0.5 cursor-pointer">×</span>
        </span>
      `;
    }).join('');

    return `<div class="flex flex-wrap items-center gap-1 pr-3.5 relative">
      ${chips}
      <span class="absolute right-0 top-0.5 text-[10px] text-slate-400">▾</span>
    </div>`;
  }

  /**
   * 상단 일괄 적용 툴바 트리거 버튼 내부 HTML 생성
   * - mode === 'keep'  : (변경 안 함)
   * - mode === 'auto'  : 🎲 자동배정 N개
   * - mode === 'manual': 선택한 활동명 요약 + 메모 아이콘
   */
  function buildBatchTriggerInnerHtml(draftState, poolMaxSize = null) {
    const draft = (draftState && typeof draftState === 'object') ? draftState : { mode: 'keep' };
    const mode = draft.mode || 'keep';

    if (mode === 'auto') {
      const baseCnt = Number.isFinite(Number(draft.autoCount)) && Number(draft.autoCount) >= 1
        ? Math.floor(Number(draft.autoCount))
        : 1;
      const autoCnt = poolMaxSize ? Math.min(Math.max(1, Number(poolMaxSize)), baseCnt) : baseCnt;
      return `<span class="truncate text-indigo-700 font-extrabold">🎲 자동배정 ${autoCnt}개</span>
        <span class="text-[10px] text-indigo-400 shrink-0">▾</span>`;
    }

    if (mode === 'manual') {
      const list = parseFixedActivities(Array.isArray(draft.activities) ? draft.activities.join(', ') : '');
      if (list.length > 0) {
        const memos = (draft.memos && typeof draft.memos === 'object') ? draft.memos : {};
        const hasAnyMemo = list.some((act) => Boolean(String(memos[act] || '').trim()));
        const headLabel = list.length === 1 ? list[0] : `${list[0]} 외 ${list.length - 1}개`;
        return `<span class="truncate text-indigo-800 font-extrabold">${escapeHtml(headLabel)}${hasAnyMemo ? ' 📝' : ''}</span>
          <span class="text-[10px] text-indigo-400 shrink-0">▾</span>`;
      }
    }

    return `<span class="truncate text-slate-500 font-bold">(변경 안 함)</span>
      <span class="text-[10px] text-slate-400 shrink-0">▾</span>`;
  }

  /**
   * 탭 1 셀의 칩 '×' 버튼 클릭 시 활동 및 해당 활동의 메모 동시 해제
   */
  function removeActivityFromRow(ctxOrGetter, row, targetAct) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!row || !targetAct) return;

    const nextList = parseFixedActivities(row['개별고정활동']).filter((x) => x !== targetAct);
    const memoMap = parseActivityMemos(row['개별고정활동_메모']);
    delete memoMap[targetAct];

    row['개별고정활동'] = formatFixedActivities(nextList);
    row['개별고정활동_메모'] = formatActivityMemos(nextList, memoMap);

    if (popoverState.rowId === row._id && $('fixedActPopover') && !$('fixedActPopover').classList.contains('hidden')) {
      delete popoverState.draftMemos[targetAct];
      const tbody = $('fixedActSubTableBody');
      if (tbody) {
        tbody.querySelectorAll('tr[data-act-name]').forEach((tr) => {
          const act = tr.dataset.actName || '';
          const chk = tr.querySelector('.fixed-act-sub-chk');
          const memoInp = tr.querySelector('.fixed-act-sub-memo');
          if (chk) chk.checked = nextList.includes(act);
          if (act === targetAct && memoInp) memoInp.value = '';
        });
      }
      syncTriggerAndHeader(row, ctx);
    } else {
      syncTab1RowTriggerOnly(row, ctx);
    }

    scheduleSync(ctx, false);
  }

  // =========================================================================
  // 3. 서브 테이블 키보드 그리드 이동 (Enter · Alt+방향키 · Tab · Esc)
  // =========================================================================
  function focusSubTableControl(targetEl) {
    if (!targetEl) return false;
    targetEl.focus();
    if (typeof targetEl.setSelectionRange === 'function' && targetEl.type === 'text') {
      const len = String(targetEl.value || '').length;
      try { targetEl.setSelectionRange(len, len); } catch (_) {}
    }

    const scrollBox = $('fixedActSubTableScroll');
    const tr = targetEl.closest('tr');
    if (scrollBox && tr) {
      const thead = scrollBox.querySelector('thead');
      const theadH = thead ? thead.offsetHeight : 0;
      const visibleH = Math.max(48, scrollBox.clientHeight - theadH);
      const desiredTop = tr.offsetTop - theadH - (visibleH - tr.offsetHeight) / 2;
      scrollBox.scrollTo({
        top: Math.max(0, desiredTop),
        behavior: 'smooth'
      });
    }
    return true;
  }

  function moveFocusInActivityTable(currentEl, dir) {
    const tbody = $('fixedActSubTableBody');
    if (!tbody || !currentEl) return false;

    const rows = Array.from(tbody.querySelectorAll('tr[data-act-row-idx]'));
    const curTr = currentEl.closest('tr[data-act-row-idx]');
    const rIdx = rows.indexOf(curTr);
    if (rIdx === -1) return false;

    const curCol = currentEl.dataset.subCol || (currentEl.type === 'checkbox' ? 'chk' : 'memo');

    if (dir === 'leftCol') {
      return focusSubTableControl(curTr.querySelector('[data-sub-col="chk"]'));
    }
    if (dir === 'rightCol') {
      return focusSubTableControl(curTr.querySelector('[data-sub-col="memo"]'));
    }
    if (dir === 'upRow') {
      if (rIdx - 1 < 0) return false;
      return focusSubTableControl(rows[rIdx - 1].querySelector(`[data-sub-col="${curCol}"]`));
    }
    if (dir === 'downRow') {
      if (rIdx + 1 < rows.length) {
        return focusSubTableControl(rows[rIdx + 1].querySelector(`[data-sub-col="${curCol}"]`));
      }
      const closeBtn = $('fixedActPopCloseBtn');
      if (closeBtn) {
        closeBtn.focus();
        return true;
      }
      return false;
    }
    if (dir === 'nextCell') {
      if (curCol === 'chk') {
        return focusSubTableControl(curTr.querySelector('[data-sub-col="memo"]'));
      }
      if (rIdx + 1 < rows.length) {
        return focusSubTableControl(rows[rIdx + 1].querySelector('[data-sub-col="chk"]'));
      }
      const closeBtn = $('fixedActPopCloseBtn');
      if (closeBtn) {
        closeBtn.focus();
        return true;
      }
      return false;
    }
    if (dir === 'prevCell') {
      if (curCol === 'memo') {
        return focusSubTableControl(curTr.querySelector('[data-sub-col="chk"]'));
      }
      if (rIdx - 1 >= 0) {
        return focusSubTableControl(rows[rIdx - 1].querySelector('[data-sub-col="memo"]'));
      }
      return false;
    }
    return false;
  }

  // =========================================================================
  // 4. 서브 테이블 팝오버 DOM 생성 · '자동배정 1~Max개' 드롭다운 동기화
  // =========================================================================
  function getPoolMaxCount(ctx) {
    const pool = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta && Array.isArray(ctx.state.ws.meta.activities))
      ? Array.from(new Set(ctx.state.ws.meta.activities.map((a) => String(a || '').trim()).filter(Boolean)))
      : [];
    return pool.length;
  }

  function syncTab1RowTriggerOnly(row, ctx) {
    if (!row) return;
    const tbody = $('tab1Tbody');
    if (!tbody) return;
    const tr = Array.from(tbody.querySelectorAll('tr[data-row-id]')).find((el) => el.dataset.rowId === row._id);
    const trigger = tr && tr.querySelector('.t1-fixed-act-trigger');
    if (trigger) {
      const maxPool = getPoolMaxCount(ctx);
      trigger.innerHTML = buildTriggerInnerHtml(row, null, maxPool || null);
    }
  }

  function renderAutoCountDropdown(row, maxPoolSize, selectedCount) {
    const sel = $('fixedActAutoCountSelect');
    if (!sel) return;

    const maxCount = Math.max(1, Number(maxPoolSize) || 1);
    const clampedAuto = clampAutoAssignCount(row && row['자동배정개수'], maxCount);
    if (row) row['자동배정개수'] = clampedAuto;

    const opts = [];
    if (selectedCount > 0) {
      opts.push(`<option value="manual" selected>📌 직접 선택 (${selectedCount}개)</option>`);
    }

    for (let n = 1; n <= maxCount; n++) {
      const isSelected = selectedCount === 0 && clampedAuto === n;
      opts.push(`<option value="${n}" ${isSelected ? 'selected' : ''}>🎲 자동배정 ${n}개</option>`);
    }

    sel.innerHTML = opts.join('');
    sel.disabled = maxPoolSize <= 0;
    sel.className = selectedCount > 0
      ? 'border border-indigo-300 rounded-lg px-2.5 py-1.5 bg-indigo-50/70 hover:bg-indigo-50 text-indigo-800 text-[11px] font-extrabold cursor-pointer focus:outline-none'
      : 'border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] font-extrabold cursor-pointer focus:outline-none';
  }

  function renderBatchAutoCountDropdown(draft, maxPoolSize, selectedCount) {
    const sel = $('fixedActAutoCountSelect');
    if (!sel) return;

    const maxCount = Math.max(1, Number(maxPoolSize) || 1);
    const mode = (draft && draft.mode) || 'keep';
    const clampedAuto = clampAutoAssignCount(draft && draft.autoCount, maxCount);
    if (draft) draft.autoCount = clampedAuto;

    const opts = [
      `<option value="keep" ${mode === 'keep' && selectedCount === 0 ? 'selected' : ''}>⏸ (변경 안 함)</option>`
    ];
    if (selectedCount > 0) {
      opts.push(`<option value="manual" selected>📌 직접 선택 (${selectedCount}개)</option>`);
    }

    if (maxPoolSize > 0) {
      for (let n = 1; n <= maxCount; n++) {
        const isSelected = selectedCount === 0 && mode === 'auto' && clampedAuto === n;
        opts.push(`<option value="${n}" ${isSelected ? 'selected' : ''}>🎲 자동배정 ${n}개</option>`);
      }
    }

    sel.innerHTML = opts.join('');
    sel.disabled = false;
    sel.className = (selectedCount > 0 || mode === 'auto')
      ? 'border border-indigo-300 rounded-lg px-2.5 py-1.5 bg-indigo-50/70 hover:bg-indigo-50 text-indigo-800 text-[11px] font-extrabold cursor-pointer focus:outline-none'
      : 'border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-extrabold cursor-pointer focus:outline-none';
  }

  function syncSelectAllBarState() {
    const tbody = $('fixedActSubTableBody');
    const selectAllBar = $('fixedActPopSelectAllBar');
    const selectAllChk = $('fixedActPopSelectAllChk');
    const selectAllLabel = $('fixedActPopSelectAllLabel');
    const selectAllCount = $('fixedActPopSelectAllCount');

    if (!tbody) return;
    const rows = Array.from(tbody.querySelectorAll('tr[data-act-row-idx]'));
    const totalCount = rows.length;
    let checkedCount = 0;

    rows.forEach((tr) => {
      const chk = tr.querySelector('.fixed-act-sub-chk');
      const isChecked = Boolean(chk && chk.checked);
      if (isChecked) checkedCount++;
      tr.classList.toggle('bg-indigo-50/45', isChecked);
    });

    if (selectAllBar && selectAllChk && selectAllLabel && selectAllCount) {
      if (totalCount === 0) {
        selectAllBar.classList.add('hidden');
        selectAllChk.checked = false;
        selectAllChk.indeterminate = false;
      } else {
        const isAllSelected = checkedCount === totalCount;
        const isPartialSelected = checkedCount > 0 && checkedCount < totalCount;

        selectAllBar.classList.remove('hidden');
        selectAllChk.checked = isAllSelected;
        selectAllChk.indeterminate = isPartialSelected;
        selectAllLabel.textContent = isAllSelected ? '전체 해제' : '전체 선택';
        selectAllCount.textContent = `(${checkedCount} / ${totalCount})`;
      }
    }
  }

  function syncTriggerAndHeader(row, ctxOrGetter) {
    if (!row) return;
    const ctx = resolveCtx(ctxOrGetter);
    const labels = getModeCopyLabels(ctx);
    const maxPoolSize = getPoolMaxCount(ctx);

    syncTab1RowTriggerOnly(row, ctx);

    const selected = parseFixedActivities(row['개별고정활동']);
    const autoCnt = clampAutoAssignCount(row['자동배정개수'], Math.max(1, maxPoolSize));
    const titleEl = $('fixedActPopTitle');
    const warnEl = $('fixedActPopWarnBadge');

    if (titleEl) {
      titleEl.textContent = selected.length > 0
        ? `${labels.baseTitle} (${selected.length}개)`
        : labels.baseTitle;
    }
    if (warnEl) {
      const showWarn = selected.length >= 3 || (selected.length === 0 && autoCnt >= 3);
      warnEl.classList.toggle('hidden', !showWarn);
    }

    renderAutoCountDropdown(row, maxPoolSize, selected.length);
    syncSelectAllBarState();
  }

  function syncBatchPopoverAndTrigger(ctxOrGetter) {
    const draft = popoverState.batchDraft;
    if (!draft) return;
    const ctx = resolveCtx(ctxOrGetter);
    const labels = getModeCopyLabels(ctx);
    const maxPoolSize = getPoolMaxCount(ctx);

    const selected = Array.isArray(draft.activities) ? draft.activities : [];
    const autoCnt = clampAutoAssignCount(draft.autoCount, Math.max(1, maxPoolSize));
    const titleEl = $('fixedActPopTitle');
    const warnEl = $('fixedActPopWarnBadge');

    if (titleEl) {
      titleEl.textContent = selected.length > 0
        ? `[일괄 배정] ${labels.baseTitle} (${selected.length}개)`
        : `[일괄 배정] ${labels.baseTitle}`;
    }
    if (warnEl) {
      const showWarn = (draft.mode === 'manual' && selected.length >= 3) ||
        (draft.mode === 'auto' && autoCnt >= 3);
      warnEl.classList.toggle('hidden', !showWarn);
    }

    renderBatchAutoCountDropdown(draft, maxPoolSize, selected.length);
    syncSelectAllBarState();

    if (typeof popoverState.onBatchChange === 'function') {
      popoverState.onBatchChange(draft);
    }
  }

  function filterDraftMemosForSelected(selectedActivities, memoMap) {
    const selected = Array.isArray(selectedActivities) ? selectedActivities : [];
    const safeMap = (memoMap && typeof memoMap === 'object') ? memoMap : {};
    const out = {};
    selected.forEach((act) => {
      const name = String(act || '').trim();
      if (!name) return;
      const cleanText = String(safeMap[name] == null ? '' : safeMap[name])
        .replace(/\|/g, '｜')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleanText) out[name] = cleanText;
    });
    return out;
  }

  function persistRowActivitiesAndMemos(row, selectedList) {
    if (!row) return;
    const orderedSelected = formatFixedActivities(selectedList);
    const parsedSelected = parseFixedActivities(orderedSelected);
    row['개별고정활동'] = orderedSelected;
    row['개별고정활동_메모'] = formatActivityMemos(parsedSelected, popoverState.draftMemos);
  }

  function ensurePopover(ctxOrGetter) {
    let pop = $('fixedActPopover');
    if (pop) return pop;

    pop = document.createElement('div');
    pop.id = 'fixedActPopover';
    pop.className = 'hidden fixed z-50 w-[min(94vw,460px)] bg-white rounded-2xl shadow-2xl border border-indigo-200 p-3 text-xs space-y-2';
    pop.innerHTML = `
      <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
        <span id="fixedActPopTitle" class="font-extrabold text-slate-800">활동 선택 · 메모</span>
        <span id="fixedActPopWarnBadge" class="hidden px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">120자 기준 1~2개 권장</span>
      </div>

      <div id="fixedActPopSelectAllBar" class="hidden flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200/80">
        <label class="inline-flex items-center gap-2 cursor-pointer font-extrabold text-slate-700 select-none">
          <input type="checkbox" id="fixedActPopSelectAllChk" class="accent-indigo-600" />
          <span id="fixedActPopSelectAllLabel">전체 선택</span>
        </label>
        <span id="fixedActPopSelectAllCount" class="text-[11px] font-bold text-slate-500 tabular-nums">(0 / 0)</span>
      </div>

      <div id="fixedActSubTableScroll" class="max-h-60 overflow-y-auto border border-slate-200 rounded-xl">
        <table class="w-full text-xs border-collapse">
          <thead class="bg-slate-100 text-slate-700 font-extrabold sticky top-0 z-10 shadow-[inset_0_-1px_0_#cbd5e1]">
            <tr>
              <th class="px-2 py-1.5 w-10 text-center">선택</th>
              <th id="fixedActSubColHeader" class="px-2 py-1.5 w-[36%] text-left border-l border-slate-200">활동명</th>
              <th class="px-2 py-1.5 text-left border-l border-slate-200">활동별 관찰 메모 <span class="text-[10px] font-normal text-slate-400">(Enter: 아래)</span></th>
            </tr>
          </thead>
          <tbody id="fixedActSubTableBody" class="divide-y divide-slate-100"></tbody>
        </table>
      </div>

      <div id="fixedActEmptyPoolBox" class="hidden p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-2">
        <div id="fixedActEmptyPoolMsg">등록된 활동 풀이 없습니다. 먼저 평가 설정에서 활동 풀을 등록해 주세요.</div>
        <button type="button" id="fixedActOpenSetupBtn" class="w-full py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-extrabold">⚙️ 활동 풀 등록하러 가기</button>
      </div>

      <div class="flex items-center justify-between gap-1.5 pt-1.5 border-t border-slate-100">
        <select id="fixedActAutoCountSelect" title="활동 풀 최대 개수 이하로 자동 분산 배정할 개수를 선택합니다" class="border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[11px] font-extrabold cursor-pointer focus:outline-none">
          <option value="1">🎲 자동배정 1개</option>
        </select>
        <button type="button" id="fixedActPopCloseBtn" class="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">닫기</button>
      </div>
    `;
    document.body.appendChild(pop);

    // 1) 상단 [전체 선택 / 해제] 3단 상태 토글
    const selectAllChk = $('fixedActPopSelectAllChk');
    if (selectAllChk) {
      selectAllChk.addEventListener('change', () => {
        const ctx = resolveCtx(ctxOrGetter);
        if (!ctx || !ctx.state || !ctx.state.ws) return;

        const tbody = $('fixedActSubTableBody');
        const itemChks = tbody ? Array.from(tbody.querySelectorAll('.fixed-act-sub-chk')) : [];
        const shouldSelectAll = Boolean(selectAllChk.checked);
        const nextNames = shouldSelectAll
          ? itemChks.map((c) => c.dataset.actName || '').filter(Boolean)
          : [];

        if (popoverState.targetType === 'batch' && popoverState.batchDraft) {
          if (checkLocked(ctx, '일괄 활동 선택')) {
            syncBatchPopoverAndTrigger(ctx);
            return;
          }
          itemChks.forEach((c) => { c.checked = shouldSelectAll; });
          const draft = popoverState.batchDraft;
          if (nextNames.length > 0) {
            draft.mode = 'manual';
            draft.activities = nextNames;
            draft.memos = filterDraftMemosForSelected(nextNames, popoverState.draftMemos);
          } else {
            draft.mode = 'keep';
            draft.activities = [];
            draft.memos = {};
          }
          syncBatchPopoverAndTrigger(ctx);
          return;
        }

        if (!popoverState.rowId) return;
        const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === popoverState.rowId);
        if (!row) return;

        if (checkLocked(ctx, '개별고정활동 일괄 선택')) {
          syncTriggerAndHeader(row, ctx);
          return;
        }

        itemChks.forEach((c) => { c.checked = shouldSelectAll; });
        persistRowActivitiesAndMemos(row, nextNames);
        syncTriggerAndHeader(row, ctx);
        scheduleSync(ctx, false);
      });
    }

    // 2) 서브 테이블 개별 체크박스 변경
    const subBody = $('fixedActSubTableBody');
    if (subBody) {
      subBody.addEventListener('change', (e) => {
        const chk = e.target.closest('.fixed-act-sub-chk');
        if (!chk) return;
        const ctx = resolveCtx(ctxOrGetter);
        if (!ctx || !ctx.state || !ctx.state.ws) return;

        const orderedChecked = Array.from(subBody.querySelectorAll('.fixed-act-sub-chk'))
          .filter((c) => c.checked)
          .map((c) => c.dataset.actName || '')
          .filter(Boolean);

        if (popoverState.targetType === 'batch' && popoverState.batchDraft) {
          if (checkLocked(ctx, '일괄 활동 변경')) {
            chk.checked = !chk.checked;
            return;
          }
          const draft = popoverState.batchDraft;
          if (orderedChecked.length > 0) {
            draft.mode = 'manual';
            draft.activities = orderedChecked;
            draft.memos = filterDraftMemosForSelected(orderedChecked, popoverState.draftMemos);
          } else {
            draft.mode = 'keep';
            draft.activities = [];
            draft.memos = {};
          }
          syncBatchPopoverAndTrigger(ctx);
          return;
        }

        if (!popoverState.rowId) return;
        if (checkLocked(ctx, '개별고정활동 변경')) {
          chk.checked = !chk.checked;
          return;
        }
        const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === popoverState.rowId);
        if (!row) return;

        persistRowActivitiesAndMemos(row, orderedChecked);
        syncTriggerAndHeader(row, ctx);
        scheduleSync(ctx, false);
      });

      // 3) 서브 테이블 옆칸 메모 입력 -> 세션 임시 보존 + 미체크 활동 자동 체크(☑)
      subBody.addEventListener('input', (e) => {
        const memoInp = e.target.closest('.fixed-act-sub-memo');
        if (!memoInp) return;
        const ctx = resolveCtx(ctxOrGetter);
        if (!ctx || !ctx.state || !ctx.state.ws) return;
        if (checkLocked(ctx, '활동 관찰 메모 입력')) return;

        const actName = memoInp.dataset.actName || '';
        const val = memoInp.value;
        popoverState.draftMemos[actName] = val;

        const tr = memoInp.closest('tr[data-act-row-idx]');
        const chk = tr && tr.querySelector('.fixed-act-sub-chk');
        if (val.trim().length > 0 && chk && !chk.checked) {
          chk.checked = true;
        }

        const orderedChecked = Array.from(subBody.querySelectorAll('.fixed-act-sub-chk'))
          .filter((c) => c.checked)
          .map((c) => c.dataset.actName || '')
          .filter(Boolean);

        if (popoverState.targetType === 'batch' && popoverState.batchDraft) {
          const draft = popoverState.batchDraft;
          if (orderedChecked.length > 0) {
            draft.mode = 'manual';
            draft.activities = orderedChecked;
            draft.memos = filterDraftMemosForSelected(orderedChecked, popoverState.draftMemos);
          } else {
            draft.mode = 'keep';
            draft.activities = [];
            draft.memos = {};
          }
          syncBatchPopoverAndTrigger(ctx);
          return;
        }

        if (!popoverState.rowId) return;
        const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === popoverState.rowId);
        if (!row) return;

        persistRowActivitiesAndMemos(row, orderedChecked);
        syncTriggerAndHeader(row, ctx);
        scheduleSync(ctx, false);
      });

      // 4) 활동명 텍스트 클릭 시 체크박스 토글
      subBody.addEventListener('click', (e) => {
        const labelCell = e.target.closest('.fixed-act-sub-label');
        if (!labelCell) return;
        const tr = labelCell.closest('tr[data-act-row-idx]');
        const chk = tr && tr.querySelector('.fixed-act-sub-chk');
        if (!chk) return;
        chk.checked = !chk.checked;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      });

      // 5) 키보드 이동: Enter(아래칸) · Alt+방향키 · Tab
      subBody.addEventListener('keydown', (e) => {
        const ctrl = e.target.closest('[data-sub-col]');
        if (!ctrl) return;

        if (e.altKey) {
          if (e.key === 'ArrowDown') { e.preventDefault(); moveFocusInActivityTable(ctrl, 'downRow'); return; }
          if (e.key === 'ArrowUp') { e.preventDefault(); moveFocusInActivityTable(ctrl, 'upRow'); return; }
          if (e.key === 'ArrowLeft') { e.preventDefault(); moveFocusInActivityTable(ctrl, 'leftCol'); return; }
          if (e.key === 'ArrowRight') { e.preventDefault(); moveFocusInActivityTable(ctrl, 'rightCol'); return; }
        }
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          moveFocusInActivityTable(ctrl, 'downRow');
        } else if (e.key === 'Tab') {
          e.preventDefault();
          moveFocusInActivityTable(ctrl, e.shiftKey ? 'prevCell' : 'nextCell');
        }
      });
    }

    // 6) 활동 풀 미등록 안내 시 [활동 풀 등록하러 가기] 버튼 연결
    const openSetupBtn = $('fixedActOpenSetupBtn');
    if (openSetupBtn) {
      openSetupBtn.addEventListener('click', () => {
        const ctx = resolveCtx(ctxOrGetter);
        closePopover();
        if (global.EvalSetup && typeof global.EvalSetup.openEvalSetupModal === 'function') {
          global.EvalSetup.openEvalSetupModal(ctx);
        } else if (global.AppFrame && typeof global.AppFrame.openEvalSetupModal === 'function') {
          global.AppFrame.openEvalSetupModal(ctx);
        }
      });
    }

    // 7) 하단 컨트롤: (변경 안 함) / 자동배정 [1~Max]개 드롭다운 변경
    const autoCountSel = $('fixedActAutoCountSelect');
    if (autoCountSel) {
      autoCountSel.addEventListener('change', (e) => {
        const ctx = resolveCtx(ctxOrGetter);
        if (!ctx || !ctx.state || !ctx.state.ws) return;
        const val = String(e.target.value || '');
        if (val === 'manual') return;

        const tbody = $('fixedActSubTableBody');

        if (popoverState.targetType === 'batch' && popoverState.batchDraft) {
          if (checkLocked(ctx, '일괄 활동 배정 변경')) {
            syncBatchPopoverAndTrigger(ctx);
            return;
          }
          const draft = popoverState.batchDraft;
          popoverState.draftMemos = {};
          if (tbody) {
            tbody.querySelectorAll('.fixed-act-sub-chk').forEach((c) => { c.checked = false; });
            tbody.querySelectorAll('.fixed-act-sub-memo').forEach((inp) => { inp.value = ''; });
          }

          if (val === 'keep') {
            draft.mode = 'keep';
            draft.activities = [];
            draft.memos = {};
          } else {
            const maxPool = Math.max(1, getPoolMaxCount(ctx));
            draft.mode = 'auto';
            draft.autoCount = clampAutoAssignCount(val, maxPool);
            draft.activities = [];
            draft.memos = {};
          }
          syncBatchPopoverAndTrigger(ctx);
          return;
        }

        if (!popoverState.rowId) return;
        if (checkLocked(ctx, '자동배정 개수 변경')) {
          const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === popoverState.rowId);
          if (row) syncTriggerAndHeader(row, ctx);
          return;
        }

        const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === popoverState.rowId);
        if (!row) return;

        const maxPool = Math.max(1, getPoolMaxCount(ctx));
        const nextCount = clampAutoAssignCount(val, maxPool);

        // 수동 선택 및 수동 활동 메모를 초기화하고 자동배정 개수(1~Max)로 전환
        row['개별고정활동'] = '';
        row['개별고정활동_메모'] = '';
        row['자동배정개수'] = nextCount;
        popoverState.draftMemos = {};

        if (tbody) {
          tbody.querySelectorAll('.fixed-act-sub-chk').forEach((c) => { c.checked = false; });
          tbody.querySelectorAll('.fixed-act-sub-memo').forEach((inp) => { inp.value = ''; });
        }

        syncTriggerAndHeader(row, ctx);
        scheduleSync(ctx, false);
        notify(ctx, `🎲 이 학생의 활동 자동배정 개수를 ${nextCount}개로 설정했습니다.`, 'info');
      });
    }

    // 8) 닫기 버튼
    const closeBtn = $('fixedActPopCloseBtn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        const prevTrigger = popoverState.triggerEl;
        closePopover();
        if (prevTrigger && typeof prevTrigger.focus === 'function') prevTrigger.focus();
      });
    }

    return pop;
  }

  function positionPopover(pop, triggerEl) {
    if (!pop || !triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const popW = pop.offsetWidth || Math.min(window.innerWidth * 0.94, 460);
    const popH = pop.offsetHeight || 330;
    const margin = 8;

    let left = rect.left;
    if (left + popW > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popW - margin);
    }

    let top = rect.bottom + 4;
    if (top + popH > window.innerHeight - margin && rect.top - popH - 4 >= margin) {
      top = rect.top - popH - 4;
    }

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  // =========================================================================
  // 5. 팝오버 열기 / 닫기 / 전역 이벤트 등록
  // =========================================================================
  function renderSubTableRows(mergedOptions, selected, draftMemos) {
    const tbody = $('fixedActSubTableBody');
    if (!tbody) return;
    tbody.innerHTML = mergedOptions.map((act, idx) => {
      const checked = selected.includes(act);
      const memoVal = draftMemos[act] || '';
      return `<tr data-act-row-idx="${idx}" data-act-name="${escapeHtml(act)}" class="${checked ? 'bg-indigo-50/45' : 'bg-white'} hover:bg-indigo-50/30 transition-colors">
        <td class="px-2 py-1.5 text-center align-middle">
          <input type="checkbox" data-sub-col="chk" data-act-name="${escapeHtml(act)}" class="fixed-act-sub-chk accent-indigo-600 cursor-pointer" ${checked ? 'checked' : ''} />
        </td>
        <td class="fixed-act-sub-label px-2 py-1.5 align-middle border-l border-slate-100 font-bold text-slate-800 cursor-pointer select-none">
          <div class="truncate max-w-[140px]" title="${escapeHtml(act)}">${escapeHtml(act)}</div>
        </td>
        <td class="px-1.5 py-1 align-middle border-l border-slate-100">
          <input type="text" data-sub-col="memo" data-act-name="${escapeHtml(act)}" value="${escapeHtml(memoVal)}" placeholder="활동 메모 입력..." class="fixed-act-sub-memo w-full border border-slate-200 focus:border-indigo-400 rounded-lg px-2 py-1 text-xs bg-white focus:outline-none" />
        </td>
      </tr>`;
    }).join('');
  }

  function openPopover(ctxOrGetter, rowId, triggerEl) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws || !rowId || !triggerEl) return;
    if (checkLocked(ctx, '개별고정활동 선택')) return;

    if (popoverState.targetType === 'row' && popoverState.rowId === rowId && isOpen()) {
      closePopover();
      return;
    }

    const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === rowId);
    if (!row) return;

    const pop = ensurePopover(ctx);
    const labels = getModeCopyLabels(ctx);
    const scrollWrap = $('fixedActSubTableScroll');
    const tbody = $('fixedActSubTableBody');
    const emptyBox = $('fixedActEmptyPoolBox');

    if ($('fixedActSubColHeader')) $('fixedActSubColHeader').textContent = labels.colHeader;
    if ($('fixedActEmptyPoolMsg')) $('fixedActEmptyPoolMsg').textContent = labels.emptyMsg;
    if ($('fixedActOpenSetupBtn')) $('fixedActOpenSetupBtn').textContent = labels.emptyBtn;

    const actPool = Array.isArray(ctx.state.ws.meta && ctx.state.ws.meta.activities)
      ? Array.from(new Set(ctx.state.ws.meta.activities.map((a) => String(a || '').trim()).filter(Boolean)))
      : [];
    const selected = parseFixedActivities(row['개별고정활동']);
    const savedMemos = parseActivityMemos(row['개별고정활동_메모']);
    const mergedOptions = Array.from(new Set([...actPool, ...selected]));

    popoverState.targetType = 'row';
    popoverState.rowId = rowId;
    popoverState.batchDraft = null;
    popoverState.onBatchChange = null;
    popoverState.triggerEl = triggerEl;
    popoverState.draftMemos = { ...savedMemos };

    if (!mergedOptions.length) {
      if (scrollWrap) scrollWrap.classList.add('hidden');
      if (emptyBox) emptyBox.classList.remove('hidden');
      if (tbody) tbody.innerHTML = '';
    } else {
      if (scrollWrap) scrollWrap.classList.remove('hidden');
      if (emptyBox) emptyBox.classList.add('hidden');
      renderSubTableRows(mergedOptions, selected, popoverState.draftMemos);
    }

    pop.classList.remove('hidden');
    syncTriggerAndHeader(row, ctx);
    positionPopover(pop, triggerEl);
  }

  /**
   * 상단 일괄 적용 툴바 전용 공용 서브 테이블 팝오버 열기
   */
  function openBatchPopover(ctxOrGetter, draftState, triggerEl, onChange) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws || !triggerEl) return;
    if (checkLocked(ctx, '일괄 체험·활동 배정 설정')) return;

    if (popoverState.targetType === 'batch' && isOpen()) {
      closePopover();
      return;
    }

    const draft = (draftState && typeof draftState === 'object')
      ? draftState
      : { mode: 'keep', autoCount: 1, activities: [], memos: {} };
    if (!draft.mode) draft.mode = 'keep';
    if (!Array.isArray(draft.activities)) draft.activities = [];
    if (!draft.memos || typeof draft.memos !== 'object') draft.memos = {};

    const pop = ensurePopover(ctx);
    const labels = getModeCopyLabels(ctx);
    const scrollWrap = $('fixedActSubTableScroll');
    const tbody = $('fixedActSubTableBody');
    const emptyBox = $('fixedActEmptyPoolBox');

    if ($('fixedActSubColHeader')) $('fixedActSubColHeader').textContent = labels.colHeader;
    if ($('fixedActEmptyPoolMsg')) $('fixedActEmptyPoolMsg').textContent = labels.emptyMsg;
    if ($('fixedActOpenSetupBtn')) $('fixedActOpenSetupBtn').textContent = labels.emptyBtn;

    const actPool = Array.isArray(ctx.state.ws.meta && ctx.state.ws.meta.activities)
      ? Array.from(new Set(ctx.state.ws.meta.activities.map((a) => String(a || '').trim()).filter(Boolean)))
      : [];
    const selected = parseFixedActivities(draft.activities.join(', '));
    const mergedOptions = Array.from(new Set([...actPool, ...selected]));

    popoverState.targetType = 'batch';
    popoverState.rowId = null;
    popoverState.batchDraft = draft;
    popoverState.onBatchChange = typeof onChange === 'function' ? onChange : null;
    popoverState.triggerEl = triggerEl;
    popoverState.draftMemos = { ...draft.memos };

    if (!mergedOptions.length) {
      if (scrollWrap) scrollWrap.classList.add('hidden');
      if (emptyBox) emptyBox.classList.remove('hidden');
      if (tbody) tbody.innerHTML = '';
    } else {
      if (scrollWrap) scrollWrap.classList.remove('hidden');
      if (emptyBox) emptyBox.classList.add('hidden');
      renderSubTableRows(mergedOptions, selected, popoverState.draftMemos);
    }

    pop.classList.remove('hidden');
    syncBatchPopoverAndTrigger(ctx);
    positionPopover(pop, triggerEl);
  }

  function closePopover() {
    popoverState.targetType = null;
    popoverState.rowId = null;
    popoverState.batchDraft = null;
    popoverState.onBatchChange = null;
    popoverState.triggerEl = null;
    popoverState.draftMemos = {};
    const pop = $('fixedActPopover');
    if (pop) pop.classList.add('hidden');
  }

  function isOpen() {
    const pop = $('fixedActPopover');
    const hasTarget = Boolean(popoverState.rowId || popoverState.targetType === 'batch');
    return Boolean(hasTarget && pop && !pop.classList.contains('hidden'));
  }

  function bindEvents(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      ctxResolver = ctxOrGetter;
    } else if (ctxOrGetter) {
      ctxResolver = () => ctxOrGetter;
    }

    if (boundGlobalEvents) return;
    boundGlobalEvents = true;

    document.addEventListener('mousedown', (e) => {
      if (!isOpen()) return;
      if (
        e.target.closest('#fixedActPopover') ||
        e.target.closest('.t1-fixed-act-trigger') ||
        e.target.closest('.batch-fixed-act-trigger')
      ) {
        return;
      }
      closePopover();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen()) {
        e.preventDefault();
        e.stopPropagation();
        const prevTrigger = popoverState.triggerEl;
        closePopover();
        if (prevTrigger && typeof prevTrigger.focus === 'function') prevTrigger.focus();
      }
    });

    const scrollBox = $('tab1ScrollBox');
    if (scrollBox) {
      scrollBox.addEventListener('scroll', closePopover);
    }
    global.addEventListener('resize', closePopover);
  }

  global.ActivityTable = {
    bindEvents,
    openPopover,
    openBatchPopover,
    closePopover,
    isOpen,
    parseFixedActivities,
    formatFixedActivities,
    parseActivityMemos,
    formatActivityMemos,
    buildTriggerInnerHtml,
    buildBatchTriggerInnerHtml,
    removeActivityFromRow
  };
})(window);
