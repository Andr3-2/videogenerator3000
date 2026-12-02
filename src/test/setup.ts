// Loaded before every test file (npm test). Dates in the tests are local times; pin the zone the app runs in, so the
// results don't depend on the machine and clock changes (last Sunday of March / October) are covered.
process.env.TZ = "Europe/Lisbon";
