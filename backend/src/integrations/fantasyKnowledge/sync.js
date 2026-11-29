const { randomUUID } = require('node:crypto');
const { validate, changes, hash, retainPartialDetails } = require('./model');
function createSync({ repository, config, fetch, intervalMs = 300000, log = () => {}, now = Date.now,
    schedule = setTimeout, unschedule = clearTimeout }) {
    const owner = randomUUID(); let pending, timer, stopped = true, failures = 0;
    async function run({ force = true } = {}) {
        if (pending) return pending;
        pending = (async () => {
            let acquired = false;
            try {
                if (!force && repository.status) {
                    const health = await repository.status(config);
                    failures = health?.failures || 0;
                    const backoff = Math.min(intervalMs * 2 ** Math.min(failures, 5), 3600000);
                    if (health?.last_success && !failures && now() - Date.parse(health.last_success) < intervalMs) return { status: 'fresh' };
                    if (failures && health.last_attempt && now() - Date.parse(health.last_attempt) < backoff) return { status: 'backoff' };
                }
                acquired = await repository.acquire(config, owner);
                if (!acquired) return { status: 'busy' };
                const previous = await repository.current(config);
                const snapshot = validate(await fetch(config, { previous: previous?.snapshot, force }), config, now());
                retainPartialDetails(previous?.snapshot, snapshot);
                if (previous && Date.parse(snapshot.fetchedAt) <= Date.parse(previous.observed_at)) throw Object.assign(new Error('Older snapshot'), { code: 'SUPERSEDED' });
                const events = [...changes(previous?.snapshot, snapshot), ...require('./transactionEvents').events(previous?.snapshot, snapshot)];
                await repository.commit(config, owner, previous, snapshot, events, hash(snapshot));
                failures = 0;
                const result = { status: 'success', at: snapshot.fetchedAt, teams: snapshot.teams.length, events: events.length,
                    incompleteSources: Object.entries(snapshot.acquisition || {}).filter(([, state]) => ['failure','unavailable'].includes(state.status)).map(([key]) => key) };
                log(result); return result;
            } catch (error) {
                failures++;
                // Do not log API payloads, credentials, or arbitrary exception text.
                const code = /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'SYNC_FAILED';
                if (acquired) await repository.fail(config, owner, code).catch(() => {});
                const result = { status: 'failure', code, retainedPreviousState: true }; log(result); return result;
            }
        })().finally(() => { pending = null; });
        return pending;
    }
    async function tick() {
        await run({ force: false });
        if (!stopped) { timer = schedule(tick, Math.min(intervalMs * 2 ** Math.min(failures, 5), 3600000)); timer.unref?.(); }
    }
    return {
        run,
        start() { if (!stopped) return; stopped = false; timer = schedule(tick, 15000); timer.unref?.(); },
        async stop() { stopped = true; unschedule(timer); await pending; },
    };
}
module.exports = { createSync };
