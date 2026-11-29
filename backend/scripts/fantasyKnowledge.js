// Host-only CLI. Never prints credentials or sends league mutations.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const runtime = require('../src/integrations/fantasyKnowledge/runtime');
const action = process.argv[2] || 'sync_status';
if (!['sync', 'sync_status', 'settings', 'knowledge', 'transactions', 'history', 'roster_history', 'schedule', 'daily_forecast', 'projection_history'].includes(action)) {
    console.error('Use sync, sync_status, settings, knowledge, transactions, history, roster_history, schedule, daily_forecast, or projection_history. An optional second argument contains parameters JSON.'); process.exitCode = 1;
} else Promise.resolve().then(() => runtime.query(action, JSON.parse(process.argv[3] || '{}'))).then(console.log).catch(error => {
    console.error(`Fantasy knowledge unavailable (${error.code || 'CONFIGURATION_OR_STORAGE'}). Check configuration and migration 018.`);
    process.exitCode = 1;
}).finally(() => runtime.stop());
