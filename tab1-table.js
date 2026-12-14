/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 탭 1 고속 입력 표 전담 모듈 (tab1-table.js)
 *
 * [역할]
 * - 탭 1 고속 입력 테이블(renderTab1) 및 입력칸 자동 높이 조절(autoResizeTa / resizeAllTab1Textareas)
 * - 4색 성취수준 칩(상/중/성장/지원), 항목별·종합 관찰 메모, 창체·행발 입력 셀 렌더링
 * - '개별고정활동' 다중 선택·관찰 메모 서브 테이블(activity-table.js) 위임 연결
 * - 학생 1명 추가(addStudentRow) 및 탭 1 전용 클릭·입력·키보드(Tab/Enter/Alt+방향키) 이벤트 관리
 */
(function (global) {
  'use strict';

  const FALLBACK_CREATIVE_DEFAULTS = {
    clubName: '창의탐구동아리',
    clubActivityDesc: '주제 탐구 및 협력 활동 참여',
    autonomyLevels: ['적극 참여', '성실 참여', '참여'],
    careerLevels: ['적극 탐색', '성실 탐색', '탐색'],
    behaviorChips: ['협동심', '배려', '책임감', '성실성'],
    growthTypes: ['없음', '태도 변화', '관계 개선', '자기주도 성장']
  };

  // 4색 성취도 칩 정의 (상 / 중 / 성장 / 지원)
  const LEVEL_CHIPS = Object.freeze([
    {
      value: '상',
      label: '상',
      activeCls: 'bg-indigo-600 text-white border-indigo-600 shadow-sm',
      idleCls: 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50'
    },
    {
      value: '중',
      label: '중',
      activeCls: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
      idleCls: 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
    },
    {
      value: '성장',
      label: '🌱 성장',
      activeCls: 'bg-amber-500 text-white border-amber-500 shadow-sm',
      idleCls: 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50'
    },
    {
      value: '지원',
      label: '💛 지원',
      activeCls: 'bg-rose-500 text-white border-rose-500 shadow-sm',
      idleCls: 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
    }
  ]);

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

  function getCreativeDefaults(ctx) {
    if (ctx && ctx.CREATIVE_DEFAULTS) return ctx.CREATIVE_DEFAULTS;
    const wr = global.WritingRules || {};
    return wr.CREATIVE_DEFAULTS || FALLBACK_CREATIVE_DEFAULTS;
  }

  function getFrameCtx(ctx) {
    if (ctx && typeof ctx.getFrameContext === 'function') {
      return ctx.getFrameContext();
    }
    return ctx;
  }

  function readItemMemo(ctx, row, itemName) {
    if (ctx && typeof ctx.getItemMemo === 'function') {
      return ctx.getItemMemo(row, itemName);
    }
    if (!row || !itemName) return '';
    const newKey = `${itemName}_메모`;
    if (Object.prototype.hasOwnProperty.call(row, newKey)) {
      return String(row[newKey] == null ? '' : row[newKey]);
    }
    return String(row[`메모(${itemName})`] == null ? '' : row[`메모(${itemName})`]);
  }

  function writeItemMemo(ctx, row, itemName, value) {
    if (ctx && typeof ctx.setItemMemo === 'function') {
      ctx.setItemMemo(row, itemName, value);
      return;
    }
    if (!row || !itemName) return;
    row[`${itemName}_메모`] = value == null ? '' : String(value);
    if (Object.prototype.hasOwnProperty.call(row, `메모(${itemName})`)) {
      delete row[`메모(${itemName})`];
    }
  }

  function getCleanItems(ctx, rawItems) {
    if (ctx && typeof ctx.sanitizeEvalItemsList === 'function') {
      return ctx.sanitizeEvalItemsList(rawItems);
    }
    if (global.ApiIO && typeof global.ApiIO.sanitizeEvalItemsList === 'function') {
      return global.ApiIO.sanitizeEvalItemsList(rawItems);
    }
    return Array.isArray(rawItems) ? rawItems : [];
  }

  // =========================================================================
  // 2. 메모 입력칸 자동 높이 & 그리드 키보드 포커스 이동
  // =========================================================================
  function autoResizeTa(el, density = 'normal') {
    if (!el) return;
    const minH = density === 'compact' ? 24 : density === 'wide' ? 46 : 30;
    const maxH = density === 'compact' ? 44 : density === 'wide' ? 96 : 62;
    el.style.height = 'auto';
    const nextH = Math.max(minH, Math.min(maxH, el.scrollHeight));
    el.style.height = `${nextH}px`;
    el.style.overflowY = el.scrollHeight > maxH ? 'auto' : 'hidden';
  }

  function resizeAllTab1Textareas(density = 'normal') {
    const tbody = $('tab1Tbody');
    if (!tbody) return;
    tbody.querySelectorAll('textarea.auto-ta').forEach((el) => autoResizeTa(el, density));
  }

  function moveFocusInTab1(ctx, currentEl, dir) {
    if (ctx && typeof ctx.moveGridFocus === 'function') {
      return ctx.moveGridFocus('#tab1Tbody', '.t1-nav-input', currentEl, dir);
    }
    const host = $('tab1Tbody');
    if (!host || !currentEl) return false;
    const rows = Array.from(host.querySelectorAll('tr'));
    const curTr = currentEl.closest('tr');
    const rIdx = rows.indexOf(curTr);
    if (rIdx === -1) return false;

    const rowControls = Array.from(curTr.querySelectorAll('.t1-nav-input'));
    const cIdx = rowControls.indexOf(currentEl);
    if (cIdx === -1) return false;

    let target = null;
    if (dir === 'nextCol') {
      if (cIdx + 1 < rowControls.length) target = rowControls[cIdx + 1];
      else if (rIdx + 1 < rows.length) {
        const nextRowCtrls = rows[rIdx + 1].querySelectorAll('.t1-nav-input');
        target = nextRowCtrls[0] || null;
      }
    } else if (dir === 'prevCol') {
      if (cIdx - 1 >= 0) target = rowControls[cIdx - 1];
      else if (rIdx - 1 >= 0) {
        const prevRowCtrls = rows[rIdx - 1].querySelectorAll('.t1-nav-input');
        target = prevRowCtrls[prevRowCtrls.length - 1] || null;
      }
    } else if (dir === 'downRow') {
      for (let nr = rIdx + 1; nr < rows.length; nr++) {
        const cand = rows[nr].querySelectorAll('.t1-nav-input')[cIdx];
        if (cand) { target = cand; break; }
      }
    } else if (dir === 'upRow') {
      for (let pr = rIdx - 1; pr >= 0; pr--) {
        const cand = rows[pr].querySelectorAll('.t1-nav-input')[cIdx];
        if (cand) { target = cand; break; }
      }
    }

    if (target) {
      target.focus();
      if (typeof target.setSelectionRange === 'function' && target.type !== 'select-one') {
        const len = String(target.value || '').length;
        try { target.setSelectionRange(len, len); } catch (_) {}
      }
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
  // 3. '개별고정활동' 서브 테이블 모듈(ActivityTable) 위임 어댑터
  // =========================================================================
  function parseFixedActivities(rawVal) {
    if (global.ActivityTable && typeof global.ActivityTable.parseFixedActivities === 'function') {
      return global.ActivityTable.parseFixedActivities(rawVal);
    }
    const raw = String(rawVal == null ? '' : rawVal).trim();
    if (!raw || raw === '(자동 배정)') return [];
    return Array.from(new Set(
      raw.split(',').map((s) => s.trim()).filter((s) => s && s !== '(자동 배정)')
    ));
  }

  function formatFixedActivities(list) {
    if (global.ActivityTable && typeof global.ActivityTable.formatFixedActivities === 'function') {
      return global.ActivityTable.formatFixedActivities(list);
    }
    return Array.from(new Set(
      (Array.isArray(list) ? list : [])
        .map((s) => String(s == null ? '' : s).trim())
        .filter((s) => s && s !== '(자동 배정)')
    )).join(', ');
  }

  function buildFixedActivityTriggerInnerHtml(rowOrActVal, rawMemoVal) {
    if (global.ActivityTable && typeof global.ActivityTable.buildTriggerInnerHtml === 'function') {
      return global.ActivityTable.buildTriggerInnerHtml(rowOrActVal, rawMemoVal);
    }
    const actStr = (rowOrActVal && typeof rowOrActVal === 'object') ? rowOrActVal['개별고정활동'] : rowOrActVal;
    const selected = parseFixedActivities(actStr);
    if (!selected.length) {
      return `<div class="flex items-center justify-between gap-1 text-slate-500 font-semibold">
        <span class="truncate">(자동 배정)</span>
        <span class="text-[10px] text-slate-400 shrink-0">▾</span>
      </div>`;
    }
    return `<div class="flex items-center justify-between gap-1 text-indigo-800 font-bold">
      <span class="truncate">${escapeHtml(selected.join(', '))}</span>
      <span class="text-[10px] text-slate-400 shrink-0">▾</span>
    </div>`;
  }

  function openFixedActPopover(ctxOrGetter, rowId, triggerEl) {
    const ctx = resolveCtx(ctxOrGetter);
    if (global.ActivityTable && typeof global.ActivityTable.openPopover === 'function') {
      global.ActivityTable.openPopover(ctx, rowId, triggerEl);
    }
  }

  function closeFixedActPopover() {
    if (global.ActivityTable && typeof global.ActivityTable.closePopover === 'function') {
      global.ActivityTable.closePopover();
    }
  }

  // =========================================================================
  // 4. 탭 1 고속 입력 테이블 렌더링 & 학생 행 추가
  // =========================================================================
  function renderTab1(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    const thead = $('tab1Thead');
    const tbody = $('tab1Tbody');
    if (!ctx || !ctx.state || !ctx.state.ws || !thead || !tbody) return;

    const state = ctx.state;
    const m = state.ws.meta || {};
    const rows = state.ws.tab1Rows || [];
    const isSubject = m.mode === 'subject';
    const items = isSubject ? getCleanItems(ctx, m.items) : [];
    if (isSubject) m.items = items;
    const cd = getCreativeDefaults(ctx);

    const allChecked = rows.length > 0 && rows.every((r) => Boolean(r._checked));
    const rowPadCls = state.rowDensity === 'compact' ? 'py-1' : state.rowDensity === 'wide' ? 'py-2.5' : 'py-1.5';

    let headHtml = `<tr>
      <th class="px-2 py-2 w-9 text-center sticky left-0 z-20 bg-slate-100"><input type="checkbox" id="selectAllTab1Chk" class="accent-indigo-600" ${allChecked ? 'checked' : ''} /></th>
      <th class="px-2 py-2 w-11 text-right sticky left-9 z-20 bg-slate-100">번호</th>
      <th class="px-2 py-2 min-w-[126px] text-left sticky left-[80px] z-20 bg-slate-100 sticky-col-shadow border-r border-slate-200">이름</th>`;

    if (isSubject) {
      items.forEach((it) => {
        headHtml += `<th class="px-2.5 py-2 min-w-[220px] text-left border-r border-slate-200">
          <div class="font-extrabold text-slate-800 truncate" title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</div>
          <div class="text-[10px] font-semibold text-slate-400">${escapeHtml(it.category || '지식·이해')} · 수준 + 메모</div>
        </th>`;
      });
      headHtml += `<th class="px-2 py-2 min-w-[165px] text-left border-r border-slate-200">개별고정활동 <span class="text-[10px] font-semibold text-slate-400">(선택·메모)</span></th>`;
    } else if (m.mode === 'creative_auto_club') {
      headHtml += `
        <th class="px-2.5 py-2 min-w-[160px] text-left border-r border-slate-200">자율·자치 활동</th>
        <th class="px-2.5 py-2 min-w-[118px] text-left border-r border-slate-200">참여도</th>
        <th class="px-2.5 py-2 min-w-[185px] text-left border-r border-slate-200">역할·메모</th>
        <th class="px-2 py-2 min-w-[132px] text-left border-r border-slate-200">동아리명</th>`;
    } else if (m.mode === 'creative_career') {
      headHtml += `
        <th class="px-2.5 py-2 min-w-[155px] text-left border-r border-slate-200">진로 흥미·특기</th>
        <th class="px-2.5 py-2 min-w-[160px] text-left border-r border-slate-200">진로 활동</th>
        <th class="px-2.5 py-2 min-w-[185px] text-left border-r border-slate-200">역할·메모</th>`;
    } else {
      headHtml += `
        <th class="px-2.5 py-2 min-w-[195px] text-left border-r border-slate-200">구체적 행동 사례</th>
        <th class="px-2.5 py-2 min-w-[128px] text-left border-r border-slate-200">성장·변화 유형</th>
        <th class="px-2.5 py-2 min-w-[180px] text-left border-r border-slate-200">성장·변화 메모</th>`;
    }

    if (state.showGeneralMemoCol) {
      headHtml += `<th class="px-2.5 py-2 min-w-[200px] text-left border-r border-slate-200">
        <div class="font-extrabold text-violet-800">종합 관찰 메모</div>
        <div class="text-[10px] font-semibold text-violet-400">전반적 태도·장문 기록</div>
      </th>`;
    }
    headHtml += `<th class="px-1.5 py-2 w-9 text-center">삭제</th></tr>`;
    thead.innerHTML = headHtml;

    if (!rows.length) {
      const totalCols = isSubject ? items.length + 5 : 7;
      tbody.innerHTML = `<tr><td colspan="${totalCols}" class="px-4 py-8 text-center text-slate-400 font-semibold">학생 행이 없습니다. 상단의 [📋 명단 일괄 붙여넣기], [+ 1명 추가], 또는 [🪄 샘플 학급 채우기]를 눌러 시작해 보세요.</td></tr>`;
      if (global.AppFrame && typeof global.AppFrame.renderDistribution === 'function') {
        global.AppFrame.renderDistribution(getFrameCtx(ctx));
      }
      return;
    }

    tbody.innerHTML = rows.map((r, rIdx) => {
      const no = r['번호'] !== undefined && r['번호'] !== '' ? r['번호'] : rIdx + 1;
      r['번호'] = no;
      const rowBg = r._checked ? 'bg-white hover:bg-indigo-50/20' : 'bg-slate-50/60 hover:bg-slate-100/60';
      const stickyBg = r._checked ? 'bg-white' : 'bg-slate-50';

      let html = `<tr data-row-id="${escapeHtml(r._id)}" class="${rowBg} align-top transition-colors">
        <td class="px-1.5 ${rowPadCls} text-center sticky left-0 z-10 ${stickyBg}"><input type="checkbox" class="t1-chk accent-indigo-600 cursor-pointer" ${r._checked ? 'checked' : ''} /></td>
        <td class="px-1.5 ${rowPadCls} text-right sticky left-9 z-10 ${stickyBg} font-bold text-slate-500 tabular-nums">${escapeHtml(no)}</td>
        <td class="px-1.5 ${rowPadCls} sticky left-[80px] z-10 ${stickyBg} sticky-col-shadow border-r border-slate-200">
          <div class="flex items-center gap-1">
            <input type="text" data-field="이름" value="${escapeHtml(r['이름'] || '')}" placeholder="이름" class="t1-nav-input w-full min-w-[70px] border border-slate-200 focus:border-indigo-400 rounded-md px-1.5 py-1 text-xs font-bold text-slate-800 bg-white/90 focus:outline-none" />
            <button type="button" data-detail-row-id="${escapeHtml(r._id)}" title="장문 상세 메모장 열기" class="t1-detail-btn shrink-0 px-1.5 py-0.5 rounded-md bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200 text-[10px] font-extrabold">⤢</button>
          </div>
        </td>`;

      if (isSubject) {
        items.forEach((it) => {
          const curLvl = String(r[it.name] || '').trim() === '하' ? '성장' : String(r[it.name] || '').trim();
          const memoVal = readItemMemo(ctx, r, it.name);
          const chipsHtml = LEVEL_CHIPS.map((c) => {
            const act = curLvl === c.value;
            return `<button type="button" data-item-name="${escapeHtml(it.name)}" data-lvl="${c.value}" class="t1-lvl-chip px-1.5 py-0.5 rounded-md border text-[10px] font-extrabold leading-tight transition ${act ? c.activeCls : c.idleCls}">${c.label}</button>`;
          }).join('');
          html += `<td class="px-2 ${rowPadCls} border-r border-slate-200 space-y-1">
            <div class="flex flex-wrap gap-1">${chipsHtml}</div>
            <textarea data-memo-item="${escapeHtml(it.name)}" rows="1" placeholder="관찰 메모..." class="t1-nav-input auto-ta w-full border border-slate-200 focus:border-indigo-400 rounded-md px-2 py-1 text-xs leading-snug bg-white focus:outline-none">${escapeHtml(memoVal)}</textarea>
          </td>`;
        });

        html += `<td class="px-1.5 ${rowPadCls} border-r border-slate-200">
          <button type="button" data-fixed-act-row-id="${escapeHtml(r._id)}" title="클릭하여 수업 활동 선택 및 활동별 관찰 메모 입력" class="t1-fixed-act-trigger t1-nav-input w-full min-h-[28px] text-left border border-slate-200 hover:border-indigo-300 focus:border-indigo-400 rounded-md px-1.5 py-1 text-xs bg-white focus:outline-none transition">
            ${buildFixedActivityTriggerInnerHtml(r)}
          </button>
        </td>`;
      } else if (m.mode === 'creative_auto_club') {
        const partVal = String(r['자율·자치 참여도'] || cd.autonomyLevels[0] || '적극 참여');
        const clubVal = r['동아리명'] !== undefined ? String(r['동아리명']) : (m.clubName || cd.clubName);
        html += `
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><input type="text" data-field="자율·자치 활동" value="${escapeHtml(r['자율·자치 활동'] || '')}" placeholder="자율·자치 활동" class="t1-nav-input w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs bg-white" /></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200">
            <select data-field="자율·자치 참여도" class="t1-nav-input w-full border border-slate-200 rounded-md px-1 py-0.5 text-xs font-semibold bg-white">
              ${cd.autonomyLevels.map((lv) => `<option value="${escapeHtml(lv)}" ${partVal === lv ? 'selected' : ''}>${escapeHtml(lv)}</option>`).join('')}
            </select>
          </td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><textarea data-field="자율·자치 역할·메모" rows="1" placeholder="역할 및 관찰 메모..." class="t1-nav-input auto-ta w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white">${escapeHtml(r['자율·자치 역할·메모'] || '')}</textarea></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><input type="text" data-field="동아리명" value="${escapeHtml(clubVal)}" class="t1-nav-input w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs bg-white" /></td>`;
      } else if (m.mode === 'creative_career') {
        html += `
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><input type="text" data-field="진로 흥미·특기" value="${escapeHtml(r['진로 흥미·특기'] || '')}" placeholder="흥미·특기" class="t1-nav-input w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs bg-white" /></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><input type="text" data-field="진로 활동" value="${escapeHtml(r['진로 활동'] || '')}" placeholder="진로 체험·탐색" class="t1-nav-input w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs bg-white" /></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><textarea data-field="진로 역할·메모" rows="1" placeholder="진로 활동 관찰 메모..." class="t1-nav-input auto-ta w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white">${escapeHtml(r['진로 역할·메모'] || '')}</textarea></td>`;
      } else {
        const gType = String(r['성장·변화 유형'] || cd.growthTypes[0] || '없음');
        html += `
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><textarea data-field="구체적 행동 사례" rows="1" placeholder="구체적 행동 사례..." class="t1-nav-input auto-ta w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white">${escapeHtml(r['구체적 행동 사례'] || '')}</textarea></td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200">
            <select data-field="성장·변화 유형" class="t1-nav-input w-full border border-slate-200 rounded-md px-1 py-0.5 text-xs font-semibold bg-white">
              ${cd.growthTypes.map((gt) => `<option value="${escapeHtml(gt)}" ${gType === gt ? 'selected' : ''}>${escapeHtml(gt)}</option>`).join('')}
            </select>
          </td>
          <td class="px-1.5 ${rowPadCls} border-r border-slate-200"><textarea data-field="성장·변화 메모" rows="1" placeholder="성장·변화 메모..." class="t1-nav-input auto-ta w-full border border-slate-200 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white">${escapeHtml(r['성장·변화 메모'] || '')}</textarea></td>`;
      }

      if (state.showGeneralMemoCol) {
        html += `<td class="px-2 ${rowPadCls} border-r border-slate-200">
          <textarea data-field="종합관찰메모" rows="1" placeholder="종합 관찰 메모..." class="t1-nav-input auto-ta w-full border border-violet-200 focus:border-violet-400 rounded-md px-1.5 py-0.5 text-xs leading-tight bg-white focus:outline-none">${escapeHtml(r['종합관찰메모'] || '')}</textarea>
        </td>`;
      }

      html += `<td class="px-1.5 ${rowPadCls} text-center">
        <button type="button" data-del-row-id="${escapeHtml(r._id)}" title="행 삭제" class="t1-del-row-btn text-slate-400 hover:text-rose-600 font-extrabold px-1 py-0.5 rounded">×</button>
      </td></tr>`;
      return html;
    }).join('');

    resizeAllTab1Textareas(state.rowDensity);
    if (global.AppFrame && typeof global.AppFrame.renderDistribution === 'function') {
      global.AppFrame.renderDistribution(getFrameCtx(ctx));
    }
  }

  function addStudentRow(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (checkLocked(ctx, '학생 추가')) return;

    const cd = getCreativeDefaults(ctx);
    const nextNo = (ctx.state.ws.tab1Rows || []).length + 1;
    ctx.state.ws.tab1Rows.push({
      _id: `stu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      _checked: true,
      '번호': nextNo,
      '이름': '',
      '개별고정활동': '',
      '자율·자치 참여도': cd.autonomyLevels[0] || '적극 참여',
      '동아리명': ctx.state.ws.meta.clubName || cd.clubName,
      '성장·변화 유형': cd.growthTypes[0] || '없음',
      '종합관찰메모': ''
    });

    renderTab1(ctx);
    scheduleSync(ctx, false);
  }

  // =========================================================================
  // 5. 탭 1 전용 이벤트 바인딩 (1회 안전 등록)
  // =========================================================================
  function bindEvents(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      ctxResolver = ctxOrGetter;
    } else if (ctxOrGetter) {
      ctxResolver = () => ctxOrGetter;
    }

    if (global.ActivityTable && typeof global.ActivityTable.bindEvents === 'function') {
      global.ActivityTable.bindEvents(ctxResolver);
    }

    if (boundEvents) return;
    boundEvents = true;

    const on = (id, ev, fn) => {
      const el = $(id);
      if (el) el.addEventListener(ev, fn);
    };

    on('toggleGeneralMemoColChk', 'change', (e) => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state) return;
      ctx.state.showGeneralMemoCol = Boolean(e.target.checked);
      renderTab1(ctx);
      if (typeof ctx.saveLocal === 'function') ctx.saveLocal();
    });

    on('addStudentRowBtn', 'click', () => addStudentRow(resolveCtx()));

    on('addSampleRowsBtn', 'click', () => {
      const btn = $('fillFiveSampleBtn');
      if (btn) btn.click();
      else addStudentRow(resolveCtx());
    });

    // 탭 1 헤더 전체선택 체크박스
    on('tab1Thead', 'change', (e) => {
      const chk = e.target && e.target.id === 'selectAllTab1Chk' ? e.target : null;
      if (!chk) return;
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;
      const checked = chk.checked;
      (ctx.state.ws.tab1Rows || []).forEach((r) => { r._checked = checked; });
      renderTab1(ctx);
    });

    // 탭 1 본문 클릭 이벤트 위임 (4색 수준 칩, 장문 메모장 ⤢, 다중 활동 칩·팝오버, 행 삭제 ×)
    on('tab1Tbody', 'click', (e) => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws) return;

      const chip = e.target.closest('.t1-lvl-chip');
      if (chip) {
        if (checkLocked(ctx, '성취 수준 선택')) return;
        const tr = chip.closest('tr');
        const row = tr && (ctx.state.ws.tab1Rows || []).find((x) => x._id === tr.dataset.rowId);
        if (!row) return;
        const itemName = chip.dataset.itemName;
        const lvl = chip.dataset.lvl;
        row[itemName] = String(row[itemName] || '') === lvl ? '' : lvl;
        renderTab1(ctx);
        scheduleSync(ctx, false);
        return;
      }

      const detailBtn = e.target.closest('.t1-detail-btn');
      if (detailBtn && global.AppFrame && typeof global.AppFrame.openDetailMemoModal === 'function') {
        global.AppFrame.openDetailMemoModal(getFrameCtx(ctx), detailBtn.dataset.detailRowId);
        return;
      }

      const removeChipBtn = e.target.closest('.t1-remove-fixed-chip');
      if (removeChipBtn) {
        e.stopPropagation();
        if (checkLocked(ctx, '개별고정활동 해제')) return;
        const tr = removeChipBtn.closest('tr');
        const row = tr && (ctx.state.ws.tab1Rows || []).find((x) => x._id === tr.dataset.rowId);
        if (!row) return;
        const targetAct = removeChipBtn.dataset.removeFixedAct || '';
        if (global.ActivityTable && typeof global.ActivityTable.removeActivityFromRow === 'function') {
          global.ActivityTable.removeActivityFromRow(ctx, row, targetAct);
        } else {
          const nextList = parseFixedActivities(row['개별고정활동']).filter((x) => x !== targetAct);
          row['개별고정활동'] = formatFixedActivities(nextList);
          renderTab1(ctx);
          scheduleSync(ctx, false);
        }
        return;
      }

      const fixedTrigger = e.target.closest('.t1-fixed-act-trigger');
      if (fixedTrigger) {
        openFixedActPopover(ctx, fixedTrigger.dataset.fixedActRowId, fixedTrigger);
        return;
      }

      const delBtn = e.target.closest('.t1-del-row-btn');
      if (delBtn && global.AppFrame && typeof global.AppFrame.deleteStudentRow === 'function') {
        global.AppFrame.deleteStudentRow(getFrameCtx(ctx), delBtn.dataset.delRowId);
      }
    });

    // 탭 1 본문 텍스트 입력 위임
    on('tab1Tbody', 'input', (e) => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws || ctx.state.ws.locked) return;
      const tr = e.target.closest('tr');
      if (!tr) return;
      const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === tr.dataset.rowId);
      if (!row) return;

      const memoItem = e.target.dataset.memoItem;
      if (memoItem) {
        writeItemMemo(ctx, row, memoItem, e.target.value);
        autoResizeTa(e.target, ctx.state.rowDensity);
        scheduleSync(ctx, false);
        return;
      }

      const field = e.target.dataset.field;
      if (field) {
        row[field] = e.target.value;
        if (e.target.classList.contains('auto-ta')) {
          autoResizeTa(e.target, ctx.state.rowDensity);
        }
        scheduleSync(ctx, false);
      }
    });

    // 탭 1 본문 드롭다운 변경 위임
    on('tab1Tbody', 'change', (e) => {
      const ctx = resolveCtx();
      if (!ctx || !ctx.state || !ctx.state.ws || ctx.state.ws.locked) return;
      const tr = e.target.closest('tr');
      if (!tr) return;
      const row = (ctx.state.ws.tab1Rows || []).find((x) => x._id === tr.dataset.rowId);
      if (!row) return;
      const field = e.target.dataset.field;
      if (field) {
        row[field] = e.target.value;
        scheduleSync(ctx, false);
      }
    });

    // 탭 1 키보드 그리드 이동 (Alt+방향키 / Tab / Enter)
    on('tab1Tbody', 'keydown', (e) => {
      const ctrl = e.target.closest('.t1-nav-input');
      if (!ctrl) return;
      const ctx = resolveCtx();
      if (e.altKey) {
        if (e.key === 'ArrowRight') { e.preventDefault(); moveFocusInTab1(ctx, ctrl, 'nextCol'); return; }
        if (e.key === 'ArrowLeft') { e.preventDefault(); moveFocusInTab1(ctx, ctrl, 'prevCol'); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); moveFocusInTab1(ctx, ctrl, 'downRow'); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); moveFocusInTab1(ctx, ctrl, 'upRow'); return; }
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        moveFocusInTab1(ctx, ctrl, e.shiftKey ? 'prevCol' : 'nextCol');
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        moveFocusInTab1(ctx, ctrl, 'downRow');
      }
    });
  }

  global.Tab1Table = {
    bindEvents,
    renderTab1,
    addStudentRow,
    autoResizeTa,
    resizeAllTab1Textareas,
    parseFixedActivities,
    formatFixedActivities,
    openFixedActPopover,
    closeFixedActPopover
  };
})(window);
