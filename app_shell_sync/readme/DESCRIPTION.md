Keep a single page app in sync with the server, without polling.

The sync pulls the state of the app when a bus notification or a reconnection says something may have changed, and when a version change is detected. Data changes are emitted on the event hub with the changed keys. A new version of the code reloads the page, unless the user is busy: then the update waits for a safe moment.
