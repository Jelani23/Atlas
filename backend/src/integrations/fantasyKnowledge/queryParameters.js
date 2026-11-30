const actions = ['transactions', 'history', 'roster_history', 'schedule', 'daily_forecast', 'projection_history'];
function validate(action, value = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid fantasy parameters.');
    const allowed = ['window', 'give', 'receive', ...(action === 'knowledge' ? ['team'] : actions.includes(action) ? ['team', 'players', 'day'] : [])];
    if (action === 'knowledge' && ((value.window && value.window !== 'current') || value.give?.length || value.receive?.length)) throw new Error('This roster view shows the latest saved lineup, not a future or hypothetical lineup.');
    if (Object.keys(value).some(key => !allowed.includes(key))) throw new Error('Those parameters do not apply to the requested fantasy view.');
    if (value.window && !['current', 'next'].includes(value.window)) throw new Error('Choose current or next matchup period.');
    for (const key of ['give', 'receive', 'players']) if (value[key] !== undefined && (!Array.isArray(value[key]) || value[key].length > (key === 'players' ? 4 : 3)
        || value[key].some(name => typeof name !== 'string' || !name.trim() || name.length > 100))) throw new Error('Use a short list of player names.');
    if (value.team !== undefined && (typeof value.team !== 'string' || !value.team.trim() || value.team.length > 100)) throw new Error('Invalid team reference.');
    if (value.day !== undefined && !['today', 'tomorrow', 'yesterday', 'recent', 'last7days'].includes(value.day) && !require('./timeWindow').weekdayReference(value.day) && !require('./timeWindow').validDate(value.day)) throw new Error('Invalid date reference.');
    if (['roster_history', 'daily_forecast'].includes(action) && (!value.day || ['recent', 'last7days'].includes(value.day))) throw new Error('Which day should I check?');
    if (['schedule', 'daily_forecast'].includes(action) && ['recent', 'last7days'].includes(value.day)) throw new Error('Choose a single day or a current/next matchup period for schedules.');
    if (['transactions','history','roster_history','projection_history'].includes(action) && value.window) throw new Error('Use a historical day rather than a future matchup period.');
    if (actions.includes(action) && (value.give?.length || value.receive?.length)) throw new Error('Trade players do not apply to this view.');
    if (value.day && value.window) throw new Error('Please choose either a day or a matchup period for this view.');
    return value;
}
module.exports = { actions, validate };
