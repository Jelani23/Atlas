// Conservative text estimate, not a claim to reproduce the model tokenizer.
const tokens = text => Math.ceil(Buffer.byteLength(String(text || ''), 'utf8') / 3);
function windowSize(options = {}) { return Number(options.context) || Number(process.env.OLLAMA_NUM_CTX) || 8192; }
const messageCost = message => 16 + tokens(message.content) + (message.images?.length || 0) * 2048;
function fitMessages(messages, options = {}) {
    const limit = windowSize(options);
    const reserve = Math.min(Number(options.maxTokens) || 1800, 1024, Math.floor(limit / 2));
    const budget = limit - reserve - 512;
    const cost = messageCost;
    const kept = messages.map(message => ({ ...message }));
    const total = () => kept.reduce((sum, message) => sum + cost(message), 0);
    // Never cut the current user request, system instructions, or image bytes.
    while (total() > budget) {
        const index = kept.findIndex((message, i) => i < kept.length - 1 && message.role !== 'system');
        if (index < 0) {
            const error = new Error('The current request and its evidence exceed the available model context. Please narrow the request.');
            error.code = 'PROMPT_TOO_LARGE'; throw error;
        }
        kept.splice(index, 1);
    }
    return kept;
}
function fitSections(sections, { priority = [], required = [], maxTokens = 3800 } = {}) {
    const chosen = new Set();
    let used = 0;
    for (const index of [...new Set([...required, ...priority, ...sections.map((_, i) => i)])]) {
        if (!sections[index]) continue;
        const size = tokens(sections[index]) + 1;
        if (required.includes(index) || used + size <= maxTokens) { chosen.add(index); used += size; }
    }
    const omitted = sections.some((section, i) => section && !chosen.has(i));
    return sections.filter((section, i) => section && chosen.has(i)).join('\n')
        + (omitted ? '\n[Some context sections were omitted for space. Do not infer missing facts or claim they were inspected.]' : '');
}
module.exports = { tokens, windowSize, fitMessages, fitSections, messageCost };
