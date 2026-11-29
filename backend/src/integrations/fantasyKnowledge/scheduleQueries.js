const math = require('../espnFantasyAnalysis');
const refs = require('./references');
const dates = require('./timeWindow');
const { format: time } = require('../../response/friendlyTime');
const number = value => Math.round(value * 100) / 100;
function calendar(snapshot, parameters, now) {
    if (parameters.day) {
        const date = dates.resolve(parameters.day, { now, zone: 'America/New_York' }).date;
        const knownDates = snapshot.games.filter(game => Number.isFinite(game.startAt)).map(game => math.day(game.startAt)).sort();
        if (!knownDates.length || date < knownDates[0] || date > knownDates.at(-1)) throw new Error('That date is outside the verified NBA calendar.');
        return { start: date, end: date, period: snapshot.matchupPeriod, dates: new Set([date]) };
    }
    return math.windowFor(snapshot, parameters.window || 'current');
}
function schedule(snapshot, parameters, config, now = Date.now()) {
    require('./queryParameters').validate('schedule', parameters);
    const window = calendar(snapshot, parameters, now);
    const games = snapshot.games.filter(game => Number.isFinite(game.startAt) && window.dates.has(math.day(game.startAt)));
    const count = player => {
        if (player.proTeamId == null || !snapshot.games.some(game => game.home === player.proTeamId || game.away === player.proTeamId)) return { total: null, remaining: null };
        const own = games.filter(game => game.home === player.proTeamId || game.away === player.proTeamId);
        return { total: own.length, remaining: own.filter(game => game.startAt > now && !game.completed).length, uncertain: own.some(game => game.startTimeTBD) };
    };
    const named = refs.players(snapshot, parameters.players);
    if (named.length && parameters.team && parameters.team !== 'league') {
        const selectedIds = new Set(refs.teams(snapshot, parameters.team, config.teamId).flatMap(team => team.roster).map(player => player.playerId));
        if (named.some(player => !selectedIds.has(player.playerId))) throw new Error('One of those players is not on the requested fantasy team. Please clarify the scope.');
    }
    let rows;
    if (named.length) rows = named.map(player => {
        const value = count(player);
        return `${player.name}: ${value.total === null ? 'schedule unavailable' : `${value.total} scheduled games, ${value.remaining} not yet started`}${value.uncertain ? '; start times uncertain' : ''}.`;
    });
    else rows = refs.teams(snapshot, parameters.team || 'league', config.teamId).map(team => {
        const values = team.roster.map(count), unknown = values.filter(value => value.total === null).length;
        return { name: team.team_name, total: values.reduce((sum, value) => sum + (value.total || 0), 0),
            remaining: values.reduce((sum, value) => sum + (value.remaining || 0), 0), unknown,
            uncertain: values.some(value => value.uncertain) };
    }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).map(team => `${team.name}: ${team.total} scheduled roster appearances, ${team.remaining} not yet started${team.unknown ? `; ${team.unknown} players have unknown schedules, so this is incomplete` : ''}${team.uncertain ? '; some start times uncertain' : ''}.`);
    return [`For ${window.start}${window.end !== window.start ? ` through ${window.end}` : ''} (NBA calendar, Eastern time):`, ...rows,
        'These are scheduled appearances, including bench and injured-reserve players, not guaranteed participation or counted fantasy starts.', `Checked ${time(snapshot.fetchedAt)}.`].join('\n\n');
}
function daily(snapshot, parameters, config, now = Date.now()) {
    require('./queryParameters').validate('daily_forecast', parameters);
    math.check(snapshot);
    const window = calendar(snapshot, parameters, now);
    if (window.start < math.day(now)) throw new Error('A past day needs actual results, not a new production forecast.');
    const current = math.windowFor(snapshot, 'current');
    if (!current.dates.has(window.start)) throw new Error('Daily forecasts currently use the current matchup’s recorded starters. That day is outside this matchup.');
    if (parameters.players?.length) throw new Error('Daily team forecasts use recorded starting lineups; request a player schedule separately.');
    const selected = parameters.team ? refs.teams(snapshot, parameters.team, config.teamId)
        : [...refs.teams(snapshot, 'mine', config.teamId), ...refs.teams(snapshot, 'opponent', config.teamId)];
    const rows = selected.map(team => {
        if (team.roster.some(player => !player.lineupSlot)) throw new Error(`Lineup slots are missing for ${team.team_name}.`);
        const starters = team.roster.filter(player => !['IR', 'BE', 'BN'].includes(player.lineupSlot));
        // Age of a snapshot must not turn already-started games into future production.
        const currentSnapshot = { ...snapshot, fetchedAt: new Date(now).toISOString() };
        const estimates = starters.map(player => math.projection(player, currentSnapshot, window));
        const incomplete = estimates.some(row => row.missingRate || row.scheduleUnknown);
        return `${team.team_name}: ${incomplete ? 'a complete points forecast is unavailable' : `${number(estimates.reduce((sum, row) => sum + row.low, 0))}–${number(estimates.reduce((sum, row) => sum + row.high, 0))} projected additional points`}`
            + ` from ${estimates.reduce((sum, row) => sum + row.remainingGames, 0)} not-yet-started scheduled starter appearances.`
            + (incomplete ? ' Some player rates or schedules are missing.' : '')
            + (estimates.some(row => row.uncertainStartedGames) ? ' Games already started without a final status are excluded from this forecast.' : '');
    });
    return [`For ${window.start} (NBA calendar, Eastern time), using each team’s recorded starters:`, ...rows,
        'This estimates remaining production for that day, not a weekly final score or a win probability. Injury-flagged players contribute zero in the lower scenario; the upper scenario permits games on or after tentative return dates, or all remaining games when no date is known. Lineup changes and actual participation can change the result.',
        `Checked ${time(snapshot.fetchedAt)}.`].join('\n\n');
}
module.exports = { calendar, schedule, daily };
