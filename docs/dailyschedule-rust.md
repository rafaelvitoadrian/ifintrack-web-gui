# Daily Schedule Rust

The existing menu supports the Rust scheduler with one authenticated session.
Set these runtime variables on Node or Cloudflare Pages. In Vite set them on both the proxy and dev server.

```dotenv
AKUN_API_HOST=http://127.0.0.1:9091
AKUN_DAILY_SCHEDULE_HOST=http://127.0.0.1:9092
AKUN_DAILY_SCHEDULE_AUTH=session
```

Use trusted HTTPS origins reachable by the Worker. For the embedded PostgreSQL deployment set both hosts to the same account API origin and enable DAILY_SCHEDULE_ENABLED=true on the account server. The production Pages app defaults to the embedded Railway backend. The separate scheduler remains supported. Configure the same account API on the scheduler. Supply no database secrets to the GUI. Keep the account API selected on login. The configured scheduler host overrides browser storage in session mode. A user needs the DailySchedule function with View, Initiate or Approve access. This mode forwards the existing Bearer through the proxy, skips the legacy user lookup and ignores client role headers. Set session mode only for the new scheduler. Without that setting the Java integration uses its original headers and never receives a token.

Run `npm ci`, `npm test`, `npm run build`, then `node server/serve.cjs --port 5191`. For local QA use the scheduler's optional demo command on a disposable database. Open Daily Schedule, check the service and date, view details and Gantt, then trigger Log iFinTrack. After processing the row should show DONE.

The live browser test requires the demo database and an existing account with Approve access. Supply the local URL in DS_TEST_UI and email and password in DS_TEST_EMAIL and DS_TEST_PASSWORD. Run `node scripts/test-schedule-live.cjs`. Set DS_TEST_TRIGGER=yes only on the disposable demo to run LogAction. Set CHROMIUM_PATH to use a system browser.
