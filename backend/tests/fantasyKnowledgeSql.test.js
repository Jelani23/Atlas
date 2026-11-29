const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
(async () => {
    const db = new PGlite();
    try {
        await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
        const sql = fs.readFileSync(path.join(__dirname, '../src/database/migrations/018_fantasy_knowledge.sql'), 'utf8');
        await db.exec(sql); await db.exec(sql);
        const call = async (query, params = []) => (await db.query(query, params)).rows[0];
        assert.equal((await call("select fantasy_acquire(1,2027,'host-a') as ok")).ok, true);
        assert.equal((await call("select fantasy_acquire(1,2027,'host-b') as ok")).ok, false);
        const snapshot = { leagueId: 1, season: 2027, fetchedAt: new Date().toISOString(), coverage: { rostersComplete: true } };
        await db.query("select fantasy_commit(1,2027,'host-a',null,'one',$1::jsonb,'[]',true)", [JSON.stringify(snapshot)]);
        assert.equal((await call('select count(*)::int as n from fantasy_history')).n, 1);
        await call("select fantasy_acquire(1,2027,'host-b')");
        await assert.rejects(db.query("select fantasy_commit(1,2027,'host-b','wrong','two',$1::jsonb,'[]',true)", [JSON.stringify(snapshot)]), /superseded/);
        await call("select fantasy_fail(1,2027,'host-b','INVALID_SNAPSHOT')");
        assert.equal((await call('select revision from fantasy_current')).revision, 'one');
        assert.equal((await call('select failures from fantasy_sync_state')).failures, 1);
        const event = { id: 'stable-event', kind: 'roster_membership_changed' };
        for (const [prior, revision, offset] of [['one', 'two', 100], ['two', 'three', 200]]) {
            await call("select fantasy_acquire(1,2027,'host-b')");
            const next = { ...snapshot, fetchedAt: new Date(Date.parse(snapshot.fetchedAt) + offset).toISOString() };
            await db.query("select fantasy_commit(1,2027,'host-b',$1,$2,$3::jsonb,$4::jsonb,true)",
                [prior, revision, JSON.stringify(next), JSON.stringify([event])]);
        }
        assert.equal((await call('select count(*)::int as n from fantasy_events')).n, 1);
        assert.equal((await call('select count(*)::int as n from fantasy_history')).n, 3);
        assert.equal((await call("select has_table_privilege('anon','fantasy_current','SELECT') as ok")).ok, false);
        assert.equal((await call("select has_function_privilege('authenticated','fantasy_acquire(bigint,integer,text)','EXECUTE') as ok")).ok, false);
        console.log('Fantasy SQL: idempotence, leases, atomic commit, stale protection, failure retention and private grants passed');
    } finally { await db.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
