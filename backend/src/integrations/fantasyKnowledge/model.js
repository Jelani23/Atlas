const { createHash } = require('node:crypto');
function stable(value) {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
    return value;
}
const hash = value => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
function validate(snapshot, config, now = Date.now()) {
    const fail = () => { throw Object.assign(new Error('Incomplete or invalid ESPN snapshot'), { code: 'INVALID_SNAPSHOT' }); };
    if (!snapshot || snapshot.error || snapshot.snapshotVersion !== 1 || snapshot.leagueId !== config.leagueId || snapshot.season !== config.season) fail();
    const time = Date.parse(snapshot.fetchedAt);
    if (!Number.isFinite(time) || time > now + 300000 || time < now - 86400000) fail();
    if (!snapshot.coverage?.rostersComplete || !Number.isInteger(snapshot.coverage.expectedTeams)
        || !Array.isArray(snapshot.teams) || snapshot.teams.length !== snapshot.coverage.expectedTeams || !snapshot.teams.length) fail();
    const teams = new Set(), players = new Set();
    for (const team of snapshot.teams) {
        if (!Number.isSafeInteger(team.team_id) || teams.has(team.team_id) || !Array.isArray(team.roster) || !team.roster.length) fail();
        teams.add(team.team_id);
        for (const player of team.roster) {
            if (!Number.isSafeInteger(player.playerId) || players.has(player.playerId) || typeof player.name !== 'string') fail();
            players.add(player.playerId);
        }
    }
    if (config.teamId && (!teams.has(config.teamId) || snapshot.team?.team_id !== config.teamId)) fail();
    if (!snapshot.settings?.scoringSettings || !Array.isArray(snapshot.settings.scoringSettings.scoringItems)
        || !snapshot.settings.scoringSettings.scoringItems.length || !snapshot.settings.rosterSettings?.lineupSlotCounts) fail();
    if (snapshot.settings.scoringSettings.scoringItems.some(item => !Number.isInteger(item.statId) || !Number.isFinite(item.points))) fail();
    if (!Array.isArray(snapshot.games) || !snapshot.games.length || !Array.isArray(snapshot.matchups) || !Array.isArray(snapshot.freeAgents)) fail();
    if (snapshot.transactions !== undefined && (!Array.isArray(snapshot.transactions) || snapshot.transactions.length > 6250
        || snapshot.transactions.some(row => !/^[a-f0-9]{64}$/.test(row.sourceId || '') || !Number.isSafeInteger(row.playerId)
            || !['added','waiver_added','dropped','traded'].includes(row.action) || typeof row.name !== 'string'
            || !Number.isFinite(Date.parse(row.occurredAt)) || Date.parse(row.occurredAt) > now + 300000
            || [row.fromTeamId,row.toTeamId].some(id => id != null && !Number.isSafeInteger(id))))) fail();
    return snapshot;
}
function changes(previous, next) {
    if (!previous) return []; // Baseline is not a batch of acquisitions.
    const events = [];
    const add = (kind, entity, before, after) => {
        if (hash(before) === hash(after)) return;
        const event = { kind, entity, before, after, provenance: 'inferred_from_verified_snapshots',
            occurredAt: null, intervalStart: previous.fetchedAt, detectedAt: next.fetchedAt,
            note: 'Observed between snapshots; not a verified ESPN transaction or exact occurrence time.' };
        event.id = hash([next.leagueId, next.season, previous.fetchedAt, next.fetchedAt, kind, entity, before, after]);
        events.push(event);
    };
    const rosters = snapshot => new Map(snapshot.teams.flatMap(team => team.roster.map(player => [player.playerId, {
        teamId: team.team_id, teamName: team.team_name, name: player.name, slot: player.lineupSlot,
        injuryStatus: player.injuryStatus ?? null, expectedReturnDate: player.expectedReturnDate ?? null,
        proTeam: player.proTeam ?? null, eligibleSlots: player.eligibleSlots || [],
    }])));
    const before = rosters(previous), after = rosters(next);
    for (const id of new Set([...before.keys(), ...after.keys()])) {
        const a = before.get(id), b = after.get(id);
        if (a?.teamId !== b?.teamId) add('roster_membership_changed', String(id), a || null, b || null);
        else {
            if (a.slot !== b.slot) add('lineup_slot_changed', String(id), a, b);
            if (a.injuryStatus !== b.injuryStatus || a.expectedReturnDate !== b.expectedReturnDate) add('injury_status_changed', String(id), a, b);
            if (a.proTeam !== b.proTeam || hash(a.eligibleSlots) !== hash(b.eligibleSlots)) add('player_eligibility_changed', String(id), a, b);
        }
    }
    add('league_rules_changed', String(next.leagueId), previous.settings, next.settings);
    for (const team of next.teams) {
        const old = previous.teams.find(t => t.team_id === team.team_id);
        if (old) add('standing_changed', String(team.team_id),
            { standing: old.standing ?? null, wins: old.wins ?? null, losses: old.losses ?? null },
            { standing: team.standing ?? null, wins: team.wins ?? null, losses: team.losses ?? null });
    }
    const games = new Map(previous.games.map(game => [game.id, game]));
    const schedule = game => ({ startAt: game.startAt, home: game.home, away: game.away, startTimeTBD: game.startTimeTBD });
    for (const game of next.games) if (games.has(game.id)) add('schedule_changed', String(game.id), schedule(games.get(game.id)), schedule(game));
    // Scores update continuously; retain history on completion, not every point.
    for (const matchup of next.matchups) {
        const old = previous.matchups.find(m => m.homeId === matchup.homeId && m.awayId === matchup.awayId);
        if (old && matchup.winner && matchup.winner !== 'UNDECIDED' && old.winner !== matchup.winner)
            add('matchup_outcome_changed', `${next.matchupPeriod}:${matchup.homeId}:${matchup.awayId}`, old, matchup);
    }
    return events;
}
function retainPartialDetails(previous, next) {
    if (!previous || !next.injuryDetailsNotice) return next;
    const players = snapshot => [...snapshot.teams.flatMap(team => team.roster), ...snapshot.freeAgents];
    const old = new Map(players(previous).map(player => [player.playerId, player]));
    for (const player of players(next)) {
        const prior = old.get(player.playerId);
        if (!prior || prior.injuryStatus !== player.injuryStatus) continue;
        for (const key of ['injuryReason', 'injurySource', 'injuryUpdatedAt', 'returnTimetableUnconfirmed']) {
            if (player[key] == null && prior[key] != null) { player[key] = prior[key]; player.injuryDetailsRetainedFrom = previous.fetchedAt; }
        }
    }
    return next;
}
module.exports = { hash, validate, changes, retainPartialDetails };
