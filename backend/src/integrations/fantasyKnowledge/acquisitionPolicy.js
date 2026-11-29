const defaults = { freeAgents: 900000, transactions: 300000, injuries: 300000 };
const envKeys = { freeAgents: 'PLAYERS', transactions: 'TRANSACTIONS', injuries: 'INJURIES' };
function intervals(env = process.env) {
    return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => {
        const raw = Number(env[`ATLAS_FANTASY_${envKeys[key]}_INTERVAL_MS`] || fallback);
        return [key, Number.isFinite(raw) ? Math.max(60000, Math.min(raw, 86400000)) : fallback];
    }));
}
function due(previous, now, force = false, cadence = intervals()) {
    return Object.keys(defaults).filter(key => {
        const state = previous?.acquisition?.[key];
        const last = Date.parse(state?.attemptedAt || state?.checkedAt);
        const delay = Math.min(cadence[key] * 2 ** Math.min(state?.failures || 0, 5), 86400000);
        return force || !Number.isFinite(last) || now - last >= delay;
    });
}
function merge(previous, next) {
    next.acquisition ||= {};
    const owned = new Set(next.teams.flatMap(team => team.roster).map(player => player.playerId));
    for (const key of Object.keys(defaults)) {
        const state = next.acquisition[key] || { status: 'failure' }, old = previous?.acquisition?.[key];
        if (state.status === 'skipped') next.acquisition[key] = old ? { ...old, reused: true } : { status: 'unavailable' };
        else if (state.status === 'failure') next.acquisition[key] = { ...old, status: 'failure', code: 'SOURCE_UNAVAILABLE',
            attemptedAt: next.fetchedAt, checkedAt: old?.checkedAt || null, failures: (old?.failures || 0) + 1, reused: true };
        else next.acquisition[key] = { ...state, attemptedAt: next.fetchedAt, failures: 0, reused: false };
        if (['failure', 'skipped'].includes(state.status)) {
            if (key === 'freeAgents') next.freeAgents = previous?.freeAgents || [];
            if (key === 'transactions') next.transactions = previous?.transactions || [];
        }
    }
    next.freeAgents = next.freeAgents.filter(player => !owned.has(player.playerId));
    next.freeAgentLimit = next.acquisition.freeAgents.limit || 0;
    next.coverage.freeAgentsComplete = next.acquisition.freeAgents.complete === true && !next.acquisition.freeAgents.reused;
    return next;
}
module.exports = { intervals, due, merge };
