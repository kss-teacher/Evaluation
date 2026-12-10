/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 구글시트 양방향 동기화 엔진 (sheets-sync.js)
 *
 * [역할]
 * - GAS 백엔드(Code.gs)와의 통신 추상화: ping / listSheets / createPair / loadPair / savePair
 * - sheetId(GID) 기반 양방향 추적: 구글시트에서 탭 이름을 바꿔도 연동 유지
 * - 1.5초 디바운스 자동 저장 + 동시 저장 충돌 방지(In-Flight Queue) + 로컬 안전망
 * - 헤더 기반 양방향 직렬화/역직렬화 (구버전 '메모(항목명)' 키 자동 정규화 포함)
 * - 상단 동기화 상태 배지(#syncStatusBadge) 실시간 갱신
 */
(function (global) {
  'use strict';

  const DEBOUNCE_MS = 1500;

  const syncState = {
    connected: false,
    spreadsheetName: '',
    activeModel: '',
    modelAutoSync: true,
    nextPairNo: 1,
    // 현재 양방향 연결된 시트 페어 정보 (sheetId 기준)
    pairNo: null,
    title: '',
    sheetIdA: null,
    nameA: '',
    sheetIdB: null,
    nameB: '',
    // 동기화 진행 상태
    dirty: false,
    saving: false,
    pendingResave: false,
    lastSyncedAt: '',
    lastError: '',
    debounceTimer: null
  };

  // =========================================================================
  // 1. 상단 동기화 상태 배지(#syncStatusBadge) 실시간 갱신
  // =========================================================================
  function getShortLinkLabel() {
    if (syncState.pairNo && syncState.title) {
      return `${syncState.pairNo}-A·B ${syncState.title}`;
    }
    if (syncState.nameA) {
      return syncState.nameA.length > 18 ? `${syncState.nameA.slice(0, 18)}…` : syncState.nameA;
    }
    return '시트 연결됨';
  }

  function updateBadge(status, customText, tooltip) {
    const el = document.getElementById('syncStatusBadge');
    if (!el) return;

    const presets = {
      local: {
        cls: 'px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-bold',
        text: '로컬 준비'
      },
      connecting: {
        cls: 'px-2.5 py-1 rounded-full bg-sky-100 text-sky-800 font-bold',
        text: '연결 확인 중...'
      },
      connected_idle: {
        cls: 'px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 font-bold border border-indigo-200',
        text: '☁️ GAS 연결됨 (시트 미선택)'
      },
      dirty: {
        cls: 'px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-bold',
        text: `● 저장 대기 · ${getShortLinkLabel()}`
      },
      saving: {
        cls: 'px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-800 font-bold',
        text: `☁️ 저장 중... · ${getShortLinkLabel()}`
      },
      synced: {
        cls: 'px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold',
        text: `☁️ 동기화됨 · ${getShortLinkLabel()}`
      },
      error: {
        cls: 'px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 font-bold',
        text: '⚠️ 시트 오류 (로컬 보관)'
      }
    };

    const p = presets[status] || presets.local;
    el.className = p.cls;
    el.textContent = customText || p.text;
    el.title = tooltip || syncState.lastError || (syncState.lastSyncedAt ? `마지막 동기화: ${syncState.lastSyncedAt}` : '');
  }

  function refreshBadgeFromState() {
    if (syncState.saving) return updateBadge('saving');
    if (syncState.lastError) return updateBadge('error', '', syncState.lastError);
    if (syncState.sheetIdA) {
      if (syncState.dirty) return updateBadge('dirty');
      return updateBadge('synced');
    }
    if (syncState.connected) {
      const sp = syncState.spreadsheetName ? ` (${syncState.spreadsheetName})` : '';
      return updateBadge('connected_idle', `☁️ GAS 연결됨${sp}`);
    }
    return updateBadge('local');
  }

  // =========================================================================
  // 2. 연결 정보 저장/복원 (로컬 스토리지 연동용)
  // =========================================================================
  function getState() {
    return { ...syncState, debounceTimer: undefined };
  }

  function isLinked() {
    return Boolean(syncState.sheetIdA);
  }

  function exportLinkState() {
    return {
      pairNo: syncState.pairNo,
      title: syncState.title,
      sheetIdA: syncState.sheetIdA,
      nameA: syncState.nameA,
      sheetIdB: syncState.sheetIdB,
      nameB: syncState.nameB,
      spreadsheetName: syncState.spreadsheetName,
      lastSyncedAt: syncState.lastSyncedAt
    };
  }

  function restoreLinkState(saved) {
    if (!saved || typeof saved !== 'object') return;
    syncState.pairNo = saved.pairNo || null;
    syncState.title = String(saved.title || '');
    syncState.sheetIdA = saved.sheetIdA ? Number(saved.sheetIdA) : null;
    syncState.nameA = String(saved.nameA || '');
    syncState.sheetIdB = saved.sheetIdB ? Number(saved.sheetIdB) : null;
    syncState.nameB = String(saved.nameB || '');
    syncState.spreadsheetName = String(saved.spreadsheetName || '');
    syncState.lastSyncedAt = String(saved.lastSyncedAt || '');
    syncState.dirty = false;
    syncState.lastError = '';
    refreshBadgeFromState();
  }

  function detachToLocal(ctx) {
    if (syncState.debounceTimer) {
      clearTimeout(syncState.debounceTimer);
      syncState.debounceTimer = null;
    }
    syncState.pairNo = null;
    syncState.title = '';
    syncState.sheetIdA = null;
    syncState.nameA = '';
    syncState.sheetIdB = null;
    syncState.nameB = '';
    syncState.dirty = false;
    syncState.pendingResave = false;
    syncState.lastError = '';
    refreshBadgeFromState();
    if (ctx && typeof ctx.saveLocal === 'function') ctx.saveLocal();
    if (ctx && typeof ctx.showToast === 'function') {
      ctx.showToast('시트 연동을 해제하고 로컬 모드로 전환했습니다.', 'info');
    }
  }

  // =========================================================================
  // 3. 헤더 생성 및 시트 ↔ 워크스페이스 직렬화/역직렬화
  // =========================================================================
  function buildHeadersA(meta) {
    const mode = (meta && meta.mode) || 'subject';
    const cols = ['번호', '이름'];
    if (mode === 'subject') {
      const nonItemSet = new Set([
        '번호', '이름', '학년', '반', '개별고정활동', '종합관찰메모',
        '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시'
      ]);
      const rawItems = (meta && Array.isArray(meta.items) && meta.items.length)
        ? meta.items
        : [{ name: '듣기·말하기' }, { name: '읽기·쓰기' }];
      const items = rawItems.filter((it) => {
        const n = String((it && it.name) || '').trim();
        return n && !nonItemSet.has(n) && !/동기화/.test(n) && !/_메모$/.test(n) && !/^메모\(/.test(n);
      });
      const safeItems = items.length ? items : [{ name: '듣기·말하기' }, { name: '읽기·쓰기' }];
      safeItems.forEach((it) => {
        const name = String(it.name || '').trim();
        if (!name) return;
        cols.push(name);
        cols.push(`${name}_메모`);
      });
    } else if (mode === 'creative_auto_club') {
      cols.push('자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명');
    } else if (mode === 'creative_career') {
      cols.push('진로 흥미·특기', '진로 활동', '진로 역할·메모');
    } else {
      cols.push('구체적 행동 사례', '성장·변화 유형', '성장·변화 메모');
    }
    cols.push('종합관찰메모');
    return cols;
  }

  function buildHeadersB() {
    return [
      '번호',
      '이름',
      '입력요약',
      'AI 중간 결과값',
      '최종 출력본(교사 수정)',
      '글자수',
      '나이스 바이트',
      '최종 수정일시'
    ];
  }

  function serializeTab1Rows(ws, headersA) {
    const rows = (ws && Array.isArray(ws.tab1Rows)) ? ws.tab1Rows : [];
    return rows.map((r, idx) => {
      const obj = {};
      headersA.forEach((col) => {
        if (col === '번호') {
          obj[col] = r['번호'] !== undefined && r['번호'] !== '' ? r['번호'] : idx + 1;
          return;
        }
        if (/_메모$/.test(col)) {
          const itemName = col.replace(/_메모$/, '');
          const val = Object.prototype.hasOwnProperty.call(r, col)
            ? r[col]
            : (r[`메모(${itemName})`] || '');
          obj[col] = val == null ? '' : String(val);
          return;
        }
        obj[col] = r[col] == null ? '' : r[col];
      });
      return obj;
    });
  }

  function serializeTab2Rows(ws, ctx) {
    const rows = (ws && Array.isArray(ws.tab2Rows)) ? ws.tab2Rows : [];
    const calcBytes = (ctx && typeof ctx.calcNeisBytes === 'function')
      ? ctx.calcNeisBytes
      : (s) => String(s || '').length * 3;

    return rows.map((r2, idx) => {
      const finalTxt = String(r2['최종 출력본(교사 수정)'] || '');
      const aiTxt = String(r2['AI 중간 결과값'] || '');
      const disp = finalTxt || aiTxt;
      return {
        '번호': r2['번호'] !== undefined && r2['번호'] !== '' ? r2['번호'] : idx + 1,
        '이름': r2['이름'] || '',
        '입력요약': r2['입력요약'] || '',
        'AI 중간 결과값': aiTxt,
        '최종 출력본(교사 수정)': finalTxt,
        '글자수': disp.length,
        '나이스 바이트': calcBytes(disp),
        '최종 수정일시': r2['최종 수정일시'] || ''
      };
    });
  }

  /**
   * GAS loadPair 응답을 index.html의 state.ws 구조로 안전하게 복원
   * - 탭 이름이 제각각인 기존 시트도 헤더 기반으로 추론된 meta와 함께 복원
   */
  function applyLoadedPairToWorkspace(res, ctx) {
    const ws = ctx.state.ws;
    const loadedMeta = res.meta || {};
    const prevMeta = ws.meta || {};
    const nonItemSet = new Set([
      '번호', '이름', '학년', '반', '개별고정활동', '종합관찰메모',
      '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시',
      '자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명',
      '진로 흥미·특기', '진로 활동', '진로 역할·메모',
      '구체적 행동 사례', '성장·변화 유형', '성장·변화 메모'
    ]);

    const sanitizeItems = (arr) => {
      if (!Array.isArray(arr)) return [];
      const seen = new Set();
      return arr
        .map((it, idx) => {
          const obj = typeof it === 'string' ? { name: it } : (it || {});
          const name = String(obj.name || '').trim();
          return {
            id: obj.id || `it_${idx + 1}`,
            name,
            category: obj.category || '지식·이해'
          };
        })
        .filter((it) => {
          if (!it.name || nonItemSet.has(it.name) || /동기화/.test(it.name)) return false;
          if (/_메모$/.test(it.name) || /^메모\(/.test(it.name)) return false;
          if (seen.has(it.name)) return false;
          seen.add(it.name);
          return true;
        });
    };

    const cleanLoadedItems = sanitizeItems(loadedMeta.items);
    const cleanPrevItems = sanitizeItems(prevMeta.items);

    ws.locked = Boolean(res.locked);
    ws.meta = {
      ...prevMeta,
      ...loadedMeta,
      items: cleanLoadedItems.length
        ? cleanLoadedItems
        : (cleanPrevItems.length ? cleanPrevItems : [{ id: 'it_1', name: '평가항목 1', category: '지식·이해' }])
    };

    const rawA = Array.isArray(res.tab1Rows) ? res.tab1Rows : [];
    const rawB = Array.isArray(res.tab2Rows) ? res.tab2Rows : [];
    const nowStamp = Date.now();

    // 1) A형 시트 행 복원 (구버전 '메모(항목명)' → '항목명_메모' 자동 정규화)
    ws.tab1Rows = rawA.map((src, idx) => {
      const row = {
        _id: `stu_${nowStamp}_${idx}`,
        _checked: true
      };
      Object.keys(src || {}).forEach((k) => {
        const legacyMatch = k.match(/^메모\((.+)\)$/);
        if (legacyMatch) {
          const newKey = `${legacyMatch[1]}_메모`;
          if (!Object.prototype.hasOwnProperty.call(row, newKey) || !row[newKey]) {
            row[newKey] = src[k] == null ? '' : String(src[k]);
          }
        } else {
          row[k] = src[k] == null ? '' : src[k];
        }
      });
      if (row['번호'] === undefined || row['번호'] === '') row['번호'] = idx + 1;
      if (row['이름'] === undefined) row['이름'] = '';
      if (row['종합관찰메모'] === undefined) row['종합관찰메모'] = '';
      return row;
    });

    // 2) B형 시트 행을 (번호+이름) 또는 인덱스 기준으로 A형 행과 정밀 매칭
    const bByKey = new Map();
    rawB.forEach((b) => {
      const key = `${String(b['번호'] || '').trim()}::${String(b['이름'] || '').trim()}`;
      if (key !== '::' && !bByKey.has(key)) bByKey.set(key, b);
    });

    const calcBytes = (ctx && typeof ctx.calcNeisBytes === 'function')
      ? ctx.calcNeisBytes
      : (s) => String(s || '').length * 3;

    ws.tab2Rows = ws.tab1Rows.map((r1, idx) => {
      const key = `${String(r1['번호'] || '').trim()}::${String(r1['이름'] || '').trim()}`;
      const matchedB = bByKey.get(key) || rawB[idx] || {};
      const aiTxt = String(matchedB['AI 중간 결과값'] || '');
      const finalTxt = String(matchedB['최종 출력본(교사 수정)'] || matchedB['최종 출력본'] || matchedB['최종출력본'] || '');
      const disp = finalTxt || aiTxt;
      const summary = (ctx && typeof ctx.buildRowInputSummary === 'function')
        ? ctx.buildRowInputSummary(ws, r1)
        : String(matchedB['입력요약'] || '');

      return {
        _id: r1._id,
        '번호': r1['번호'],
        '이름': r1['이름'],
        '입력요약': summary,
        'AI 중간 결과값': aiTxt,
        '최종 출력본(교사 수정)': finalTxt,
        '글자수': disp.length,
        '나이스 바이트': calcBytes(disp),
        '최종 수정일시': String(matchedB['최종 수정일시'] || ''),
        _guardDetail: null
      };
    });

    // 3) 진행 중인 이전 작업 충돌 방지를 위해 epoch 증가
    if (typeof ctx.state.workspaceEpoch === 'number') {
      ctx.state.workspaceEpoch += 1;
    }
    ctx.state.inlineEditId = null;
    if (ctx.state.pendingRepairDiffs) ctx.state.pendingRepairDiffs = {};
    if (ctx.state.repairUndoMap) ctx.state.repairUndoMap = {};
  }

  // =========================================================================
  // 4. GAS API 래퍼 액션 (ping / listSheets / createPair / loadPair / savePair)
  // =========================================================================
  async function ping(ctx, options = {}) {
    const silent = Boolean(options.silent);
    if (!ctx || !ctx.state || !ctx.state.conn || !ctx.state.conn.gasUrl) {
      syncState.connected = false;
      refreshBadgeFromState();
      return { ok: false, error: 'GAS URL이 설정되지 않았습니다.' };
    }

    if (!silent) updateBadge('connecting');
    try {
      const res = await ctx.callGasApi('ping', {});
      if (!res || !res.ok) {
        syncState.connected = false;
        syncState.lastError = (res && res.error) ? res.error : 'GAS 연결 실패';
        refreshBadgeFromState();
        if (!silent && ctx.showToast) ctx.showToast(`연결 실패: ${syncState.lastError}`, 'error');
        return { ok: false, error: syncState.lastError };
      }

      syncState.connected = true;
      syncState.spreadsheetName = String(res.spreadsheetName || '');
      syncState.nextPairNo = Number(res.nextPairNo) || 1;
      syncState.activeModel = String(res.activeModel || '');
      syncState.modelAutoSync = Boolean(res.modelAutoSync);
      syncState.lastError = '';
      refreshBadgeFromState();

      if (!silent && ctx.showToast) {
        const modelHint = syncState.activeModel ? ` · AI: ${syncState.activeModel}` : '';
        ctx.showToast(`☁️ 구글시트 연결 성공 (${syncState.spreadsheetName}${modelHint})`, 'success');
      }
      return res;
    } catch (err) {
      syncState.connected = false;
      syncState.lastError = err && err.message ? err.message : String(err);
      refreshBadgeFromState();
      if (!silent && ctx.showToast) ctx.showToast(`연결 오류: ${syncState.lastError}`, 'error');
      return { ok: false, error: syncState.lastError };
    }
  }

  async function listSheets(ctx) {
    if (!ctx || !ctx.state.conn.gasUrl) {
      return { ok: false, error: '먼저 [🔑 GAS·AI 설정]에서 GAS URL을 입력해 주세요.' };
    }
    try {
      const res = await ctx.callGasApi('listSheets', {});
      if (res && res.ok) {
        syncState.connected = true;
        syncState.spreadsheetName = String(res.spreadsheetName || syncState.spreadsheetName);
        syncState.nextPairNo = Number(res.nextPairNo) || syncState.nextPairNo;
        syncState.lastError = '';
        refreshBadgeFromState();
      }
      return res || { ok: false, error: '시트 목록 응답이 비어 있습니다.' };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  /**
   * 새 단축 탭명 페어('N-A. 제목' / 'N-B. 제목') 생성 및 즉시 양방향 연동
   */
  async function createPair(ctx, options = {}) {
    if (!ctx || !ctx.state.conn.gasUrl) {
      if (ctx && ctx.showToast) ctx.showToast('먼저 [🔑 GAS·AI 설정]에서 GAS URL을 입력해 주세요.', 'warn');
      return { ok: false, error: 'GAS URL 미설정' };
    }

    // 이전 연동 시트에 미저장 변경분이 있으면 새 시트 생성 전 안전 저장(Flush)
    if (syncState.sheetIdA && syncState.dirty && !options.skipFlushPrev) {
      await saveNow(ctx, { silent: true });
    }

    // 직전 시트의 자동 저장 디바운스·예약 저장이 새 시트로 넘어와 덮어쓰지 않도록 즉시 차단
    if (syncState.debounceTimer) {
      clearTimeout(syncState.debounceTimer);
      syncState.debounceTimer = null;
    }
    syncState.pendingResave = false;

    const title = String(options.title || '').trim();
    const seedCurrentRows = options.seedCurrentRows !== false;
    const silent = Boolean(options.silent);
    const ws = ctx.state.ws;
    const headersA = buildHeadersA(ws.meta);
    const headersB = buildHeadersB();

    if (seedCurrentRows && typeof ctx.syncTab2RowsFromTab1 === 'function') {
      ctx.syncTab2RowsFromTab1();
    }

    updateBadge('saving', '☁️ 새 시트 생성 중...');
    try {
      const res = await ctx.callGasApi('createPair', {
        title,
        meta: ws.meta,
        locked: Boolean(ws.locked),
        headersA,
        headersB,
        tab1Rows: seedCurrentRows ? serializeTab1Rows(ws, headersA) : [],
        tab2Rows: seedCurrentRows ? serializeTab2Rows(ws, ctx) : []
      });

      if (!res || !res.ok) {
        syncState.lastError = (res && res.error) ? res.error : '시트 생성 실패';
        refreshBadgeFromState();
        if (!silent && ctx.showToast) ctx.showToast(`시트 생성 실패: ${syncState.lastError}`, 'error');
        return { ok: false, error: syncState.lastError };
      }

      // 빈 시트 생성 시 브라우저 메모리도 함께 비워 자동 저장으로 이전 데이터가 덮어써지는 현상 방지
      if (!seedCurrentRows) {
        ws.tab1Rows = [];
        ws.tab2Rows = [];
        ws.locked = false;
        ctx.state.inlineEditId = null;
        if (ctx.state.pendingRepairDiffs) ctx.state.pendingRepairDiffs = {};
        if (ctx.state.repairUndoMap) ctx.state.repairUndoMap = {};
      }

      if (typeof ctx.state.workspaceEpoch === 'number') {
        ctx.state.workspaceEpoch += 1;
      }

      syncState.connected = true;
      syncState.pairNo = res.pairNo || null;
      syncState.title = res.title || title;
      syncState.sheetIdA = res.sheetIdA;
      syncState.nameA = res.nameA;
      syncState.sheetIdB = res.sheetIdB;
      syncState.nameB = res.nameB;
      syncState.nextPairNo = Number(res.nextPairNo) || (syncState.nextPairNo + 1);
      syncState.dirty = false;
      syncState.pendingResave = false;
      syncState.lastSyncedAt = res.updatedAt || '';
      syncState.lastError = '';
      refreshBadgeFromState();

      if (!seedCurrentRows) {
        if (typeof ctx.renderHeaderAndMeta === 'function') ctx.renderHeaderAndMeta();
        if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
        if (typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
        if (ctx.state.activeTab === 'tab2' && typeof ctx.renderTab2 === 'function') ctx.renderTab2();
      }

      if (typeof ctx.saveLocal === 'function') ctx.saveLocal();
      if (!silent && ctx.showToast) {
        ctx.showToast(`☁️ 새 시트 생성 및 연동 완료: [${res.nameA}] / [${res.nameB}]`, 'success');
      }
      return res;
    } catch (err) {
      syncState.lastError = err && err.message ? err.message : String(err);
      refreshBadgeFromState();
      if (!silent && ctx.showToast) ctx.showToast(`시트 생성 오류: ${syncState.lastError}`, 'error');
      return { ok: false, error: syncState.lastError };
    }
  }

  /**
   * sheetId 기반 양방향 시트 불러오기 (탭 이름 무관, 양식만 맞으면 즉시 연동)
   */
  async function loadPair(ctx, options = {}) {
    if (!ctx || !ctx.state.conn.gasUrl) {
      return { ok: false, error: 'GAS URL이 설정되지 않았습니다.' };
    }
    if (!options.sheetIdA) {
      return { ok: false, error: '불러올 A형 시트 ID가 필요합니다.' };
    }

    // 기존 시트에 미저장 변경분이 있으면 전환 전 먼저 저장 시도
    if (syncState.sheetIdA && syncState.dirty && !options.skipFlushPrev) {
      await saveNow(ctx, { silent: true });
    }

    if (syncState.debounceTimer) {
      clearTimeout(syncState.debounceTimer);
      syncState.debounceTimer = null;
    }
    syncState.pendingResave = false;

    updateBadge('connecting', '📂 시트 불러오는 중...');
    try {
      const res = await ctx.callGasApi('loadPair', {
        sheetIdA: Number(options.sheetIdA),
        sheetIdB: options.sheetIdB ? Number(options.sheetIdB) : null,
        autoCreateB: options.autoCreateB !== false
      });

      if (!res || !res.ok) {
        syncState.lastError = (res && res.error) ? res.error : '시트 불러오기 실패';
        refreshBadgeFromState();
        if (ctx.showToast) ctx.showToast(`불러오기 실패: ${syncState.lastError}`, 'error');
        return { ok: false, error: syncState.lastError };
      }

      // 불러온 시트 데이터를 현재 워크스페이스 구조로 복원하고 이전 시트 Undo 스택 정리
      applyLoadedPairToWorkspace(res, ctx);
      if (global.AppFrame && typeof global.AppFrame.resetBatchUndoState === 'function') {
        global.AppFrame.resetBatchUndoState();
      }

      syncState.connected = true;
      syncState.pairNo = res.pairNo || null;
      syncState.title = res.title || res.nameA || '';
      syncState.sheetIdA = res.sheetIdA || Number(options.sheetIdA);
      syncState.nameA = res.nameA || '';
      syncState.sheetIdB = res.sheetIdB || null;
      syncState.nameB = res.nameB || '';
      syncState.dirty = false;
      syncState.pendingResave = false;
      syncState.lastError = '';
      syncState.lastSyncedAt = res.updatedAt || (ctx.nowKst && ctx.nowKst()) || '';
      refreshBadgeFromState();

      if (typeof ctx.renderHeaderAndMeta === 'function') ctx.renderHeaderAndMeta();
      if (typeof ctx.renderTab1 === 'function') ctx.renderTab1();
      if (typeof ctx.revalidateAllTab2Rows === 'function') ctx.revalidateAllTab2Rows(true);
      if (ctx.state.activeTab === 'tab2' && typeof ctx.renderTab2 === 'function') ctx.renderTab2();
      if (typeof ctx.saveLocal === 'function') ctx.saveLocal();

      if (ctx.showToast) {
        const bHint = res.createdB ? ` (+ 결과 시트 '${res.nameB}' 자동 생성)` : (res.nameB ? ` ↔ '${res.nameB}'` : '');
        ctx.showToast(`📂 '${res.nameA}'${bHint} 양방향 연동 완료 (${ctx.state.ws.tab1Rows.length}명)`, 'success');
      }
      return res;
    } catch (err) {
      syncState.lastError = err && err.message ? err.message : String(err);
      refreshBadgeFromState();
      if (ctx.showToast) ctx.showToast(`불러오기 오류: ${syncState.lastError}`, 'error');
      return { ok: false, error: syncState.lastError };
    }
  }

  // =========================================================================
  // 5. 디바운스 자동 저장 & 즉시 저장 (In-Flight Queue 충돌 방지)
  // =========================================================================
  function scheduleAutoSave(ctx, options = {}) {
    // 1) 항상 로컬 백업을 우선 보장 (오프라인·새로고침 유실 방지)
    if (ctx && typeof ctx.saveLocal === 'function') ctx.saveLocal();

    // 시트가 아직 연결되지 않았으면 로컬 전용 유지
    if (!syncState.sheetIdA || !ctx || !ctx.state.conn.gasUrl) {
      refreshBadgeFromState();
      return;
    }

    syncState.dirty = true;
    syncState.lastError = '';
    refreshBadgeFromState();

    if (syncState.debounceTimer) {
      clearTimeout(syncState.debounceTimer);
      syncState.debounceTimer = null;
    }

    if (options.immediate) {
      saveNow(ctx, { silent: Boolean(options.silent) });
      return;
    }

    syncState.debounceTimer = setTimeout(() => {
      syncState.debounceTimer = null;
      saveNow(ctx, { silent: true });
    }, DEBOUNCE_MS);
  }

  async function saveNow(ctx, options = {}) {
    const silent = Boolean(options.silent);
    if (!ctx || !ctx.state.conn.gasUrl) {
      if (!silent && ctx && ctx.showToast) {
        ctx.showToast('GAS URL이 없어 로컬에만 저장되었습니다.', 'warn');
      }
      return { ok: false, error: 'GAS 미설정' };
    }
    if (!syncState.sheetIdA) {
      if (!silent && ctx && ctx.showToast) {
        ctx.showToast('연동된 시트가 없습니다. [📂 시트 불러오기] 또는 [➕ 새 평가 시트]를 먼저 선택해 주세요.', 'warn');
      }
      return { ok: false, error: '연동 시트 없음' };
    }

    // 이미 전송 중이면 예약 플래그만 켜고 종료 (완료 직후 최신 데이터로 1회 추가 저장)
    if (syncState.saving) {
      syncState.pendingResave = true;
      return { ok: true, queued: true };
    }

    if (syncState.debounceTimer) {
      clearTimeout(syncState.debounceTimer);
      syncState.debounceTimer = null;
    }

    syncState.saving = true;
    syncState.pendingResave = false;
    const targetSheetIdA = syncState.sheetIdA;
    const targetSheetIdB = syncState.sheetIdB;
    updateBadge('saving');

    try {
      if (typeof ctx.syncTab2RowsFromTab1 === 'function') ctx.syncTab2RowsFromTab1();
      const ws = ctx.state.ws;
      const headersA = buildHeadersA(ws.meta);
      const headersB = buildHeadersB();

      const res = await ctx.callGasApi('savePair', {
        sheetIdA: targetSheetIdA,
        sheetIdB: targetSheetIdB,
        pairNo: syncState.pairNo,
        title: syncState.title,
        meta: ws.meta,
        locked: Boolean(ws.locked),
        headersA,
        headersB,
        tab1Rows: serializeTab1Rows(ws, headersA),
        tab2Rows: serializeTab2Rows(ws, ctx)
      });

      // 저장 도중 다른 시트로 전환·생성된 경우 이전 요청 결과가 새 시트 상태를 덮지 않도록 차단
      if (syncState.sheetIdA !== targetSheetIdA) {
        return res || { ok: false, stale: true };
      }

      if (!res || !res.ok) {
        syncState.lastError = (res && res.error) ? res.error : '구글시트 저장 실패';
        syncState.dirty = true;
        if (!silent && ctx.showToast) {
          ctx.showToast(`시트 저장 실패 (로컬 보관됨): ${syncState.lastError}`, 'error');
        }
        return { ok: false, error: syncState.lastError };
      }

      // 구글시트에서 사용자가 탭 이름을 수동 변경했더라도 최신 이름을 자동 반영
      syncState.sheetIdA = res.sheetIdA || syncState.sheetIdA;
      syncState.nameA = res.nameA || syncState.nameA;
      syncState.sheetIdB = res.sheetIdB || syncState.sheetIdB;
      syncState.nameB = res.nameB || syncState.nameB;
      syncState.lastSyncedAt = res.updatedAt || '';
      syncState.lastError = '';
      syncState.dirty = false;

      if (typeof ctx.saveLocal === 'function') ctx.saveLocal();
      if (!silent && ctx.showToast) {
        ctx.showToast(`☁️ 구글시트 저장 완료 (${syncState.nameA} / ${syncState.nameB})`, 'success');
      }
      return res;
    } catch (err) {
      syncState.lastError = err && err.message ? err.message : String(err);
      syncState.dirty = true;
      if (!silent && ctx.showToast) {
        ctx.showToast(`네트워크 오류 (로컬 보관됨): ${syncState.lastError}`, 'error');
      }
      return { ok: false, error: syncState.lastError };
    } finally {
      syncState.saving = false;
      refreshBadgeFromState();

      // 저장 도중 추가 수정이 들어왔다면 같은 시트일 때만 최신 상태로 1회 이어서 저장
      if (syncState.pendingResave && syncState.sheetIdA && syncState.sheetIdA === targetSheetIdA) {
        syncState.pendingResave = false;
        setTimeout(() => saveNow(ctx, { silent: true }), 300);
      }
    }
  }

  function hasUnsavedChanges() {
    return Boolean(syncState.sheetIdA && (syncState.dirty || syncState.saving));
  }

  // =========================================================================
  // 6. 구글시트 불러오기 & 단축 생성 모달 UI 컨트롤러 (1-2단계 이관)
  // =========================================================================
  function $id(id) {
    return document.getElementById(id);
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function resolveCtx(ctxOrGetter) {
    return typeof ctxOrGetter === 'function' ? ctxOrGetter() : ctxOrGetter;
  }

  function buildSuggestedPairTitle(ctx) {
    const m = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    if (m.mode === 'creative_auto_club') return '창체 자율동아리';
    if (m.mode === 'creative_career') return '창체 진로';
    if (m.mode === 'behavior') return '행동특성 종합의견';
    const subj = m.subject || '교과';
    const firstItem = (m.items && m.items[0] && m.items[0].name) ? m.items[0].name.slice(0, 10) : '수행평가';
    return `${subj} ${firstItem}`.trim();
  }

  function updateCreatePairPreview(ctx) {
    const nextNo = syncState.nextPairNo || 1;
    const inp = $id('newPairTitleInput');
    const title = (inp && inp.value.trim()) || buildSuggestedPairTitle(ctx);
    const prevA = $id('createPairPreviewA');
    const prevB = $id('createPairPreviewB');
    if (prevA) prevA.textContent = `${nextNo}-A. ${title}`;
    if (prevB) prevB.textContent = `${nextNo}-B. ${title}`;
  }

  async function openCreatePairModal(ctx) {
    if (!ctx || !ctx.state || !ctx.state.conn || !ctx.state.conn.gasUrl) {
      if (ctx && ctx.showToast) ctx.showToast('먼저 [🔑 GAS·AI 설정]에서 GAS URL을 입력해 주세요.', 'warn');
      const connBtn = $id('openConnModalBtn');
      if (connBtn) connBtn.click();
      return;
    }
    const titleInp = $id('newPairTitleInput');
    const seedChk = $id('seedCurrentRowsChk');
    const modal = $id('createPairModal');
    if (titleInp) titleInp.value = buildSuggestedPairTitle(ctx);
    if (seedChk) seedChk.checked = false;
    updateCreatePairPreview(ctx);
    if (modal) modal.classList.remove('hidden');

    // 최신 다음 순번(nextPairNo)을 GAS에서 조용히 동기화
    const pingRes = await ping(ctx, { silent: true });
    if (pingRes && pingRes.ok) updateCreatePairPreview(ctx);
  }

  function updateCurrentLinkBanner() {
    const bar = $id('currentLinkInfoBar');
    const txt = $id('currentLinkInfoText');
    if (!bar || !txt) return;
    if (syncState.sheetIdA) {
      bar.classList.remove('hidden');
      txt.textContent = `A형(입력): [${syncState.nameA}]  ↔  B형(결과): [${syncState.nameB || '자동 생성'}]${syncState.lastSyncedAt ? ` · 마지막 저장: ${syncState.lastSyncedAt}` : ''}`;
    } else {
      bar.classList.add('hidden');
    }
  }

  async function fetchAndRenderSheetList(ctx) {
    const statusEl = $id('loadSheetStatusMsg');
    const pairsEl = $id('matchedPairsList');
    const schemaEl = $id('allSheetsSchemaList');
    const selA = $id('manualSelectA');
    const selB = $id('manualSelectB');
    const hintEl = $id('spreadsheetNameHint');

    updateCurrentLinkBanner();
    if (statusEl) {
      statusEl.classList.remove('hidden');
      statusEl.textContent = '☁️ 구글시트 목록과 양식을 분석하고 있습니다...';
    }
    if (pairsEl) pairsEl.innerHTML = '';
    if (schemaEl) schemaEl.innerHTML = '';

    const res = await listSheets(ctx);
    if (!res || !res.ok) {
      if (statusEl) statusEl.textContent = `⚠️ 목록 조회 실패: ${(res && res.error) || 'GAS 설정을 확인해 주세요.'}`;
      return;
    }

    if (statusEl) statusEl.classList.add('hidden');
    if (hintEl) {
      hintEl.textContent = res.spreadsheetName ? `파일: ${res.spreadsheetName} (다음 순번: ${res.nextPairNo}번)` : '';
    }

    const pairs = Array.isArray(res.pairs) ? res.pairs : [];
    const sheets = Array.isArray(res.sheets) ? res.sheets : [];
    const linkedIdA = syncState.sheetIdA;

    // 1) 자동 매칭된 페어 목록
    if (pairsEl) {
      if (!pairs.length) {
        pairsEl.innerHTML = '<div class="p-3 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-slate-500">자동 매칭된 평가 페어가 아직 없습니다. 아래 [2. 자유 시트 연결] 또는 [➕ 새 평가 시트]를 이용해 보세요.</div>';
      } else {
        pairsEl.innerHTML = pairs.map((p) => {
          const isCurrent = linkedIdA && Number(p.sheetIdA) === Number(linkedIdA);
          const pairTag = p.pairNo ? `<span class="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-extrabold">${p.pairNo}번</span>` : '';
          const curTag = isCurrent ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold">연동 중</span>' : '';
          return `<div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border ${isCurrent ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-white'}">
            <div class="space-y-0.5 min-w-0">
              <div class="flex flex-wrap items-center gap-1.5 font-extrabold text-slate-900">
                ${pairTag}<span>${escHtml(p.title || p.nameA || '평가')}</span>${curTag}
              </div>
              <div class="text-[11px] text-slate-500 truncate">
                A: ${escHtml(p.nameA || '없음')} · B: ${escHtml(p.nameB || '자동 생성')} · 학생 ${p.rowCount || 0}명${p.updatedAt ? ` · ${escHtml(p.updatedAt)}` : ''}
              </div>
            </div>
            <button type="button" data-sheet-a="${p.sheetIdA || ''}" data-sheet-b="${p.sheetIdB || ''}" ${!p.sheetIdA ? 'disabled' : ''} class="btn-load-pair shrink-0 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-extrabold">📂 불러오기</button>
          </div>`;
        }).join('');
      }
    }

    // 2) 자유 매칭 드롭다운 (양식이 맞는 A형/B형만 필터링)
    const aSheets = sheets.filter((s) => s.kind === 'A');
    const bSheets = sheets.filter((s) => s.kind === 'B');
    if (selA) {
      selA.innerHTML = aSheets.length
        ? aSheets.map((s) => `<option value="${s.sheetId}">${escHtml(s.name)} (${s.rowCount}명 · ${escHtml(s.inferredMode)})</option>`).join('')
        : '<option value="">양식에 맞는 A형(입력 표) 시트가 없습니다</option>';
    }
    if (selB) {
      selB.innerHTML = '<option value="">자동 생성 (짝 결과 시트 새로 만들기)</option>' +
        bSheets.map((s) => `<option value="${s.sheetId}">${escHtml(s.name)} (${s.rowCount}명)</option>`).join('');
    }

    // 3) 전체 탭 양식 판별 목록
    if (schemaEl) {
      schemaEl.innerHTML = sheets.length
        ? sheets.map((s) => {
            const badgeCls = s.kind === 'A' ? 'bg-indigo-100 text-indigo-800'
              : s.kind === 'B' ? 'bg-emerald-100 text-emerald-800'
              : 'bg-slate-100 text-slate-500';
            return `<div class="flex items-center justify-between gap-2 px-3 py-2">
              <div class="truncate">
                <span class="font-bold text-slate-800">${escHtml(s.name)}</span>
                <span class="text-[10px] text-slate-400 ml-1.5">${s.rowCount}행</span>
              </div>
              <span class="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${badgeCls}">${escHtml(s.kindLabel)}</span>
            </div>`;
          }).join('')
        : '<div class="p-3 text-slate-500">표시할 시트가 없습니다.</div>';
    }
  }

  function openLoadSheetModal(ctx) {
    if (!ctx || !ctx.state || !ctx.state.conn || !ctx.state.conn.gasUrl) {
      if (ctx && ctx.showToast) ctx.showToast('먼저 [🔑 GAS·AI 설정]에서 GAS URL을 입력해 주세요.', 'warn');
      const connBtn = $id('openConnModalBtn');
      if (connBtn) connBtn.click();
      return;
    }
    const modal = $id('loadSheetModal');
    if (modal) modal.classList.remove('hidden');
    fetchAndRenderSheetList(ctx);
  }

  function bindModalEvents(ctxOrGetter) {
    const on = (id, ev, fn) => {
      const el = $id(id);
      if (el) el.addEventListener(ev, fn);
    };

    on('openLoadSheetModalBtn', 'click', () => openLoadSheetModal(resolveCtx(ctxOrGetter)));
    on('closeLoadSheetModalBtn', 'click', () => {
      const m = $id('loadSheetModal');
      if (m) m.classList.add('hidden');
    });
    on('refreshSheetListBtn', 'click', () => fetchAndRenderSheetList(resolveCtx(ctxOrGetter)));
    on('detachSheetBtn', 'click', () => {
      detachToLocal(resolveCtx(ctxOrGetter));
      updateCurrentLinkBanner();
    });
    on('matchedPairsList', 'click', async (e) => {
      const btn = e.target.closest('.btn-load-pair');
      if (!btn) return;
      const sheetIdA = Number(btn.dataset.sheetA);
      const sheetIdB = btn.dataset.sheetB ? Number(btn.dataset.sheetB) : null;
      if (!sheetIdA) return;
      const res = await loadPair(resolveCtx(ctxOrGetter), { sheetIdA, sheetIdB, autoCreateB: true });
      if (res && res.ok) {
        const m = $id('loadSheetModal');
        if (m) m.classList.add('hidden');
      }
    });
    on('applyManualPairBtn', 'click', async () => {
      const ctx = resolveCtx(ctxOrGetter);
      const selA = $id('manualSelectA');
      const selB = $id('manualSelectB');
      const sheetIdA = selA ? Number(selA.value) : 0;
      const sheetIdB = (selB && selB.value) ? Number(selB.value) : null;
      if (!sheetIdA) {
        if (ctx && ctx.showToast) ctx.showToast('불러올 A형(입력 표) 시트를 선택해 주세요.', 'warn');
        return;
      }
      const res = await loadPair(ctx, { sheetIdA, sheetIdB, autoCreateB: !sheetIdB });
      if (res && res.ok) {
        const m = $id('loadSheetModal');
        if (m) m.classList.add('hidden');
      }
    });

    on('openCreatePairModalBtn', 'click', () => openCreatePairModal(resolveCtx(ctxOrGetter)));
    on('closeCreatePairModalBtn', 'click', () => {
      const m = $id('createPairModal');
      if (m) m.classList.add('hidden');
    });
    on('cancelCreatePairBtn', 'click', () => {
      const m = $id('createPairModal');
      if (m) m.classList.add('hidden');
    });
    on('newPairTitleInput', 'input', () => updateCreatePairPreview(resolveCtx(ctxOrGetter)));
    on('confirmCreatePairBtn', 'click', async () => {
      const ctx = resolveCtx(ctxOrGetter);
      const inp = $id('newPairTitleInput');
      const chk = $id('seedCurrentRowsChk');
      const title = (inp && inp.value.trim()) || buildSuggestedPairTitle(ctx);
      const seedCurrentRows = chk ? chk.checked : true;
      const res = await createPair(ctx, { title, seedCurrentRows });
      if (res && res.ok) {
        const m = $id('createPairModal');
        if (m) m.classList.add('hidden');
      }
    });
    on('saveSheetNowBtn', 'click', () => saveNow(resolveCtx(ctxOrGetter), { silent: false }));
  }

  global.SheetsSync = {
    getState,
    isLinked,
    exportLinkState,
    restoreLinkState,
    detachToLocal,
    refreshBadgeFromState,
    buildHeadersA,
    buildHeadersB,
    ping,
    listSheets,
    createPair,
    loadPair,
    scheduleAutoSave,
    saveNow,
    hasUnsavedChanges,
    buildSuggestedPairTitle,
    updateCreatePairPreview,
    openCreatePairModal,
    updateCurrentLinkBanner,
    fetchAndRenderSheetList,
    openLoadSheetModal,
    bindModalEvents
  };
})(window);
