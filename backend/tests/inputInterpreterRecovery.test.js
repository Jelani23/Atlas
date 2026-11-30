const assert = require('node:assert/strict');
const { interpret } = require('../src/intent/inputUnderstanding');
const { render } = require('../src/response/deviceResponse');
const target = { relative: 'default', monitor: 0 };
const valid = { route: 'devices', confidence: 1, target, deviceQuery: { scope: 'current', topic: 'status', name: '' } };
async function main() {
    for (const bad of ['{', JSON.stringify({ ...valid, deviceQuery: null }),
        JSON.stringify({ ...valid, deviceQuery: { scope: 'all', topic: 'capabilities', name: 'Mac' } })]) {
        let calls = 0;
        const result = await interpret('Which computer is sending this message?', {}, { complete: async (_messages, options) => {
            assert(options.format.anyOf.length > 1);
            assert(options.timeoutMs <= 30000);
            return ++calls === 1 ? bad : JSON.stringify(valid);
        } });
        assert.equal(calls, 2);
        assert.equal(result.disposition, 'devices');
        assert.equal(result.attempts, 2);
    }
    let calls = 0;
    const invalid = await interpret('Could you help with that?', {}, { complete: async () => { calls++; return '{}'; } });
    assert.equal(calls, 2); assert.equal(invalid.reason, 'invalid_output');
    calls = 0;
    const down = await interpret('Could you help with that?', {}, { complete: async () => {
        calls++; throw Object.assign(new Error('offline'), { code: 'ECONNREFUSED' });
    } });
    assert.equal(calls, 1); assert.equal(down.reason, 'transport');
    const controller = new AbortController(); calls = 0;
    const cancelled = await interpret('Could you help with that?', {}, { signal: controller.signal, complete: async () => {
        calls++; controller.abort(); return '{}';
    } });
    assert.equal(calls, 1); assert.equal(cancelled.reason, 'cancelled');
    assert.match(render(null, { scope: 'host', topic: 'status', name: '' }), /backend runs on/);
    const inventory = { devices: [{ current: true, online: true, client: { displayName: 'Mac', os: 'macos', capabilities: {} } }] };
    assert.match(render(inventory, { scope: 'named', name: 'my Mac', topic: 'capabilities' }), /Mac — online/);
    if (process.env.ATLAS_LIVE_TEST === '1') {
        const history = [];
        const cases = [
            ['What device are you being hosted from', 'devices', 'host', 'status'],
            ['What device am I currently talking to you from?', 'devices', 'current', 'status'],
            ['How about now? What device am I talking to you from?', 'devices', 'current', 'status'],
            ['What all can my mac do here?', 'devices', 'named', 'capabilities'],
            ['What permissions does my PC have?', 'devices', 'named', 'capabilities'],
            ['Which computers are connected?', 'devices', 'all', 'status'],
            ['How are you doing today?', 'chat'],
            ['What do you remember about me?', 'chat'],
            ['Please do not delete any files.', 'chat'],
            ['Could you find recent news about basketball?', 'tools'],
        ];
        for (const [text, disposition, scope, topic] of cases) {
            const result = await interpret(text, { conversation: { turns: history.slice(-4), lastTask: null } });
            assert.equal(result.disposition, disposition, text + JSON.stringify(result));
            if (scope) {
                assert.equal(result.requests[0].deviceQuery.scope, scope, text);
                assert.equal(result.requests[0].deviceQuery.topic, topic, text);
                if (text.includes('my mac')) assert.match(render(inventory, result.requests[0].deviceQuery), /Mac — online/);
            }
            console.log(`LIVE PASS ${text} (${result.elapsedMs}ms, attempts ${result.attempts || 0})`);
            history.push({ role: 'user', content: text }, { role: 'assistant', content: 'Earlier device was Mac.' });
        }
    }
    console.log('Interpreter contract, bounded recovery, transport/cancellation and host scope passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
