const math = require('../espnFantasyAnalysis');
const { resolve } = require('./timeWindow');
const { format: time } = require('../../response/friendlyTime');
async function query({ snapshot, parameters = {}, repository, config, now = Date.now() }) {
    if (parameters.day === 'last7days') throw new Error('Choose a single comparison day, or omit the day to use the latest earlier archive.');
    if (parameters.players?.length || (parameters.team && parameters.team !== 'mine') || parameters.window) throw new Error('Projection history currently compares your current matchup with an earlier observation of that same matchup.');
    const currentAt = Date.parse(snapshot.fetchedAt);
    let cutoff = currentAt - 1;
    if (parameters.day && parameters.day !== 'recent') {
        const window = resolve(parameters.day, { now });
        if (window.start > now) throw new Error('Future projection history is not available.');
        cutoff = Math.min(window.end - 1, cutoff);
    }
    const row = await repository.snapshotAt(config, cutoff);
    if (!row) return 'There is no earlier archived snapshot for that comparison yet. I cannot recreate an earlier prediction without its inputs.';
    const previous = row.snapshot;
    const scoped = value => ({ ...value, team: value.teams.find(team => team.team_id === config.teamId) });
    if (previous.matchupPeriod !== snapshot.matchupPeriod) return 'The earlier archive belongs to a different matchup period, so I cannot treat its forecast as an earlier version of this matchup.';
    const before = math.forecast(scoped(previous)), after = math.forecast(scoped(snapshot));
    if (before.rival.teamId !== after.rival.teamId) throw new Error('The opponent changed between snapshots; these forecasts are not directly comparable.');
    if (before.incomplete || after.incomplete) return `The observations from ${time(previous.fetchedAt)} and ${time(snapshot.fetchedAt)} do not both have complete forecast inputs. Missing rates, uncertain schedules or unfinished games prevent a reliable forecast-change comparison.`;
    const range = values => values[0] === values[1] ? String(values[0]) : `${values[0]}–${values[1]}`;
    const lines = [`Recomputed from archived observations at ${time(previous.fetchedAt)} and ${time(snapshot.fetchedAt)}:`,
        `Your final-score scenario: ${range(before.ownFinal)} → ${range(after.ownFinal)} points. Your opponent’s: ${range(before.rivalFinal)} → ${range(after.rivalFinal)} points.`,
        `Your points already earned: ${before.ownScore} → ${after.ownScore}; remaining scheduled starter appearances in the optimized lineup: ${before.own.remainingGames} → ${after.own.remainingGames}.`];
    const changed = require('./model').changes(previous, snapshot).filter(event => ['roster_membership_changed', 'lineup_slot_changed', 'injury_status_changed', 'schedule_changed', 'league_rules_changed'].includes(event.kind));
    const oldPlayers = new Map(previous.teams.flatMap(team => team.roster).map(player => [player.playerId, player]));
    const rateChanges = snapshot.teams.filter(team => [config.teamId, after.rival.teamId].includes(team.team_id)).flatMap(team => team.roster)
        .filter(player => oldPlayers.has(player.playerId) && math.rate(player).value !== math.rate(oldPlayers.get(player.playerId)).value);
    if (changed.length) lines.push(`Observed input changes: ${[...new Set(changed.map(event => event.kind.replace(/_/g, ' ')))].join(', ')}.`);
    if (rateChanges.length) lines.push(`Per-game rate inputs changed for ${rateChanges.map(player => player.name).join(', ')}.`);
    lines.push('These were recalculated with the current algorithm from saved inputs, not retrieved as previously issued predictions. They assume optimized lineups with locks preserved. Time passing, games completing, scores and input changes can move the scenarios; this comparison does not isolate each cause or establish a win probability.');
    return lines.join('\n\n');
}
module.exports = { query };
