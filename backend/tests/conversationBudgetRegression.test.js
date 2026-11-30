const assert = require('node:assert/strict');
process.env.OLLAMA_NUM_CTX = '4096';
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
const budget = require('../src/models/promptBudget');
const provider = require('../src/models/providers/ollama');
const parser = require('../src/intent/inputUnderstanding');
const { buildContext } = require('../src/core/contextBuilder');
require('../src/memory/worldModel').getAll = async () => null;
require('../src/integrations/fantasyKnowledge/runtime').context = async () => '';
const history = [
    { role: 'user', content: 'What are all the devices you have knowledge of?' },
    { role: 'assistant', content: 'Windows PC — online. Mac — online, this device.' },
];
async function main() {
    for (const userInput of ['Hey Alice how are you doing?', 'How are you doing?', 'What games do you like?']) {
        const context = await buildContext({ mode: 'casual', intent: { intent: 'conversation' },
            userInput, history, workingContext: {}, toolResult: { needsTool: false },
            preprocessed: { relevantMemory: {
                hotState: { activeProject: null, activeFiles: [], currentTask: null },
                state: [], personal: [], projects: [], projectNames: {}, activeProjectKey: null,
                knowledge: [], procedures: [], features: [], reflections: [], conversationHistory: [],
            } },
            responseEvidence: { at: Date.now(), report: 'large prior report '.repeat(4000) },
        });
        const messages = [{ role: 'system', content: context }, ...history, { role: 'user', content: userInput }];
        const body = provider.buildRequestBody(messages, { maxTokens: 1800 }, true);
        assert.equal(body.messages.at(-1).content, userInput);
        assert(context.includes('calm'));
        assert(!context.includes('large prior report'));
        assert(body.messages.reduce((sum, m) => sum + budget.messageCost(m), 0) + body.options.num_predict + 256 <= 4096);
        console.log(`${userInput}: ${budget.tokens(context)} estimated system tokens`);
        if (process.env.ATLAS_LIVE_TEST === '1') {
            const reply = await provider.complete(messages, { maxTokens: 180, temperature: 0 });
            assert(reply.trim());
            console.log('Live reply:', reply);
        }
    }
    const longContext = { recentTurns: ['old report '.repeat(8000)],
        conversation: { turns: [...history, { role: 'assistant', content: 'report '.repeat(9000) }], lastTask: { description: 'facts '.repeat(9000) } } };
    const untouched = JSON.stringify(longContext);
    const result = await parser.interpret('How are you doing?', longContext, { complete: async (messages, options) => {
        provider.buildRequestBody(messages, options);
        assert(options.format.required.includes('deviceQuery'));
        return JSON.stringify({ route: 'chat', confidence: 1, target: { relative: 'default', monitor: 0 }, deviceQuery: null });
    } });
    assert.equal(result.disposition, 'chat');
    assert.equal(JSON.stringify(longContext), untouched);
    const missing = await parser.interpret('Which device is this?', {}, { complete: async () => JSON.stringify({ route: 'devices', confidence: 1 }) });
    assert.equal(missing.source, 'unavailable', 'Missing device parameters must not silently list every device');
    if (process.env.ATLAS_LIVE_TEST === '1') {
        const turns = [];
        const cases = [
            ['Hey Alice what device am I currently using to talk to you?', 'devices', 'current', 'status'],
            ['How about now? Which device am I using to talk to you?', 'devices', 'current', 'status'],
            ['Can you check whether the mic works on my mac?', 'devices', 'named', 'microphone'],
            ['What are all the devices you have knowledge of?', 'devices', 'all', 'status'],
            ['Hey Alice how are you doing?', 'chat'],
            ['How are you doing?', 'chat'],
            ['Enough about computers. What music do you enjoy?', 'chat'],
            ['Is the microphone available on my Windows PC?', 'devices', 'named', 'microphone'],
            ['Calculate 28 times 37 and count the words in "keep this short"', 'tools'],
        ];
        for (const [text, route, scope, topic] of cases) {
            const actual = await parser.interpret(text, { conversation: { turns: turns.slice(-4), lastTask: null } });
            assert.equal(actual.disposition, route, `${text}: ${JSON.stringify(actual)}`);
            if (scope) {
                assert.equal(actual.requests[0].deviceQuery.scope, scope, text);
                assert.equal(actual.requests[0].deviceQuery.topic, topic, text);
            }
            console.log(`Live intent: ${route}, ${actual.elapsedMs}ms: ${text}`);
            turns.push({ role: 'user', content: text });
        }
    }
    console.log('Conversation budget regression passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
