/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 수업 활동 선택·메모 서브 테이블 모듈 (activity-table.js)
 *
 * [역할]
 * - 탭 1 '개별고정활동' 셀 클릭 시 열리는 3열 미니 서브 테이블 팝오버(#fixedActPopover) 전담
 *   · 열 구성: [선택 체크박스 | 수업 활동명 | 활동별 관찰 메모]
 * - 상단 3단 상태(Tri-state) '전체 선택 / 해제' 토글 및 선택 수 카운트 실시간 동기화
 * - 편의 동작:
 *   · 활동 메모 입력 시 해당 활동 체크박스 자동 선택(☑)
 *   · 팝오버 세션 내 임시 메모 보존(실수 해제 후 재선택 시 메모 복원), 최종 저장에는 선택된 활동 메모만 반영
 *   · 탭 1 셀 배지 미리보기([활동명 📝 ×]) 및 툴팁 렌더링
 * - 키보드 그리드 이동 (기존 탭 1 입력 표와 동일):
 *   · Enter: 다음(아래) 행 메모칸으로 이동 (마지막 행에서는 [닫기] 버튼으로 이동)
 *   · Alt + ↑/↓/←/→: 인접 행·열(체크박스 ↔ 메모) 자유 이동
 *   · Esc: 팝오버 닫기 및 원래 탭 1 셀로 포커스 복귀
 */
(function (global) {
  'use strict';

  const popoverState = {
    rowId: null,
    triggerEl: null,
    draftMemos: {} // 팝오버 세션 내 활동별 메모 임시 보존 { [activityName]: memoText }
  };

  let ctxResolver = null;
  let lastKnownCtx = null;
  let boundGlobalEvents = false;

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

  // =========================================================================
  // 2. 수업 활동 및 활동별 관찰 메모 직렬화 / 역직렬화 유틸리티
  // =========================================================================
  function parseFixedActivities(rawVal) {
    const raw = String(rawVal == null ? '' : rawVal).trim();
    if (!raw || raw === '(자동 배정)') return [];
    return Array.from(new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && s !== '(자동 배정)')
    ));
  }

  function formatFixedActivities(list) {
    return Array.from(new Set(
      (Array.isArray(list) ? list : [])
        .map((s) => String(s == null ? '' : s).trim())
        .filter((s) => s && s !== '(자동 배정)')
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
   * - 구분자 충돌 방지를 위해 사용자 입력 내 파이프(|)는 전각 기호(｜)로 안전 치환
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
   * 탭 1 셀 내부에 표시할 다중 활동 칩 HTML 생성
   * - row 객체 또는 (rawActVal, rawMemoVal) 모두 허용
   */
  function buildTriggerInnerHtml(rowOrActVal, rawMemoVal) {
    const isRowObj = rowOrActVal && typeof rowOrActVal === 'object';
    const actStr = isRowObj ? rowOrActVal['개별고정활동'] : rowOrActVal;
    const memoStr = isRowObj ? rowOrActVal['개별고정활동_메모'] : rawMemoVal;

    const selected = parseFixedActivities(actStr);
    if (!selected.length) {
      return `<div class="flex items-center justify-between gap-1 text-slate-500 font-semibold">
        <span class="truncate">(자동 배정)</span>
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

    // 현재 열린 팝오버가 같은 학생 행이면 체크박스·임시 메모도 즉시 동기화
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
      syncTriggerAndHeader(row);
    } else {
      syncTab1RowTriggerOnly(row);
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
      const chk = curTr.querySelector('[data-sub-col="chk"]');
      return focusSubTableControl(chk);
    }

    if (dir === 'rightCol') {
      const memo = curTr.querySelector('[data-sub-col="memo"]');
      return focusSubTableControl(memo);
    }

    if (dir === 'upRow') {
      if (rIdx - 1 < 0) return false;
      const target = rows[rIdx - 1].querySelector(`[data-sub-col="${curCol}"]`);
      return focusSubTableControl(target);
    }

    if (dir === 'downRow') {
      if (rIdx + 1 < rows.length) {
        const target = rows[rIdx + 1].querySelector(`[data-sub-col="${curCol}"]`);
        return focusSubTableControl(target);
      }
      // 마지막 행에서 Enter 입력 시 [닫기] 버튼으로 자연스럽게 포커스 이동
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
  // 4. 서브 테이블 팝오버 DOM 생성 · 동기화 · 위치 계산
  // =========================================================================
  function syncTab1RowTriggerOnly(row) {
    if (!row) return;
    const tbody = $('tab1Tbody');
    if (!tbody) return;
    const tr = Array.from(tbody.querySelectorAll('tr[data-row-id]')).find((el) => el.dataset.rowId === row._id);
    const trigger = tr && tr.querySelector('.t1-fixed-act-trigger');
    if (trigger) {
      trigger.innerHTML = buildTriggerInnerHtml(row);
    }
  }

  function syncTriggerAndHeader(row) {
    if (!row) return;
    syncTab1RowTriggerOnly(row);

    const selected = parseFixedActivities(row['개별고정활동']);
    const titleEl = $('fixedActPopTitle');
    const warnEl = $('fixedActPopWarnBadge');

    if (titleEl) {
      titleEl.textContent = selected.length > 0
        ? `수업 활동 선택 · 메모 (${selected.length}개)`
        : '수업 활동 선택 · 메모';
    }
    if (warnEl) {
      warnEl.classList.toggle('hidden', selected.length < 3);
    }

    // 행 강조 스타일 및 전체 선택/해제 3단 상태 동기화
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
        <span id="fixedActPopTitle" class="font-extrabold text-slate-800">수업 활동 선택 · 메모</span>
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
              <th class="px-2 py-1.5 w-[36%] text-left border-l border-slate-200">수업 활동</th>
              <th class="px-2 py-1.5 text-left border-l border-slate-200">활동별 관찰 메모 <span class="text-[10px] font-normal text-slate-400">(Enter: 아래)</span></th>
            </tr>
          </thead>
          <tbody id="fixedActSubTableBody" class="divide-y divide-slate-100"></tbody>
        </table>
      </div>

      <div id="fixedActEmptyPoolBox" class="hidden p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-2">
        <div>등록된 수업 활동 풀이 없습니다. 먼저 평가 설정에서 수업 활동을 등록해 주세요.</div>
        <button type="button" id="fixedActOpenSetupBtn" class="w-full py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-extrabold">⚙️ 수업 활동 풀 등록하러 가기</button>
      </div>

      <div class="flex items-center justify-between gap-1.5 pt-1.5 border-t border-slate-100">
        <button type="button" id="fixedActPopResetBtn" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold">🔄 자동 배정으로 초기화</button>
        <button type="button" id="fixedActPopCloseBtn" class="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-extrabold">닫기</button>
      </div>
    `;
    document.body.appendChild(pop);

    // 1) 상단 [전체 선택 / 해제] 3단 상태 토글
    const selectAllChk = $('fixedActPopSelectAllChk');
    if (selectAllChk) {
      selectAllChk.addEventListener('change', () => {
        if (!popoverState.rowId) return;
        const ctx = resolveCtx(ctxOrGetter);
        if (!ctx || !ctx.state || !ctx.state.ws) return;
        const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === popoverState.rowId);
        if (!row) return;

        if (checkLocked(ctx, '개별고정활동 일괄 선택')) {
          syncTriggerAndHeader(row);
          return;
        }

        const tbody = $('fixedActSubTableBody');
        const itemChks = tbody ? Array.from(tbody.querySelectorAll('.fixed-act-sub-chk')) : [];
        const shouldSelectAll = Boolean(selectAllChk.checked);
        itemChks.forEach((c) => { c.checked = shouldSelectAll; });

        const nextNames = shouldSelectAll
          ? itemChks.map((c) => c.dataset.actName || '').filter(Boolean)
          : [];
        persistRowActivitiesAndMemos(row, nextNames);
        syncTriggerAndHeader(row);
        scheduleSync(ctx, false);
      });
    }

    // 2) 서브 테이블 개별 체크박스 변경
    const subBody = $('fixedActSubTableBody');
    if (subBody) {
      subBody.addEventListener('change', (e) => {
        const chk = e.target.closest('.fixed-act-sub-chk');
        if (!chk || !popoverState.rowId) return;
        const ctx = resolveCtx(ctxOrGetter);
        if (!ctx || !ctx.state || !ctx.state.ws) return;
        if (checkLocked(ctx, '개별고정활동 변경')) {
          chk.checked = !chk.checked;
          return;
        }
        const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === popoverState.rowId);
        if (!row) return;

        const orderedChecked = Array.from(subBody.querySelectorAll('.fixed-act-sub-chk'))
          .filter((c) => c.checked)
          .map((c) => c.dataset.actName || '')
          .filter(Boolean);

        persistRowActivitiesAndMemos(row, orderedChecked);
        syncTriggerAndHeader(row);
        scheduleSync(ctx, false);
      });

      // 3) 서브 테이블 옆칸 메모 입력 -> 세션 임시 보존 + 미체크 활동 자동 체크(☑)
      subBody.addEventListener('input', (e) => {
        const memoInp = e.target.closest('.fixed-act-sub-memo');
        if (!memoInp || !popoverState.rowId) return;
        const ctx = resolveCtx(ctxOrGetter);
        if (!ctx || !ctx.state || !ctx.state.ws) return;
        if (checkLocked(ctx, '활동 관찰 메모 입력')) return;

        const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === popoverState.rowId);
        if (!row) return;

        const actName = memoInp.dataset.actName || '';
        const val = memoInp.value;
        popoverState.draftMemos[actName] = val;

        // 메모를 입력하면 왼쪽 활동 체크박스가 자동으로 선택됨
        const tr = memoInp.closest('tr[data-act-row-idx]');
        const chk = tr && tr.querySelector('.fixed-act-sub-chk');
        if (val.trim().length > 0 && chk && !chk.checked) {
          chk.checked = true;
        }

        const orderedChecked = Array.from(subBody.querySelectorAll('.fixed-act-sub-chk'))
          .filter((c) => c.checked)
          .map((c) => c.dataset.actName || '')
          .filter(Boolean);

        persistRowActivitiesAndMemos(row, orderedChecked);
        syncTriggerAndHeader(row);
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

    // 6) 활동 풀 미등록 시 설정 모달 열기
    pop.addEventListener('click', (e) => {
      const openSetupBtn = e.target.closest('#fixedActOpenSetupBtn');
      if (openSetupBtn) {
        closePopover();
        const setupBtn = $('openEvalSetupModalBtn');
        if (setupBtn) setupBtn.click();
      }
    });

    // 7) 자동 배정으로 초기화 버튼
    const resetBtn = $('fixedActPopResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (!popoverState.rowId) return;
        const ctx = resolveCtx(ctxOrGetter);
        if (!ctx || !ctx.state || !ctx.state.ws) return;
        if (checkLocked(ctx, '개별고정활동 초기화')) return;
        const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === popoverState.rowId);
        if (!row) return;

        row['개별고정활동'] = '';
        row['개별고정활동_메모'] = '';
        popoverState.draftMemos = {};

        const tbody = $('fixedActSubTableBody');
        if (tbody) {
          tbody.querySelectorAll('.fixed-act-sub-chk').forEach((c) => { c.checked = false; });
          tbody.querySelectorAll('.fixed-act-sub-memo').forEach((inp) => { inp.value = ''; });
        }
        syncTriggerAndHeader(row);
        scheduleSync(ctx, false);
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
  function openPopover(ctxOrGetter, rowId, triggerEl) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws || !rowId || !triggerEl) return;
    if (checkLocked(ctx, '개별고정활동 선택')) return;

    // 같은 셀을 다시 클릭하면 토글 닫기
    if (popoverState.rowId === rowId && $('fixedActPopover') && !$('fixedActPopover').classList.contains('hidden')) {
      closePopover();
      return;
    }

    const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === rowId);
    if (!row) return;

    const pop = ensurePopover(ctx);
    const scrollWrap = $('fixedActSubTableScroll');
    const tbody = $('fixedActSubTableBody');
    const emptyBox = $('fixedActEmptyPoolBox');

    const actPool = Array.isArray(ctx.state.ws.meta && ctx.state.ws.meta.activities)
      ? ctx.state.ws.meta.activities.filter(Boolean)
      : [];
    const selected = parseFixedActivities(row['개별고정활동']);
    const savedMemos = parseActivityMemos(row['개별고정활동_메모']);
    const mergedOptions = Array.from(new Set([...actPool, ...selected]));

    popoverState.rowId = rowId;
    popoverState.triggerEl = triggerEl;
    popoverState.draftMemos = { ...savedMemos };

    if (!mergedOptions.length) {
      if (scrollWrap) scrollWrap.classList.add('hidden');
      if (emptyBox) emptyBox.classList.remove('hidden');
      if (tbody) tbody.innerHTML = '';
    } else {
      if (scrollWrap) scrollWrap.classList.remove('hidden');
      if (emptyBox) emptyBox.classList.add('hidden');
      if (tbody) {
        tbody.innerHTML = mergedOptions.map((act, idx) => {
          const checked = selected.includes(act);
          const memoVal = popoverState.draftMemos[act] || '';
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
    }

    pop.classList.remove('hidden');
    syncTriggerAndHeader(row);
    positionPopover(pop, triggerEl);
  }

  function closePopover() {
    popoverState.rowId = null;
    popoverState.triggerEl = null;
    popoverState.draftMemos = {};
    const pop = $('fixedActPopover');
    if (pop) pop.classList.add('hidden');
  }

  function isOpen() {
    const pop = $('fixedActPopover');
    return Boolean(popoverState.rowId && pop && !pop.classList.contains('hidden'));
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
      if (!popoverState.rowId) return;
      if (e.target.closest('#fixedActPopover') || e.target.closest('.t1-fixed-act-trigger')) return;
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
    closePopover,
    isOpen,
    parseFixedActivities,
    formatFixedActivities,
    parseActivityMemos,
    formatActivityMemos,
    buildTriggerInnerHtml,
    removeActivityFromRow
  };
})(window);
