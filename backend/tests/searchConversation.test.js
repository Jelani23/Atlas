const assert = require('node:assert/strict');
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
process.env.SEMANTIC_MULTI_TOOL_PLANNING = 'false';
globalThis.fetch = async () => { throw Error('Network forbidden'); };
function stub(name, exports) {
    const id = require.resolve(name);
    require.cache[id] = { id, filename: id, loaded: true, exports };
}
const spoken = [], events = [], jobs = [];
const denial = 'I cannot access real-time news or browse the live web.';
stub('../src/agents/agentProfiles', { getAgentProfile: async () => ({ agentId: 'alice', source: 'test', profile: require('../src/core/atlasState').atlasState }) });
stub('../src/models/modelAdapter', { createModelAdapter: () => ({ complete: async () => { throw Error('General chat must not build search answers'); } }) });
stub('../src/models/providers/ollama', { complete: async messages => {
    assert.match(messages[0].content, /web search has already completed/);
    assert(!JSON.stringify(messages).includes(denial), 'Old denials must not enter the evidence prompt');
    return JSON.stringify({ summary: denial, sourceIds: [1] });
} });
stub('../src/tasks/taskManager', { startRequest() {}, endRequest() {}, createTask(name) { jobs.push(name); } });
stub('../src/events/eventBus', { eventBus: { emit: (...args) => events.push(args), on() {} } });
stub('../src/voice/tts/ttsQueue', { stop() {} });
stub('../src/voice/tts/ttsManager', { enqueue: text => spoken.push(text), getStatus: () => ({}) });
stub('../src/memory/sessionManager', { getWorkingContext: async () => ({}) });
stub('../src/integrations/espnFantasyIntent', { shouldReviewChat: () => false, resolve: async () => null });
stub('../src/reasoning/projectQuestion', { detect: () => null });
const empty = { hotState: { activeProject: null, activeFiles: [] }, state: [], personal: [], projects: [], knowledge: [], procedures: [], features: [], reflections: [], conversationHistory: [] };
stub('../src/core/contextManager', { getRelevantContext: async () => empty });
stub('../src/core/contextBuilder', { buildContext: async () => denial });
const pipeline = require('../src/planner/searchPipeline');
const executeSearch = pipeline.executeSearch;
let searches = 0;
pipeline.executeSearch = queries => executeSearch(queries, { delayMs: 0, search: async () => {
    searches++;
    return 'Fixture announcement\nSource URL: https://example.com/news\nA lab announced a model update on November 29.';
} });
const { handleMessage } = require('../src/core/conversationEngine');
const { prepare } = require('../src/intent/prepareInput');
const history = [{ role: 'assistant', content: denial }];
const memory = { workingMemory: { getHistory: async () => history.slice(-4), append: async message => { history.push(message); return history.length; } } };
(async () => {
    const text = 'Ok now can you look up the latest news on AI?';
    const interaction = { connectionId: 'demo', client: { capabilities: { screenshot: { supported: true } } } };
    const taskIntent = await prepare(text, { sessionId: 'search-demo', interaction });
    const result = await handleMessage(text, { memory, mode: 'casual', sessionId: 'search-demo', taskId: 'demo', requestId: 'demo', interaction, taskIntent });
    assert.match(result.reply, /example.com\/news/);
    assert(!result.reply.includes(denial));
    assert(!spoken.join(' ').includes(denial));
    assert.match(spoken.join(' '), /model update/);
    assert.equal(history.at(-1).content, result.reply);
    assert.equal(searches, 3);
    assert(jobs.includes('search_knowledge_extraction'), 'Retain existing search knowledge pipeline');
    assert(!events.some(([type]) => type === 'request_failed'));
    require('../src/planner/state').endSession('search-demo');
    console.log('Full search conversation: prepare, planner, evidence validation, chat, speech and persistence passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
