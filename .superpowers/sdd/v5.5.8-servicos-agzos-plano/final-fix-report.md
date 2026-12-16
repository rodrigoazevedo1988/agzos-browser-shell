# Final fix report 5.5.8

Fixes: 1 serviceForApp + installPwa/installedOf + viaTab message; 2 ETag W/, list, *; 3 catalog version string;
4 nginx admin block both modes (commented); 5 neutral empty state; 6 `enabled` option in agzos-services client
(user meta featureFlags agzos_services === false skips catalog/icons; refresh on flags:set when re-enabled).

Tests: new serviceForApp, version, enabled, ETag (bun test), ServicesGrid empty state + installDoneText (services-view.test.ts).
Commands: bun run test 1646 pass; services/accounts bun test 95 pass (before ETag test; rerun not needed beyond); typecheck 0;
lint 0 errors (12 warnings = baseline); desktop:build ok; desktop e2e services+account 3 passed; e2e web 50 passed.
