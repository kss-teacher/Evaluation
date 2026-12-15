/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 구글시트 양방향 동기화 엔진 (sheets-sync.js)
 *
 * [역할]
 * - GAS 백엔드(Code.gs)와의 통신 추상화: ping / listSheets / createPair / loadPair / savePair
 * - sheetId(GID) 기반 양방향 추적: 구글시트에서 탭 이름을 바꿔도 연동 유지
 * - 1.5초 디바운스 자동 저장 + 동시 저장 충돌 방지(In-Flight Queue) + 로컬 안전망
 * - 교과 · 창의적 체험활동(자율·동아리·진로) · 행동특성·종합의견 가변 항목(1~N개) 및
 *   개별고정활동 · 개별고정활동_메모 · 자동배정개수 A형 탭 헤더 전 모드 일원화
 * - _APP_META 미등록 시트 불러오기 시 1행 헤더 기반 모드·항목 자동 추론(inferMetaFromHeadersA_) 및 구버전 열 마이그레이션
 * - 상단 동기화 상태 배지(#syncStatusBadge) 실시간 갱신
 */
(function (global) {
  'use strict';

  const DEBOUNCE_MS = 1500;

  const NON_ITEM_HEADER_SET = new Set([
    '번호', '이름', '학년', '반',
    '개별고정활동', '개별고정활동_메모', '자동배정개수', '종합관찰메모',
    '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시',
    '자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명',
    '진로 흥미·특기', '진로 활동', '진로 역할·메모',
    '구체적 행동 사례', '성장·변화 유형', '성장·변화 메모'
  ]);

  const LEGACY_TEXT_COLS = [
    '자율·자치 활동',
    '자율·자치 역할·메모',
    '진로 흥미·특기',
    '진로 활동',
    '진로 역할·메모',
    '구체적 행동 사례',
    '성장·변화 메모'
  ];

  const syncState = {
    connected: false,
    spreadsheetName: '',
    spreadsheetUrl: '',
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

  let modalEventsBound = false;
  let lastKnownCtx = null;

  function getWC() {
    return global.WorkspaceCommon || null;
  }

  function $id(id) {
    return document.getElementById(id);
  }

  function resolveCtx(ctxOrGetter) {
    const wc = getWC();
    const resolved = (wc && typeof wc.resolveCtx === 'function')
      ? wc.resolveCtx(ctxOrGetter, () => lastKnownCtx)
      : (typeof ctxOrGetter === 'function' ? ctxOrGetter() : (ctxOrGetter || lastKnownCtx));
    if (resolved) lastKnownCtx = resolved;
    return resolved || lastKnownCtx;
  }

  function escapeHtml(s) {
    const wc = getWC();
    if (wc && typeof wc.escapeHtml === 'function') return wc.escapeHtml(s);
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeWorkspaceMode(rawMode) {
    const wc = getWC();
    if (wc && typeof wc.normalizeWorkspaceMode === 'function') return wc.normalizeWorkspaceMode(rawMode);
    const m = String(rawMode || 'subject').trim();
    if (m === 'creative' || m === 'creative_auto_club' || m === 'creative_career') return 'creative';
    if (m === 'behavior') return 'behavior';
    return 'subject';
  }

  function inferCreativeAreaFromMeta(meta) {
    const wc = getWC();
    if (wc && typeof wc.inferCreativeArea === 'function') return wc.inferCreativeArea(meta);
    const m = meta || {};
    if (m.creativeArea === 'autonomy' || m.creativeArea === 'club' || m.creativeArea === 'career') {
      return m.creativeArea;
    }
    if (m.mode === 'creative_career') return 'career';
    return 'autonomy';
  }

  function isNonItemHeaderName(name) {
    const wc = getWC();
    if (wc && typeof wc.isValidEvalItemName === 'function') {
      return !wc.isValidEvalItemName(name);
    }
    const s = String(name == null ? '' : name).trim();
    if (!s) return true;
    return NON_ITEM_HEADER_SET.has(s) || /동기화/.test(s) || /_메모$/.test(s) || /^메모\(/.test(s);
  }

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
      spreadsheetUrl: syncState.spreadsheetUrl,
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
    if (saved.spreadsheetUrl) {
      syncState.spreadsheetUrl = String(saved.spreadsheetUrl).trim();
    }
    syncState.lastSyncedAt = String(saved.lastSyncedAt || '');
    syncState.dirty = false;
    syncState.lastError = '';
    refreshBadgeFromState();
  }

  function captureSpreadsheetUrlFromRes(res, ctx) {
    if (!res || typeof res !== 'object') return;
    const urlFromRes = String(res.spreadsheetUrl || '').trim() ||
      (res.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${String(res.spreadsheetId).trim()}/edit` : '');
    if (!urlFromRes) return;
    syncState.spreadsheetUrl = urlFromRes;
    if (ctx && ctx.state && ctx.state.conn) {
      ctx.state.conn.spreadsheetUrl = urlFromRes;
    }
  }

  function resolveSpreadsheetUrl(ctx) {
    const fromState = String(syncState.spreadsheetUrl || '').trim();
    if (fromState) return fromState;
    const fromConn = String((ctx && ctx.state && ctx.state.conn && ctx.state.conn.spreadsheetUrl) || '').trim();
    if (fromConn) {
      syncState.spreadsheetUrl = fromConn;
      return fromConn;
    }
    return '';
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
  // 3. 헤더 생성(buildHeadersA) 및 시트 ↔ 워크스페이스 직렬화/역직렬화
  // =========================================================================
  function buildHeadersA(meta) {
    const m = meta || {};
    const normMode = normalizeWorkspaceMode(m.mode);
    const cols = ['번호', '이름'];

    const defaultFallbackItems = normMode === 'subject'
      ? [{ name: '듣기·말하기' }, { name: '읽기·쓰기' }]
      : normMode === 'creative'
        ? [{ name: '학급 자치·역할 수행' }, { name: '학급 행사·계기교육 참여' }]
        : [{ name: '기본 생활 습관' }, { name: '수업 태도·발표' }, { name: '교우 관계·배려' }];

    const rawItems = (Array.isArray(m.items) && m.items.length) ? m.items : defaultFallbackItems;
    const seen = new Set();
    const items = rawItems.filter((it) => {
      const n = String((it && it.name) || '').trim();
      if (!n || isNonItemHeaderName(n) || seen.has(n)) {
        return false;
      }
      seen.add(n);
      return true;
    });
    const safeItems = items.length ? items : defaultFallbackItems;

    // 교과 · 창체(자율·동아리·진로) · 행발 모두 [항목명, 항목명_메모] 쌍으로 통일 생성
    safeItems.forEach((it) => {
      const name = String(it.name || '').trim();
      if (!name) return;
      cols.push(name);
      cols.push(`${name}_메모`);
    });

    // 전 모드 공통 활동 풀 · 활동 메모 · 자동배정개수 및 종합관찰메모 헤더 일원화
    cols.push('개별고정활동', '개별고정활동_메모', '자동배정개수', '종합관찰메모');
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

  /**
   * _APP_META가 없거나 구버전 메타인 A형 시트를 불러올 때 1행 헤더에서 모드·가변 항목을 정밀 추론
   */
  function inferMetaFromHeadersA_(headersA, rawMeta, sheetNameA = '') {
    const cleanHeaders = (Array.isArray(headersA) ? headersA : [])
      .map((h) => String(h || '').trim())
      .filter(Boolean);

    const baseMeta = (rawMeta && typeof rawMeta === 'object') ? { ...rawMeta } : {};
    let mode = baseMeta.mode ? normalizeWorkspaceMode(baseMeta.mode) : null;
    let creativeArea = baseMeta.creativeArea || (baseMeta.mode === 'creative_career' ? 'career' : 'autonomy');

    const hasFixedActCol = cleanHeaders.includes('개별고정활동');
    const foundLegacyCols = LEGACY_TEXT_COLS.filter((col) => cleanHeaders.includes(col));

    // 헤더에서 가변 항목 후보 추출
    const extractedItems = [];
    const seen = new Set();
    cleanHeaders.forEach((col, idx) => {
      if (isNonItemHeaderName(col)) return;
      if (seen.has(col)) return;
      seen.add(col);
      extractedItems.push({
        id: `it_${idx + 1}`,
        name: col,
        category: '지식·이해'
      });
    });

    // 구버전 고정 열 시트인 경우 해당 열들을 가변 항목으로 마이그레이션 후보화
    if (!extractedItems.length && foundLegacyCols.length) {
      foundLegacyCols.forEach((col, idx) => {
        extractedItems.push({
          id: `it_legacy_${idx + 1}`,
          name: col,
          category: '과정·기능'
        });
      });
    }

    // 모드가 명시되지 않았거나, 메타 항목이 기본 플레이스홀더('평가항목 1')뿐일 때 헤더·시트명으로 추론
    const hasDummyOnly = Array.isArray(baseMeta.items) &&
      baseMeta.items.length === 1 &&
      baseMeta.items[0] &&
      baseMeta.items[0].name === '평가항목 1';

    if (!mode || hasDummyOnly) {
      const joinedHints = `${sheetNameA} ${extractedItems.map((x) => x.name).join(' ')} ${foundLegacyCols.join(' ')}`;
      if (/진로|가치관|관련 직업|성격유형/.test(joinedHints)) {
        mode = 'creative';
        creativeArea = 'career';
      } else if (/동아리/.test(joinedHints)) {
        mode = 'creative';
        creativeArea = 'club';
      } else if (/창체|자율|자치|성교육|비폭력|수영|계기교육/.test(joinedHints)) {
        mode = 'creative';
        creativeArea = 'autonomy';
      } else if (/행발|행동특성|생활습관|수업태도|또래관계|교우|성장·변화|앞으로의 기대/.test(joinedHints)) {
        mode = 'behavior';
      } else {
        mode = mode || 'subject';
      }
    }

    return {
      ...baseMeta,
      mode,
      creativeArea,
      inferredItems: extractedItems,
      migratedLegacyCols: (!hasFixedActCol && foundLegacyCols.length > 0 && extractedItems.every((it) => foundLegacyCols.includes(it.name)))
        ? foundLegacyCols
        : []
    };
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
        if (col === '자동배정개수') {
          const n = Number(r['자동배정개수']);
          obj[col] = (Number.isFinite(n) && n >= 1) ? Math.floor(n) : 1;
          return;
        }
        if (col === '개별고정활동_메모') {
          obj[col] = r['개별고정활동_메모'] == null ? '' : String(r['개별고정활동_메모']);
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
   * GAS loadPair 응답을 state.ws 구조로 안전하게 복원
   * - 교과 · 창체 · 행발 가변 항목, 활동 배정 열(개별고정활동·메모·자동배정개수) 및 구버전 고정 열 시트까지 모두 자동 복원
   */
  function applyLoadedPairToWorkspace(res, ctx) {
    const ws = ctx.state.ws;
    const wc = getWC();
    const rawLoadedMeta = res.meta || {};
    const prevMeta = ws.meta || {};
    const inferred = inferMetaFromHeadersA_(res.headersA, rawLoadedMeta, res.nameA || '');

    const sanitizeItems = (arr) => {
      if (wc && typeof wc.sanitizeEvalItemsList === 'function') {
        return wc.sanitizeEvalItemsList(arr);
      }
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
          if (!it.name || isNonItemHeaderName(it.name) || seen.has(it.name)) return false;
          seen.add(it.name);
          return true;
        });
    };

    const rawSanitized = sanitizeItems(rawLoadedMeta.items);
    const isDummyPlaceholder = rawSanitized.length === 1 && rawSanitized[0].name === '평가항목 1';
    const cleanLoadedItems = (!isDummyPlaceholder && rawSanitized.length)
      ? rawSanitized
      : (inferred.inferredItems.length ? inferred.inferredItems : sanitizeItems(prevMeta.items));

    ws.locked = Boolean(res.locked);
    ws.meta = {
      ...prevMeta,
      ...rawLoadedMeta,
      mode: inferred.mode || normalizeWorkspaceMode(rawLoadedMeta.mode || prevMeta.mode),
      creativeArea: inferred.creativeArea || inferCreativeAreaFromMeta(rawLoadedMeta),
      items: cleanLoadedItems.length
        ? cleanLoadedItems
        : [{ id: 'it_1', name: '평가항목 1', category: '지식·이해' }]
    };

    const rawA = Array.isArray(res.tab1Rows) ? res.tab1Rows : [];
    const rawB = Array.isArray(res.tab2Rows) ? res.tab2Rows : [];
    const nowStamp = Date.now();
    const migratedCols = inferred.migratedLegacyCols || [];

    // 1) A형 시트 행 복원 (구버전 '메모(항목명)' 정규화 + 구버전 고정 열 메모 이관 + 자동배정개수 정규화)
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

      // 구버전 창체·행발 고정 열 텍스트를 가변 항목 메모(`${col}_메모`)로 안전 이관
      migratedCols.forEach((col) => {
        const textVal = String(row[col] || '').trim();
        const memoKey = `${col}_메모`;
        if (textVal && !String(row[memoKey] || '').trim()) {
          row[memoKey] = textVal;
        }
        row[col] = '';
      });

      if (row['번호'] === undefined || row['번호'] === '') row['번호'] = idx + 1;
      if (row['이름'] === undefined) row['이름'] = '';
      if (row['개별고정활동'] === undefined) row['개별고정활동'] = '';
      if (row['개별고정활동_메모'] === undefined) row['개별고정활동_메모'] = '';
      const rawAutoCnt = Number(row['자동배정개수']);
      row['자동배정개수'] = (Number.isFinite(rawAutoCnt) && rawAutoCnt >= 1) ? Math.floor(rawAutoCnt) : 1;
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
      captureSpreadsheetUrlFromRes(res, ctx);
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
        captureSpreadsheetUrlFromRes(res, ctx);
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

    if (syncState.sheetIdA && syncState.dirty && !options.skipFlushPrev) {
      await saveNow(ctx, { silent: true });
    }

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
  // 5. 자동 저장 디바운스 & 즉시 저장 (scheduleAutoSave / saveNow / hasUnsavedChanges)
  // =========================================================================
  function hasUnsavedChanges() {
    return Boolean(
      syncState.sheetIdA &&
      (syncState.dirty || syncState.saving || syncState.pendingResave || syncState.debounceTimer)
    );
  }

  function scheduleAutoSave(ctxOrGetter, options = {}) {
    const ctx = resolveCtx(ctxOrGetter);
    if (ctx && typeof ctx.saveLocal === 'function') {
      ctx.saveLocal();
    }
    if (!syncState.sheetIdA) return;

    syncState.dirty = true;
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
      saveNow(resolveCtx(ctxOrGetter), { silent: true });
    }, DEBOUNCE_MS);
  }

  async function saveNow(ctxOrGetter, options = {}) {
    const ctx = resolveCtx(ctxOrGetter);
    const silent = Boolean(options.silent);

    if (syncState.debounceTimer) {
      clearTimeout(syncState.debounceTimer);
      syncState.debounceTimer = null;
    }

    if (!ctx || !ctx.state || !ctx.state.conn || !ctx.state.conn.gasUrl) {
      if (ctx && typeof ctx.saveLocal === 'function') ctx.saveLocal();
      if (!silent && ctx && ctx.showToast) {
        ctx.showToast('GAS URL이 설정되지 않아 브라우저 로컬에만 저장했습니다.', 'warn');
      }
      return { ok: false, error: 'GAS URL 미설정' };
    }

    if (!syncState.sheetIdA) {
      if (typeof ctx.saveLocal === 'function') ctx.saveLocal();
      if (!silent && ctx.showToast) {
        ctx.showToast('연동된 구글시트가 없어 로컬에 저장했습니다. [📂 시트 불러오기] 또는 [⚙️ 평가 설정·새 시트]로 연결해 주세요.', 'info');
      }
      return { ok: false, error: '연동 시트 없음' };
    }

    if (syncState.saving) {
      syncState.pendingResave = true;
      return { ok: true, queued: true };
    }

    const targetSheetIdA = syncState.sheetIdA;
    const targetSheetIdB = syncState.sheetIdB;
    const ws = ctx.state.ws;

    if (typeof ctx.syncTab2RowsFromTab1 === 'function') {
      ctx.syncTab2RowsFromTab1();
    }

    const headersA = buildHeadersA(ws.meta);
    const headersB = buildHeadersB();

    syncState.saving = true;
    syncState.dirty = false;
    syncState.pendingResave = false;
    updateBadge('saving');

    try {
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

      if (syncState.sheetIdA !== targetSheetIdA) {
        return res || { ok: true, stale: true };
      }

      if (!res || !res.ok) {
        syncState.dirty = true;
        syncState.lastError = (res && res.error) ? res.error : '구글시트 저장 실패';
        if (!silent && ctx.showToast) {
          ctx.showToast(`시트 저장 실패: ${syncState.lastError}`, 'error');
        }
        return { ok: false, error: syncState.lastError };
      }

      if (res.nameA) syncState.nameA = res.nameA;
      if (res.sheetIdB) syncState.sheetIdB = res.sheetIdB;
      if (res.nameB) syncState.nameB = res.nameB;
      syncState.lastSyncedAt = res.updatedAt || (ctx.nowKst && ctx.nowKst()) || '';
      syncState.lastError = '';

      if (typeof ctx.saveLocal === 'function') ctx.saveLocal();
      if (!silent && ctx.showToast) {
        ctx.showToast(`☁️ 구글시트 저장 완료 (${syncState.nameA || getShortLinkLabel()})`, 'success');
      }
      return res;
    } catch (err) {
      if (syncState.sheetIdA === targetSheetIdA) {
        syncState.dirty = true;
        syncState.lastError = err && err.message ? err.message : String(err);
        if (!silent && ctx.showToast) {
          ctx.showToast(`시트 저장 오류: ${syncState.lastError}`, 'error');
        }
      }
      return { ok: false, error: syncState.lastError };
    } finally {
      syncState.saving = false;
      refreshBadgeFromState();
      if (syncState.pendingResave && syncState.sheetIdA === targetSheetIdA) {
        syncState.pendingResave = false;
        setTimeout(() => saveNow(resolveCtx(ctxOrGetter), { silent: true }), 150);
      }
    }
  }

  // =========================================================================
  // 6. 시트 불러오기 & 새 시트 생성 모달 UI 제어
  // =========================================================================
  function buildSuggestedPairTitle(ctx) {
    const m = (ctx && ctx.state && ctx.state.ws && ctx.state.ws.meta) || {};
    if (String(m.shortTitle || '').trim()) return String(m.shortTitle).trim();
    const normMode = normalizeWorkspaceMode(m.mode);
    const firstItem = (Array.isArray(m.items) && m.items[0] && m.items[0].name)
      ? String(m.items[0].name).trim().slice(0, 12)
      : '';

    if (normMode === 'creative') {
      const area = inferCreativeAreaFromMeta(m);
      const areaLabel = area === 'club' ? '창체 동아리' : area === 'career' ? '창체 진로' : '창체 자율·자치';
      return [areaLabel, firstItem].filter(Boolean).join(' ').slice(0, 26);
    }
    if (normMode === 'behavior') {
      return ['행동특성', firstItem || '종합의견'].filter(Boolean).join(' ').slice(0, 26);
    }

    const subj = String(m.subject || '교과').trim();
    const dom = String(m.domain || '').trim();
    return [subj, dom || firstItem || '수행평가'].filter(Boolean).join(' ').slice(0, 26);
  }

  function updateCreatePairPreview(ctx) {
    const inp = $id('newPairTitleInput');
    const title = (inp && inp.value.trim()) || buildSuggestedPairTitle(ctx);
    const nextNo = syncState.nextPairNo || 1;
    const prevA = $id('createPairPreviewA');
    const prevB = $id('createPairPreviewB');
    if (prevA) prevA.textContent = `${nextNo}-A. ${title}`;
    if (prevB) prevB.textContent = `${nextNo}-B. ${title}`;
  }

  function openCreatePairModal(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    const modal = $id('createPairModal');
    if (!modal) return;
    if ($id('newPairTitleInput')) $id('newPairTitleInput').value = buildSuggestedPairTitle(ctx);
    if ($id('seedCurrentRowsChk')) $id('seedCurrentRowsChk').checked = true;
    updateCreatePairPreview(ctx);
    modal.classList.remove('hidden');
  }

  function updateCurrentLinkBanner() {
    const bar = $id('currentLinkInfoBar');
    const txt = $id('currentLinkInfoText');
    if (!bar || !txt) return;

    if (!syncState.sheetIdA) {
      bar.classList.add('hidden');
      return;
    }

    bar.classList.remove('hidden');
    const nameA = syncState.nameA || `시트 #${syncState.sheetIdA}`;
    const nameB = syncState.nameB || '결과 시트 자동 연동';
    const syncedHint = syncState.lastSyncedAt ? ` · 마지막 동기화: ${syncState.lastSyncedAt}` : '';
    txt.textContent = `[${nameA}] ↔ [${nameB}]${syncedHint}`;
  }

  async function fetchAndRenderSheetList(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    updateCurrentLinkBanner();

    const statusEl = $id('loadSheetStatusMsg');
    const pairsEl = $id('matchedPairsList');
    const selA = $id('manualSelectA');
    const selB = $id('manualSelectB');
    const allListEl = $id('allSheetsSchemaList');
    const spHintEl = $id('spreadsheetNameHint');

    if (statusEl) {
      statusEl.textContent = '🔄 구글 스프레드시트 탭 목록을 불러오는 중...';
      statusEl.className = 'p-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 font-semibold';
      statusEl.classList.remove('hidden');
    }

    const res = await listSheets(ctx);
    if (!res || !res.ok) {
      if (statusEl) {
        statusEl.textContent = `⚠️ ${(res && res.error) || '시트 목록을 불러오지 못했습니다.'}`;
        statusEl.className = 'p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold';
        statusEl.classList.remove('hidden');
      }
      if (pairsEl) pairsEl.innerHTML = '';
      if (selA) selA.innerHTML = '<option value="">시트 없음</option>';
      if (selB) selB.innerHTML = '<option value="">(자동 생성)</option>';
      if (allListEl) allListEl.innerHTML = '';
      return;
    }

    if (statusEl) statusEl.classList.add('hidden');
    if (spHintEl) {
      spHintEl.textContent = res.spreadsheetName ? `📄 ${res.spreadsheetName}` : '';
    }

    const allSheets = Array.isArray(res.sheets)
      ? res.sheets
      : (Array.isArray(res.allSheets) ? res.allSheets : []);
    let pairs = Array.isArray(res.pairs)
      ? res.pairs
      : (Array.isArray(res.matchedPairs) ? res.matchedPairs : []);

    if (!pairs.length && allSheets.length) {
      const aList = allSheets.filter((s) => (s.schemaType || s.type) === 'A');
      const bList = allSheets.filter((s) => (s.schemaType || s.type) === 'B');
      pairs = aList.map((a) => {
        const matchedB = bList.find((b) =>
          (a.pairNo && b.pairNo && Number(a.pairNo) === Number(b.pairNo)) ||
          (a.title && b.title && a.title === b.title)
        );
        return {
          pairNo: a.pairNo || null,
          title: a.title || a.name,
          sheetIdA: a.sheetId,
          nameA: a.name,
          sheetIdB: matchedB ? matchedB.sheetId : null,
          nameB: matchedB ? matchedB.name : '',
          rowCountA: a.rowCount || 0
        };
      });
    }

    if (pairsEl) {
      if (!pairs.length) {
        pairsEl.innerHTML = '<div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-500">감지된 평가 시트 페어가 없습니다. 상단의 <strong>[⚙️ 평가 설정·새 시트]</strong>로 새 시트를 만들거나 아래 자유 시트 연결을 이용해 주세요.</div>';
      } else {
        pairsEl.innerHTML = pairs.map((p) => {
          const isCurrent = Number(syncState.sheetIdA) === Number(p.sheetIdA);
          const cardCls = isCurrent
            ? 'border-emerald-300 bg-emerald-50/60'
            : 'border-slate-200 bg-white hover:border-indigo-300';
          const bLabel = p.nameB ? `↔ ${escapeHtml(p.nameB)}` : '(결과 시트 자동 생성)';
          const rowHint = typeof p.rowCountA === 'number' ? ` · ${p.rowCountA}명` : '';
          return `<div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border ${cardCls} transition">
            <div class="space-y-0.5 min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="font-extrabold text-slate-900 truncate">${escapeHtml(p.nameA || `시트 #${p.sheetIdA}`)}</span>
                <span class="text-[11px] font-bold text-slate-500">${bLabel}${rowHint}</span>
                ${isCurrent ? '<span class="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold">현재 연동 중</span>' : ''}
              </div>
            </div>
            <button type="button" data-sheet-a="${escapeHtml(p.sheetIdA)}" data-sheet-b="${escapeHtml(p.sheetIdB || '')}" class="btn-load-pair px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold shrink-0">📂 불러오기</button>
          </div>`;
        }).join('');
      }
    }

    const nonMetaSheets = allSheets.filter((s) => (s.schemaType || s.type) !== 'META' && s.name !== '_APP_META');
    const sheetsA = nonMetaSheets.filter((s) => (s.schemaType || s.type) === 'A');
    const sheetsB = nonMetaSheets.filter((s) => (s.schemaType || s.type) === 'B');
    const listForA = sheetsA.length ? sheetsA : nonMetaSheets;
    const listForB = sheetsB.length ? sheetsB : nonMetaSheets;

    if (selA) {
      selA.innerHTML = listForA.length
        ? listForA.map((s) => `<option value="${escapeHtml(s.sheetId)}">${escapeHtml(s.name)} (${s.rowCount || 0}행)</option>`).join('')
        : '<option value="">선택 가능한 A형 시트 없음</option>';
    }
    if (selB) {
      selB.innerHTML = '<option value="">(선택 안 함 · B형 결과 시트 자동 생성)</option>' +
        listForB.map((s) => `<option value="${escapeHtml(s.sheetId)}">${escapeHtml(s.name)} (${s.rowCount || 0}행)</option>`).join('');
    }

    if (allListEl) {
      if (!allSheets.length) {
        allListEl.innerHTML = '<div class="p-3 text-slate-400">표시할 시트 탭이 없습니다.</div>';
      } else {
        allListEl.innerHTML = allSheets.map((s) => {
          const st = s.schemaType || s.type || 'UNKNOWN';
          const badge = st === 'A'
            ? '<span class="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-extrabold">A형 · 입력 표</span>'
            : st === 'B'
              ? '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">B형 · 평가 결과</span>'
              : st === 'META' || s.name === '_APP_META'
                ? '<span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[10px] font-bold">숨김 메타</span>'
                : '<span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-bold">일반 탭</span>';
          return `<div class="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
            <span class="font-bold text-slate-800 truncate">${escapeHtml(s.name)}</span>
            <div class="flex items-center gap-2 shrink-0">
              <span class="text-slate-400 tabular-nums">${s.rowCount || 0}행</span>
              ${badge}
            </div>
          </div>`;
        }).join('');
      }
    }
  }

  function openLoadSheetModal(ctxOrGetter) {
    const ctx = resolveCtx(ctxOrGetter);
    const modal = $id('loadSheetModal');
    if (!modal) return;
    updateCurrentLinkBanner();
    if ($id('modalImportSyncCodeWrap')) $id('modalImportSyncCodeWrap').classList.add('hidden');
    modal.classList.remove('hidden');
    fetchAndRenderSheetList(ctx);
  }

  // =========================================================================
  // 7. 구글 스프레드시트 사이트 열기 & 다른 PC 원클릭 연동 공유·복원
  // =========================================================================
  function copyTextSafeLocal(text) {
    if (global.ApiIO && typeof global.ApiIO.copyTextSafe === 'function') {
      return global.ApiIO.copyTextSafe(text);
    }
    const ta = document.createElement('textarea');
    ta.value = String(text == null ? '' : text);
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) {
      ok = false;
    } finally {
      ta.remove();
    }
    return ok;
  }

  function encodeBase64Url(str) {
    const bytes = new TextEncoder().encode(String(str == null ? '' : str));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeBase64Url(b64url) {
    let b64 = String(b64url || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  function openGoogleSheetSite(ctx) {
    const rawUrl = resolveSpreadsheetUrl(ctx);
    if (!rawUrl) {
      const connBtn = $id('openConnModalBtn');
      if (connBtn) connBtn.click();
      setTimeout(() => {
        const inp = $id('connSpreadsheetUrlInput');
        if (inp) {
          inp.focus();
          inp.select();
        }
      }, 30);
      if (ctx && ctx.showToast) {
        ctx.showToast('📊 구글 스프레드시트 주소를 한 번 입력해 저장하시면 바로 새 탭으로 열립니다.', 'info');
      }
      return false;
    }

    let targetUrl = rawUrl;
    if (syncState.sheetIdA) {
      const baseWithoutHash = rawUrl.split('#')[0];
      targetUrl = `${baseWithoutHash}#gid=${syncState.sheetIdA}`;
    }

    const opened = global.open(targetUrl, '_blank', 'noopener,noreferrer');
    if (!opened && ctx && ctx.showToast) {
      ctx.showToast('팝업이 차단되었습니다. 브라우저 주소창 우측에서 팝업을 허용해 주세요.', 'warn');
      return false;
    }
    return true;
  }

  function buildCrossPcPayload(ctx) {
    const conn = (ctx && ctx.state && ctx.state.conn) || {};
    const gasUrl = String(conn.gasUrl || '').trim();
    if (!gasUrl) return null;

    return {
      v: 1,
      gasUrl,
      token: String(conn.token || '').trim(),
      spreadsheetUrl: resolveSpreadsheetUrl(ctx),
      sheetIdA: syncState.sheetIdA || null,
      sheetIdB: syncState.sheetIdB || null,
      pairNo: syncState.pairNo || null,
      title: syncState.title || ''
    };
  }

  function copyCrossPcShare(ctx, mode = 'link') {
    const payload = buildCrossPcPayload(ctx);
    if (!payload) {
      if (ctx && ctx.showToast) {
        ctx.showToast('먼저 [🔑 GAS·AI]에서 GAS 웹앱 URL을 입력해 주세요.', 'warn');
      }
      return false;
    }

    const encoded = encodeBase64Url(JSON.stringify(payload));
    if (mode === 'code') {
      const code = `ELEM-SYNC:${encoded}`;
      copyTextSafeLocal(code);
      if (ctx && ctx.showToast) {
        ctx.showToast('📋 다른 PC용 연동 코드(ELEM-SYNC:...)를 클립보드에 복사했습니다.', 'success');
      }
      return true;
    }

    const baseHref = String(global.location.href || '').split('#')[0];
    const shareUrl = `${baseHref}#sync=${encoded}`;
    copyTextSafeLocal(shareUrl);
    if (ctx && ctx.showToast) {
      const sheetHint = payload.sheetIdA ? ` (현재 시트 '${syncState.nameA || payload.title}' 포함)` : '';
      ctx.showToast(`🔗 다른 PC 원클릭 접속 링크를 복사했습니다${sheetHint}. 다른 컴퓨터 브라우저에 붙여넣어 열어 주세요.`, 'success');
    }
    return true;
  }

  function parseCrossPcSyncInput(rawInput) {
    let raw = String(rawInput || '').trim();
    if (!raw) return null;

    let tokenPart = '';
    const hashMatch = raw.match(/[#?&]sync=([A-Za-z0-9\-_]+)/);
    if (hashMatch) {
      tokenPart = hashMatch[1];
    } else if (raw.startsWith('ELEM-SYNC:')) {
      tokenPart = raw.slice('ELEM-SYNC:'.length).trim();
    } else if (/^[A-Za-z0-9\-_]{20,}$/.test(raw)) {
      tokenPart = raw;
    }

    if (!tokenPart) return null;
    try {
      const jsonStr = decodeBase64Url(tokenPart);
      const parsed = JSON.parse(jsonStr);
      if (!parsed || typeof parsed !== 'object' || !parsed.gasUrl) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  async function applyCrossPcSyncInput(ctx, rawInput, options = {}) {
    if (!ctx || !ctx.state || !ctx.state.conn) return false;
    const silentInvalid = Boolean(options.silentInvalid);
    const parsed = parseCrossPcSyncInput(rawInput);

    if (!parsed) {
      if (!silentInvalid && ctx.showToast) {
        ctx.showToast('올바른 연동 코드(ELEM-SYNC:...) 또는 접속 링크가 아닙니다.', 'error');
      }
      return false;
    }

    ctx.state.conn.gasUrl = String(parsed.gasUrl || '').trim();
    ctx.state.conn.token = String(parsed.token || '').trim();
    if (parsed.spreadsheetUrl) {
      const cleanUrl = String(parsed.spreadsheetUrl).trim();
      ctx.state.conn.spreadsheetUrl = cleanUrl;
      syncState.spreadsheetUrl = cleanUrl;
    }

    if ($id('connGasUrlInput')) $id('connGasUrlInput').value = ctx.state.conn.gasUrl;
    if ($id('connTokenInput')) $id('connTokenInput').value = ctx.state.conn.token;
    if ($id('connSpreadsheetUrlInput')) $id('connSpreadsheetUrlInput').value = syncState.spreadsheetUrl || '';

    if (typeof ctx.saveLocal === 'function') ctx.saveLocal();

    if ($id('connModal')) $id('connModal').classList.add('hidden');
    if ($id('loadSheetModal')) $id('loadSheetModal').classList.add('hidden');

    if (parsed.sheetIdA) {
      const res = await loadPair(ctx, {
        sheetIdA: Number(parsed.sheetIdA),
        sheetIdB: parsed.sheetIdB ? Number(parsed.sheetIdB) : null,
        autoCreateB: true
      });
      return Boolean(res && res.ok);
    }

    const pingRes = await ping(ctx, { silent: false });
    if (pingRes && pingRes.ok && ctx.showToast) {
      ctx.showToast('☁️ 다른 PC 시트 연동을 불러왔습니다. [📂 시트 불러오기]에서 시트를 선택해 주세요.', 'success');
    }
    return Boolean(pingRes && pingRes.ok);
  }

  function checkAndApplyUrlSyncHash(ctxOrGetter) {
    const hash = String(global.location.hash || '');
    const search = String(global.location.search || '');
    const combined = `${hash}&${search}`;
    if (!/[#?&]sync=([A-Za-z0-9\-_]+)/.test(combined)) return;

    const ctx = resolveCtx(ctxOrGetter);
    if (!ctx) return;

    try {
      if (global.history && typeof global.history.replaceState === 'function' && hash.includes('sync=')) {
        const cleanUrl = global.location.href.split('#')[0];
        global.history.replaceState(null, '', cleanUrl);
      }
    } catch (_) {}

    applyCrossPcSyncInput(ctx, combined, { silentInvalid: true });
  }

  function bindModalEvents(ctxOrGetter) {
    if (modalEventsBound) return;
    modalEventsBound = true;

    const on = (id, ev, fn) => {
      const el = $id(id);
      if (el) el.addEventListener(ev, fn);
    };

    on('openGoogleSheetSiteBtn', 'click', () => openGoogleSheetSite(resolveCtx(ctxOrGetter)));
    on('modalOpenGoogleSheetBtn', 'click', () => openGoogleSheetSite(resolveCtx(ctxOrGetter)));

    on('openConnModalBtn', 'click', () => {
      const ctx = resolveCtx(ctxOrGetter);
      const inp = $id('connSpreadsheetUrlInput');
      if (inp) inp.value = resolveSpreadsheetUrl(ctx);
      if ($id('importSyncCodeWrap')) $id('importSyncCodeWrap').classList.add('hidden');
    });

    const persistSpreadsheetUrlFromModal = () => {
      const ctx = resolveCtx(ctxOrGetter);
      const inp = $id('connSpreadsheetUrlInput');
      if (!ctx || !inp) return;
      const val = inp.value.trim();
      syncState.spreadsheetUrl = val;
      if (ctx.state && ctx.state.conn) {
        ctx.state.conn.spreadsheetUrl = val;
      }
      if (typeof ctx.saveLocal === 'function') ctx.saveLocal();
    };
    on('saveConnBtn', 'click', persistSpreadsheetUrlFromModal);
    on('testConnBtn', 'click', persistSpreadsheetUrlFromModal);

    on('copyCrossPcLinkBtn', 'click', () => copyCrossPcShare(resolveCtx(ctxOrGetter), 'link'));
    on('copySyncCodeBtn', 'click', () => copyCrossPcShare(resolveCtx(ctxOrGetter), 'code'));
    on('toggleImportSyncCodeBtn', 'click', () => {
      const wrap = $id('importSyncCodeWrap');
      if (!wrap) return;
      wrap.classList.toggle('hidden');
      if (!wrap.classList.contains('hidden') && $id('importSyncCodeInput')) {
        $id('importSyncCodeInput').value = '';
        $id('importSyncCodeInput').focus();
      }
    });
    on('applyImportSyncCodeBtn', 'click', () => {
      const inp = $id('importSyncCodeInput');
      applyCrossPcSyncInput(resolveCtx(ctxOrGetter), inp ? inp.value : '');
    });
    on('importSyncCodeInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyCrossPcSyncInput(resolveCtx(ctxOrGetter), e.target.value);
      }
    });

    on('modalCopyCrossPcLinkBtn', 'click', () => copyCrossPcShare(resolveCtx(ctxOrGetter), 'link'));
    on('modalCopySyncCodeBtn', 'click', () => copyCrossPcShare(resolveCtx(ctxOrGetter), 'code'));
    on('modalToggleSyncCodeBtn', 'click', () => {
      const wrap = $id('modalImportSyncCodeWrap');
      if (!wrap) return;
      wrap.classList.toggle('hidden');
      if (!wrap.classList.contains('hidden') && $id('modalImportSyncCodeInput')) {
        $id('modalImportSyncCodeInput').value = '';
        $id('modalImportSyncCodeInput').focus();
      }
    });
    on('modalApplySyncCodeBtn', 'click', () => {
      const inp = $id('modalImportSyncCodeInput');
      applyCrossPcSyncInput(resolveCtx(ctxOrGetter), inp ? inp.value : '');
    });
    on('modalImportSyncCodeInput', 'keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyCrossPcSyncInput(resolveCtx(ctxOrGetter), e.target.value);
      }
    });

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

    setTimeout(() => checkAndApplyUrlSyncHash(ctxOrGetter), 60);
  }

  global.SheetsSync = {
    getState,
    isLinked,
    exportLinkState,
    restoreLinkState,
    detachToLocal,
    refreshBadgeFromState,
    openGoogleSheetSite,
    copyCrossPcShare,
    applyCrossPcSyncInput,
    buildHeadersA,
    buildHeadersB,
    inferMetaFromHeadersA_,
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
