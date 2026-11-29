const assert = require('node:assert/strict');
const facts = require('../src/response/fantasyFacts');
const builder = require('../src/response/responseBuilder');
const { interpret } = require('../src/intent/inputUnderstanding');
const continuity = require('../src/intent/conversationContinuity');
(async () => {
    const snapshot = { leagueName: 'Fixture', scoringType: 'H2H_POINTS', fetchedAt: '2026-11-27T19:00:00Z',
        teams: [{ team_id: 1, team_name: 'Opponent', roster: [{ name: 'Rival Player' }] }, { team_id: 7, team_name: 'Jitters', roster: [{ name: 'Own Player' }] }],
        settings: { scoringSettings: { scoringItems: [{ statId: 15, points: 1 }, { statId: 16, points: -1 }, { statId: 0, points: 1 }] } } };
    const scoring = await builder.compose({ result: facts.fromSnapshot(snapshot, 7, 'scoring'), history: [{ role: 'assistant', content: 'Free throws made are worth 2.' }] }, { complete: () => assert.fail('Facts must not be rewritten') });
    assert.match(scoring.display, /Free throws made: \+1/);
    assert.match(scoring.display, /Free-throw attempts: -1/);
    snapshot.settings.rosterSettings = { lineupLocktimeType: 'FIRSTGAME_WEEKLY' };
    const lineup = await builder.compose({ result: facts.fromSnapshot(snapshot, 7, 'lineup') });
    assert.match(lineup.display, /cannot swap them daily/);
    assert.match(lineup.display, /first game/);
    assert.doesNotMatch(lineup.display, /Sunday|T19:/);
    assert.match(facts.lineupRule('UNKNOWN_CODE'), /won’t guess/);
    const parsedLineup = await interpret('Can I swap my starters each day?', {}, { complete: async () => JSON.stringify({
        route: 'fantasy_lineup_rules', confidence: 0.99, target: { relative: 'default', monitor: 0 } }) });
    assert.equal(parsedLineup.requests[0].factView, 'lineup');
    const roster = await builder.compose({ result: facts.fromSnapshot(snapshot, 7, 'roster') });
    assert.match(roster.display, /Your team is Jitters/); assert.doesNotMatch(roster.display, /Opponent|Rival Player/);
    assert.equal(facts.fromSnapshot(snapshot, 99, 'roster').status, 'failure');
    assert.match(facts.fromSnapshot(snapshot, 7, 'roster', true).fallback.display, /stale/);
    assert.match(facts.syncMessage({ status: 'success', teams: 10, events: 0, at: snapshot.fetchedAt }), /10 teams.*0 new changes/);
    assert.doesNotMatch(facts.syncMessage({ status: 'failure' }), /up to date/);
    for (const [text, view] of [["Who's on my team?", 'roster'], ["What are my fantasy league's scoring rules?", 'scoring']]) {
        const result = await interpret(text, {}, { complete: () => assert.fail('Explicit fact lookup requires no model') });
        assert.equal(result.disposition, 'fantasyFacts'); assert.equal(result.requests[0].factView, view);
    }
    for (const text of ['Who was on my team last year?', "Who's on my team and search the web?", 'Do not list my roster']) assert.equal(facts.explicitView(text), null);
    const scope = {}; continuity.user(scope, 'client', 'calculate and count');
    continuity.task(scope, { name: 'multi_tool', numericRequests: [{ toolName: 'calculate', args: ['28*37'] }, { toolName: 'wordCount', args: ['keep this short please'] }] });
    continuity.user(scope, 'client', 'recheck count');
    continuity.task(scope, { name: 'wordCount', numericRequests: [{ toolName: 'wordCount', args: ['keep this short please'] }] });
    assert.deepEqual(scope.conversationContinuity.task.numericRequests.map(request => request.toolName), ['calculate', 'wordCount']);
    console.log('Fantasy facts: source values, identity, stale/failed status, model bypass, routing and independent numerical recall passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
