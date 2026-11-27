Draft, not tested in a running app yet. The client is in place with unit tests (Vitest); the server side is not.

Done: the sync manager `AppSync` / `start_sync`: triggers (notification, reconnect, bus outdated, version change, 409), data hash diff, update postponed while busy, reload guard, retries with backoff.

Open, to decide before the server side:
- owner of the sync endpoint (`app/sync`) and of the version notifier: the app module or the core;
- how the version is computed (composite hash of the app's JS, see the sync analysis) and how it is reported in the response headers;
- connectivity: reachability probe and online state, not in this draft;
- upgrade manager (local data migrations): not in the first version.
