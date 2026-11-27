# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

import hashlib
import json

from odoo import api, fields, models
from odoo.exceptions import AccessDenied, MissingError


def _hash_value(value):
    """Return a stable hash of a JSON serializable value."""
    dumped = json.dumps(value, sort_keys=True, default=str)
    return hashlib.sha256(dumped.encode()).hexdigest()


class AppShellSyncMixin(models.AbstractModel):
    """Sync the state of a single page app with the server.

    Inherit this mixin on the model describing your app. Implement
    `get_app_sync_data` to return the data the app syncs, by key: the
    hashes and the notifications are computed from it.
    """

    _name = "app.shell.mixin.sync"
    _inherit = ["app.shell.mixin.bus"]
    _description = "App shell: sync"

    sync_on_config_change = fields.Boolean(
        string="Sync on config change",
        help="Notify the apps when their configuration changes, "
        "so that they sync it in background.",
    )
    force_reload_on_outdated = fields.Boolean(
        string="Force reload on outdated",
        default=True,
        groups="base.group_no_one",
        help="Technical setting, visible in debug mode only.\n"
        "When a client is outdated (the server answers 409), reload the page "
        "even if the app is busy, so that no stale client keeps running. "
        "Unset it only for an app that must never be interrupted: the "
        "outdated client then waits for the app to be idle.",
    )

    @api.model
    def get_app_from_identifier(self, app_id):
        """Return the app record of an app identifier.

        The identifier may come from a client: it must designate a record of
        a model using this mixin, whatever else is asked.

        :param app_id: string `<model>:<id>`, eg: `shopfloor.app:3`
        :raises MissingError: if the identifier does not match an app record
        :return: record of the app model
        """
        model_name, _sep, res_id = (app_id or "").partition(":")
        if (
            model_name not in self.env
            or not (res_id.isascii() and res_id.isdigit())
            or not isinstance(self.env[model_name], type(self))
        ):
            raise MissingError(self.env._("Unknown app"))
        app = self.env[model_name].browse(int(res_id))
        if not app.exists():
            raise MissingError(self.env._("Unknown app"))
        return app

    def get_app_sync_data(self):
        """Return the data the app syncs, by key.

        Override it on the app model: the default is no data.

        :return: dict `{key: JSON serializable value}`
        """
        return {}

    def get_app_sync_version(self):
        """Return the version of the app code served by the server.

        Override it on the app model: the client reloads when it differs
        from the one it runs. The default is no version, so no reload.

        :return: string or None
        """
        return None

    def get_app_sync_state(self):
        """Return the state of the app pulled by the client.

        :return: dict with the `app_id`, the `version`, the `data_hashes` of
            each key and the `data` itself
        """
        self.ensure_one()
        data = self.get_app_sync_data()
        return {
            "app_id": self.get_app_identifier(),
            "version": self.get_app_sync_version(),
            "data_hashes": {key: _hash_value(value) for key, value in data.items()},
            "data": data,
        }

    def is_app_client_supported(self, client_version):
        """Tell if the server still supports a client of the given version.

        Override it on the app model when a release breaks the compatibility
        of the API: unsupported clients get a 409 and must reload.
        The default supports every client.

        :param client_version: version sent by the client, can be None
        :return: bool
        """
        return True

    def check_app_sync_access(self):
        """Check that the current user can sync the app.

        Called by the sync endpoint on the app of the route. The default accepts
        the authenticated users who can read the app: override it for another
        authentication (eg: API key).

        :raises AccessDenied: for the public user
        :raises AccessError: if the user cannot read the app
        """
        self.ensure_one()
        if self.env.user._is_public():
            raise AccessDenied()
        self.check_access("read")

    def get_app_sync_route(self):
        """Return the route of the sync endpoint of the app.

        The default is the route of `app_shell_sync`. Override it on the app
        model for an app serving its own route. The client gets it with the
        app info.

        :return: string
        """
        self.ensure_one()
        return f"/appshell/{self.get_app_identifier()}/sync"

    def get_app_sync_info(self):
        """Return the sync settings to add to the app info.

        :return: dict with `sync_route` and `force_reload_on_outdated`
        """
        self.ensure_one()
        return {
            "sync_route": self.get_app_sync_route(),
            # Technical setting readable in debug mode only: the client needs
            # it whoever the user is, so read it as superuser.
            "force_reload_on_outdated": self.sudo().force_reload_on_outdated,
        }

    def _sync_notify(self, keys):
        """Notify the apps of the given data keys changed.

        Sent only to the apps with `sync_on_config_change` set.

        :param keys: list of the keys changed, eg: `["config"]`
        """
        for app in self.filtered("sync_on_config_change"):
            app._send_app_bus_message("app.sync", {"keys": list(keys)})
