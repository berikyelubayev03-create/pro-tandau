// Сервермен байланыс және желіден тыс сақтау
export class ApiError extends Error {
  constructor(status, data) {
    super(data?.error || `HTTP ${status}`);
    this.status = status;
    this.data = data;
  }
}

async function request(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, { error: 'network' });
  }
  let data = null;
  try { data = await res.json(); } catch { /* бос жауап */ }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const api = {
  createSession: (payload) => request('POST', '/api/sessions', payload),
  getSession: (token) => request('GET', `/api/sessions/${token}`),
  saveAnswers: (token, answers, lang) => request('PUT', `/api/sessions/${token}/answers`, { answers, lang }),
  saveTopValues: (token, values) => request('PUT', `/api/sessions/${token}/top-values`, { values }),
  submit: (token, lang) => request('POST', `/api/sessions/${token}/submit`, { lang }),
  result: (token) => request('GET', `/api/sessions/${token}/result`),
  feedback: (token, rating) => request('POST', `/api/sessions/${token}/feedback`, { rating }),
  pdfUrl: (token, lang) => `/api/sessions/${token}/report.pdf?lang=${lang}`,
};

// ---- localStorage көмекшілері (қолжетімсіз болса да қате бермейді)
export const store = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* толы немесе жабық */ }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch { /* жоқ */ }
  },
};

/**
 * Жауаптарды автоматты сақтау: алдымен құрылғыға жазады, содан кейін серверге жібереді.
 * Желі болмаса, кезекте сақтап, кейін қайта жібереді.
 */
export class AnswerSync {
  constructor(token, getLang, onStatus) {
    this.token = token;
    this.getLang = getLang;
    this.onStatus = onStatus;
    this.key = `pt_pending_${token}`;
    this.pending = store.get(this.key, {});
    this.timer = null;
    this.inflight = null;
    this.retryDelay = 2000;
    this.onOnline = () => this.flush();
    window.addEventListener('online', this.onOnline);
    if (Object.keys(this.pending).length) this.schedule(100);
  }

  put(qid, value) {
    this.pending[qid] = value;
    store.set(this.key, this.pending);
    this.onStatus(navigator.onLine === false ? 'offline' : 'saving');
    this.schedule(400);
  }

  schedule(ms) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), ms);
  }

  async flush() {
    if (this.inflight) { await this.inflight; }
    const batch = { ...this.pending };
    if (!Object.keys(batch).length) { this.onStatus('saved'); return true; }
    this.inflight = (async () => {
      try {
        await api.saveAnswers(this.token, batch, this.getLang());
        for (const [k, v] of Object.entries(batch)) if (this.pending[k] === v) delete this.pending[k];
        store.set(this.key, this.pending);
        this.retryDelay = 2000;
        this.onStatus(Object.keys(this.pending).length ? 'saving' : 'saved');
        if (Object.keys(this.pending).length) this.schedule(200);
        return true;
      } catch (e) {
        if (e.status === 0 || e.status >= 500 || e.status === 429) {
          this.onStatus('offline');
          this.schedule(this.retryDelay);
          this.retryDelay = Math.min(this.retryDelay * 2, 30000);
        } else {
          this.onStatus('error');
        }
        return false;
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  hasPending() { return Object.keys(this.pending).length > 0; }

  destroy() {
    clearTimeout(this.timer);
    window.removeEventListener('online', this.onOnline);
  }
}
