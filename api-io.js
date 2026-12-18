(function (global) {
  'use strict';

  const STORAGE_KEY = 'ELEM_ASSESS_RULES_SPLIT_V1';
  const DEFAULT_DIRECT_TIMEOUT_MS = 35000;
  const DEFAULT_GAS_TIMEOUT_MS = 45000;
  const DEFAULT_GAS_MUTATION_TIMEOUT_MS = 90000;
  const DEFAULT_MODEL_SWITCH_DELAY_MS = 350;
  const MIN_MODEL_ATTEMPT_MS = 2500;

  const GEMINI_DIRECT_MODELS = Object.freeze([
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-flash-latest'
  ]);

  const DEFAULT_SUBJECT_ITEMS = Object.freeze([
    { id: 'it_1', name: '듣기·말하기', category: '과정·기능' },
    { id: 'it_2', name: '읽기·쓰기', category: '지식·이해' }
  ]);

  const NON_EVAL_ITEM_NAMES = new Set([
    '번호', '이름', '학년', '반',
    '개별고정활동', '개별고정활동_메모', '자동배정개수', '종합관찰메모',
    '최종동기화', '최종동기화일시', '최종 수정일시', '동기화일시',
    '자율·자치 활동', '자율·자치 참여도', '자율·자치 역할·메모', '동아리명',
    '진로 흥미·특기', '진로 활동', '진로 역할·메모',
    '구체적 행동 사례', '성장·변화 유형', '성장·변화 메모'
  ]);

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

  function calcNeisBytes(text) {
    const s = String(text || '');
    let bytes = 0;
    for (let i = 0; i < s.length; i++) {
      bytes += s.charCodeAt(i) <= 0x7f ? 1 : 3;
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
      if (!parsed || typeof parsed !== 'object') return false;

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

  function resolveTimeoutMs(rawVal, fallbackMs) {
    const n = Number(rawVal);
    if (!Number.isFinite(n) || n <= 0) return fallbackMs;
    return Math.max(1000, Math.floor(n));
  }

  function getDefaultGasTimeoutMs(action) {
    if (action === 'callGemini') return DEFAULT_DIRECT_TIMEOUT_MS;
    if (action === 'createPair' || action === 'savePair') return DEFAULT_GAS_MUTATION_TIMEOUT_MS;
    return DEFAULT_GAS_TIMEOUT_MS;
  }

  function createLinkedAbort(externalSignal, timeoutMs) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timedOut = false;
    let externallyAborted = Boolean(externalSignal && externalSignal.aborted);
    let timerId = null;

    const onExternalAbort = () => {
      externallyAborted = true;
      if (controller && !controller.signal.aborted) {
        try { controller.abort(); } catch (_) {}
      }
    };

    if (controller) {
      if (externallyAborted) {
        try { controller.abort(); } catch (_) {}
      } else if (externalSignal && typeof externalSignal.addEventListener === 'function') {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
      if (!externallyAborted && Number.isFinite(timeoutMs) && timeoutMs > 0) {
        timerId = setTimeout(() => {
          timedOut = true;
          if (!controller.signal.aborted) {
            try { controller.abort(); } catch (_) {}
          }
        }, timeoutMs);
      }
    }

    return {
      signal: controller ? controller.signal : undefined,
      isTimedOut: () => timedOut,
      isExternallyAborted: () => externallyAborted || Boolean(externalSignal && externalSignal.aborted),
      cleanup: () => {
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (externalSignal && typeof externalSignal.removeEventListener === 'function') {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
      }
    };
  }

  function sleepAbortable(ms, externalSignal) {
    const waitMs = Math.max(0, Math.round(Number(ms) || 0));
    if (externalSignal && externalSignal.aborted) return Promise.resolve(false);
    if (waitMs === 0) return Promise.resolve(true);

    return new Promise((resolve) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timerId);
        resolve(false);
      };
      const timerId = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (externalSignal && typeof externalSignal.removeEventListener === 'function') {
          externalSignal.removeEventListener('abort', onAbort);
        }
        resolve(!(externalSignal && externalSignal.aborted));
      }, waitMs);

      if (externalSignal && typeof externalSignal.addEventListener === 'function') {
        externalSignal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  function sanitizeApiErrorText(raw) {
    return String(raw || '')
      .replace(/key=[^&\s"']+/gi, 'key=***')
      .replace(/AIza[0-9A-Za-z_-]{16,}/g, 'AIza***')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);
  }

  function extractApiErrorMessage(rawText) {
    const raw = String(rawText || '');
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.error && parsed.error.message) {
        return sanitizeApiErrorText(parsed.error.message);
      }
    } catch (_) {}
    return sanitizeApiErrorText(raw);
  }

  function extractGeminiResponse(data) {
    const candidate = data && Array.isArray(data.candidates) ? data.candidates[0] : null;
    const finishReason = String((candidate && candidate.finishReason) || '').trim();
    const blockReason = String((data && data.promptFeedback && data.promptFeedback.blockReason) || '').trim();
    const parts = candidate && candidate.content && Array.isArray(candidate.content.parts)
      ? candidate.content.parts
      : [];
    const text = parts
      .filter((p) => p && !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();
    return { text, finishReason, blockReason };
  }

  function pickErrorPriority(status, finishReason) {
    const s = Number(status) || 0;
    if (s === 401 || s === 403 || s === 400) return 5;
    if (s === 429) return 4;
    if (s === 503) return 3;
    if (s >= 500 && s < 600) return 2;
    if (s === 404) return 1;
    if (finishReason === 'MAX_TOKENS') return 0.5;
    return 0;
  }

  function isTemperatureDeprecatedModel(model) {
    return /^gemini-(?:3\.(?:[5-9]|\d{2,})|[4-9]|\d{2,})(?:-|$)|flash-latest$/i.test(String(model || '').trim());
  }

  function buildDirectRequestBody(safePayload, prompt, model, disableTemperature) {
    const generationConfig = {};
    if (
      !disableTemperature &&
      typeof safePayload.temperature === 'number' &&
      Number.isFinite(safePayload.temperature) &&
      !isTemperatureDeprecatedModel(model)
    ) {
      generationConfig.temperature = safePayload.temperature;
    }
    if (safePayload.responseMimeType) {
      generationConfig.responseMimeType = String(safePayload.responseMimeType);
    }

    const body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }]
    };
    if (Object.keys(generationConfig).length > 0) {
      body.generationConfig = generationConfig;
    }
    if (safePayload.systemInstruction) {
      body.systemInstruction = { parts: [{ text: String(safePayload.systemInstruction) }] };
    }
    return body;
  }

  function isGasMissingKeyError(data) {
    if (!data || typeof data !== 'object') return false;
    const status = Number(data.status || data.statusCode || data.code || 0);
    if (status === 429 || status === 502 || status === 503 || status === 504) {
      return false;
    }
    const msg = String(data.error || data.message || '').trim();
    if (!msg) return false;
    if (/app[_\s-]?token|접근\s*토큰|권한|unauthorized|forbidden|\b429\b|\b503\b|quota|overloaded|한도\s*초과|과부하|invalid\s*api\s*key|api\s*key\s*not\s*valid|유효하지\s*않/i.test(msg)) {
      return false;
    }
    if (status === 401 || status === 403) {
      return /스크립트\s*속성|미설정|설정되지|설정되어\s*있지|등록되지|등록되어\s*있지|비어|누락|missing|not\s*found|not\s*set/i.test(msg) &&
        /gemini|api[_\s-]?key|api\s*키|키/i.test(msg);
    }
    return /(?:gemini[_\s-]?api[_\s-]?key|api[_\s-]?key|api\s*키|스크립트\s*속성).*(?:미설정|설정되지|설정되어\s*있지|등록되지|등록되어\s*있지|없|비어|누락|missing|not\s*found|not\s*set)|(?:키가|api[_\s-]?key가?)\s*(?:미설정|설정되지|설정되어\s*있지|등록되지|등록되어\s*있지|없|비어|누락)|지원하지\s*않는\s*(?:action|요청)/i.test(msg);
  }

  function resolveDirectModels(options = {}) {
    if (options.singleModel) return GEMINI_DIRECT_MODELS.slice(0, 1);
    const maxModels = Number(options.maxModels);
    if (Number.isFinite(maxModels) && maxModels > 0) {
      return GEMINI_DIRECT_MODELS.slice(0, Math.min(GEMINI_DIRECT_MODELS.length, Math.floor(maxModels)));
    }
    return GEMINI_DIRECT_MODELS;
  }

  async function callGeminiDirect(apiKey, payload = {}, options = {}) {
    const key = String(apiKey || '').trim();
    const safePayload = (payload && typeof payload === 'object') ? payload : {};
    const safeOptions = (options && typeof options === 'object') ? options : {};
    const prompt = String(safePayload.prompt || '').trim();
    const externalSignal = safeOptions.signal || null;

    if (externalSignal && externalSignal.aborted) {
      return { ok: false, aborted: true, error: '사용자 중단' };
    }
    if (!key) return { ok: false, status: 401, error: 'Gemini API Key가 비어 있습니다.' };
    if (!prompt) return { ok: false, status: 400, error: '프롬프트가 비어 있습니다.' };

    const timeoutMs = resolveTimeoutMs(safeOptions.timeoutMs, DEFAULT_DIRECT_TIMEOUT_MS);
    const switchDelayMs = Number.isFinite(Number(safeOptions.modelSwitchDelayMs)) && Number(safeOptions.modelSwitchDelayMs) >= 0
      ? Math.floor(Number(safeOptions.modelSwitchDelayMs))
      : DEFAULT_MODEL_SWITCH_DELAY_MS;
    const deadline = Date.now() + timeoutMs;
    const models = resolveDirectModels(safeOptions);

    let tempUnsupported = false;
    const retriedTempModels = new Set();
    let bestErr = null;

    const recordFailure = (status, error, extra = {}) => {
      const candidate = {
        ok: false,
        status: Number(status) || 0,
        error: String(error || 'Gemini 직접 호출에 실패했습니다.'),
        ...extra
      };
      if (!bestErr || pickErrorPriority(candidate.status, candidate.finishReason) > pickErrorPriority(bestErr.status, bestErr.finishReason)) {
        bestErr = candidate;
      }
    };

    for (let i = 0; i < models.length; i++) {
      if (externalSignal && externalSignal.aborted) {
        return { ok: false, aborted: true, error: '사용자 중단' };
      }

      const remainingMs = deadline - Date.now();
      if (remainingMs <= 500) {
        if (bestErr) return bestErr;
        const sec = Math.max(1, Math.round(timeoutMs / 1000));
        return { ok: false, timedOut: true, status: 504, error: `Gemini 응답 시간 초과 (${sec}초)` };
      }

      const model = models[i];
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const body = buildDirectRequestBody(safePayload, prompt, model, tempUnsupported);
      const sentTemp = Boolean(body.generationConfig && Object.prototype.hasOwnProperty.call(body.generationConfig, 'temperature'));
      const linked = createLinkedAbort(externalSignal, remainingMs);

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': key
          },
          body: JSON.stringify(body),
          signal: linked.signal
        });
        const rawText = await res.text();
        if (linked.isExternallyAborted()) {
          return { ok: false, aborted: true, error: '사용자 중단' };
        }

        if (res.ok) {
          let data = null;
          try {
            data = JSON.parse(rawText);
          } catch (_) {
            recordFailure(res.status, `응답 파싱 오류 (${model})`, { model });
            break;
          }

          const { text, finishReason, blockReason } = extractGeminiResponse(data);
          if (text) {
            return {
              ok: true,
              text,
              model,
              finishReason,
              status: res.status
            };
          }
          if (finishReason === 'MAX_TOKENS') {
            recordFailure(res.status, `응답이 토큰 한도(MAX_TOKENS)로 잘렸습니다 (${model})`, { model, finishReason });
            if (i < models.length - 1 && deadline - Date.now() >= MIN_MODEL_ATTEMPT_MS) {
              continue;
            }
            break;
          }
          if (blockReason || finishReason === 'SAFETY' || finishReason === 'RECITATION' || finishReason === 'PROHIBITED_CONTENT') {
            return {
              ok: false,
              status: res.status,
              model,
              finishReason: finishReason || blockReason,
              error: `Gemini 응답이 정책에 의해 차단되었습니다 (${blockReason || finishReason})`
            };
          }
          recordFailure(res.status, `빈 응답 (${model})`, { model, finishReason });
        } else {
          const detail = extractApiErrorMessage(rawText);
          if (sentTemp && res.status === 400 && /temperature/i.test(detail) && !retriedTempModels.has(model)) {
            retriedTempModels.add(model);
            tempUnsupported = true;
            if (deadline - Date.now() >= MIN_MODEL_ATTEMPT_MS) {
              i -= 1;
              continue;
            }
          }
          recordFailure(res.status, `Gemini API 오류 (${res.status}, ${model}): ${detail}`, { model });
          if (res.status !== 404 && res.status !== 429 && res.status !== 503 && res.status !== 500 && res.status !== 502 && res.status !== 504) {
            break;
          }
          if (i < models.length - 1 && res.status !== 404) {
            if (deadline - Date.now() - switchDelayMs < MIN_MODEL_ATTEMPT_MS) {
              break;
            }
            const kept = await sleepAbortable(switchDelayMs, externalSignal);
            if (!kept) {
              return { ok: false, aborted: true, error: '사용자 중단' };
            }
          }
        }
      } catch (err) {
        if (linked.isExternallyAborted()) {
          return { ok: false, aborted: true, error: '사용자 중단' };
        }
        if (linked.isTimedOut()) {
          if (bestErr && pickErrorPriority(bestErr.status, bestErr.finishReason) >= 3) {
            return bestErr;
          }
          const sec = Math.max(1, Math.round(timeoutMs / 1000));
          return {
            ok: false,
            timedOut: true,
            status: 504,
            error: `Gemini 응답 시간 초과 (${sec}초)`,
            ...(bestErr ? { previousError: bestErr.error } : {})
          };
        }
        const msg = sanitizeApiErrorText((err && err.message) ? err.message : String(err));
        recordFailure(0, `Gemini 네트워크 오류 (${model}): ${msg}`, { model });
        break;
      } finally {
        linked.cleanup();
      }
    }

    return bestErr || { ok: false, status: 0, error: 'Gemini 직접 호출에 실패했습니다.' };
  }

  async function callGasApi(conn, action, payload = {}, options = {}) {
    const safeConn = (conn && typeof conn === 'object') ? conn : {};
    const safePayload = (payload && typeof payload === 'object') ? payload : {};
    const safeOptions = (options && typeof options === 'object') ? options : {};
    const gasUrl = String(safeConn.gasUrl || '').trim();
    const token = String(safeConn.token || '').trim();
    const apiKey = String(safeConn.apiKey || '').trim();
    const aiEngine = safeConn.aiEngine || 'gemini_gas';
    const externalSignal = safeOptions.signal || null;

    if (externalSignal && externalSignal.aborted) {
      return { ok: false, aborted: true, error: '사용자 중단' };
    }

    if (action === 'callGemini') {
      if (aiEngine === 'gemini_neon_bridge') {
        return { ok: false, status: 400, error: 'Neon 브릿지 모드에서는 AI 자동 호출이 지원되지 않습니다.' };
      }
      if (aiEngine === 'gemini_direct_key') {
        if (!apiKey) {
          return { ok: false, status: 401, error: '직접 입력 Gemini API Key가 비어 있습니다. [🔑 GAS·AI]에서 입력해 주세요.' };
        }
        return await callGeminiDirect(apiKey, safePayload, safeOptions);
      }
      if (!gasUrl && apiKey) {
        return await callGeminiDirect(apiKey, safePayload, safeOptions);
      }
    }

    if (!gasUrl) {
      return { ok: false, status: 400, error: 'GAS 웹앱 URL이 설정되지 않았습니다. [🔑 GAS·AI]에서 입력해 주세요.' };
    }

    const timeoutMs = resolveTimeoutMs(safeOptions.timeoutMs, getDefaultGasTimeoutMs(action));
    const linked = createLinkedAbort(externalSignal, timeoutMs);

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
        body: JSON.stringify(reqBody),
        signal: linked.signal
      });

      const rawText = await res.text();
      if (linked.isExternallyAborted()) {
        return { ok: false, aborted: true, error: '사용자 중단' };
      }

      let data = null;
      try {
        data = JSON.parse(rawText);
      } catch (_) {
        data = {
          ok: false,
          status: res.status,
          error: `GAS 응답을 해석할 수 없습니다. (HTTP ${res.status})`
        };
      }

      if (!res.ok) {
        const errPayload = {
          ok: false,
          status: res.status,
          error: (data && data.error) || `GAS HTTP 오류 (${res.status})`
        };
        if (action === 'callGemini' && safeOptions.allowDirectFallback !== false && apiKey && isGasMissingKeyError(errPayload)) {
          return await callGeminiDirect(apiKey, safePayload, safeOptions);
        }
        return errPayload;
      }

      if (!data) {
        return { ok: false, status: res.status, error: 'GAS 응답이 비어 있습니다.' };
      }

      if (action === 'callGemini' && !data.ok) {
        if (safeOptions.allowDirectFallback !== false && apiKey && isGasMissingKeyError(data)) {
          return await callGeminiDirect(apiKey, safePayload, safeOptions);
        }
        const statusCode = Number(data.status || data.statusCode || data.code || 0);
        return statusCode ? { ...data, status: statusCode } : data;
      }

      return data;
    } catch (err) {
      if (linked.isExternallyAborted()) {
        return { ok: false, aborted: true, error: '사용자 중단' };
      }
      if (linked.isTimedOut()) {
        const sec = Math.max(1, Math.round(timeoutMs / 1000));
        return { ok: false, timedOut: true, status: 504, error: `GAS 응답 시간 초과 (${sec}초)` };
      }
      return {
        ok: false,
        status: 0,
        error: `GAS 통신 오류: ${sanitizeApiErrorText((err && err.message) ? err.message : String(err))}`
      };
    } finally {
      linked.cleanup();
    }
  }

  function createGasCaller(getConn) {
    return async function boundCallGasApi(action, payload = {}, options = {}) {
      const conn = typeof getConn === 'function' ? getConn() : getConn;
      return await callGasApi(conn, action, payload, options);
    };
  }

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
    GEMINI_DIRECT_MODELS,
    DEFAULT_DIRECT_TIMEOUT_MS,
    DEFAULT_GAS_TIMEOUT_MS,
    DEFAULT_GAS_MUTATION_TIMEOUT_MS,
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
