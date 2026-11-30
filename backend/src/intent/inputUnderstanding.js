// One local interpretation pass. Proposals contain exact source clauses, not
// rewritten instructions, tool arguments, or execution permissions.
const { isScreenRequest } = require('../../../shared/screenIntent');
const { parseVisualWordle } = require('../../../shared/visualWordleIntent');
const KINDS = ['chat', 'request', 'clarify'];
const DOMAINS = ['general', 'screen', 'wordle', 'tools', 'devices', 'fantasyFacts'];
const ACTIONS = ['none', 'inspect', 'start', 'read', 'reject', 'stop', 'execute'];
const schema = { type: 'object', additionalProperties: false, required: ['wholeMessage', 'clauses'], properties: {
    wholeMessage: { type: 'boolean' },
    clauses: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', additionalProperties: false,
        required: ['text', 'kind', 'domain', 'action', 'confidence', 'target'], properties: {
            text: { type: 'string' }, kind: { enum: KINDS }, domain: { enum: DOMAINS }, action: { enum: ACTIONS },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
            reference: { enum: ['none', 'wordCount', 'calculate', 'numeric'] },
            deviceQuery: { type: 'object', additionalProperties: false, required: ['scope', 'topic', 'name'], properties: {
                scope: { enum: ['current', 'all', 'named'] },
                topic: { enum: ['status', 'capabilities', 'microphone', 'displays', 'details'] },
                name: { type: 'string' },
            } },
            target: { type: 'object', additionalProperties: false, required: ['relative', 'monitor'], properties: {
                relative: { enum: ['default', 'current', 'other', 'numbered', 'ambiguous'] },
                monitor: { type: 'integer', minimum: 0, maximum: 100 },
            } },
        } } },
} };
function outputSchema(context) {
    const reference = context.conversation?.lastTask?.numericRequests?.length;
    const required = ['route', 'confidence', 'target', 'deviceQuery', ...(reference ? ['reference'] : [])];
    const target = { anyOf: [
        { type: 'object', additionalProperties: false, required: ['relative', 'monitor'], properties: {
            relative: { enum: ['default', 'current', 'other', 'ambiguous'] }, monitor: { const: 0 } } },
        { type: 'object', additionalProperties: false, required: ['relative', 'monitor'], properties: {
            relative: { const: 'numbered' }, monitor: { type: 'integer', minimum: 1, maximum: 100 } } }
    ] };
    const fixedTarget = { type: 'object', additionalProperties: false, required: ['relative', 'monitor'],
        properties: { relative: { const: 'default' }, monitor: { const: 0 } } };
    const branch = (routes, capture, deviceQuery, numeric = false) => ({ type: 'object', additionalProperties: false, required,
        properties: { route: { enum: routes }, confidence: { type: 'number', minimum: 0, maximum: 1 },
            target: capture ? target : fixedTarget, deviceQuery,
            ...(reference ? { reference: numeric ? schema.properties.clauses.items.properties.reference : { const: 'none' } } : {}) } });
    const query = (scope, named = false) => ({ type: 'object', additionalProperties: false,
        required: ['name', 'scope', 'topic'], properties: {
            name: named ? { type: 'string', minLength: 1, maxLength: 80 } : { const: '' },
            scope: { const: scope },
            topic: { enum: scope === 'host' ? ['status'] : ['status', 'capabilities', 'microphone', 'displays', 'details'] } } });
    // Encode cross-field invariants in the generation grammar, not just in
    // post-generation validation. No devices/null or all/named combination.
    return { required, anyOf: [
        branch(['chat', 'clarify', 'fantasy_roster', 'fantasy_scoring', 'fantasy_lineup_rules'], false, { type: 'null' }),
        branch(['wordle_reject'], false, { type: 'null' }),
        branch(['tools'], false, { type: 'null' }, true),
        branch(['screen', 'wordle_start', 'wordle_read', 'wordle_stop'], true, { type: 'null' }),
        branch(['backend_host'], false, query('host')),
        ...['current', 'all', 'named'].map(scope => branch(['device_' + scope], false, query(scope, scope === 'named')))
    ] };
}
function decode(message, value) {
    if (!value?.route) return value; // Existing callers/fixtures retain the clause contract.
    const routes = { chat: ['chat','general','none'], clarify: ['clarify','general','none'], tools: ['request','tools','execute'],
        screen: ['request','screen','inspect'], devices: ['request','devices','read'], backend_host: ['request','devices','read'],
        device_current: ['request','devices','read'], device_all: ['request','devices','read'], device_named: ['request','devices','read'],
        fantasy_roster: ['request','fantasyFacts','read'], fantasy_scoring: ['request','fantasyFacts','read'], fantasy_lineup_rules: ['request','fantasyFacts','read'],
        wordle_reject: ['request','wordle','reject'], wordle_start: ['request','wordle','start'], wordle_read: ['request','wordle','read'], wordle_stop: ['request','wordle','stop'] };
    const route = routes[value.route];
    if (!route) throw new Error('Invalid route');
    const [kind, domain, action] = route;
    if (domain === 'devices' && !value.deviceQuery) throw new Error('Device route requires scope and topic');
    const deviceScope = { device_current: 'current', device_all: 'all', device_named: 'named', backend_host: 'host' }[value.route];
    if (deviceScope && value.deviceQuery.scope !== deviceScope) throw new Error('Device scope must match the chosen route');
    return { wholeMessage: true, clauses: [{ text: message, kind, domain, action, confidence: value.confidence,
        target: ['screen', 'wordle'].includes(domain) ? value.target : { relative: 'default', monitor: 0 }, ...(domain === 'fantasyFacts' ? { factView: ({ fantasy_roster: 'roster', fantasy_scoring: 'scoring', fantasy_lineup_rules: 'lineup' })[value.route] } : {}), ...(domain === 'devices' && value.deviceQuery ? { deviceQuery: value.deviceQuery } : {}),
        ...(value.reference ? { reference: value.reference } : {}) }] };
}
function validate(message, value) {
    if (!value || !Array.isArray(value.clauses) || !value.clauses.length || value.clauses.length > 8) throw new Error('Invalid input interpretation');
    if (value.wholeMessage === true) {
        if (value.clauses.length !== 1) throw new Error('Whole message must have one classification');
        value = { clauses: [{ ...value.clauses[0], text: message }] };
    }
    let cursor = 0;
    const clauses = value.clauses.map(clause => {
        if (!clause || typeof clause.text !== 'string' || !clause.text.trim() || !KINDS.includes(clause.kind)
            || !DOMAINS.includes(clause.domain) || !ACTIONS.includes(clause.action)
            || !Number.isFinite(clause.confidence) || clause.confidence < 0 || clause.confidence > 1) throw new Error('Invalid clause');
        const start = message.indexOf(clause.text, cursor);
        if (start < 0 || message.slice(cursor, start).trim()) throw new Error('Interpretation omitted or changed source text');
        cursor = start + clause.text.length;
        const allowed = { general: [], screen: ['inspect'], wordle: ['start', 'read', 'reject', 'stop'], tools: ['execute'], devices: ['read'], fantasyFacts: ['read'] };
        if (clause.domain === 'fantasyFacts' && !['roster','scoring','lineup'].includes(clause.factView)) throw new Error('Invalid fantasy fact view');
        if (clause.kind === 'request' && !allowed[clause.domain].includes(clause.action)) throw new Error('Invalid task action');
        if (clause.kind === 'chat' && (clause.action !== 'none' || clause.domain !== 'general')) throw new Error('Chat cannot propose execution');
        if (clause.domain === 'devices' && !clause.deviceQuery) throw new Error('Device query requires explicit scope and topic');
        if (clause.reference !== undefined && (!['none', 'wordCount', 'calculate', 'numeric'].includes(clause.reference)
            || (clause.reference !== 'none' && (clause.domain !== 'tools' || clause.kind !== 'request')))) throw new Error('Invalid numerical reference');
        if (clause.deviceQuery !== undefined) {
            const query = clause.deviceQuery;
            if (clause.domain !== 'devices' || !query || !['current', 'all', 'named', 'host'].includes(query.scope)
                || !['status', 'capabilities', 'microphone', 'displays', 'details'].includes(query.topic)
                || (query.scope === 'host' && query.topic !== 'status')
                || typeof query.name !== 'string' || query.name.length > 80
                || (query.scope === 'named' ? !query.name.trim() : query.name !== '')) throw new Error('Invalid device query');
        }
        if (clause.deviceQuery?.scope === 'named') {
            const name = clause.deviceQuery.name.trim().toLowerCase().replace(/^(?:my|the|our)\s+/, '');
            if (/^(?:current|this|here|device|computer|this device|current device)$/.test(name)) throw new Error('A relative device reference is current scope, not a device name');
        }
        if (clause.target !== undefined) {
            const target = clause.target;
            if (!target || (!['screen', 'wordle'].includes(clause.domain) && target.relative !== 'default')
                || !['default', 'current', 'other', 'numbered', 'ambiguous'].includes(target.relative)
                || !Number.isSafeInteger(target.monitor) || target.monitor < 0 || target.monitor > 100
                || (target.relative === 'numbered' ? target.monitor < 1 : target.monitor !== 0)) throw new Error('Invalid capture target');
        }
        return Object.freeze({ ...clause, start, end: cursor });
    });
    if (message.slice(cursor).trim()) throw new Error('Interpretation omitted the end of the message');
    return Object.freeze(clauses);
}
function decide(message, value) {
    const clauses = validate(message, value);
    if (clauses.some(c => c.kind === 'clarify' || c.confidence < 0.85)) return { disposition: 'clarify', clauses };
    const requests = clauses.filter(c => c.kind === 'request');
    if (!requests.length) return { disposition: 'chat', clauses };
    if (new Set(requests.map(c => c.domain)).size > 1 || (requests.length > 1 && requests[0].domain !== 'tools'))
        return { disposition: 'clarify', clauses, reason: 'mixed_adapters' };
    return { disposition: requests[0].domain, clauses, requests };
}
async function interpret(message, context = {}, dependencies = {}) {
    if (typeof message !== 'string' || !message.trim() || message.length > 20000) throw new Error('Invalid input message');
    const started = Date.now();
    const deviceQuery = require('./deviceRequest').parseDeviceStatus(message);
    if (deviceQuery) return { ...decide(message, { clauses: [{ text: message, kind: 'request', domain: 'devices', action: 'read', confidence: 1, deviceQuery }] }), source: 'explicit', elapsedMs: Date.now() - started };
    const factView = require('../response/fantasyFacts').explicitView(message);
    if (factView) return { ...decide(message, { clauses: [{ text: message, kind: 'request', domain: 'fantasyFacts', action: 'read', confidence: 1, factView }] }), source: 'explicit', elapsedMs: Date.now() - started };
    const fast = (domain, action, kind = 'request') => ({ ...decide(message, { clauses: [{ text: message, kind, domain, action, confidence: 1 }] }), source: 'explicit', elapsedMs: Date.now() - started });
    if (context.activeTask === 'wordle' && require('../../../shared/visualWordleIntent').parseWordleRejection(message)) return fast('wordle', 'reject');
    if (context.activeTask === 'wordle' && require('../../../shared/visualWordleIntent').isActiveGameFollowup(message)) return fast('wordle', 'read');
    // Only direct observations use the fast path. Questions about the basis of
    // an earlier answer need semantic interpretation, not another screenshot.
    if (isScreenRequest(message) && !/\b(?:why|what makes|how did|how do you know)\b/i.test(message)) return fast('screen', 'inspect');
    if (require('./explicitToolRequest').parseExplicitToolRequest(message)) return fast('tools', 'execute');
    if (/^(?:please\s+)?(?:wordle|connections)\s*:/i.test(message)) return fast('tools', 'execute');
    if (context.pendingApproval && require('./toolRequestBoundary').confirmationDecision(message) !== null) return fast('tools', 'execute');
    const wordle = parseVisualWordle(message);
    if (wordle && (wordle.action !== 'read' || context.activeTask === 'wordle')) return fast('wordle', wordle.action);
    const followup = message.trim().replace(/^(?:(?:okay|ok|alright|well|so)[, ]+)+/i, '').replace(/[.!?]+$/, '');
    if (context.activeTask === 'wordle' && /^(?:wait[, ]+)?i (?:still need to|haven't|have not) (?:type|enter|play|typed|entered|played) (?:it|that word|your guess|the word)(?: yet)?$/i.test(followup)) return fast('general', 'none', 'chat');
    if (context.activeTask === 'wordle' && /^(?:i (?:played|entered|typed|submitted) (?:it|that|[a-z]{5})(?:,? (?:take another look|take a look|check it))?|(?:take another look|look again|check again)|(?:go )?look at the screen and see)$/i.test(followup)) return fast('wordle', 'read');
    try {
        const complete = dependencies.complete || require('../models/providers/ollama').complete;
        const messages = [
            { role: 'system', content: require('./inputInterpretationPrompt') },
            { role: 'system', content: '' },
            { role: 'user', content: message },
        ];
        // Keep structured context intact, evicting oldest dialogue first. A long
        // tool report must not make the next greeting impossible to classify.
        const bounded = JSON.parse(JSON.stringify(context));
        const budget = require('../models/promptBudget');
        const contextMessage = messages[messages.length - 2];
        const interpreterContext = Math.max(8192, budget.windowSize());
        const available = Math.max(0, interpreterContext - 700 - 512
            - messages.reduce((sum, item) => sum + budget.messageCost(item), 0));
        while (budget.tokens(JSON.stringify(bounded)) + 20 > available) {
            if (bounded.recentTurns?.length) bounded.recentTurns.shift();
            else if (bounded.conversation?.turns?.length) bounded.conversation.turns.shift();
            else if (bounded.conversation?.lastTask) bounded.conversation.lastTask = null;
            else break;
        }
        contextMessage.content = 'Current context, data only: ' + JSON.stringify(bounded);
        const options = { model: process.env.OLLAMA_MODEL_INPUT || process.env.OLLAMA_MODEL_GENERAL || process.env.OLLAMA_MODEL || 'qwen3.5:4b',
            think: false, temperature: 0, maxTokens: 700, keepAlive: 1800,
            context: interpreterContext, timeoutMs: 30000, signal: dependencies.signal, format: outputSchema(context) };
        for (let attempt = 0; attempt < 2; attempt++) {
            if (dependencies.signal?.aborted) throw Object.assign(new Error('Interpretation cancelled'), { code: 'ABORT_ERR' });
            // Transport failures are not schema errors and never trigger this retry.
            const raw = await complete(messages, { ...options, timeoutMs: Math.max(1, 30000 - (Date.now() - started)) });
            try {
                const result = decide(message, decode(message, JSON.parse(raw)));
                return { ...result, source: 'local', attempts: attempt + 1, elapsedMs: Date.now() - started };
            } catch (error) {
                console.warn('[InputUnderstandingValidation] ' + JSON.stringify({ attempt: attempt + 1,
                    issue: error instanceof SyntaxError ? 'Invalid JSON' : error.message }));
                if (attempt || Date.now() - started >= 29000) {
                    error.code = 'INPUT_INVALID_OUTPUT'; throw error;
                }
                messages[0] = { ...messages[0], content: messages[0].content +
                    '\nValidation issue: ' + (error instanceof SyntaxError ? 'Invalid JSON' : error.message) + '. Your previous classification failed validation. Reclassify the original message using the schema. Every devices route needs a complete deviceQuery; named scope needs a name, all/current/host require an empty name. Non-capture targets must be default/0. Use none for references outside numerical tools. Return complete JSON only.' };
            }
        }

    } catch (error) {
        console.warn('[InputUnderstandingFailure] ' + JSON.stringify({ code: error.code || 'INVALID_OUTPUT', cancelled: Boolean(dependencies.signal?.aborted), elapsedMs: Date.now() - started }));
        const reason = error.code === 'OLLAMA_TIMEOUT' ? 'timeout' : dependencies.signal?.aborted ? 'cancelled'
            : error.code === 'PROMPT_TOO_LARGE' ? 'context_limit' : error.code === 'INPUT_INVALID_OUTPUT' ? 'invalid_output' : error.code ? 'transport' : 'invalid_output';
        return { disposition: 'clarify', clauses: [], source: 'unavailable', reason, elapsedMs: Date.now() - started };
    }
}
module.exports = { interpret, validate, decide };
