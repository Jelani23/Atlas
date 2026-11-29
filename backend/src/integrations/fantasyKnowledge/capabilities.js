// Availability describes our verified implementation, not all possible ESPN APIs.
function inventory(snapshot) {
    const at = snapshot?.fetchedAt || null;
    return [
        ['settings', 'League scoring weights, lineup slots, locks, acquisition/trade/schedule settings', !!snapshot?.scoringRules?.length, 'Missing settings remain unknown.'],
        ['knowledge', 'League-wide current rosters, identities, status and averages', !!snapshot?.teams?.length, 'Snapshot, not a live feed.'],
        ['transactions', 'Persisted ESPN-reported activity', snapshot?.acquisition?.transactions?.checkedAt != null, 'Bounded recent feed with source timestamps; not complete historical coverage.'],
        ['history', 'Persisted state changes since the baseline', !!snapshot, 'Inferred observations; not verified transaction records or pre-installation history.'],
        ['roster_history', 'Archived team rosters on or before a requested day', !!snapshot, 'Requires a stored archive; not a complete moment-by-moment history.'],
        ['daily_forecast', 'Remaining daily production using recorded starters', !!snapshot, 'Current matchup only; not a daily final score or a win probability.'],
        ['projection_history', 'Recalculate and compare forecasts from archived inputs', !!snapshot, 'Same matchup only; not a log of predictions originally issued.'],
        ['forecast', 'Current weekly matchup scenarios', !!snapshot, 'Requires supported scoring/locks and complete inputs; no calibrated probabilities.'],
        ['free_agents', 'Paginated available-player pool', !!snapshot?.freeAgents, `${snapshot?.freeAgents?.length || 0} candidates; configured cap ${snapshot?.freeAgentLimit || 500}. ${snapshot?.coverage?.freeAgentsComplete ? 'End of pages reached at collection time.' : 'Coverage is partial or retained.'}`],
        ['schedule', 'NBA calendar and fantasy matchup schedule', !!snapshot?.games?.length, 'Schedule is not guaranteed participation; changes are possible.'],
    ].map(([tool, purpose, available, limitation]) => ({ tool, purpose, implemented: true, lastSuccessfulSnapshot: available ? at : null, status: available ? 'retrieved' : 'not_yet_verified', limitation }));
}
module.exports = { inventory };
