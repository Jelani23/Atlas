const assert = require('node:assert/strict');
const policy = require('../src/integrations/fantasyKnowledge/acquisitionPolicy');
const { events } = require('../src/integrations/fantasyKnowledge/transactionEvents');
const now = Date.parse('2026-11-28T12:00:00Z');
const previous = { acquisition: { freeAgents: { status: 'success', checkedAt: new Date(now-600000).toISOString(), complete: true, limit: 500 },
    transactions: { status: 'failure', attemptedAt: new Date(now-60000).toISOString(), failures: 3 },
    injuries: { checkedAt: new Date(now-600000).toISOString() } }, freeAgents: [{ playerId: 1 },{ playerId: 2 }], transactions: [] };
assert.deepEqual(policy.due(previous, now, false, { freeAgents: 900000, transactions: 300000, injuries: 300000 }), ['injuries']);
assert.equal(policy.due(previous, now, true).length, 3);
const next = policy.merge(previous, { fetchedAt: new Date(now).toISOString(), teams: [{ roster: [{ playerId: 1 }] }], coverage: {},
    freeAgents: [], transactions: [], acquisition: { freeAgents: { status: 'skipped' }, transactions: { status: 'failure' }, injuries: { status: 'success', checkedAt: new Date(now).toISOString() } } });
assert.deepEqual(next.freeAgents, [{ playerId: 2 }]);
assert.equal(next.acquisition.freeAgents.checkedAt, previous.acquisition.freeAgents.checkedAt);
assert.equal(next.coverage.freeAgentsComplete, false);
assert.equal(next.acquisition.transactions.failures, 4);
const snapshot = { leagueId: 1, season: 2027, fetchedAt: new Date(now).toISOString(), acquisition: { transactions: { status: 'success' } },
    transactions: [{ sourceId: 'a'.repeat(64), playerId: 42, name: 'Player', action: 'added', occurredAt: '2026-11-27T19:00:00Z', toTeamId: 7, toTeamName: 'Own' }] };
const first = events(null, snapshot);
assert.equal(first.length, 1, 'Source transactions can be backfilled on the first snapshot');
assert.equal(first[0].kind, 'espn_transaction');
assert.equal(events(snapshot, snapshot).length, 0);
assert.equal(events(null, { ...snapshot, fetchedAt: new Date(now+1000).toISOString() })[0].id, first[0].id);
assert.notEqual(events(null, { ...snapshot, leagueId: 2 })[0].id, first[0].id);
assert.equal(events(null, { ...snapshot, acquisition: { transactions: { status: 'success', reused: true } } }).length, 0);
const warning = require('../src/response/fantasyFacts').syncMessage({ status: 'success', teams: 10, events: 0,
    at: new Date(now).toISOString(), incompleteSources: ['freeAgents', 'transactions'] });
assert.match(warning, /could not refresh: player availability, transaction activity/);
assert.doesNotMatch(warning, /knowledge is up to date|freeAgents|T12:/);
console.log('Fantasy acquisition: category cadence/backoff, retention, ownership exclusion, source event baseline and stable scoped deduplication passed');
