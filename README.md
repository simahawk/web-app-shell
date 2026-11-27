
[![Support the OCA](https://odoo-community.org/readme-banner-image)](https://odoo-community.org/get-involved?utm_source=repo-readme)

# Web app shell
[![Runboat](https://img.shields.io/badge/runboat-Try%20me-875A7B.png)](https://runboat.odoo-community.org/builds?repo=OCA/web-app-shell&target_branch=18.0)
[![Pre-commit Status](https://github.com/OCA/web-app-shell/actions/workflows/pre-commit.yml/badge.svg?branch=18.0)](https://github.com/OCA/web-app-shell/actions/workflows/pre-commit.yml?query=branch%3A18.0)
[![Build Status](https://github.com/OCA/web-app-shell/actions/workflows/test.yml/badge.svg?branch=18.0)](https://github.com/OCA/web-app-shell/actions/workflows/test.yml?query=branch%3A18.0)
[![codecov](https://codecov.io/gh/OCA/web-app-shell/branch/18.0/graph/badge.svg)](https://codecov.io/gh/OCA/web-app-shell)
[![Translation Status](https://translation.odoo-community.org/widgets/web-app-shell-18-0/-/svg-badge.svg)](https://translation.odoo-community.org/engage/web-app-shell-18-0/?utm_source=widget)

<!-- /!\ do not modify above this line -->

Host standalone JS web app tools

## JS tests

Unit tests run with [Vitest](https://vitest.dev) from the repository root:

    npm ci
    npm test

Tests live in `js_tests/`, next to the modules they import from
`app_shell_*/static/src/`. Browser-specific code (`window`, `document`) is
tested in jsdom: the test file declares it with a
`// @vitest-environment jsdom` comment on its first line.

## Architecture

![Architecture of the app shell](docs/architecture.svg)

A single page app built on the shell uses:

- `app_shell_core`: the import map of the app's JS (`app.shell.mixin.importmap`) and
  the event hub every client service talks through;
- `app_shell_bus`: the public channel of the app on Odoo's bus, and the client of
  Odoo's websocket worker;
- `app_shell_sync`: the state pulled from a route, the version check, and the soft
  (data) and hard (page) reloads.

The app inherits the mixins it needs on its model and implements their hooks, in
violet in the diagram, which follows a change from the server to the app. The default
route of the sync, `/appshell/<app_id>/sync`, can be replaced by the route of the
app, see `get_app_sync_route`.

<!-- /!\ do not modify below this line -->

<!-- prettier-ignore-start -->

[//]: # (addons)

This part will be replaced when running the oca-gen-addons-table script from OCA/maintainer-tools.

[//]: # (end addons)

<!-- prettier-ignore-end -->

## Licenses

This repository is licensed under [AGPL-3.0](LICENSE).

However, each module can have a totally different license, as long as they adhere to Odoo Community Association (OCA)
policy. Consult each module's `__manifest__.py` file, which contains a `license` key
that explains its license.

----
OCA, or the [Odoo Community Association](http://odoo-community.org/), is a nonprofit
organization whose mission is to support the collaborative development of Odoo features
and promote its widespread use.
