/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 프레임 전용 찾기·바꾸기 모듈 (find-replace.js)
 *
 * [역할]
 * - 탭 1(고속 입력 표) · 탭 2(AI 생성·검수·출력) 프레임 내부 전용 Ctrl+F / Ctrl+H 찾기 및 바꾸기
 * - 독립 스크롤 박스(#tab1ScrollBox, #tab2ScrollBox) 중앙 정렬 및 일치 셀 하이라이트
 * - 탭 2 접힌 셀(.tab2-clamp-box) 자동 펼침 및 AI 중간 결과값 원본 보호(최종 출력본에만 기록)
 * - 1건 바꾸기 · 모두 바꾸기(특수문자 안전 처리 · 자기 포함 치환 무한 루프 방지) · 10단계 Undo 복구
 * - 수정 즉시 6중 재검증(revalidateAllTab2Rows) · 글자수/나이스 바이트 갱신 · 구글시트 자동 저장 연동
 */
(function (global) {
  'use strict';

  const MAX_UNDO_STACK = 10;

  const BLOCKING_MODAL_IDS = Object.freeze([
    'connModal',
    'loadSheetModal',
    'createPairModal',
    'evalSetupModal',
    'rosterPasteModal',
    'savedRosterModal',
    'detailMemoModal'
  ]);

  const NON_EVAL_ITEM_NAMES = new Set([
    '번호', '이름', '학년', '반', '개별고정활동', '종합관찰메모',
    '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시',
    '자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명',
    '진로 흥미·특기', '진로 활동', '진로 역할·메모',
    '구체적 행동 사례', '성장·변화 유형', '성장·변화 메모'
  ]);

  // 모듈 내부 상태
  const frState = {
    isOpen: false,
    showReplace: false,
    activeTab: 'tab1',          // 'tab1' | 'tab2'
    scope: 'all',               // tab1: 'all'|'memo'|'name', tab2: 'final'|'all_readonly'
    selectedOnly: false,
    caseSensitive: false,
    matches: [],                // 일치 항목 리스트
    currentIdx: -1,             // 현재 포커스된 일치 인덱스
    undoStack: [],              // [{ tab, label, rowsJson, epoch }]
    markedNodes: []             // 탭 2 텍스트 하이라이트(<mark>) 복원용 참조 목록
  };

  let ctxResolver = null;
  let initialized = false;

  // =========================================================================
  // 1. 공용 헬퍼 및 컨텍스트 유틸리티
  // =========================================================================
  function $(id) {
    return document.getElementById(id);
  }

  function resolveCtx(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') return ctxOrGetter();
    if (ctxOrGetter) return ctxOrGetter;
    return typeof ctxResolver === 'function' ? ctxResolver() : null;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fallbackCalcNeisBytes(text) {
    const s = String(text || '');
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
      bytes += s.charCodeAt(i) <= 0x7f ? 1 : 3;
    }
    return bytes;
  }

  function fallbackNowKst() {
    try {
      return new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false });
    } catch (_) {
      return new Date().toLocaleString('ko-KR');
    }
  }

  function getCalcBytesFn(ctx) {
    const syncCtx = ctx && typeof ctx.getSyncContext === 'function' ? ctx.getSyncContext() : null;
    if (syncCtx && typeof syncCtx.calcNeisBytes === 'function') return syncCtx.calcNeisBytes;
    if (ctx && typeof ctx.calcNeisBytes === 'function') return ctx.calcNeisBytes;
    return fallbackCalcNeisBytes;
  }

  function getNowKstFn(ctx) {
    const syncCtx = ctx && typeof ctx.getSyncContext === 'function' ? ctx.getSyncContext() : null;
    if (syncCtx && typeof syncCtx.nowKst === 'function') return syncCtx.nowKst;
    if (ctx && typeof ctx.nowKst === 'function') return ctx.nowKst;
    return fallbackNowKst;
  }

  function getCleanSubjectItems(meta) {
    const raw = (meta && Array.isArray(meta.items)) ? meta.items : [];
    const seen = new Set();
    return raw.filter((it) => {
      const name = String((it && it.name) || '').trim();
      if (!name || NON_EVAL_ITEM_NAMES.has(name) || /동기화/.test(name)) return false;
      if (/_메모$/.test(name) || /^메모\(/.test(name)) return false;
      if (seen.has(name)) return false;
      seen.add(name);
      return true;
    });
  }

  function isAnyBlockingModalOpen() {
    return BLOCKING_MODAL_IDS.some((id) => {
      const el = $(id);
      return el && !el.classList.contains('hidden');
    });
  }

  function getActiveTab(ctx) {
    const tab = ctx && ctx.state && ctx.state.activeTab;
    if (tab === 'tab1' || tab === 'tab2') return tab;
    const t2 = $('tab2Section');
    if (t2 && !t2.classList.contains('hidden')) return 'tab2';
    const t1 = $('tab1Section');
    if (t1 && !t1.classList.contains('hidden')) return 'tab1';
    return 'backup';
  }

  // =========================================================================
  // 2. 스타일 주입 & 플로팅 찾기·바꾸기 바 HTML 마운트
  // =========================================================================
  function injectStylesOnce() {
    if ($('findReplaceDynamicStyle')) return;
    const style = document.createElement('style');
    style.id = 'findReplaceDynamicStyle';
    style.textContent = `
      .fr-row-hit > td {
        background-color: rgba(254, 243, 199, 0.42) !important;
      }
      .fr-cell-hit {
        outline: 2px solid #f59e0b !important;
        outline-offset: -1px;
        background-color: #fffbeb !important;
        box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.22) !important;
        transition: box-shadow 0.15s ease, background-color 0.15s ease;
      }
      mark.fr-text-mark {
        background-color: #fde68a;
        color: #1e293b;
        border-radius: 3px;
        padding: 0 1px;
      }
      mark.fr-text-mark-active {
        background-color: #f59e0b;
        color: #ffffff;
        font-weight: 800;
        border-radius: 3px;
        padding: 0 2px;
        box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.35);
      }
    `;
    document.head.appendChild(style);
  }

  function buildFloatingBarHtml() {
    return `
  <aside id="findReplaceBar" role="dialog" aria-label="프레임 전용 찾기 및 바꾸기" class="hidden fixed top-[68px] right-4 z-40 w-[min(94vw,520px)] bg-white/95 backdrop-blur-sm rounded-2xl shadow-2xl border border-indigo-200 p-3 space-y-2 text-xs">
    <!-- 1줄: 찾기 입력 + 건수 + 이전/다음 + 바꾸기 토글 + 닫기 -->
    <div class="flex items-center gap-1.5">
      <button type="button" id="frToggleReplaceBtn" title="바꾸기(수정) 영역 열기/접기 (Ctrl+H)" class="w-7 h-8 rounded-xl border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 font-black flex items-center justify-center shrink-0 transition">▸</button>
      <div class="relative flex-1 min-w-0">
        <input id="frFindInput" type="text" placeholder="찾을 내용 입력 (Enter: 다음 · Shift+Enter: 이전)" autocomplete="off" class="w-full border border-slate-300 focus:border-indigo-500 rounded-xl pl-3 pr-16 py-1.5 text-xs font-bold text-slate-800 bg-white focus:outline-none" />
        <span id="frMatchCounter" class="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-extrabold text-slate-400 tabular-nums pointer-events-none">0건</span>
      </div>
      <div class="inline-flex items-center gap-0.5 shrink-0">
        <button type="button" id="frPrevBtn" title="이전 일치 항목 (Shift+Enter)" class="w-7 h-8 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-35 text-slate-700 font-black text-[11px] transition">▲</button>
        <button type="button" id="frNextBtn" title="다음 일치 항목 (Enter)" class="w-7 h-8 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-35 text-slate-700 font-black text-[11px] transition">▼</button>
      </div>
      <button type="button" id="frCloseBtn" title="닫기 (Esc)" class="w-7 h-8 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 font-extrabold shrink-0 transition">✕</button>
    </div>

    <!-- 2줄: 바꾸기 입력 + 1건 바꾸기 + 모두 바꾸기 + 되돌리기 -->
    <div id="frReplaceRow" class="hidden flex flex-wrap items-center gap-1.5 pl-8">
      <input id="frReplaceInput" type="text" placeholder="바꿀 내용 입력 (비우면 해당 문구 삭제)" autocomplete="off" class="flex-1 min-w-[160px] border border-slate-300 focus:border-emerald-500 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 bg-white focus:outline-none" />
      <button type="button" id="frReplaceOneBtn" class="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-extrabold whitespace-nowrap transition">바꾸기</button>
      <button type="button" id="frReplaceAllBtn" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-extrabold whitespace-nowrap transition">모두 바꾸기</button>
      <button type="button" id="frUndoBtn" disabled class="hidden px-2.5 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 font-extrabold whitespace-nowrap transition">↩ 복구</button>
    </div>

    <!-- 3줄: 탭 배지 + 검색 범위 선택 + 옵션 체크박스 -->
    <div class="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px]">
      <div class="flex flex-wrap items-center gap-1.5">
        <span id="frTabBadge" class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-extrabold">📋 탭 1</span>
        <select id="frScopeSelect" class="border border-slate-200 rounded-lg px-2 py-0.5 bg-slate-50 font-bold text-slate-700 text-[11px] focus:outline-none"></select>
      </div>
      <div class="flex flex-wrap items-center gap-2.5 text-slate-600 font-bold">
        <label class="inline-flex items-center gap-1 cursor-pointer">
          <input type="checkbox" id="frSelectedOnlyChk" class="accent-indigo-600" />
          <span>선택 학생만</span>
        </label>
        <label class="inline-flex items-center gap-1 cursor-pointer">
          <input type="checkbox" id="frCaseSensitiveChk" class="accent-indigo-600" />
          <span>대소문자</span>
        </label>
      </div>
    </div>

    <!-- 현재 위치 안내 푸터 (일치 항목 있을 때만 표시) -->
    <div id="frMatchDetailLine" class="hidden px-2.5 py-1 rounded-xl bg-amber-50/80 border border-amber-200 text-[10px] font-bold text-amber-900 flex items-center justify-between gap-2">
      <span id="frMatchDetailText" class="truncate"></span>
      <span id="frMatchEditBadge" class="shrink-0 px-1.5 py-0.5 rounded bg-white border border-amber-200 text-[10px]"></span>
    </div>
  </aside>`;
  }

  function mount() {
    injectStylesOnce();
    if ($('findReplaceBar')) return;
    const wrapper = document.createElement('div');
    wrapper.innerHTML = buildFloatingBarHtml().trim();
    if (wrapper.firstElementChild) {
      document.body.appendChild(wrapper.firstElementChild);
    }
  }

  // =========================================================================
  // 3. 리터럴 문자열 검색(특수문자 안전) & 탭 1/탭 2 매칭 스캐너
  // =========================================================================
  function findAllOccurrences(text, query, caseSensitive) {
    const src = String(text == null ? '' : text);
    const q = String(query == null ? '' : query);
    if (!src || !q) return [];

    const hay = caseSensitive ? src : src.toLowerCase();
    const needle = caseSensitive ? q : q.toLowerCase();
    const out = [];
    let pos = 0;

    while (pos <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, pos);
      if (idx === -1) break;
      out.push({ start: idx, end: idx + needle.length });
      pos = idx + needle.length;
    }
    return out;
  }

  function getTab1SearchTargets(ctx) {
    const ws = ctx.state.ws;
    const m = ws.meta || {};
    const scope = frState.scope;
    const fields = [];

    if (scope === 'all' || scope === 'name') {
      fields.push({ fieldType: 'field', fieldKey: '이름', label: '이름', editable: true });
    }

    if (scope === 'all' || scope === 'memo') {
      if (m.mode === 'subject') {
        getCleanSubjectItems(m).forEach((it) => {
          fields.push({ fieldType: 'itemMemo', fieldKey: it.name, label: `${it.name} 메모`, editable: true });
        });
      } else if (m.mode === 'creative_auto_club') {
        fields.push(
          { fieldType: 'field', fieldKey: '자율·자치 활동', label: '자율·자치 활동', editable: true },
          { fieldType: 'field', fieldKey: '자율·자치 역할·메모', label: '자율·자치 역할·메모', editable: true },
          { fieldType: 'field', fieldKey: '동아리명', label: '동아리명', editable: true }
        );
      } else if (m.mode === 'creative_career') {
        fields.push(
          { fieldType: 'field', fieldKey: '진로 흥미·특기', label: '진로 흥미·특기', editable: true },
          { fieldType: 'field', fieldKey: '진로 활동', label: '진로 활동', editable: true },
          { fieldType: 'field', fieldKey: '진로 역할·메모', label: '진로 역할·메모', editable: true }
        );
      } else {
        fields.push(
          { fieldType: 'field', fieldKey: '구체적 행동 사례', label: '구체적 행동 사례', editable: true },
          { fieldType: 'field', fieldKey: '성장·변화 메모', label: '성장·변화 메모', editable: true }
        );
      }

      if (ctx.state.showGeneralMemoCol !== false) {
        fields.push({ fieldType: 'field', fieldKey: '종합관찰메모', label: '종합 관찰 메모', editable: true });
      }
    }

    return fields;
  }

  function readTab1FieldValue(ctx, row, target) {
    if (target.fieldType === 'itemMemo') {
      if (typeof ctx.getItemMemo === 'function') return ctx.getItemMemo(row, target.fieldKey);
      return String(row[`${target.fieldKey}_메모`] || row[`메모(${target.fieldKey})`] || '');
    }
    return String(row[target.fieldKey] == null ? '' : row[target.fieldKey]);
  }

  function writeTab1FieldValue(ctx, row, target, nextVal) {
    if (target.fieldType === 'itemMemo') {
      if (typeof ctx.setItemMemo === 'function') {
        ctx.setItemMemo(row, target.fieldKey, nextVal);
      } else {
        row[`${target.fieldKey}_메모`] = nextVal;
      }
      return;
    }
    row[target.fieldKey] = nextVal;
  }

  function collectMatches(ctx, query) {
    const q = String(query == null ? '' : query);
    if (!q || !ctx || !ctx.state || !ctx.state.ws) return [];

    const ws = ctx.state.ws;
    const matches = [];
    const tab = frState.activeTab;

    if (tab === 'tab1') {
      const targets = getTab1SearchTargets(ctx);
      const rows = ws.tab1Rows || [];
      rows.forEach((r, rowIdx) => {
        if (frState.selectedOnly && !r._checked) return;
        const studentLabel = `${r['번호'] || rowIdx + 1}번 ${r['이름'] || '(이름 없음)'}`;
        targets.forEach((t) => {
          const val = readTab1FieldValue(ctx, r, t);
          const hits = findAllOccurrences(val, q, frState.caseSensitive);
          hits.forEach((h) => {
            matches.push({
              tab: 'tab1',
              rowId: r._id,
              rowIdx,
              studentLabel,
              fieldType: t.fieldType,
              fieldKey: t.fieldKey,
              fieldLabel: t.label,
              editable: t.editable,
              start: h.start,
              end: h.end
            });
          });
        });
      });
      return matches;
    }

    if (tab === 'tab2') {
      const rows1 = ws.tab1Rows || [];
      const rows2 = ws.tab2Rows || [];
      const includeReadonly = frState.scope === 'all_readonly';

      rows2.forEach((r2, rowIdx) => {
        const r1 = rows1[rowIdx];
        if (frState.selectedOnly && r1 && !r1._checked) return;
        const studentLabel = `${r2['번호'] || rowIdx + 1}번 ${r2['이름'] || '(이름 없음)'}`;

        if (includeReadonly) {
          // 이름 (읽기 전용)
          findAllOccurrences(r2['이름'] || '', q, frState.caseSensitive).forEach((h) => {
            matches.push({
              tab: 'tab2', rowId: r2._id, rowIdx, studentLabel,
              fieldType: 'name', fieldKey: '이름', fieldLabel: '이름 (읽기 전용)',
              editable: false, start: h.start, end: h.end
            });
          });
          // 입력 요약 (읽기 전용)
          findAllOccurrences(r2['입력요약'] || '', q, frState.caseSensitive).forEach((h) => {
            matches.push({
              tab: 'tab2', rowId: r2._id, rowIdx, studentLabel,
              fieldType: 'summary', fieldKey: '입력요약', fieldLabel: '입력 요약 (읽기 전용)',
              editable: false, start: h.start, end: h.end
            });
          });
          // AI 결과 (읽기 전용)
          findAllOccurrences(r2['AI 중간 결과값'] || '', q, frState.caseSensitive).forEach((h) => {
            matches.push({
              tab: 'tab2', rowId: r2._id, rowIdx, studentLabel,
              fieldType: 'ai', fieldKey: 'AI 중간 결과값', fieldLabel: 'AI 결과 (원본 보호)',
              editable: false, start: h.start, end: h.end
            });
          });
        }

        // 최종 출력본 (수정 가능 · 비어 있으면 화면 표시값인 AI 중간 결과값을 기반으로 검색하되, 수정 시 최종 출력본에만 기록)
        const finalDisp = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '');
        findAllOccurrences(finalDisp, q, frState.caseSensitive).forEach((h) => {
          matches.push({
            tab: 'tab2', rowId: r2._id, rowIdx, studentLabel,
            fieldType: 'final', fieldKey: '최종 출력본(교사 수정)', fieldLabel: '최종 출력본',
            editable: true, start: h.start, end: h.end
          });
        });
      });
    }

    return matches;
  }

  // =========================================================================
  // 4. DOM 하이라이트 · 접힌 셀 자동 펼침 · 중앙 스크롤 정렬
  // =========================================================================
  function clearHighlights() {
    document.querySelectorAll('.fr-row-hit').forEach((el) => el.classList.remove('fr-row-hit'));
    document.querySelectorAll('.fr-cell-hit').forEach((el) => el.classList.remove('fr-cell-hit'));

    // 탭 2 텍스트 노드 마킹 원복
    while (frState.markedNodes.length) {
      const entry = frState.markedNodes.pop();
      if (entry && entry.el && entry.el.isConnected) {
        entry.el.textContent = entry.rawText;
      }
    }
  }

  function applyTextMarkToElement(el, rawText, matchList, activeMatch) {
    if (!el || !rawText || !matchList.length) return;
    frState.markedNodes.push({ el, rawText });

    const sorted = [...matchList].sort((a, b) => a.start - b.start);
    let html = '';
    let cursor = 0;

    sorted.forEach((m) => {
      if (m.start < cursor) return;
      html += escapeHtml(rawText.slice(cursor, m.start));
      const isAct = activeMatch && m.start === activeMatch.start && m.end === activeMatch.end;
      const cls = isAct ? 'fr-text-mark fr-text-mark-active' : 'fr-text-mark';
      html += `<mark class="${cls}">${escapeHtml(rawText.slice(m.start, m.end))}</mark>`;
      cursor = m.end;
    });
    html += escapeHtml(rawText.slice(cursor));
    el.innerHTML = html;
  }

  function scrollRowToCenter(scrollBox, targetRow, targetCell) {
    if (!scrollBox || !targetRow) return;
    const thead = scrollBox.querySelector('thead');
    const theadH = thead ? thead.offsetHeight : 0;
    const visibleH = Math.max(80, scrollBox.clientHeight - theadH);
    const desiredTop = targetRow.offsetTop - theadH - (visibleH - targetRow.offsetHeight) / 2;

    const scrollOpts = {
      top: Math.max(0, desiredTop),
      behavior: 'smooth'
    };

    if (targetCell && scrollBox.scrollWidth > scrollBox.clientWidth + 4) {
      const cellLeft = targetCell.offsetLeft;
      const cellRight = cellLeft + targetCell.offsetWidth;
      const stickyLeftGuard = 210; // 선택+번호+이름 고정열 폭 보정
      if (cellLeft < scrollBox.scrollLeft + stickyLeftGuard) {
        scrollOpts.left = Math.max(0, cellLeft - stickyLeftGuard - 16);
      } else if (cellRight > scrollBox.scrollLeft + scrollBox.clientWidth) {
        scrollOpts.left = Math.max(0, cellRight - scrollBox.clientWidth + 24);
      }
    }

    scrollBox.scrollTo(scrollOpts);
  }

  function findTab1RowElement(rowId) {
    const tbody = $('tab1Tbody');
    if (!tbody) return null;
    const rows = tbody.querySelectorAll('tr[data-row-id]');
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].dataset.rowId === rowId) return rows[i];
    }
    return null;
  }

  function findTab1ControlInRow(tr, match) {
    if (!tr || !match) return null;
    if (match.fieldType === 'itemMemo') {
      const tas = tr.querySelectorAll('textarea[data-memo-item]');
      for (let i = 0; i < tas.length; i++) {
        if (tas[i].dataset.memoItem === match.fieldKey) return tas[i];
      }
    } else {
      const ctrls = tr.querySelectorAll('[data-field]');
      for (let i = 0; i < ctrls.length; i++) {
        if (ctrls[i].dataset.field === match.fieldKey) return ctrls[i];
      }
    }
    return null;
  }

  function findTab2RowElement(rowId) {
    const tbody = $('tab2Tbody');
    if (!tbody) return null;
    const rows = tbody.querySelectorAll('tr[data-t2-row-id]');
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].dataset.t2RowId === rowId) return rows[i];
    }
    return null;
  }

  function ensureTab2CellExpanded(td) {
    if (!td) return;
    const clampBox = td.querySelector('.tab2-clamp-box');
    if (!clampBox || clampBox.classList.contains('is-expanded')) return;
    const expandBtn = td.querySelector('.btn-tab2-expand');
    if (expandBtn) {
      expandBtn.click();
    } else {
      clampBox.classList.add('is-expanded');
    }
  }

  function focusCurrentMatch(ctx) {
    clearHighlights();
    updateControlStates();

    const detailLine = $('frMatchDetailLine');
    const detailText = $('frMatchDetailText');
    const editBadge = $('frMatchEditBadge');

    if (!frState.matches.length || frState.currentIdx < 0 || frState.currentIdx >= frState.matches.length) {
      if (detailLine) detailLine.classList.add('hidden');
      return;
    }

    const match = frState.matches[frState.currentIdx];
    if (detailLine && detailText && editBadge) {
      detailLine.classList.remove('hidden');
      detailText.textContent = `${match.studentLabel} · ${match.fieldLabel}`;
      editBadge.textContent = match.editable ? '✏️ 수정 가능' : '👁️ 읽기 전용';
      editBadge.className = match.editable
        ? 'shrink-0 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-extrabold'
        : 'shrink-0 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-bold';
    }

    if (match.tab === 'tab1') {
      const tr = findTab1RowElement(match.rowId);
      if (!tr) return;
      tr.classList.add('fr-row-hit');
      const ctrl = findTab1ControlInRow(tr, match);
      const td = ctrl ? ctrl.closest('td') : null;
      if (ctrl) ctrl.classList.add('fr-cell-hit');
      scrollRowToCenter($('tab1ScrollBox'), tr, td);
      return;
    }

    if (match.tab === 'tab2') {
      const tr = findTab2RowElement(match.rowId);
      if (!tr) return;
      tr.classList.add('fr-row-hit');
      const tds = tr.children;
      let targetTd = null;
      let markHost = null;
      let rawText = '';

      const r2 = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.tab2Rows || [])[match.rowIdx];
      if (!r2) return;

      if (match.fieldType === 'name') {
        targetTd = tds[2];
        markHost = targetTd;
        rawText = String(r2['이름'] || '');
      } else if (match.fieldType === 'summary') {
        targetTd = tds[3];
        ensureTab2CellExpanded(targetTd);
        markHost = targetTd && targetTd.querySelector('.tab2-clamp-box');
        rawText = String(r2['입력요약'] || '');
      } else if (match.fieldType === 'ai') {
        targetTd = tds[4];
        const table = $('tab2Table');
        if (table && table.classList.contains('hide-ai-col')) {
          if (ctx && ctx.showToast) {
            ctx.showToast('👁️ AI 결과 열이 숨겨져 있습니다. [AI 결과 열 보이기]를 누르면 해당 문구를 확인할 수 있습니다.', 'info');
          }
          scrollRowToCenter($('tab2ScrollBox'), tr, tds[5]);
          return;
        }
        ensureTab2CellExpanded(targetTd);
        markHost = targetTd && targetTd.querySelector('.tab2-clamp-box');
        rawText = String(r2['AI 중간 결과값'] || '');
      } else if (match.fieldType === 'final') {
        targetTd = tds[5];
        const finalCell = targetTd && targetTd.querySelector('.t2-final-cell');
        if (finalCell) {
          markHost = finalCell;
          rawText = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '');
        }
      }

      if (targetTd) targetTd.classList.add('fr-cell-hit');

      // 같은 셀 안의 모든 일치 구간을 마킹하되 현재 항목만 진하게 강조
      if (markHost && rawText) {
        const sameCellMatches = frState.matches.filter(
          (m) => m.tab === 'tab2' && m.rowId === match.rowId && m.fieldType === match.fieldType
        );
        applyTextMarkToElement(markHost, rawText, sameCellMatches, match);
      }

      scrollRowToCenter($('tab2ScrollBox'), tr, targetTd);
    }
  }

  // =========================================================================
  // 5. 검색 실행 · UI 상태 갱신 · 스코프 드롭다운 동기화
  // =========================================================================
  function renderScopeOptionsForTab(tab) {
    const sel = $('frScopeSelect');
    const badge = $('frTabBadge');
    if (!sel) return;

    if (tab === 'tab1') {
      if (badge) {
        badge.textContent = '📋 탭 1 · 입력 표';
        badge.className = 'px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-extrabold';
      }
      const opts = [
        { v: 'all', l: '범위: 전체 (이름 + 메모)' },
        { v: 'memo', l: '범위: 관찰 메모만' },
        { v: 'name', l: '범위: 이름만' }
      ];
      sel.innerHTML = opts.map((o) => `<option value="${o.v}">${o.l}</option>`).join('');
      if (!opts.some((o) => o.v === frState.scope)) frState.scope = 'all';
      sel.value = frState.scope;
    } else {
      if (badge) {
        badge.textContent = '✨ 탭 2 · 검수·출력';
        badge.className = 'px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 font-extrabold';
      }
      const opts = [
        { v: 'final', l: '범위: 최종 출력본 (수정 가능)' },
        { v: 'all_readonly', l: '범위: AI·요약 포함 (찾기 전용)' }
      ];
      sel.innerHTML = opts.map((o) => `<option value="${o.v}">${o.l}</option>`).join('');
      if (!opts.some((o) => o.v === frState.scope)) frState.scope = 'final';
      sel.value = frState.scope;
    }
  }

  function updateControlStates() {
    const counterEl = $('frMatchCounter');
    const prevBtn = $('frPrevBtn');
    const nextBtn = $('frNextBtn');
    const repOneBtn = $('frReplaceOneBtn');
    const repAllBtn = $('frReplaceAllBtn');
    const undoBtn = $('frUndoBtn');
    const query = $('frFindInput') ? $('frFindInput').value : '';

    const total = frState.matches.length;
    const editableCnt = frState.matches.filter((m) => m.editable).length;

    if (counterEl) {
      if (!query) {
        counterEl.textContent = '0건';
        counterEl.className = 'absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-extrabold text-slate-400 tabular-nums pointer-events-none';
      } else if (!total) {
        counterEl.textContent = '0건';
        counterEl.className = 'absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-extrabold text-rose-500 tabular-nums pointer-events-none';
      } else {
        counterEl.textContent = `${frState.currentIdx + 1} / ${total}건`;
        counterEl.className = 'absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-extrabold text-indigo-700 tabular-nums pointer-events-none';
      }
    }

    if (prevBtn) prevBtn.disabled = total === 0;
    if (nextBtn) nextBtn.disabled = total === 0;
    if (repOneBtn) repOneBtn.disabled = editableCnt === 0;
    if (repAllBtn) {
      repAllBtn.disabled = editableCnt === 0;
      repAllBtn.textContent = editableCnt > 0 ? `모두 바꾸기 (${editableCnt})` : '모두 바꾸기';
    }
    if (undoBtn) {
      const cnt = frState.undoStack.length;
      undoBtn.disabled = cnt === 0;
      undoBtn.classList.toggle('hidden', cnt === 0);
      undoBtn.textContent = cnt > 1 ? `↩ 복구 (${cnt})` : '↩ 복구';
    }
  }

  function runSearch(ctx, options = {}) {
    if (!ctx) return;
    const query = $('frFindInput') ? $('frFindInput').value : '';
    const keepIndex = Boolean(options.keepIndex);
    const prevIdx = frState.currentIdx;

    frState.matches = collectMatches(ctx, query);

    if (!frState.matches.length) {
      frState.currentIdx = -1;
    } else if (typeof options.preferredIndex === 'number') {
      frState.currentIdx = Math.max(0, Math.min(frState.matches.length - 1, options.preferredIndex));
    } else if (keepIndex && prevIdx >= 0) {
      frState.currentIdx = Math.min(prevIdx, frState.matches.length - 1);
    } else {
      frState.currentIdx = 0;
    }

    focusCurrentMatch(ctx);
  }

  function stepMatch(ctx, delta) {
    if (!frState.matches.length) {
      runSearch(ctx);
      return;
    }
    const len = frState.matches.length;
    frState.currentIdx = (frState.currentIdx + delta + len) % len;
    focusCurrentMatch(ctx);
  }

  // =========================================================================
  // 6. 바꾸기(단건 · 일괄) 및 10단계 되돌리기(Undo) 엔진
  // =========================================================================
  function pushUndoSnapshot(ctx, label) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    const tab = frState.activeTab;
    const rows = tab === 'tab1' ? (ctx.state.ws.tab1Rows || []) : (ctx.state.ws.tab2Rows || []);
    frState.undoStack.push({
      tab,
      label,
      epoch: ctx.state.workspaceEpoch || 1,
      rowsJson: JSON.stringify(rows)
    });
    if (frState.undoStack.length > MAX_UNDO_STACK) {
      frState.undoStack.shift();
    }
    updateControlStates();
  }

  function applyTab2FinalMutation(ctx, r2, nextText) {
    const calcBytes = getCalcBytesFn(ctx);
    const nowKst = getNowKstFn(ctx);
    r2['최종 출력본(교사 수정)'] = nextText;
    r2['글자수'] = nextText.length;
    r2['나이스 바이트'] = calcBytes(nextText);
    r2['최종 수정일시'] = nowKst();
  }

  function finishMutationSync(ctx, tab) {
    if (tab === 'tab1') {
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
    } else {
      if (ctx.state.inlineEditId) ctx.state.inlineEditId = null;
      if (typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
      if (typeof ctx.renderTab2 === 'function') ctx.renderTab2();
    }
    if (typeof ctx.markDirtyAndScheduleSync === 'function') {
      ctx.markDirtyAndScheduleSync(false);
    }
  }

  function findNextIndexAfterReplace(newMatches, prevMatch, replaceLen) {
    if (!newMatches.length) return -1;
    // 같은 행·같은 필드에서 치환된 위치 이후에 남은 일치 항목을 우선 탐색 (자기 포함 치환 무한 루프 원천 차단)
    const minNextStart = prevMatch.start + replaceLen;
    for (let i = 0; i < newMatches.length; i++) {
      const m = newMatches[i];
      if (m.rowIdx > prevMatch.rowIdx) return i;
      if (m.rowIdx === prevMatch.rowIdx) {
        if (m.fieldType === prevMatch.fieldType && m.fieldKey === prevMatch.fieldKey && m.start >= minNextStart) {
          return i;
        }
        if (m.fieldType !== prevMatch.fieldType || m.fieldKey !== prevMatch.fieldKey) {
          // 같은 행의 다음 필드일 수 있으므로 순차 비교
          if (i >= frState.currentIdx) return i;
        }
      }
    }
    return 0;
  }

  function replaceCurrent(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('찾아 바꾸기')) return;
    if (!frState.matches.length || frState.currentIdx < 0) return;

    const match = frState.matches[frState.currentIdx];
    if (!match.editable) {
      // 읽기 전용 셀이면 수정 가능한 다음 항목으로 자동 이동 안내
      const nextEditableIdx = frState.matches.findIndex((m, i) => i > frState.currentIdx && m.editable);
      const fallbackIdx = nextEditableIdx >= 0 ? nextEditableIdx : frState.matches.findIndex((m) => m.editable);
      if (ctx.showToast) {
        ctx.showToast('ℹ️ 이 칸은 원본 보호(읽기 전용) 영역입니다. 수정 가능한 최종 출력본으로 이동합니다.', 'info');
      }
      if (fallbackIdx >= 0) {
        frState.currentIdx = fallbackIdx;
        focusCurrentMatch(ctx);
      }
      return;
    }

    const replaceText = $('frReplaceInput') ? $('frReplaceInput').value : '';
    const tab = match.tab;
    pushUndoSnapshot(ctx, `1건 바꾸기 (${match.studentLabel})`);

    if (tab === 'tab1') {
      const row = (ctx.state.ws.tab1Rows || [])[match.rowIdx];
      if (!row) return;
      const target = { fieldType: match.fieldType, fieldKey: match.fieldKey };
      const curVal = readTab1FieldValue(ctx, row, target);
      const nextVal = curVal.slice(0, match.start) + replaceText + curVal.slice(match.end);
      writeTab1FieldValue(ctx, row, target, nextVal);
    } else {
      const r2 = (ctx.state.ws.tab2Rows || [])[match.rowIdx];
      if (!r2) return;
      const baseVal = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '');
      const nextVal = baseVal.slice(0, match.start) + replaceText + baseVal.slice(match.end);
      applyTab2FinalMutation(ctx, r2, nextVal);
    }

    finishMutationSync(ctx, tab);

    // 재스캔 후 방금 바꾼 구간 다음 위치로 커서 전진
    const query = $('frFindInput') ? $('frFindInput').value : '';
    const nextMatches = collectMatches(ctx, query);
    const nextIdx = findNextIndexAfterReplace(nextMatches, match, replaceText.length);
    frState.matches = nextMatches;
    frState.currentIdx = nextIdx;
    focusCurrentMatch(ctx);
  }

  function replaceAll(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('모두 바꾸기')) return;

    const editableMatches = frState.matches.filter((m) => m.editable);
    if (!editableMatches.length) {
      if (ctx.showToast) ctx.showToast('바꿀 수 있는 일치 항목이 없습니다.', 'warn');
      return;
    }

    const replaceText = $('frReplaceInput') ? $('frReplaceInput').value : '';
    const tab = frState.activeTab;
    pushUndoSnapshot(ctx, `모두 바꾸기 (${editableMatches.length}건)`);

    // (rowIdx, fieldType, fieldKey) 단위로 묶어 오프셋 역순 치환 -> 자기 포함 치환 무한 루프 100% 방지
    const groupMap = new Map();
    const touchedRows = new Set();

    editableMatches.forEach((m) => {
      const key = `${m.rowIdx}::${m.fieldType}::${m.fieldKey}`;
      if (!groupMap.has(key)) groupMap.set(key, { meta: m, ranges: [] });
      groupMap.get(key).ranges.push({ start: m.start, end: m.end });
      touchedRows.add(m.rowIdx);
    });

    groupMap.forEach(({ meta, ranges }) => {
      ranges.sort((a, b) => b.start - a.start);
      if (tab === 'tab1') {
        const row = (ctx.state.ws.tab1Rows || [])[meta.rowIdx];
        if (!row) return;
        const target = { fieldType: meta.fieldType, fieldKey: meta.fieldKey };
        let val = readTab1FieldValue(ctx, row, target);
        ranges.forEach((rg) => {
          val = val.slice(0, rg.start) + replaceText + val.slice(rg.end);
        });
        writeTab1FieldValue(ctx, row, target, val);
      } else {
        const r2 = (ctx.state.ws.tab2Rows || [])[meta.rowIdx];
        if (!r2) return;
        let val = String(r2['최종 출력본(교사 수정)'] || r2['AI 중간 결과값'] || '');
        ranges.forEach((rg) => {
          val = val.slice(0, rg.start) + replaceText + val.slice(rg.end);
        });
        applyTab2FinalMutation(ctx, r2, val);
      }
    });

    finishMutationSync(ctx, tab);
    runSearch(ctx);

    if (ctx.showToast) {
      ctx.showToast(
        `✅ 총 ${editableMatches.length}건(${touchedRows.size}명)을 일괄 변경했습니다. (실수 시 [↩ 복구])`,
        'success'
      );
    }
  }

  function undoLastReplace(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws || !frState.undoStack.length) return;
    if (typeof ctx.guardLocked === 'function' && ctx.guardLocked('바꾸기 되돌리기')) return;

    const snap = frState.undoStack.pop();
    if (!snap) return;

    // 다른 시트로 전환된 뒤 예전 시트 스냅샷을 덮어쓰는 실수 방지
    if (snap.epoch && ctx.state.workspaceEpoch && snap.epoch !== ctx.state.workspaceEpoch) {
      frState.undoStack = [];
      updateControlStates();
      if (ctx.showToast) ctx.showToast('시트가 변경되어 이전 바꾸기 기록은 복구할 수 없습니다.', 'warn');
      return;
    }

    try {
      const restoredRows = JSON.parse(snap.rowsJson);
      if (snap.tab === 'tab1') {
        ctx.state.ws.tab1Rows = restoredRows;
      } else {
        ctx.state.ws.tab2Rows = restoredRows;
      }
      finishMutationSync(ctx, snap.tab);
      runSearch(ctx);
      if (ctx.showToast) ctx.showToast(`↩ '${snap.label}' 이전 상태로 복구했습니다.`, 'info');
    } catch (_) {
      if (ctx.showToast) ctx.showToast('복구 중 오류가 발생했습니다.', 'error');
    }
  }

  // =========================================================================
  // 7. 열기 · 닫기 · 탭 전환 동기화 · 단축키 바인딩
  // =========================================================================
  function setReplaceRowVisible(visible) {
    frState.showReplace = Boolean(visible);
    const row = $('frReplaceRow');
    const toggleBtn = $('frToggleReplaceBtn');
    if (row) row.classList.toggle('hidden', !frState.showReplace);
    if (toggleBtn) toggleBtn.textContent = frState.showReplace ? '▾' : '▸';
  }

  function open(options = {}) {
    const ctx = resolveCtx(options.ctx);
    if (!ctx) return;
    const tab = getActiveTab(ctx);
    if (tab !== 'tab1' && tab !== 'tab2') return;

    mount();
    frState.isOpen = true;
    frState.activeTab = tab;
    renderScopeOptionsForTab(tab);

    const bar = $('findReplaceBar');
    if (bar) bar.classList.remove('hidden');

    if (typeof options.withReplace === 'boolean') {
      setReplaceRowVisible(options.withReplace);
    }

    // 현재 드래그해 선택한 텍스트가 짧으면 검색창에 자동 채움
    const selText = (global.getSelection ? String(global.getSelection().toString() || '') : '').trim();
    const findInp = $('frFindInput');
    if (findInp) {
      if (selText && selText.length <= 40 && !selText.includes('\n')) {
        findInp.value = selText;
      }
      findInp.focus();
      findInp.select();
    }

    runSearch(ctx);
  }

  function close() {
    frState.isOpen = false;
    frState.matches = [];
    frState.currentIdx = -1;
    clearHighlights();
    const bar = $('findReplaceBar');
    if (bar) bar.classList.add('hidden');
  }

  function refresh() {
    if (!frState.isOpen) return;
    const ctx = resolveCtx();
    if (!ctx) return;
    const tab = getActiveTab(ctx);
    if (tab !== 'tab1' && tab !== 'tab2') {
      close();
      return;
    }
    if (frState.activeTab !== tab) {
      frState.activeTab = tab;
      renderScopeOptionsForTab(tab);
    }
    runSearch(ctx, { keepIndex: true });
  }

  function clearUndo() {
    frState.undoStack = [];
    updateControlStates();
  }

  function init(ctxOrGetter) {
    if (typeof ctxOrGetter === 'function') {
      ctxResolver = ctxOrGetter;
    } else if (ctxOrGetter) {
      ctxResolver = () => ctxOrGetter;
    }

    mount();
    if (initialized) return;
    initialized = true;

    const on = (id, ev, fn) => {
      const el = $(id);
      if (el) el.addEventListener(ev, fn);
    };

    // 툴바 버튼 연결 (index.html 2단계 버튼 자동 인식)
    on('openFindReplaceTab1Btn', 'click', () => open({ withReplace: false }));
    on('openFindReplaceTab2Btn', 'click', () => open({ withReplace: true }));

    // 플로팅 바 내부 이벤트
    on('frCloseBtn', 'click', close);
    on('frToggleReplaceBtn', 'click', () => {
      setReplaceRowVisible(!frState.showReplace);
      if (frState.showReplace && $('frReplaceInput')) {
        $('frReplaceInput').focus();
      }
    });

    on('frFindInput', 'input', () => runSearch(resolveCtx()));
    on('frFindInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        stepMatch(resolveCtx(), e.shiftKey ? -1 : 1);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });

    on('frReplaceInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) {
          replaceAll(resolveCtx());
        } else {
          replaceCurrent(resolveCtx());
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });

    on('frPrevBtn', 'click', () => stepMatch(resolveCtx(), -1));
    on('frNextBtn', 'click', () => stepMatch(resolveCtx(), 1));
    on('frReplaceOneBtn', 'click', () => replaceCurrent(resolveCtx()));
    on('frReplaceAllBtn', 'click', () => replaceAll(resolveCtx()));
    on('frUndoBtn', 'click', () => undoLastReplace(resolveCtx()));

    on('frScopeSelect', 'change', (e) => {
      frState.scope = e.target.value;
      runSearch(resolveCtx());
    });
    on('frSelectedOnlyChk', 'change', (e) => {
      frState.selectedOnly = Boolean(e.target.checked);
      runSearch(resolveCtx());
    });
    on('frCaseSensitiveChk', 'change', (e) => {
      frState.caseSensitive = Boolean(e.target.checked);
      runSearch(resolveCtx());
    });

    // 탭 전환 버튼 클릭 시 찾기 바 상태 자동 동기화
    ['switchTab1Btn', 'switchTab2Btn', 'switchBackupBtn', 'goTab2QuickBtn'].forEach((btnId) => {
      on(btnId, 'click', () => {
        setTimeout(() => refresh(), 0);
      });
    });

    // 전역 단축키 가로채기 (Ctrl+F / Ctrl+H / Esc)
    document.addEventListener('keydown', (e) => {
      const ctx = resolveCtx();
      if (!ctx) return;

      if (e.key === 'Escape' && frState.isOpen) {
        e.preventDefault();
        close();
        return;
      }

      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = String(e.key || '').toLowerCase();
      if (key !== 'f' && key !== 'h') return;

      // 모달이 열려 있거나 백업 탭이면 브라우저 기본 검색 유지
      if (isAnyBlockingModalOpen()) return;
      const tab = getActiveTab(ctx);
      if (tab !== 'tab1' && tab !== 'tab2') return;

      e.preventDefault();
      open({ withReplace: key === 'h' });
    });
  }

  global.FindReplace = {
    init,
    mount,
    open,
    close,
    refresh,
    clearUndo
  };
})(window);
