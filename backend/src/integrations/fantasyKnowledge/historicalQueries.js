const refs = require('./references');
const dates = require('./timeWindow');
const { format: time } = require('../../response/friendlyTime');
function describe(event) {
    const name = event.after?.name || event.before?.name || event.entity;
    const before = event.before || {}, after = event.after || {};
    let text;
    if (event.kind === 'roster_membership_changed') text = `${name}: ${before.teamName || 'not on a recorded roster'} → ${after.teamName || 'not on a recorded roster'}`;
    else if (event.kind === 'injury_status_changed') text = `${name}: injury status ${before.injuryStatus || 'unknown'} → ${after.injuryStatus || 'unknown'}; estimated return ${after.expectedReturnDate || 'not provided'}`;
    else if (event.kind === 'lineup_slot_changed') text = `${name}: lineup slot ${before.slot || 'unknown'} → ${after.slot || 'unknown'}`;
    else if (event.kind === 'standing_changed') text = `Team ${event.entity}: rank ${before.standing ?? 'unknown'} → ${after.standing ?? 'unknown'}, record ${after.wins ?? '?'}–${after.losses ?? '?'}`;
    else text = `${String(event.kind).replace(/_/g, ' ')} for ${name}`;
    return `${text}. Observed between ${time(event.intervalStart)} and ${time(event.detectedAt)}.`;
}
async function query({ action, parameters = {}, snapshot, repository, config, now = Date.now() }) {
    require('./queryParameters').validate(action, parameters);
    const window = dates.resolve(parameters.day || 'recent', { now });
    if (window.start > now) throw new Error('That day is in the future; no historical observations exist yet.');
    if (action === 'roster_history') {
        const cutoff = Math.min(now, window.end - 1);
        const row = await repository.snapshotAt(config, cutoff);
        if (!row) return 'I have no archived snapshot at or before that day. I cannot reconstruct a roster from before recording began.';
        // Resolve opponent against the historical matchup, not today's opponent.
        const selected = refs.teams(row.snapshot, parameters.team || 'mine', config.teamId);
        if (parameters.players?.length) throw new Error('Historical roster lookup supports teams; use change history for a player.');
        return [`The last archived roster observation on or before ${window.date} was ${time(row.observed_at)}. This is an observation, not proof of the roster at every moment that day.`,
            ...selected.map(team => `${team.team_name}: ${team.roster.map(player => `${player.name}${player.lineupSlot ? ` (${player.lineupSlot})` : ''}`).join(', ')}.`)].join('\n\n');
    }
    const selected = refs.teams(snapshot, parameters.team || 'league', config.teamId);
    const players = refs.players(snapshot, parameters.players);
    const confirmed = action === 'transactions';
    const filters = { source: confirmed ? 'transactions' : 'observed', start: window.start, end: Math.min(window.end, now + 1),
        ...(selected.length === 1 ? { teamId: selected[0].team_id } : {}), playerIds: players.map(player => player.playerId), limit: 31 };
    const [rows, baseline] = await Promise.all([repository.findEvents(config, filters), repository.baseline(config)]);
    const records = rows.map(row => row.record || row);
    if (confirmed) {
        const state = snapshot.acquisition?.transactions;
        return [`ESPN-reported activity for ${window.date}${window.endDate !== window.date ? ` through ${window.endDate}` : ''} (${window.zone}).`,
            records.length ? records.slice(0,30).map(event => `${event.after?.name || event.before?.name || event.entity}: ${event.action.replace(/_/g,' ')}; ${event.before?.teamName || 'origin not reported'} to ${event.after?.teamName || 'destination not reported'}. ESPN timestamp: ${time(event.occurredAt)}.`).join('\n') : 'No matching ESPN activity is stored for that window. This does not establish that no transactions occurred.',
            records.length > 30 ? 'Showing the newest 30 matching records.' : '',
            `Activity feed last successfully checked ${time(state?.checkedAt)}${state?.reused ? '; retained after a skipped or unsuccessful refresh' : ''}. The recent feed is bounded; full historical coverage is not established.`].filter(Boolean).join('\n\n');
    }
    const prefix = `Changes detected ${window.date}${window.endDate !== window.date ? ` through ${window.endDate}` : ''} (${window.zone})${selected.length === 1 ? ` involving ${selected[0].team_name}` : ''}.`;
    const coverage = baseline ? `Recording began ${time(baseline.observed_at)}.` : 'The recording baseline is unavailable.';
    return [prefix, records.length ? records.slice(0, 30).map(describe).join('\n') : 'No matching changes were recorded in that detection window; this does not prove no transactions occurred.',
        records.length > 30 ? 'Showing the newest 30 matching observations; narrow the date or player to see a smaller result.' : '',
        coverage, 'These are differences between verified snapshots, not confirmed ESPN transaction records. The change itself may have occurred before the day it was detected.'].filter(Boolean).join('\n\n');
}
module.exports = { query, describe };
