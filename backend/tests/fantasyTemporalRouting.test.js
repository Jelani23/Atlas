const assert = require('node:assert/strict');
const intent = require('../src/integrations/espnFantasyIntent');
const { createRepository } = require('../src/integrations/fantasyKnowledge/repository');
(async () => {
    const context = [{ role: 'user', content: 'Compare Flexible Star and Rival Guard in my fantasy league.' }];
    const completion = (actions, parameters) => async () => JSON.stringify({ meaning: 'Read requested fantasy evidence', actions,
        parameters: { window: 'default', windowEvidence: '', give: [], receive: [], team: '', players: [], day: '', ...parameters } });
    const cases = [
        ['Who did my opponent pick up earlier today?', ['transactions'], { team: 'opponent', day: 'today', windowEvidence: 'today' }],
        ['Who did my opponent pick up earlier today?', ['history'], { team: 'opponent', day: 'today', windowEvidence: 'today' }],
        ['What about their games next week?', ['schedule'], { players: ['Flexible Star', 'Rival Guard'], window: 'next', windowEvidence: 'next week' }],
        ['How many points might we get tomorrow?', ['daily_forecast'], { day: 'tomorrow', windowEvidence: 'tomorrow' }],
        ['What did my fantasy roster look like yesterday?', ['roster_history'], { day: 'yesterday', windowEvidence: 'yesterday', team: 'mine' }],
        ['Why did my fantasy projection go down?', ['projection_history'], {}],
    ];
    for (const [message, actions, parameters] of cases) {
        const result = await intent.resolve(message, context, { completion: completion(actions, parameters) });
        assert.equal(result.kind, 'read', JSON.stringify(result)); assert.deepEqual(result.actions, actions);
    }
    const invented = await intent.resolve('Who has games next week?', context, { completion: completion(['schedule'], { players: ['Invented Player'], window: 'next', windowEvidence: 'next week' }) });
    assert.equal(invented.kind, 'clarify');
    const staleTime = await intent.resolve('What did my fantasy roster look like?', context, { completion: completion(['roster_history'], { day: 'yesterday', windowEvidence: 'yesterday' }) });
    assert.equal(staleTime.kind, 'clarify', 'Missing historical date must not come from stale conversation');
    const unrelated = await intent.resolve('Let us talk about music instead.', context, { completion: completion(['other'], {}) });
    assert.equal(unrelated, null);
    const currentForecast = await intent.resolve('Could you forecast my matchup for this week?',context,{completion:completion(['forecast'],{window:'next',windowEvidence:'this week'})});
    assert.equal(currentForecast.kind,'read'); assert.equal(currentForecast.parameters.window,'current');
    const opponentLineup = await intent.resolve('Could you tell me my opponent lineup for this week?',context,{completion:completion(['knowledge'],{team:'opponent',window:'next',windowEvidence:'this week'})});
    assert.equal(opponentLineup.kind,'read'); assert.equal(opponentLineup.parameters.team,'opponent'); assert.equal(opponentLineup.parameters.window,'current');
    const futureLineup = await intent.resolve('Show my opponent lineup next week',context,{completion:completion(['knowledge'],{team:'opponent',window:'current',windowEvidence:'next week'})});
    assert.equal(futureLineup.kind,'clarify');
    assert.equal((await intent.resolve('Show my fantasy roster', context, { completion: completion(['roster'], {team:'mine'}) })).kind,'read');
    assert.equal((await intent.resolve('Show my opponent fantasy roster', context, { completion: completion(['roster'], {team:'opponent'}) })).kind,'clarify','Never silently substitute the user for an opponent');
    // Verify the repository applies server-side filters before limiting results.
    const calls = [];
    const client = { from(table) { calls.push(['from', table]); const chain = {};
        for (const method of ['select','eq','neq','gte','lt','lte','in','or','order','limit','maybeSingle']) chain[method] = (...args) => { calls.push([method, ...args]); return chain; };
        chain.abortSignal = async () => ({ data: [], error: null }); return chain; } };
    const repository = createRepository(client), config = { leagueId: 3, season: 2027 };
    await repository.findEvents(config, { start: 1000, end: 2000, teamId: 7, playerIds: [123] });
    assert(calls.some(call => call[0] === 'eq' && call[1] === 'league_id' && call[2] === 3));
    assert(calls.some(call => call[0] === 'eq' && call[1] === 'season' && call[2] === 2027));
    assert(calls.findIndex(call => call[0] === 'in') < calls.findIndex(call => call[0] === 'limit'));
    assert(calls.some(call => call[0] === 'or' && call[1].includes('teamId.eq.7')));
    assert(calls.some(call => call[0] === 'neq' && call[1] === 'kind' && call[2] === 'espn_transaction'));
    calls.length = 0;
    await repository.findEvents(config, { start: 1000, end: 2000, source: 'transactions' });
    assert(calls.some(call => call[0] === 'gte' && call[1] === 'record->>occurredAt'));
    assert(calls.some(call => call[0] === 'eq' && call[1] === 'kind' && call[2] === 'espn_transaction'));
    await assert.rejects(repository.findEvents(config, { start: 1000, end: 2000, teamId: '7,evil' }));
    calls.length = 0; await repository.snapshotAt(config, 1000);
    assert(calls.some(call => call[0] === 'lte' && call[1] === 'observed_at'));
    console.log('Temporal semantic routing: grounded names/time, follow-ups, topic isolation, server-side scope/filter/limit ordering passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
