const { hash } = require('./model');
function events(previous, next) {
    if (!['success', 'partial'].includes(next.acquisition?.transactions?.status) || next.acquisition.transactions.reused) return [];
    const known = new Set((previous?.transactions || []).map(row => row.sourceId));
    return (next.transactions || []).filter(row => !known.has(row.sourceId)).map(row => ({
        id: hash(['espn_transaction', next.leagueId, next.season, row.sourceId]), kind: 'espn_transaction',
        entity: String(row.playerId), action: row.action, provenance: 'ESPN_reported_activity',
        occurredAt: new Date(row.occurredAt).toISOString(), detectedAt: next.fetchedAt, intervalStart: null,
        before: { name: row.name, teamId: row.fromTeamId, teamName: row.fromTeamName },
        after: { name: row.name, teamId: row.toTeamId, teamName: row.toTeamName },
        note: 'Timestamp reported by the ESPN activity feed; no league mutation performed.'
    }));
}
module.exports = { events };
