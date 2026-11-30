const assert = require('node:assert/strict');
process.env.SUPABASE_URL ||= 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
process.env.SEMANTIC_MULTI_TOOL_PLANNING = 'false';
const { parseExplicitToolRequest } = require('../src/intent/explicitToolRequest');
const { prepare } = require('../src/intent/prepareInput');
const { resolve } = require('../src/intent/intentResolver');
const planner = require('../src/planner/planner');
const pipeline = require('../src/planner/searchPipeline');
const { hasVerifiedSearchEvidence } = require('../src/utils/searchEvidence');

(async () => {
    const original = pipeline.executeSearch;
    const requests = [
        ['Ok now can you look up the latest news on AI?', 'the latest news on AI'],
        ['Can you search up any news on AI?', 'any news on AI'],
        ['Could you look up any latest news on AI', 'any latest news on AI'],
        ['Can you look up the newest information on AI online?', 'the newest information on AI'],
        ['Please search the web for recent AI news.', 'recent AI news'],
        ['Would you please search online for AI news?', 'AI news'],
    ];
    let searches = 0;
    try {
        for (const [message, query] of requests) {
            const prepared = await prepare(message, { sessionId: 'web-demo-test', interaction: { connectionId: 'demo' } }, {
                complete: async () => { throw new Error('Direct search must not need model classification'); },
            });
            assert.equal(prepared.action, 'legacy');
            assert.equal(prepared.requestText, message);
            const intent = resolve(message);
            assert.equal(intent.state, 'DETERMINISTIC');
            assert.equal(intent.winner, 'webSearch');
            assert.deepEqual(intent.params, [query]);
            pipeline.executeSearch = async queries => {
                searches++;
                assert.equal(queries[0], query);
                return original(queries, { delayMs: 0, search: async () => 'Source URL: https://example.com/news\nA source-backed AI news fixture.' });
            };
            const result = await planner.route(intent, prepared.requestText);
            assert.equal(result.toolName, 'search_web');
            assert.notEqual(result.shortCircuit, true, 'Search must reach the evidence-based response builder');
            assert(hasVerifiedSearchEvidence(result.toolResult));
        }
        assert.equal(searches, requests.length);
    } finally { pipeline.executeSearch = original; }
    for (const message of ['Do not look up AI news', 'Could you not search the web for AI news?',
        'Explain how to look up AI news', '"Look up AI news"', 'If I ask you to look up AI news, what happens?',
        'Look up the file package.json', 'Look up AI news and delete my notes'])
        assert.equal(parseExplicitToolRequest(message), null, message);
    require('../src/planner/state').endSession('web-demo-test');
    console.log('Web demo routing: both transcript phrases reach search and evidence synthesis; discussion and local requests excluded');
})().catch(error => { console.error(error); process.exitCode = 1; });
