(function (global) {
  'use strict';

  const DEFAULT_MODE = 'safe';
  const DEFAULT_TIMEOUT_MS = 25000;
  const DEFAULT_MAX_RETRIES = 1;
  const DEFAULT_MAX_CONSECUTIVE_FAILURES = 2;
  const DEFAULT_BACKOFF_BASE_MS = 2500;
  const BACKOFF_JITTER_MS = 350;

  const PACING_MODES = Object.freeze({
    fast: Object.freeze({
      key: 'fast',
      label: '⚡ 빠름 (8명·0.8초)',
      shortLabel: '빠름',
      batchSize: 8,
      delayMs: 800
    }),
    safe: Object.freeze({
      key: 'safe',
      label: '🛡️ 안정 (3명·2.0초·권장)',
      shortLabel: '안정',
      batchSize: 3,
      delayMs: 2000
    }),
    ultra: Object.freeze({
      key: 'ultra',
      label: '🐢 초안정 (1명씩·3.0초)',
      shortLabel: '초안정',
      batchSize: 1,
      delayMs: 3000
    })
  });

  let runSeq = 0;
  let activeSession = null;

  function getModeConfig(modeKey) {
    const key = String(modeKey || '').trim();
    return PACING_MODES[key] || PACING_MODES[DEFAULT_MODE];
  }

  function getModeList() {
    return [PACING_MODES.fast, PACING_MODES.safe, PACING_MODES.ultra];
  }

  function isRunning() {
    return Boolean(activeSession && !activeSession.aborted && !activeSession.stale);
  }

  function wakeSession(session) {
    if (!session) return;
    session.timers.forEach((id) => clearTimeout(id));
    session.timers.clear();
    if (session.controllers) {
      const controllers = Array.from(session.controllers);
      session.controllers.clear();
      controllers.forEach((ctrl) => {
        try {
          if (ctrl && !ctrl.signal.aborted) ctrl.abort();
        } catch (_) {}
      });
    }
    const waiters = Array.from(session.abortWaiters);
    session.abortWaiters.clear();
    waiters.forEach((fn) => {
      try { fn(); } catch (_) {}
    });
  }

  function abort(reason = 'user') {
    if (!activeSession) return false;
    if (reason === 'epoch') activeSession.stale = true;
    else activeSession.aborted = true;
    wakeSession(activeSession);
    return true;
  }

  function safeCall(fn, arg) {
    if (typeof fn !== 'function') return;
    try { fn(arg); } catch (_) {}
  }

  function toFiniteInt(val, fallback, minVal) {
    if (val === undefined || val === null || val === '') return fallback;
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(minVal, Math.floor(n));
  }

  function sleepAbortable(ms, session, isValidFn) {
    const waitMs = Math.max(0, Math.round(Number(ms) || 0));
    if (session.aborted || session.stale || !isValidFn()) return Promise.resolve(false);
    if (waitMs === 0) return Promise.resolve(true);

    return new Promise((resolve) => {
      let settled = false;
      let timerId = null;
      const cleanup = () => {
        if (timerId !== null) {
          clearTimeout(timerId);
          session.timers.delete(timerId);
          timerId = null;
        }
        session.abortWaiters.delete(onAbort);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(false);
      };
      timerId = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(!session.aborted && !session.stale && isValidFn());
      }, waitMs);
      session.timers.add(timerId);
      session.abortWaiters.add(onAbort);
    });
  }

  async function waitWithCountdown(totalMs, session, isValidFn, onTick) {
    let remaining = Math.max(0, Math.round(Number(totalMs) || 0));
    while (remaining > 0) {
      if (session.aborted || session.stale || !isValidFn()) return false;
      safeCall(onTick, Math.max(1, Math.ceil(remaining / 1000)));
      const step = Math.min(1000, remaining);
      const ok = await sleepAbortable(step, session, isValidFn);
      if (!ok) return false;
      remaining -= step;
    }
    return !session.aborted && !session.stale && isValidFn();
  }

  function callWithTimeoutAndAbort(callFn, payload, timeoutMs, session) {
    if (session.aborted || session.stale) {
      return Promise.resolve({ ok: false, aborted: true, error: '사용자 중단' });
    }

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    if (controller) session.controllers.add(controller);

    return new Promise((resolve) => {
      let settled = false;
      let timerId = null;

      const finish = (result) => {
        if (settled) return;
        settled = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          session.timers.delete(timerId);
          timerId = null;
        }
        if (controller) session.controllers.delete(controller);
        session.abortWaiters.delete(onAbort);
        resolve(result);
      };

      const abortControllerSafe = () => {
        if (controller && !controller.signal.aborted) {
          try { controller.abort(); } catch (_) {}
        }
      };

      const onAbort = () => {
        abortControllerSafe();
        finish({ ok: false, aborted: true, error: '사용자 중단' });
      };

      timerId = setTimeout(() => {
        abortControllerSafe();
        const sec = Math.max(1, Math.round(timeoutMs / 1000));
        finish({ ok: false, timedOut: true, error: `응답 시간 초과 (${sec}초)` });
      }, timeoutMs);

      session.timers.add(timerId);
      session.abortWaiters.add(onAbort);

      let rawPromise;
      try {
        rawPromise = Promise.resolve(callFn(payload, controller ? { signal: controller.signal } : undefined));
      } catch (err) {
        finish({ ok: false, error: (err && err.message) || String(err) });
        return;
      }

      rawPromise.then(
        (res) => finish(res || { ok: false, error: 'AI 응답 없음' }),
        (err) => finish({ ok: false, error: (err && err.message) || String(err) })
      );
    });
  }

  function classifyApiError(res) {
    if (res && res.aborted) {
      return { kind: 'aborted', retryable: false, fatalAuth: false, label: '중단' };
    }
    if (res && res.timedOut) {
      return { kind: 'timeout', retryable: false, fatalAuth: false, label: '응답 시간 초과' };
    }

    const status = Number((res && (res.status || res.statusCode || res.code)) || 0);
    const rawErr = String((res && res.error) || '').trim();
    const lower = rawErr.toLowerCase();

    if (status === 401 || status === 403 || /\b(?:401|403)\b|api[_\s-]?key|unauthenticated|permission_denied|접근\s*토큰|인증/.test(lower)) {
      return { kind: 'auth', retryable: false, fatalAuth: true, label: '인증·키 오류' };
    }
    if (status === 400 || /\b400\b|invalid_argument/.test(lower)) {
      return { kind: 'bad_request', retryable: false, fatalAuth: false, label: '요청 형식 오류' };
    }
    if (status === 404 || /\b404\b/.test(lower)) {
      return { kind: 'not_found', retryable: false, fatalAuth: false, label: '모델·주소 없음(404)' };
    }
    if (status === 429 || /\b429\b|resource_exhausted|quota|rate[\s_-]?limit|too many requests|한도\s*초과/.test(lower)) {
      return { kind: 'rate_limit', retryable: true, fatalAuth: false, label: '호출 한도 초과(429)' };
    }
    if (status === 503 || /\b503\b|overloaded|unavailable|high demand|과부하|일시적/.test(lower)) {
      return { kind: 'overloaded', retryable: true, fatalAuth: false, label: '서버 과부하(503)' };
    }
    if (status === 500 || status === 502 || status === 504 || /\b(?:500|502|504)\b|bad gateway|gateway timeout|internal/.test(lower)) {
      return { kind: 'server', retryable: true, fatalAuth: false, label: `서버 일시 오류(${status || '5xx'})` };
    }
    if (/failed to fetch|networkerror|fetch failed|load failed|네트워크|econnreset|socket/.test(lower)) {
      return { kind: 'network', retryable: true, fatalAuth: false, label: '네트워크 오류' };
    }
    return { kind: 'unknown', retryable: false, fatalAuth: false, label: 'AI 응답 오류' };
  }

  function parseAiBatchResponse(res, batch) {
    if (!res || !res.ok || !res.text) {
      return { ok: false, reason: 'empty', results: [] };
    }
    const finishReason = res.finishReason || (res.candidates && res.candidates[0] && res.candidates[0].finishReason) || '';
    if (finishReason === 'MAX_TOKENS') {
      return { ok: false, reason: 'max_tokens', results: [] };
    }

    const cleaned = String(res.text).replace(/^`{3}(?:json)?\s*/i, '').replace(/\s*`{3}$/i, '').trim();
    if (!cleaned) {
      return { ok: false, reason: 'empty', results: [] };
    }

    let parsed = null;
    try {
      parsed = JSON.parse(cleaned);
    } catch (_) {
      const fObj = cleaned.indexOf('{');
      const lObj = cleaned.lastIndexOf('}');
      if (fObj !== -1 && lObj > fObj) {
        try { parsed = JSON.parse(cleaned.slice(fObj, lObj + 1)); } catch (__) {}
      }
      if (!parsed) {
        const fArr = cleaned.indexOf('[');
        const lArr = cleaned.lastIndexOf(']');
        if (fArr !== -1 && lArr > fArr) {
          try { parsed = JSON.parse(cleaned.slice(fArr, lArr + 1)); } catch (__) {}
        }
      }
    }

    const list = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.results) ? parsed.results : null);
    if (!list) {
      return { ok: false, reason: 'parse_error', results: [] };
    }

    const validItems = list.filter((it) => it && typeof it === 'object' && it.id !== undefined && it.id !== null && String(it.id).trim() !== '');
    if (list.length > 0 && validItems.length === 0) {
      return { ok: false, reason: 'invalid_schema', results: [] };
    }

    const safeBatch = Array.isArray(batch) ? batch : [];
    const batchIds = new Set(safeBatch.map((e) => String(e.rowId).trim()));
    if (validItems.length > 0 && !validItems.some((it) => batchIds.has(String(it.id).trim()))) {
      return { ok: false, reason: 'id_mismatch', results: [] };
    }

    return { ok: true, reason: '', results: validItems };
  }

  function markEntriesState(entries, aiFailed, aiAborted, aiError = '') {
    (Array.isArray(entries) ? entries : []).forEach((entry) => {
      entry.aiFailed = Boolean(aiFailed);
      entry.aiAborted = Boolean(aiAborted);
      entry.aiError = String(aiError || '');
    });
  }

  function buildSummaryOutput(ctx) {
    const {
      modeConfig, totalBatches, completedBatches, parseFailedBatches,
      timeoutBatches, missingIdStudents, failedStudents, abortedStudents,
      retryCount, circuitBroken, timeoutBroken, fatalAuthError, stopped, lastError, staleEpoch
    } = ctx;

    const pctDone = totalBatches > 0 ? Math.round((completedBatches / totalBatches) * 100) : 0;
    const hasPartialIssues = Boolean(
      parseFailedBatches > 0 || timeoutBatches > 0 || missingIdStudents > 0 ||
      circuitBroken || fatalAuthError || failedStudents > 0
    );
    const lateAbort = Boolean(stopped && !hasPartialIssues && abortedStudents === 0);

    if (staleEpoch) {
      return {
        ok: false, busy: false, staleEpoch: true, aborted: false, lateAbort: false,
        circuitBroken: false, timeoutBroken: false, fatalAuthError: false, hasPartialIssues: true,
        mode: modeConfig.key, modeConfig, totalBatches, completedBatches,
        parseFailedBatches, timeoutBatches, missingIdStudents, failedStudents,
        abortedStudents, retryCount, lastError: lastError || '시트 전환',
        summaryPct: pctDone, statusLabel: '', toastMessage: '', toastType: 'info'
      };
    }

    const reasons = [];
    if (timeoutBatches > 0) reasons.push(`응답 시간 초과 ${timeoutBatches}개 배치`);
    if (parseFailedBatches > 0) reasons.push(`응답 잘림·형식 오류 ${parseFailedBatches}개 배치`);
    if (missingIdStudents > 0) reasons.push(`학생 ID 누락 ${missingIdStudents}명`);
    if (abortedStudents > 0) reasons.push(`중단 미점검 ${abortedStudents}명`);
    if (fatalAuthError) reasons.push(lastError || '인증·API 키 오류');
    else if (timeoutBroken) reasons.push('중복 요청 방지를 위해 즉시 중단');
    else if (circuitBroken) reasons.push(`연속 실패 자동 중단 (${lastError || '서버 응답 불안정'})`);
    else if (failedStudents > 0 && timeoutBatches === 0 && parseFailedBatches === 0 && missingIdStudents === 0 && lastError) {
      reasons.push(lastError);
    }

    let statusLabel = '';
    let toastMessage = '';
    let toastType = 'success';
    const detail = reasons.join(' · ');

    if (hasPartialIssues) {
      const prefix = stopped
        ? '⏹️ 중단됨 · 일부 교정 누락'
        : fatalAuthError
          ? '🔐 인증·키 오류로 중단'
          : timeoutBroken
            ? '⏱️ 응답 시간 초과로 즉시 중단'
            : circuitBroken
              ? '🛑 연속 실패로 자동 차단'
              : '⚠️ 일부 교정 누락';
      statusLabel = `${prefix} (${modeConfig.shortLabel} · ${completedBatches}/${totalBatches} 배치 완료 · ${detail} · 규칙 결과 유지)`;
      toastMessage = `${prefix}(${detail}). 완료된 ${completedBatches}/${totalBatches} 배치와 규칙 점검 결과는 안전하게 유지됩니다.`;
      toastType = (fatalAuthError && completedBatches === 0) ? 'error' : 'warn';
    } else if (abortedStudents > 0) {
      statusLabel = `⏹️ 사용자 요청으로 중단됨 (${modeConfig.shortLabel} · ${completedBatches}/${totalBatches} 배치 완료 · 미점검 ${abortedStudents}명 · 규칙 결과 유지)`;
      toastMessage = `⏹️ AI 심층 교정을 중단했습니다. (완료 ${completedBatches}/${totalBatches} 배치 · 미점검 ${abortedStudents}명)`;
      toastType = 'info';
    } else {
      const lateHint = lateAbort ? ' (중단 요청 전 전체 완료)' : '';
      const retryHint = retryCount > 0 ? ` · 재시도 ${retryCount}회` : '';
      statusLabel = `✅ 심층 국어 교정 완료${lateHint} (${modeConfig.shortLabel} · ${completedBatches}/${totalBatches} 배치${retryHint})`;
      toastMessage = `✅ 심층 국어 교정 완료${lateHint} (${modeConfig.shortLabel} 모드${retryHint})`;
      toastType = 'success';
    }

    return {
      ok: !hasPartialIssues && abortedStudents === 0,
      busy: false,
      staleEpoch: false,
      aborted: stopped,
      lateAbort,
      circuitBroken,
      timeoutBroken: Boolean(timeoutBroken),
      fatalAuthError,
      hasPartialIssues,
      mode: modeConfig.key,
      modeConfig,
      totalBatches,
      completedBatches,
      parseFailedBatches,
      timeoutBatches,
      missingIdStudents,
      failedStudents,
      abortedStudents,
      retryCount,
      lastError,
      summaryPct: hasPartialIssues || abortedStudents > 0 ? pctDone : 100,
      statusLabel,
      toastMessage,
      toastType
    };
  }

  async function run(options = {}) {
    if (isRunning()) {
      return { ok: false, busy: true, error: '이미 국어 교정 작업이 진행 중입니다.' };
    }

    const core = options.core;
    const callApi = options.callApi;
    const targetEntries = Array.isArray(options.entries) ? options.entries : [];

    if (!core || typeof core.buildAiGrammarPrompt !== 'function' || typeof core.mergeLayerIssues !== 'function') {
      return { ok: false, busy: false, error: '핵심 교정 엔진(SpellCheckCore)을 찾을 수 없습니다.' };
    }
    if (typeof callApi !== 'function') {
      return { ok: false, busy: false, error: 'AI 통신 함수를 찾을 수 없습니다.' };
    }
    if (!targetEntries.length) {
      return { ok: false, busy: false, error: '검수할 대상 학생 문장이 없습니다.' };
    }

    const modeConfig = getModeConfig(options.mode);
    const timeoutMs = toFiniteInt(options.timeoutMs, DEFAULT_TIMEOUT_MS, 5000);
    const maxRetries = toFiniteInt(options.maxRetries, DEFAULT_MAX_RETRIES, 0);
    const maxConsecutiveFailures = toFiniteInt(options.maxConsecutiveFailures, DEFAULT_MAX_CONSECUTIVE_FAILURES, 1);
    const backoffBaseMs = toFiniteInt(options.backoffBaseMs, DEFAULT_BACKOFF_BASE_MS, 500);
    const ignoreSet = options.ignoreSet instanceof Set ? options.ignoreSet : new Set();
    const protectedNames = Array.isArray(options.protectedNames) ? options.protectedNames : [];
    const isEpochValid = typeof options.isEpochValid === 'function' ? options.isEpochValid : () => true;
    const onProgress = options.onProgress;
    const onBatchUpdate = options.onBatchUpdate;

    const batchSize = modeConfig.batchSize;
    const totalStudents = targetEntries.length;
    const totalBatches = Math.ceil(totalStudents / batchSize);

    const session = {
      runId: ++runSeq,
      aborted: false,
      stale: false,
      timers: new Set(),
      controllers: new Set(),
      abortWaiters: new Set()
    };
    activeSession = session;

    const isValid = () => {
      if (session.stale) return false;
      try {
        if (!isEpochValid()) {
          session.stale = true;
          return false;
        }
      } catch (_) {
        session.stale = true;
        return false;
      }
      return true;
    };

    targetEntries.forEach((e) => {
      e.aiFailed = false;
      e.aiAborted = false;
      e.aiError = '';
    });

    let completedBatches = 0;
    let parseFailedBatches = 0;
    let timeoutBatches = 0;
    let missingIdStudents = 0;
    let consecutiveFailures = 0;
    let retryCount = 0;
    let circuitBroken = false;
    let timeoutBroken = false;
    let fatalAuthError = false;
    let lastError = '';

    safeCall(onProgress, {
      pct: 5,
      label: `🔬 심층 국어 교정 준비 중... (${modeConfig.shortLabel} · 0/${totalStudents}명)`,
      phase: 'init',
      completedBatches: 0,
      totalBatches,
      doneStudents: 0,
      totalStudents
    });

    try {
      for (let b = 0; b < totalBatches; b++) {
        if (!isValid()) break;

        const startIdx = b * batchSize;
        const batch = targetEntries.slice(startIdx, startIdx + batchSize);
        const endNum = startIdx + batch.length;
        const basePct = Math.max(5, Math.round((startIdx / Math.max(1, totalStudents)) * 100));

        if (session.aborted) {
          markEntriesState(targetEntries.slice(startIdx), true, true, '사용자 중단');
          break;
        }

        safeCall(onProgress, {
          pct: basePct,
          label: `🔬 AI 심층 국어 교정 중... (${modeConfig.shortLabel} · 배치 ${b + 1}/${totalBatches} · ${startIdx + 1}~${endNum}/${totalStudents}명)`,
          phase: 'request',
          completedBatches,
          totalBatches,
          doneStudents: startIdx,
          totalStudents
        });

        const promptSpec = core.buildAiGrammarPrompt(batch, protectedNames);
        const payload = {
          systemInstruction: promptSpec.systemInstruction,
          prompt: promptSpec.prompt,
          responseMimeType: promptSpec.responseMimeType,
          temperature: promptSpec.temperature
        };

        let res = null;
        let errInfo = null;
        let abortedMidCall = false;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          if (!isValid()) break;
          if (session.aborted) {
            abortedMidCall = true;
            break;
          }

          res = await callWithTimeoutAndAbort(callApi, payload, timeoutMs, session);
          if (!isValid()) break;
          if (session.aborted || (res && res.aborted)) {
            abortedMidCall = true;
            break;
          }
          if (res && res.ok && res.text) {
            errInfo = null;
            break;
          }

          errInfo = classifyApiError(res);
          lastError = (res && res.error) || errInfo.label;

          if (!errInfo.retryable || attempt >= maxRetries) {
            break;
          }

          retryCount += 1;
          const jitter = Math.floor(Math.random() * BACKOFF_JITTER_MS);
          const backoffMs = (backoffBaseMs * Math.pow(2, attempt)) + jitter;
          const kept = await waitWithCountdown(backoffMs, session, isValid, (secLeft) => {
            safeCall(onProgress, {
              pct: basePct,
              label: `⏳ ${errInfo.label} · ${secLeft}초 후 재시도 (${attempt + 1}/${maxRetries}) · 배치 ${b + 1}/${totalBatches}`,
              phase: 'retry_wait',
              completedBatches,
              totalBatches,
              doneStudents: startIdx,
              totalStudents
            });
          });
          if (!kept) {
            abortedMidCall = session.aborted;
            break;
          }
        }

        if (!isValid()) break;
        if (abortedMidCall || session.aborted) {
          markEntriesState(targetEntries.slice(startIdx), true, true, '사용자 중단');
          break;
        }

        if (!res || !res.ok || !res.text) {
          const info = errInfo || classifyApiError(res);
          const msg = (res && res.error) || info.label;
          lastError = msg;

          if (info.kind === 'timeout') {
            timeoutBatches += 1;
            markEntriesState(batch, true, false, msg);
            consecutiveFailures += 1;
            safeCall(onBatchUpdate, { batchIndex: b, totalBatches, batch, ok: false });
            if (startIdx + batch.length < totalStudents) {
              timeoutBroken = true;
              circuitBroken = true;
              markEntriesState(targetEntries.slice(startIdx + batch.length), true, false, '앞 배치 응답 시간 초과로 중복 호출 방지 중단');
            }
            break;
          }

          markEntriesState(batch, true, false, msg);
          consecutiveFailures += 1;
          safeCall(onBatchUpdate, { batchIndex: b, totalBatches, batch, ok: false });

          if (info.fatalAuth) {
            fatalAuthError = true;
            circuitBroken = true;
            markEntriesState(targetEntries.slice(startIdx + batch.length), true, false, msg);
            break;
          }
          if (consecutiveFailures >= maxConsecutiveFailures) {
            circuitBroken = true;
            markEntriesState(targetEntries.slice(startIdx + batch.length), true, false, '연속 실패로 자동 중단됨');
            break;
          }
        } else {
          const parsed = parseAiBatchResponse(res, batch);
          if (!parsed.ok) {
            const parseLabel = parsed.reason === 'max_tokens' ? '응답 잘림(MAX_TOKENS)' : '응답 형식 오류';
            lastError = parseLabel;
            parseFailedBatches += 1;
            consecutiveFailures += 1;
            markEntriesState(batch, true, false, parseLabel);
            safeCall(onBatchUpdate, { batchIndex: b, totalBatches, batch, ok: false });

            if (consecutiveFailures >= maxConsecutiveFailures) {
              circuitBroken = true;
              markEntriesState(targetEntries.slice(startIdx + batch.length), true, false, '연속 실패로 자동 중단됨');
              break;
            }
          } else {
            const aiById = new Map();
            parsed.results.forEach((item) => {
              const idKey = String(item.id).trim();
              if (!idKey) return;
              const issList = Array.isArray(item.issues) ? item.issues : [];
              if (aiById.has(idKey)) aiById.set(idKey, aiById.get(idKey).concat(issList));
              else aiById.set(idKey, issList);
            });

            let missingInBatch = 0;
            batch.forEach((entry) => {
              const idKey = String(entry.rowId).trim();
              if (!aiById.has(idKey)) {
                entry.aiFailed = true;
                entry.aiAborted = false;
                entry.aiError = 'AI 응답에서 학생 ID 누락';
                missingInBatch += 1;
                return;
              }
              entry.aiFailed = false;
              entry.aiAborted = false;
              entry.aiError = '';
              entry.issues = core.mergeLayerIssues(entry.issues, aiById.get(idKey), entry.sourceText, ignoreSet);
            });

            if (missingInBatch > 0) missingIdStudents += missingInBatch;
            if (missingInBatch < batch.length) {
              completedBatches += 1;
              consecutiveFailures = 0;
            } else {
              consecutiveFailures += 1;
            }

            safeCall(onBatchUpdate, { batchIndex: b, totalBatches, batch, ok: true });

            if (consecutiveFailures >= maxConsecutiveFailures) {
              circuitBroken = true;
              markEntriesState(targetEntries.slice(startIdx + batch.length), true, false, '연속 실패로 자동 중단됨');
              break;
            }
          }
        }

        if (b < totalBatches - 1 && isValid() && !session.aborted) {
          const doneNow = Math.min(totalStudents, endNum);
          const donePct = Math.max(5, Math.round((doneNow / Math.max(1, totalStudents)) * 100));
          const secLabel = (modeConfig.delayMs / 1000).toFixed(1);
          safeCall(onProgress, {
            pct: donePct,
            label: `⏱️ ${doneNow}/${totalStudents}명 처리 완료 · ${secLabel}초 대기 후 다음 배치 (${b + 2}/${totalBatches})`,
            phase: 'pacing_wait',
            completedBatches,
            totalBatches,
            doneStudents: doneNow,
            totalStudents
          });
          const kept = await sleepAbortable(modeConfig.delayMs, session, isValid);
          if (!kept) {
            if (isValid() && session.aborted) {
              markEntriesState(targetEntries.slice(endNum), true, true, '사용자 중단');
            }
            break;
          }
        }
      }
    } finally {
      wakeSession(session);
      if (activeSession === session) activeSession = null;
    }

    const staleEpoch = Boolean(session.stale || !isValid());
    let failedStudents = 0;
    let abortedStudents = 0;
    if (!staleEpoch) {
      targetEntries.forEach((e) => {
        if (e.aiAborted) abortedStudents += 1;
        else if (e.aiFailed) failedStudents += 1;
      });
    }

    return buildSummaryOutput({
      modeConfig,
      totalBatches,
      completedBatches,
      parseFailedBatches,
      timeoutBatches,
      missingIdStudents,
      failedStudents,
      abortedStudents,
      retryCount,
      circuitBroken,
      timeoutBroken,
      fatalAuthError,
      stopped: Boolean(session.aborted),
      lastError,
      staleEpoch
    });
  }

  global.SpellCheckRunner = Object.freeze({
    DEFAULT_MODE,
    DEFAULT_TIMEOUT_MS,
    DEFAULT_MAX_RETRIES,
    DEFAULT_MAX_CONSECUTIVE_FAILURES,
    PACING_MODES,
    getModeConfig,
    getModeList,
    isRunning,
    abort,
    parseAiBatchResponse,
    classifyApiError,
    run
  });
})(window);
