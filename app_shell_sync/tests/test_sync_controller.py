# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

from odoo.tests import HttpCase, new_test_user, tagged

from .common import load_fake_app

APP_MODEL = "app.shell.fake.app"


@tagged("post_install", "-at_install")
class TestSyncController(HttpCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        load_fake_app(cls)
        cls.user = new_test_user(
            cls.env,
            login="sync_user",
            password="sync_user",
            groups="base.group_user",
        )
        cls.app_id = f"{APP_MODEL}:{cls.app.id}"

    def _sync(self, app_id=None, client_version=None):
        """Call the default sync route, as a JSON client does."""
        headers = {"APP-VERSION": client_version} if client_version else {}
        return self.url_open(
            f"/appshell/{app_id or self.app_id}/sync", data="{}", headers=headers
        )

    def test_public_is_forbidden(self):
        """An anonymous client gets a 403 and no state."""
        response = self._sync()
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json(), {"code": 403, "name": "Forbidden"})

    def test_state(self):
        """An authenticated client gets the state of the app."""
        self.authenticate("sync_user", "sync_user")
        response = self._sync()
        self.assertEqual(response.status_code, 200)
        state = response.json()
        self.assertEqual(state["app_id"], self.app_id)
        self.assertEqual(state["version"], "2")
        self.assertEqual(state["data"], {"config": {"name": "demo"}})
        self.assertEqual(list(state["data_hashes"]), ["config"])

    def test_unknown_app(self):
        """The identifier of an unknown app gets a 404."""
        self.authenticate("sync_user", "sync_user")
        response = self._sync(app_id=f"{APP_MODEL}:{self.app.id + 1000}")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json(), {"code": 404, "name": "Not Found"})

    def test_not_an_app(self):
        """The identifier of a record that is not an app gets a 404."""
        self.authenticate("sync_user", "sync_user")
        response = self._sync(app_id="res.partner:1")
        self.assertEqual(response.status_code, 404)

    def test_outdated_client(self):
        """A client the server does not support gets a 409 with the version."""
        self.authenticate("sync_user", "sync_user")
        response = self._sync(client_version="old")
        self.assertEqual(response.status_code, 409)
        body = response.json()
        self.assertEqual(body["code"], 409)
        self.assertEqual(body["name"], "Conflict")
        self.assertEqual(body["version"], "2")

    def test_supported_client(self):
        """A client the server supports gets the state."""
        self.authenticate("sync_user", "sync_user")
        self.assertEqual(self._sync(client_version="1").status_code, 200)
