function createRepository(db) {
    const unwrap = result => { if (result.error) throw Object.assign(new Error('Fantasy storage unavailable'), { code: result.error.code || 'STORAGE_ERROR' }); return result.data; };
    const args = config => ({ p_league: config.leagueId, p_season: config.season });
    return {
        async current(config) { return unwrap(await db.from('fantasy_current').select('*').eq('league_id', config.leagueId).eq('season', config.season).maybeSingle().abortSignal(AbortSignal.timeout(3000))); },
        async status(config) { return unwrap(await db.from('fantasy_sync_state').select('*').eq('league_id', config.leagueId).eq('season', config.season).maybeSingle().abortSignal(AbortSignal.timeout(3000))); },
        async events(config, limit = 30) { return unwrap(await db.from('fantasy_events').select('record').eq('league_id', config.leagueId).eq('season', config.season).neq('kind','espn_transaction').order('detected_at', { ascending: false }).limit(Math.min(limit, 100)).abortSignal(AbortSignal.timeout(3000))); },
        async findEvents(config, { start, end, teamId, playerIds = [], limit = 31, source = 'observed' }) {
            if (![start, end].every(Number.isFinite) || start >= end || (teamId !== undefined && !Number.isSafeInteger(teamId)) || playerIds.some(id => !Number.isSafeInteger(id))) throw new Error('Invalid event filters');
            if (!['observed','transactions'].includes(source)) throw new Error('Invalid event source');
            const timeField = source === 'transactions' ? 'record->>occurredAt' : 'detected_at';
            let query = db.from('fantasy_events').select('record').eq('league_id', config.leagueId).eq('season', config.season)
                .gte(timeField, new Date(start).toISOString()).lt(timeField, new Date(end).toISOString());
            query = source === 'transactions' ? query.eq('kind','espn_transaction') : query.neq('kind','espn_transaction');
            if (teamId !== undefined) query = query.or(`record->before->>teamId.eq.${teamId},record->after->>teamId.eq.${teamId},and(kind.eq.standing_changed,record->>entity.eq.${teamId})`);
            if (playerIds.length) query = query.in('record->>entity', playerIds.map(String))
                .in('kind', source === 'transactions' ? ['espn_transaction'] : ['roster_membership_changed', 'lineup_slot_changed', 'injury_status_changed', 'player_eligibility_changed']);
            return unwrap(await query.order(timeField, { ascending: false }).limit(Math.min(Math.max(limit, 1), 101)).abortSignal(AbortSignal.timeout(3000)));
        },
        async snapshotAt(config, at) {
            if (!Number.isFinite(at)) throw new Error('Invalid historical cutoff');
            return unwrap(await db.from('fantasy_history').select('snapshot,observed_at').eq('league_id', config.leagueId).eq('season', config.season)
                .lte('observed_at', new Date(at).toISOString()).order('observed_at', { ascending: false }).limit(1).maybeSingle().abortSignal(AbortSignal.timeout(3000)));
        },
        async baseline(config) { return unwrap(await db.from('fantasy_history').select('observed_at').eq('league_id', config.leagueId).eq('season', config.season)
            .order('observed_at', { ascending: true }).limit(1).maybeSingle().abortSignal(AbortSignal.timeout(3000))); },
        async acquire(config, owner) { return unwrap(await db.rpc('fantasy_acquire', { ...args(config), p_owner: owner }).abortSignal(AbortSignal.timeout(5000))); },
        async commit(config, owner, previous, snapshot, events, revision) {
            const daily = !previous || previous.observed_at.slice(0, 10) !== snapshot.fetchedAt.slice(0, 10);
            return unwrap(await db.rpc('fantasy_commit', { ...args(config), p_owner: owner, p_previous: previous?.revision || null,
                p_revision: revision, p_snapshot: snapshot, p_events: events, p_archive: daily || events.length > 0 }).abortSignal(AbortSignal.timeout(10000)));
        },
        async fail(config, owner, code) { unwrap(await db.rpc('fantasy_fail', { ...args(config), p_owner: owner, p_error: code }).abortSignal(AbortSignal.timeout(5000))); },
    };
}
module.exports = { createRepository };
