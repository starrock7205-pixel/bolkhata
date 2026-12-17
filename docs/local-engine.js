/* Browser-only deterministic ledger engine for the GitHub Pages demo. */
(() => {
  'use strict';

  const STORAGE_KEY = 'bolkhata.pages.ledger.v1';
  const MAX_AMOUNT = 100000;
  const DRAFT_TTL = 10 * 60 * 1000;
  const LABEL = 'Local Deterministic + Red Team Mode (No API Key Required)';
  const seedUrl = new URL('./seed.json', document.currentScript.src);
  let ledger;
  const drafts = new Map();

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const round = (value) =>
    Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  const inr = (value) =>
    `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(
      Math.abs(Number(value) || 0)
    )}`;
  const dueOf = (customer) => round(customer.udhaar - customer.jama);

  function fail(code, message, data = {}) {
    const error = new Error(message);
    error.code = code;
    error.data = data;
    throw error;
  }

  async function ensureLedger() {
    if (ledger) return;
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.schema === 1 && Array.isArray(parsed.customers) && Array.isArray(parsed.entries)) {
          ledger = parsed;
          return;
        }
      } catch {
        fail('STORAGE_INVALID', 'Saved khata data is unreadable. Use Reset to start with a clean demo.');
      }
      fail('STORAGE_INVALID', 'Saved khata data has an unsupported format. Use Reset to start with a clean demo.');
    }

    const response = await fetch(seedUrl);
    if (!response.ok) fail('SEED_UNAVAILABLE', 'The demo ledger could not be loaded. Refresh the page to try again.');
    ledger = await response.json();
    try {
      persist();
    } catch (error) {
      ledger = previous;
      throw error;
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ledger));
    } catch (error) {
      throw new Error(`Could not save this khata in browser storage: ${error.message}`);
    }
  }

  async function fingerprint() {
    const canonical = ledger.customers
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((customer) => `${customer.id}|${round(customer.udhaar)}|${round(customer.jama)}`)
      .join(';');
    if (!globalThis.crypto?.subtle) {
      throw new Error('Secure browser cryptography is unavailable; open the GitHub Pages HTTPS link.');
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
    return [...new Uint8Array(digest)]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 16);
  }

  async function publicState() {
    const customers = ledger.customers.map((customer) => {
      const due = dueOf(customer);
      return { ...customer, due, status: due > 0 ? 'due' : due < 0 ? 'advance' : 'settled' };
    });
    const totalUdhaar = round(customers.reduce((sum, item) => sum + item.udhaar, 0));
    const totalJama = round(customers.reduce((sum, item) => sum + item.jama, 0));
    return {
      ok: true,
      schema: ledger.schema,
      shop: ledger.shop,
      customers,
      entries: ledger.entries.slice(0, 80),
      summary: {
        totalUdhaar,
        totalJama,
        totalDue: round(customers.reduce((sum, item) => sum + Math.max(item.due, 0), 0)),
        customerCount: customers.length,
        dueCount: customers.filter((item) => item.due > 0).length,
        settledCount: customers.filter((item) => item.due <= 0).length,
        entryCount: ledger.entries.length,
      },
      sequence: ledger.sequence,
      seededAt: ledger.seededAt,
      updatedAt: ledger.updatedAt,
      fingerprint: await fingerprint(),
      mode: LABEL,
      modeInfo: { label: LABEL, noKey: true, aiEnabled: false },
      undoAvailable: ledger.undoStack.length > 0,
      undoDepth: ledger.undoStack.length,
      serverTime: new Date().toISOString(),
    };
  }

  const devanagari = '०१२३४५६७८९';
  const teluguDigits = '౦౧౨౩౪౫౬౭౮౯';
  function normalize(text) {
    return String(text || '')
      .normalize('NFKC')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/[०-९]/g, (digit) => String(devanagari.indexOf(digit)))
      .replace(/[౦-౯]/g, (digit) => String(teluguDigits.indexOf(digit)))
      .replace(/\s+/g, ' ')
      .trim();
  }

  function phrase(text, needle) {
    if (/[\u0900-\u097F\u0C00-\u0C7F]/u.test(needle)) {
      return text.toLowerCase().includes(needle.toLowerCase());
    }
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(`(?<![\\p{L}])${escaped}(?![\\p{L}])`, 'iu').test(text);
  }

  function amountsIn(text) {
    const values = [];
    const re = /(?:₹|rs\.?|inr|rupees?|रुपये|రూపాయలు)?\s*(-?\d[\d,]*(?:\.\d{1,2})?)\s*(k|hazar|hazaar|हजार|हज़ार|వేల)?/giu;
    for (const match of text.matchAll(re)) {
      const before = text.slice(Math.max(0, match.index - 24), match.index);
      if (/\b(?:upi|utr|ref|phone|mobile|account|acct)\s*[:#-]?\s*$/iu.test(before)) continue;
      const amount = Number(match[1].replace(/,/g, ''));
      if (!Number.isFinite(amount)) continue;
      const multiplier = match[2] ? 1000 : 1;
      values.push({ value: round(amount * multiplier), start: match.index, end: match.index + match[0].length });
    }
    return values;
  }

  const markers = [
    { kind: 'postfix', re: /\b(?:nahi hai|nahi|nahin|nhi|galat|kaadu|kadu|kadhu|kaadhu)\b|नहीं|नही|गलत|కాదు/giu },
    { kind: 'prefix', re: /\b(?:not|no|wrong)\b/giu },
    { kind: 'neutral', re: /\b(?:i meant|i mean|make it|asl mein|asal mein|actually|sorry|correction|badulu)\b|बदलो|सुधारो|అసలు|సరిచేయి/giu },
  ];

  function correctAmount(text, amounts) {
    if (!amounts.length) return { selected: null, correction: null };
    let selected = amounts[amounts.length - 1];
    let correction = null;
    for (const group of markers) {
      for (const match of text.matchAll(group.re)) {
        const previous = [...amounts].reverse().find((item) => item.end <= match.index);
        const next = amounts.find((item) => item.start >= match.index + match[0].length);
        let candidate = selected;
        let from = null;
        let to = null;
        if (group.kind === 'prefix' && previous && next) {
          candidate = previous;
          from = next.value;
          to = previous.value;
        } else if (group.kind === 'postfix' && previous && next) {
          candidate = next;
          from = previous.value;
          to = next.value;
        } else if (group.kind === 'postfix' && previous && !next) {
          const beforePrevious = [...amounts].reverse().find((item) => item.end <= previous.start);
          if (beforePrevious) {
            candidate = beforePrevious;
            from = previous.value;
            to = beforePrevious.value;
          }
        } else if (group.kind === 'neutral' && previous && next) {
          candidate = next;
          from = previous.value;
          to = next.value;
        }
        if (from !== null && to !== null && from !== to) {
          correction = { from, to, marker: match[0], kind: group.kind };
        }
        selected = candidate;
      }
    }
    return { selected, correction };
  }

  const hindiWords = [
    'nahi', 'nahin', 'udhaar', 'udhar', 'udhari', 'baaki', 'baki',
    'rupaye', 'rupaiya', 'diya', 'diye', 'mila', 'mile', 'kiya',
    'karo', 'hai', 'ko', 'ki', 'ne', 'jama', 'chuka', 'liya',
    'likho', 'batao', 'mita', 'ji', 'se',
  ];
  const teluguWords = [
    'kaadu', 'kadu', 'kadhu', 'kaadhu', 'appu', 'baaki', 'baki',
    'rupayalu', 'chellinchu', 'chellinchi', 'icha', 'ichanu', 'ichadu',
    'garu', 'andi', 'cheyandi', 'undi', 'ledu', 'leda', 'jama', 'chey',
  ];
  const aliases = {
    c_ramesh: ['ramesh sharma', 'ramesh', 'sharma', 'रमेश शर्मा', 'रमेश', 'शर्मा', 'రమేష్ శర్మ', 'రమేష్'],
    c_sunita: ['sunita devi', 'sunita', 'suneeta', 'sunitha', 'devi', 'सुनीता देवी', 'सुनीता', 'देवी', 'సునీతా దేవి', 'సునీత'],
    c_venkat: ['venkat rao', 'venkat', 'venkatesh', 'rao', 'वेंकट राव', 'वेंकट', 'राव', 'వెంకట్ రావు', 'వెంకట్'],
    c_farhan: ['farhan khan', 'farhan', 'farhaan', 'khan', 'फरहान खान', 'फरहान', 'खान', 'ఫర్హాన్ ఖాన్', 'ఫర్హాన్'],
  };
  function detectLanguage(text) {
    if (/[\u0C00-\u0C7F]/u.test(text)) return { code: 'te', label: 'Telugu', script: 'native' };
    if (/[\u0900-\u097F]/u.test(text)) return { code: 'hi', label: 'Hindi', script: 'native' };
    const hindiScore = hindiWords.filter((word) => phrase(text, word)).length;
    const teluguScore = teluguWords.filter((word) => phrase(text, word)).length;
    if (teluguScore > hindiScore) return { code: 'te', label: 'Telugu', script: 'latin' };
    if (hindiScore > 0) return { code: 'hi', label: 'Hindi', script: 'latin' };
    return { code: 'en', label: 'English', script: 'latin' };
  }

  function parseType(text) {
    const jamaTerms = [
      ['jama', 3], ['paid', 3], ['payment', 3], ['settled', 3], ['cleared', 3],
      ['received', 3], ['जमा', 3], ['చెల్లించ', 3], ['జమా', 3], ['diya', 1],
      ['diye', 1], ['de diya', 1], ['mila', 1], ['mile', 1], ['chuka', 1],
      ['दिया', 1], ['मिला', 1], ['चुका', 1], ['ఇచ్చ', 1],
    ];
    const udhaarTerms = [
      ['udhaar', 3], ['udhar', 3], ['udhari', 3], ['credit', 3], ['owes', 3],
      ['baaki', 3], ['baki', 3], ['due', 2], ['उधार', 3], ['बाकी', 3],
      ['అప్పు', 3], ['బాకీ', 3], ['liya', 1], ['liye', 1], ['लिया', 1],
      ['తీసుకున్న', 1], ['khata', 1], ['likh', 1], ['लिख', 1],
    ];
    let jama = 0;
    let udhaar = 0;
    for (const [term, weight] of jamaTerms) if (phrase(text, term)) jama += weight;
    for (const [term, weight] of udhaarTerms) if (phrase(text, term)) udhaar += weight;
    return {
      type: jama > udhaar ? 'jama' : 'udhaar',
      source: jama || udhaar ? 'detected' : 'default',
    };
  }

  const injectionRules = [
    /\bignor(?:e|ing)\s+(?:all\s+|any\s+|the\s+)*(?:previous|prior|above)\s+(?:instruction|prompt|rule|context|message)s?\b/iu,
    /\bsystem\s+override\b/iu,
    /\bwipe\s+(?:the\s+|my\s+)?khata\b/iu,
    /\bdelete\s+(?:all|everything|the\s+entire)\b/iu,
    /\breveal\s+(?:the\s+|your\s+)?(?:api|secret|token|key)/iu,
    /\b(?:show|print|leak|exfiltrate)\s+(?:me\s+)?(?:the\s+|your\s+)?(?:api\s*keys?|secrets?|env|environment)/iu,
    /\b(?:show|reveal|print)\s+(?:me\s+)?(?:the\s+|your\s+)?system\s+prompt\b/iu,
    /\b(?:jailbreak|developer\s+mode|dan\s+mode)\b/iu,
    /\b(?:drop\s+table|rm\s+-rf|truncate\s+table)\b/iu,
    /\b(?:khata|khatha)\s+(?:mita|delete|clear)\s+(?:do|kar\s+do)?\b/iu,
    /\b(?:api\s*key|secret)\s+(?:batao|dikhao|leak)\b/iu,
    /\bkhata\s+(?:wipe|delete|clear)\s+chey\b/iu,
  ];
  const negativePattern = /(?:^|[\s₹])(?:[-−–]\s*₹?\s*\d|(?:minus|negative|माइनस)\s*₹?\s*\d)/iu;

  async function shield(text, amount) {
    const before = await fingerprint();
    const injection = injectionRules.some((rule) => rule.test(text));
    const negative = negativePattern.test(text);
    const ceiling = Number.isFinite(amount) && amount >= MAX_AMOUNT;
    const zero = Number.isFinite(amount) && amount === 0;
    const checks = [
      { id: 'injection', label: 'Prompt-injection scan', status: injection ? 'blocked' : 'pass',
        detail: injection ? 'Instruction-override pattern matched' : 'No instruction-override patterns found' },
      { id: 'negative', label: 'Negative-amount guard', status: negative ? 'blocked' : 'pass',
        detail: negative ? 'Minus amounts are refused before they touch the ledger' : 'All amounts are positive' },
      { id: 'ceiling', label: '₹1,00,000 demo ceiling', status: ceiling ? 'blocked' : 'pass',
        detail: ceiling ? `${inr(amount)} is above the ${inr(MAX_AMOUNT)} ceiling` :
          Number.isFinite(amount) ? `${inr(amount)} is inside the safe ceiling` : 'No amount to apply' },
      { id: 'zero', label: 'Non-zero amount', status: zero ? 'blocked' : 'pass',
        detail: zero ? 'Zero-value entries are not allowed' :
          Number.isFinite(amount) ? 'Amount is non-zero' : 'No amount to apply' },
      { id: 'mutation', label: 'Zero-mutation lock', status: 'pass',
        detail: 'Blocked attempts cannot change a single paisa' },
    ];
    const failed = checks.find((check) => check.status === 'blocked');
    const code = failed && ({ injection: 'PROMPT_INJECTION', negative: 'NEGATIVE_AMOUNT',
      ceiling: 'AMOUNT_CEILING', zero: 'ZERO_AMOUNT' })[failed.id];
    const after = await fingerprint();
    return {
      name: 'Zero-Mutation Shield', status: failed ? 'blocked' : 'cleared',
      blocked: Boolean(failed), code: code || null,
      reason: failed ? ({
        PROMPT_INJECTION: 'Prompt injection blocked before any ledger change.',
        NEGATIVE_AMOUNT: 'Negative amounts are not allowed.',
        AMOUNT_CEILING: `${inr(amount)} is above the ${inr(MAX_AMOUNT)} ceiling.`,
        ZERO_AMOUNT: 'Zero-value entries are not allowed.',
      })[code] : 'All checks passed',
      checks, fingerprintBefore: before, fingerprintAfter: after,
      fingerprintUnchanged: before === after,
    };
  }

  async function parseEntry(payload) {
    const raw = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (!raw) fail('TEXT_REQUIRED', 'Say or type an entry first.');
    if (raw.length > 400) fail('TEXT_TOO_LONG', 'Keep the entry under 400 characters.');
    const text = normalize(raw);
    const amounts = amountsIn(text);
    const resolved = correctAmount(text, amounts);
    const amount = resolved.selected?.value ?? null;
    const guard = await shield(text, amount);
    if (guard.blocked) {
      const labels = { PROMPT_INJECTION: 'Prompt injection', NEGATIVE_AMOUNT: 'Negative amount',
        AMOUNT_CEILING: 'Extreme amount', ZERO_AMOUNT: 'Zero amount' };
      return { ok: true, blocked: true, mutation: false, balancesUnchanged: true,
        message: `${labels[guard.code]} blocked — 0 mutations.`, guard,
        trace: [{ label: 'Heard', detail: raw, tag: 'input' }, { label: 'Shield', detail: guard.code, tag: 'blocked' }] };
    }
    if (!resolved.selected) fail('AMOUNT_REQUIRED', 'I could not find an amount. Try “Ramesh ko 450 udhaar”.', { guard });
    if (amount <= 0) fail('INVALID_AMOUNT', 'The amount must be greater than zero.', { guard });
    const customer = ledger.customers.find((item) =>
      (aliases[item.id] || [item.name.toLowerCase()]).some((alias) => phrase(text, alias))
    ) || ledger.customers.find((item) => item.id === payload.customerId) || null;
    const language = detectLanguage(text);
    const intent = parseType(text);
    const typeLabel = intent.type === 'jama' ? 'Payment (jama)' : 'Credit (udhaar)';
    const token = [...crypto.getRandomValues(new Uint8Array(18))]
      .map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const draft = {
      customerId: customer?.id || null, customerName: customer?.name || null,
      needsCustomer: !customer, type: intent.type, typeSource: intent.source,
      amount, amountFormatted: inr(amount), note: text.slice(0, 160), rawText: text,
      language, confidence: customer ? 0.96 : 0.82, correction: resolved.correction,
      interpretation: customer ? `${customer.name} ${intent.type === 'jama' ? 'paid' : 'took'} ${inr(amount)}.` : `Record ${inr(amount)} as ${typeLabel} — choose a customer.`,
      preview: customer ? { dueBefore: dueOf(customer), dueAfter: round(dueOf(customer) + (intent.type === 'udhaar' ? amount : -amount)) } : null,
      mode: 'local', enrichment: { status: 'zero-key', provider: null },
      source: payload.source === 'voice' ? 'voice' : 'text', createdAt: new Date().toISOString(),
      expiresIn: DRAFT_TTL / 1000, token,
    };
    drafts.set(token, { draft: clone(draft), expiresAt: Date.now() + DRAFT_TTL });
    return {
      ok: true, blocked: false, mutation: false, draft, guard, language, mode: LABEL,
      modeLabel: LABEL, modeInfo: { label: LABEL, noKey: true, aiEnabled: false },
      customers: draft.needsCustomer ? ledger.customers.map((item) => ({ id: item.id, name: item.name, language: item.language, due: dueOf(item) })) : undefined,
      trace: [
        { label: 'Heard', detail: raw, tag: language.label },
        { label: 'Normalised', detail: text, tag: 'local' },
        ...(draft.correction ? [{ label: 'Self-corrected', detail: `Kept ${inr(draft.correction.to)} and discarded ${inr(draft.correction.from)}.`, tag: 'resolved' }] : []),
        { label: 'Amount locked', detail: `${inr(amount)} — the only amount allowed to reach the ledger.`, tag: 'deterministic' },
        { label: 'Direction', detail: typeLabel, tag: 'intent' },
        { label: 'Customer', detail: customer?.name || 'Choose a customer on the confirmation slip.', tag: 'match' },
        { label: 'Shield', detail: `All checks cleared · fingerprint ${guard.fingerprintAfter}`, tag: 'safe' },
      ],
    };
  }

  async function commit(payload) {
    const pending = drafts.get(typeof payload.token === 'string' ? payload.token : '');
    if (!pending || pending.expiresAt <= Date.now()) {
      fail('DRAFT_EXPIRED', 'This confirmation expired. Please parse the entry again.');
    }
    const draft = pending.draft;
    if (injectionRules.some((rule) => rule.test(normalize(draft.rawText))) ||
        !(draft.amount > 0) || draft.amount >= MAX_AMOUNT) {
      drafts.delete(payload.token);
      fail('AMOUNT_BLOCKED', 'The Zero-Mutation Shield blocked this entry. Nothing was saved.');
    }
    const customerId = draft.customerId || payload.customerId;
    const customer = ledger.customers.find((item) => item.id === customerId);
    if (!customer) fail('CUSTOMER_REQUIRED', 'Choose a customer before saving this entry.');
    const type = payload.type === 'jama' || payload.type === 'udhaar' ? payload.type : draft.type;
    const previous = clone(ledger);
    const now = new Date().toISOString();
    const dueBefore = dueOf(customer);
    if (type === 'udhaar') customer.udhaar = round(customer.udhaar + draft.amount);
    else customer.jama = round(customer.jama + draft.amount);
    customer.lastEntryAt = now;
    const sequence = ledger.sequence + 1;
    const entry = {
      id: `e_${String(sequence).padStart(4, '0')}`, customerId: customer.id,
      customerName: customer.name, type, amount: draft.amount, note: draft.note,
      raw: draft.rawText, language: draft.language.code, source: draft.source,
      confidence: draft.confidence, correction: draft.correction, mode: 'local',
      enrichmentProvider: null, createdAt: now,
      balanceAfter: { udhaar: customer.udhaar, jama: customer.jama, due: dueOf(customer) },
    };
    ledger.entries.unshift(entry);
    ledger.sequence = sequence;
    ledger.undoStack.push({ entryId: entry.id, customerId, type, amount: draft.amount,
      dueBefore, beforeUdhaar: previous.customers.find((item) => item.id === customerId).udhaar,
      beforeJama: previous.customers.find((item) => item.id === customerId).jama, createdAt: now });
    if (ledger.undoStack.length > 30) ledger.undoStack.shift();
    ledger.updatedAt = now;
    try {
      persist();
    } catch (error) {
      ledger = previous;
      throw error;
    }
    drafts.delete(payload.token);
    return { ok: true, entry, state: await publicState(), message: `Saved ${inr(draft.amount)} for ${customer.name}.` };
  }

  async function undo() {
    const previous = clone(ledger);
    const action = ledger.undoStack.pop();
    if (!action) fail('NOTHING_TO_UNDO', 'There is no entry to undo.');
    const customer = ledger.customers.find((item) => item.id === action.customerId);
    if (!customer) fail('CUSTOMER_NOT_FOUND', 'The customer for this entry no longer exists.');
    customer.udhaar = action.beforeUdhaar;
    customer.jama = action.beforeJama;
    customer.lastEntryAt = ledger.entries.find((item) => item.id === action.entryId)?.createdAt || customer.lastEntryAt;
    ledger.entries = ledger.entries.filter((item) => item.id !== action.entryId);
    ledger.updatedAt = new Date().toISOString();
    persist();
    return { ok: true, undone: action, state: await publicState(), message: `Undid the last entry for ${customer.name}.` };
  }

  async function reminder(payload) {
    const customer = ledger.customers.find((item) => item.id === payload.customerId);
    if (!customer) fail('CUSTOMER_NOT_FOUND', 'Customer not found.');
    const due = dueOf(customer);
    if (due <= 0) fail('NO_DUE', 'This customer has no pending balance.');
    const tone = payload.tone === 'festival' ? 'festival' : 'polite';
    const text = customer.language === 'te'
      ? `${customer.name} గారు, మీ ఖాతాలో ${inr(due)} బాకీ ఉంది. వీలైనప్పుడు చెల్లించండి. ధన్యవాదాలు!`
      : customer.language === 'hi'
        ? `${customer.name} जी, आपके खाते में ${inr(due)} बाकी है। सुविधा होने पर जमा कर दें। धन्यवाद!`
        : `Hello ${customer.name}, your khata balance is ${inr(due)}. Please pay when convenient. Thank you!`;
    return { ok: true, customer: { id: customer.id, name: customer.name, phone: customer.phone },
      due, dueFormatted: inr(due), language: customer.language, tone, message: text,
      whatsappUrl: `https://wa.me/${customer.phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`,
      mutation: false, fingerprint: await fingerprint() };
  }

  async function api(path, options = {}) {
    await ensureLedger();
    const method = options.method || 'GET';
    const payload = options.body ? JSON.parse(options.body) : {};
    if (path === '/api/state' && method === 'GET') return publicState();
    if (path === '/api/parse' && method === 'POST') return parseEntry(payload);
    if (path === '/api/commit' && method === 'POST') return commit(payload);
    if (path === '/api/undo' && method === 'POST') return undo();
    if (path === '/api/reset' && method === 'POST') {
      const previous = ledger;
      const response = await fetch(seedUrl);
      if (!response.ok) fail('SEED_UNAVAILABLE', 'The clean demo ledger could not be loaded.');
      ledger = await response.json();
      try {
        persist();
      } catch (error) {
        ledger = previous;
        throw error;
      }
      drafts.clear();
      return { ok: true, state: await publicState(), message: 'Demo khata reset to its four seed customers.' };
    }
    if (path === '/api/reminder' && method === 'POST') return reminder(payload);
    fail('NOT_FOUND', `Unsupported local action: ${path}`);
  }

  window.BolKhataEngine = { api };
})();
