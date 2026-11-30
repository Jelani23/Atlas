const assert = require('node:assert/strict');
const { parseWordleRejection } = require('../../shared/visualWordleIntent');
const { prepare } = require('../src/intent/prepareInput');
const { interpret } = require('../src/intent/inputUnderstanding');
const { handle } = require('../src/puzzles/visualWordle');
const wordle = require('../src/puzzles/wordle');
const state = require('../src/planner/state');

(async () => {
    const interaction = { connectionId: 'rejection-client', client: { capabilities: { screenshot: { supported: true } } } };
    const sessionId = 'wordle-rejection-test';
    const scope = state.runInSession(sessionId, () => state.getSessionScope());
    const reports = ['That was an invalid word try something else', 'bleah is not valid', "BLEAH isn't a word", 'That word is not in the dictionary'];
    const rows = ['STARE', 'LADEN'].map(guess => ({ guess, marks: wordle.feedback(guess, 'BLEAK') }));
    let saves = 0;
    const deps = {
        complete: async () => { throw new Error('Explicit rejection must not need inference'); },
        extract: async () => { throw new Error('Rejection must not read pixels'); },
        permission: () => ({ allowed: true }), checkpoint: () => { saves++; },
    };
    for (const text of reports) {
        scope.visualWordle = { connectionId: interaction.connectionId, displayId: 'mac-display' };
        scope.puzzleState = { wordle: { rows: structuredClone(rows), candidates: [], rejectedCandidates: [] } };
        scope.puzzleConversation = { active: true, pendingGuess: 'BLEAH', partial: null };
        const intent = await prepare(text, { sessionId, interaction, screens: null }, deps);
        assert.equal(intent.action, 'reject');
        assert.equal(intent.displayId, undefined, 'No capture should be requested');
        const reply = await handle(text, { scope, interaction, taskIntent: intent }, deps);
        assert.match(reply, /exclude \*\*BLEAH\*\*/);
        assert.deepEqual(scope.puzzleState.wordle.rows, rows);
        assert.deepEqual(scope.puzzleState.wordle.rejectedCandidates, ['BLEAH']);
        assert.notEqual(scope.puzzleConversation.pendingGuess, 'BLEAH');
        assert(wordle.inspect(scope.puzzleConversation.pendingGuess, rows).consistent);
        assert.equal(scope.taskResult.status, 'suggestion');
        const replacement = scope.puzzleConversation.pendingGuess;
        await handle('done', { scope, interaction, capture: { displayId: 'mac-display' } }, {
            ...deps, extract: async () => ({ status: 'clear', rows }),
        });
        assert.equal(scope.puzzleConversation.pendingGuess, replacement);
        assert.deepEqual(scope.puzzleState.wordle.rejectedCandidates, ['BLEAH']);
    }
    for (const text of ['BLEAH is valid', 'BLEAH is not invalid', "BLEAH isn't invalid", 'Is BLEAH not valid?', 'Fix the invalid word bug', 'If that was an invalid word try something else'])
        assert.equal(parseWordleRejection(text), null, text);
    const saved = JSON.stringify(scope.puzzleState);
    await handle('bleah is not valid', { scope, interaction, taskIntent: { task: 'wordle', action: 'reject' } }, deps);
    assert.equal(JSON.stringify(scope.puzzleState), saved, 'A named old word must not reject its replacement');
    await handle('That was an invalid word', { scope, interaction: { connectionId: 'another-client' }, taskIntent: { task: 'wordle', action: 'reject' } }, deps);
    assert.equal(JSON.stringify(scope.puzzleState), saved, 'Another client cannot change the active game');
    await handle('That was an invalid word', { scope, interaction, taskIntent: { task: 'wordle', action: 'reject' }, isCancelled: () => true }, deps);
    assert.equal(JSON.stringify(scope.puzzleState), saved);
    const semantic = await interpret('The game refuses your last guess', { activeTask: 'wordle' }, {
        complete: async () => JSON.stringify({ route: 'wordle_reject', confidence: 1, target: { relative: 'default', monitor: 0 }, deviceQuery: null }),
    });
    assert.equal(semantic.requests[0].action, 'reject');
    assert(saves >= reports.length);
    state.endSession(sessionId);
    console.log('Wordle rejection: transcript, replacement, clue preservation, no capture, continuity and client isolation passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
