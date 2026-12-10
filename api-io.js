/**
 * 초등 수행평가·창체·행발 올인원 AI 워크스페이스 - 통신·저장·입출력 인프라 모듈 (api-io.js)
 *
 * [역할]
 * - GAS 웹앱(Code.gs) 통신(callGasApi) 및 Gemini API Key 직접 호출·자동 폴백(callGeminiDirect)
 * - 브라우저 로컬 스토리지 상태 저장/복원(loadLocal / saveLocal, 시트 연동 상태 포함)
 * - 나이스 일괄 복사(copyNeisAll / copyTextSafe) 및 엑셀(.xlsx) 내보내기(exportExcel)
 * - 공통 유틸리티(nowKst, escapeHtml, calcNeisBytes, showToast) 단일 제공
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'ELEM_ASSESS_RULES_SPLIT_V1';

  const GEMINI_DIRECT_MODELS = Object.freeze([
    'gemini-flash-lite-latest',
    'gemini-3.5-flash-lite',
    'gemini-flash-latest'
  ]);

  const DEFAULT_SUBJECT_ITEMS = Object.freeze([
    { id: 'it_1', name: '듣기·말하기', category: '과정·기능' },
    { id: 'it_2', name: '읽기·쓰기', category: '지식·이해' }
  ]);

  const NON_EVAL_ITEM_NAMES = new Set([
    '번호', '이름', '학년', '반', '개별고정활동', '종합관찰메모',
    '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시',
    '자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명',
    '진로 흥미·특기', '진로 활동', '진로 역할·메모',
    '구체적 행동 사례', '성장·변화 유형', '성장·변화 메모'
  ]);

  // =========================================================================
  // 1. 공용 포맷·유틸리티 헬퍼
  // =========================================================================
  function nowKst() {
    try {
      return new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false });
    } catch (_) {
      return new Date().toLocaleString('ko-KR');
    }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * 나이스(NEIS) UTF-8 기준 바이트 계산 (ASCII 1B, 한글 등 멀티바이트 3B)
   */
  function calcNeisBytes(text) {
    const s = String(text || '');
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      bytes += code <= 0x7f ? 1 : 3;
    }
    return bytes;
  }

  function showToast(msg, type = 'info') {
    const box = document.getElementById('toastBox');
    if (!box) return;
    const cls = type === 'error' ? 'bg-rose-600 text-white'
      : type === 'warn' ? 'bg-amber-500 text-white'
      : type === 'success' ? 'bg-emerald-600 text-white'
      : 'bg-slate-800 text-white';
    const el = document.createElement('div');
    el.className = `px-3.5 py-2 rounded-xl text-xs font-bold shadow-lg ${cls}`;
    el.textContent = String(msg == null ? '' : msg);
    box.appendChild(el);
    setTimeout(() => {
      try { el.remove(); } catch (_) {}
    }, 2800);
  }

  /**
   * iFrame·로컬 파일 환경에서도 안정적으로 동작하는 클립보드 복사 유틸리티
   */
  function copyTextSafe(text) {
    const out = String(text == null ? '' : text);
    const ta = document.createElement('textarea');
    ta.value = out;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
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

  function isValidEvalItemName(name) {
    const s = String(name == null ? '' : name).trim();
    if (!s || NON_EVAL_ITEM_NAMES.has(s) || /동기화/.test(s)) return false;
    if (/_메모$/.test(s) || /^메모\(/.test(s)) return false;
    return true;
  }

  function sanitizeEvalItemsList(rawItems) {
    if (!Array.isArray(rawItems)) return [];
    const seen = new Set();
    return rawItems
      .map((it, idx) => {
        const obj = typeof it === 'string' ? { name: it } : (it || {});
        const name = String(obj.name == null ? '' : obj.name).trim();
        return {
          id: obj.id || `it_${idx + 1}`,
          name,
          category: obj.category || '지식·이해'
        };
      })
      .filter((it) => {
        if (!isValidEvalItemName(it.name) || seen.has(it.name)) return false;
        seen.add(it.name);
        return true;
      });
  }

  // =========================================================================
  // 2. 브라우저 로컬 스토리지 안전 저장 · 복원
  // =========================================================================
  function loadLocal(state, options = {}) {
    if (!state || typeof state !== 'object') return false;
    const key = options.storageKey || STORAGE_KEY;
    const sanitizeFn = typeof options.sanitizeEvalItemsList === 'function'
      ? options.sanitizeEvalItemsList
      : sanitizeEvalItemsList;

    try {
      const raw = localStorage.getItem(key);
      if (!raw) return false;
      const parsed = JSON.parse(raw);

      if (parsed.conn && typeof parsed.conn === 'object') {
        state.conn = { ...state.conn, ...parsed.conn };
      }
      if (parsed.ws && typeof parsed.ws === 'object') {
        state.ws = {
          ...state.ws,
          ...parsed.ws,
          meta: { ...state.ws.meta, ...(parsed.ws.meta || {}) }
        };
      }
      if (state.ws && state.ws.meta) {
        const cleanedItems = sanitizeFn(state.ws.meta.items);
        state.ws.meta.items = cleanedItems.length
          ? cleanedItems
          : DEFAULT_SUBJECT_ITEMS.map((it) => ({ ...it }));
      }
      if (typeof parsed.showGeneralMemoCol === 'boolean') {
        state.showGeneralMemoCol = parsed.showGeneralMemoCol;
      }
      if (['compact', 'normal', 'wide'].includes(parsed.rowDensity)) {
        state.rowDensity = parsed.rowDensity;
      }
      if (parsed.sheetLink && global.SheetsSync && typeof global.SheetsSync.restoreLinkState === 'function') {
        global.SheetsSync.restoreLinkState(parsed.sheetLink);
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function saveLocal(state, options = {}) {
    if (!state || typeof state !== 'object') return false;
    const key = options.storageKey || STORAGE_KEY;

    try {
      const payload = {
        conn: state.conn,
        ws: state.ws,
        showGeneralMemoCol: state.showGeneralMemoCol,
        rowDensity: state.rowDensity,
        sheetLink: (global.SheetsSync && typeof global.SheetsSync.exportLinkState === 'function')
          ? global.SheetsSync.exportLinkState()
          : null
      };
      localStorage.setItem(key, JSON.stringify(payload));
      return true;
    } catch (_) {
      return false;
    }
  }

  // =========================================================================
  // 3. Gemini API 직접 호출 및 GAS 웹앱 통신(자동 폴백 포함)
  // =========================================================================
  async function callGeminiDirect(apiKey, payload = {}) {
    const key = String(apiKey || '').trim();
    const prompt = String((payload && payload.prompt) || '').trim();
    if (!key) return { ok: false, error: 'Gemini API Key가 비어 있습니다.' };
    if (!prompt) return { ok: false, error: '프롬프트가 비어 있습니다.' };

    const body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: typeof payload.temperature === 'number' ? payload.temperature : 0.45
      }
    };
    if (payload.systemInstruction) {
      body.systemInstruction = { parts: [{ text: String(payload.systemInstruction) }] };
    }
    if (payload.responseMimeType) {
      body.generationConfig.responseMimeType = String(payload.responseMimeType);
    }

    let lastErr = '';
    for (let i = 0; i < GEMINI_DIRECT_MODELS.length; i++) {
      const model = GEMINI_DIRECT_MODELS[i];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const rawText = await res.text();

        if (res.ok) {
          try {
            const data = JSON.parse(rawText);
            const out = data && data.candidates && data.candidates[0] &&
              data.candidates[0].content && data.candidates[0].content.parts &&
              data.candidates[0].content.parts[0] && data.candidates[0].content.parts[0].text;
            if (out) return { ok: true, text: String(out).trim(), model };
            lastErr = `빈 응답 (${model})`;
          } catch (_) {
            lastErr = `응답 파싱 오류 (${model})`;
          }
        } else {
          lastErr = `Gemini API 오류 (${res.status}, ${model}): ${rawText.slice(0, 180)}`;
          // 404(모델 미지원), 429(요청 한도), 503(일시 과부하) 외에는 즉시 중단
          if (res.status !== 404 && res.status !== 429 && res.status !== 503) break;
        }
      } catch (err) {
        lastErr = `Gemini 네트워크 오류 (${model}): ${(err && err.message) ? err.message : String(err)}`;
      }
    }

    return { ok: false, error: lastErr || 'Gemini 직접 호출에 실패했습니다.' };
  }

  /**
   * GAS 웹앱 통신 및 AI 호출 시 직접 입력 Gemini API Key 자동 폴백
   */
  async function callGasApi(conn, action, payload = {}) {
    const safeConn = (conn && typeof conn === 'object') ? conn : {};
    const safePayload = (payload && typeof payload === 'object') ? payload : {};
    const gasUrl = String(safeConn.gasUrl || '').trim();
    const token = String(safeConn.token || '').trim();
    const apiKey = String(safeConn.apiKey || '').trim();
    const aiEngine = safeConn.aiEngine || 'gemini_gas';

    // 1) AI 호출 시 직접 입력 키 모드이거나 GAS URL이 비어 있으면 즉시 브라우저 직접 호출
    if (action === 'callGemini') {
      if (aiEngine === 'gemini_direct_key') {
        if (!apiKey) {
          return { ok: false, error: '직접 입력 Gemini API Key가 비어 있습니다. [🔑 GAS·AI]에서 입력해 주세요.' };
        }
        return await callGeminiDirect(apiKey, safePayload);
      }
      if (!gasUrl && apiKey) {
        return await callGeminiDirect(apiKey, safePayload);
      }
    }

    if (!gasUrl) {
      return { ok: false, error: 'GAS 웹앱 URL이 설정되지 않았습니다. [🔑 GAS·AI]에서 입력해 주세요.' };
    }

    try {
      const reqBody = {
        ...safePayload,
        action,
        token,
        payload: safePayload
      };

      const res = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(reqBody)
      });

      const rawText = await res.text();
      let data = null;
      try {
        data = JSON.parse(rawText);
      } catch (_) {
        data = {
          ok: false,
          error: `GAS 응답을 해석할 수 없습니다. (HTTP ${res.status})`
        };
      }

      if (!res.ok) {
        const errMsg = (data && data.error) || `GAS HTTP 오류 (${res.status})`;
        if (action === 'callGemini' && apiKey) {
          return await callGeminiDirect(apiKey, safePayload);
        }
        return { ok: false, error: errMsg };
      }

      // GAS 스크립트 속성에 키가 없거나 실패했을 때 직접 입력된 키가 있으면 자동 폴백
      if (action === 'callGemini' && (!data || !data.ok) && apiKey) {
        return await callGeminiDirect(apiKey, safePayload);
      }

      return data || { ok: false, error: 'GAS 응답이 비어 있습니다.' };
    } catch (err) {
      if (action === 'callGemini' && apiKey) {
        return await callGeminiDirect(apiKey, safePayload);
      }
      return {
        ok: false,
        error: `GAS 통신 오류: ${(err && err.message) ? err.message : String(err)}`
      };
    }
  }

  /**
   * app.js 등 상위 모듈에서 (action, payload) 시그니처로 바로 호출할 수 있는 래퍼 생성기
   */
  function createGasCaller(getConn) {
    return async function boundCallGasApi(action, payload = {}) {
      const conn = typeof getConn === 'function' ? getConn() : getConn;
      return await callGasApi(conn, action, payload);
    };
  }

  // =========================================================================
  // 4. 나이스(NEIS) 일괄 복사 & 엑셀(.xlsx) 내보내기
  // =========================================================================
  function copyNeisAll(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return false;
    if (typeof ctx.syncTab2RowsFromTab1 === 'function') {
      ctx.syncTab2RowsFromTab1();
    }
    const toast = typeof ctx.showToast === 'function' ? ctx.showToast : showToast;
    const rows = ctx.state.ws.tab2Rows || [];
    const lines = rows.map((r) =>
      String(r['최종 출력본(교사 수정)'] || r['AI 중간 결과값'] || '').trim()
    );
    copyTextSafe(lines.join('\n'));
    toast(`📋 나이스 일괄 복사용 문장 ${lines.length}줄을 클립보드에 복사했습니다.`, 'success');
    return true;
  }

  function exportExcel(ctx) {
    if (!ctx || !ctx.state || !ctx.state.ws) return false;
    const toast = typeof ctx.showToast === 'function' ? ctx.showToast : showToast;
    if (!global.XLSX) {
      toast('엑셀 내보내기 라이브러리를 불러오지 못했습니다.', 'error');
      return false;
    }

    try {
      if (typeof ctx.syncTab2RowsFromTab1 === 'function') {
        ctx.syncTab2RowsFromTab1();
      }
      const m = ctx.state.ws.meta || {};
      const sheetRows = (ctx.state.ws.tab2Rows || []).map((r) => ({
        '번호': r['번호'],
        '이름': r['이름'],
        '입력요약': r['입력요약'],
        'AI 중간 결과값': r['AI 중간 결과값'],
        '최종 출력본(교사 수정)': r['최종 출력본(교사 수정)'] || r['AI 중간 결과값'],
        '글자수': r['글자수'],
        '나이스 바이트': r['나이스 바이트'],
        '검증상태': (r._guardDetail && r._guardDetail.statusLabel) || ''
      }));

      const wb = global.XLSX.utils.book_new();
      const wsSheet = global.XLSX.utils.json_to_sheet(sheetRows);
      global.XLSX.utils.book_append_sheet(wb, wsSheet, '평가결과');

      const fname = `${m.grade || ''}학년_${m.subject || m.mode || '평가'}_결과.xlsx`.replace(/[\\/?*:"<>|]/g, '_');
      global.XLSX.writeFile(wb, fname);
      toast(`📊 '${fname}' 엑셀 파일을 다운로드했습니다.`, 'success');
      return true;
    } catch (err) {
      toast(`엑셀 생성 중 오류: ${(err && err.message) ? err.message : String(err)}`, 'error');
      return false;
    }
  }

  global.ApiIO = {
    STORAGE_KEY,
    NON_EVAL_ITEM_NAMES,
    nowKst,
    escapeHtml,
    calcNeisBytes,
    showToast,
    copyTextSafe,
    isValidEvalItemName,
    sanitizeEvalItemsList,
    loadLocal,
    saveLocal,
    callGeminiDirect,
    callGasApi,
    createGasCaller,
    copyNeisAll,
    exportExcel
  };
})(window);
