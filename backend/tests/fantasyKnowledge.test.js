const assert = require('node:assert/strict');
const model = require('../src/integrations/fantasyKnowledge/model');
const { createSync } = require('../src/integrations/fantasyKnowledge/sync');
const context = require('../src/integrations/fantasyKnowledge/context');
const config = { leagueId: 1, season: 2027, teamId: 7 };
const fixture = () => ({ ...require('./fixtures/fantasySnapshot').snapshot(), fetchedAt: new Date().toISOString(),
    coverage: { expectedTeams: 2, rostersComplete: true },
    settings: { ...require('./fixtures/fantasySnapshot').snapshot().settings, scoringSettings: { scoringItems: [{ statId: 0, points: 1 }] } },
    scoringRules: [{ statId: 0, label: 'PTS', points: 1 }] });
(async () => {
    const first = fixture(); model.validate(first, config);
    for (const invalid of [{ ...first, teams: first.teams.slice(0, 1) }, { ...first, leagueId: 2 },
        { ...first, coverage: { expectedTeams: 2, rostersComplete: false } },
        { ...first, fetchedAt: 'invalid' }, { ...first, settings: {} }]) assert.throws(() => model.validate(invalid, config));
    assert.deepEqual(model.changes(null, first), []);
    const next = structuredClone(first); next.fetchedAt = new Date(Date.parse(first.fetchedAt) + 1000).toISOString();
    next.teams[1].roster.push(next.teams[0].roster.pop());
    const events = model.changes(first, next);
    assert.equal(events.length, 1); assert.equal(events[0].kind, 'roster_membership_changed');
    assert.equal(events[0].occurredAt, null); assert.match(events[0].provenance, /inferred/);
    assert.equal(model.changes(first, next)[0].id, events[0].id);
    const knownInjury = structuredClone(first); knownInjury.teams[0].roster[0].injuryReason = 'Known previous report';
    const partial = structuredClone(first); partial.injuryDetailsNotice = 'Public feed unavailable';
    model.retainPartialDetails(knownInjury, partial);
    assert.equal(partial.teams[0].roster[0].injuryReason, 'Known previous report');
    assert.equal(partial.teams[0].roster[0].injuryDetailsRetainedFrom, first.fetchedAt);
    assert.deepEqual(model.changes(next, { ...next, fetchedAt: new Date(Date.parse(next.fetchedAt) + 1000).toISOString() }), []);
    assert.equal(context.relevant('What music do you like?', [{ content: 'Fantasy roster' }]), false);
    assert.equal(context.relevant('What about their schedules next week?', [{ content: 'Fantasy roster' }]), true);
    const selected = context.select(first, 'What are my league scoring rules?');
    assert.equal(selected.scoringRules[0].points, 1); assert.equal(selected.teams[0].roster, undefined);
    assert.equal(context.relevant("Who's on my team?", []), true);
    assert.equal(context.relevant("Who's on my work team?", []), false);
    const opponentFirst = { ...first, teams: [...first.teams].reverse() };
    const owned = context.select(opponentFirst, "Who's on my team?");
    assert.equal(owned.userTeam.name, 'Jitters');
    assert.equal(owned.teams.length, 1);
    assert.equal(owned.teams[0].teamId, 7);
    assert.equal(owned.teams[0].relationship, 'user_team');
    assert.equal(owned.opponentTeam.name, 'Rival');
    const comparison = context.select(opponentFirst, 'Compare my team with my opponent');
    assert.deepEqual(comparison.teams.map(team => team.relationship), ['user_team', 'opponent']);
    assert.throws(() => model.validate({ ...first, team: { team_id: 8 } }, config));
    assert.throws(() => context.select(first, 'my team', [], [], 999));
    let current = null, failed = 0, fetches = 0;
    const repository = { acquire: async () => true, current: async () => current,
        commit: async (_c, _o, _p, snapshot, events, revision) => { current = { snapshot, observed_at: snapshot.fetchedAt, revision }; },
        fail: async () => { failed++; } };
    let data = first;
    const sync = createSync({ config, repository, fetch: async () => { fetches++; await new Promise(resolve => setTimeout(resolve, 5)); return data; } });
    const results = await Promise.all([sync.run(), sync.run()]);
    assert.equal(fetches, 1); assert.equal(results[0].status, 'success');
    data = { error: 'AUTH_REQUIRED' };
    assert.equal((await sync.run()).status, 'failure'); assert.equal(current.snapshot, first); assert.equal(failed, 1);
    const restart = createSync({ config, repository, fetch: async () => next });
    assert.equal((await restart.run()).status, 'success'); assert.equal(current.snapshot, next);
    await sync.stop(); await restart.stop();
    let scheduled = [], stoppedTimer = false;
    const autonomous = createSync({ config, repository: { ...repository, status: async () => ({ last_success: new Date().toISOString(), failures: 0 }) },
        fetch: async () => { throw new Error('Fresh state must not refetch on restart'); },
        schedule: (fn, delay) => { scheduled.push({ fn, delay }); return 1; }, unschedule: () => { stoppedTimer = true; } });
    autonomous.start(); autonomous.start();
    assert.equal(scheduled.length, 1);
    await scheduled[0].fn();
    assert.equal(scheduled.length, 2); assert.equal(scheduled[1].delay, 300000);
    await autonomous.stop(); assert.equal(stoppedTimer, true);
    console.log('Fantasy knowledge: scope/completeness validation, inferred changes, deduplication, isolation, overlap, failure retention and restart passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
