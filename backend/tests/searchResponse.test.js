const assert = require('node:assert/strict');
const { build, sourcesFrom } = require('../src/response/searchResponse');
const rawResults = 'SEARCH_STATUS: RESULTS_FOUND\n\nRelease update\nSource URL: https://example.com/release\nA lab released a model on November 29.\n\nEvaluation\nSource URL: https://example.com/evaluation\nThe new model improved its evaluation score.';
(async () => {
    assert.equal(sourcesFrom(rawResults).length, 2);
    const options = { rawResults, userInput: 'latest AI news' };
    for (const summary of [
        'I cannot access real-time news or browse the live web.',
        'I do not have direct access to external news feeds.',
        'My knowledge is static. Please share an article.',
    ]) {
        const answer = await build(options, { complete: async () => JSON.stringify({ summary, sourceIds: [1] }) });
        assert.match(answer, /web search returned/);
        assert.match(answer, /https:\/\/example.com\/release/);
        assert(!answer.includes(summary));
    }
    const valid = await build(options, { complete: async messages => {
        assert.equal(messages.length, 2);
        assert(!JSON.stringify(messages).includes('ATLAS OS'));
        return JSON.stringify({ summary: 'A model was released on November 29.', sourceIds: [1] });
    } });
    assert.match(valid, /A model was released/);
    assert.match(valid, /https:\/\/example.com\/release/);
    const failed = await build({ ...options, rawResults: 'SEARCH_STATUS: NO_RESULTS' }, { complete: async () => { throw Error('Must not infer results'); } });
    assert.match(failed, /ran the web search.*no usable results/);
    for (const value of ['not JSON', JSON.stringify({ summary: 'Invented link', sourceIds: [99] })])
        assert.match(await build(options, { complete: async () => value }), /web search returned/);
    assert.equal(await build({ ...options, isCancelled: () => true }), '');
    const { prepare } = require('../src/intent/prepareInput');
    const named = await prepare("What's my mac's status right now?", { sessionId: 'named-mac', interaction: { connectionId: 'pc' } }, {
        complete: async () => { throw Error('Named status must not use inference'); },
    });
    assert.deepEqual(named.query, { scope: 'named', topic: 'status', name: 'mac' });
    const inventory = { devices: [
        { current: true, online: true, client: { displayName: 'Windows PC', os: 'windows' } },
        { current: false, online: false, client: { displayName: 'MacBook', os: 'macos' } },
    ] };
    assert.equal(require('../src/response/deviceResponse').render(inventory, named.query), 'MacBook — offline.');
    require('../src/planner/state').endSession('named-mac');
    console.log('Search answers: denial fallback, source links, failure and cancellation; named Mac status passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
