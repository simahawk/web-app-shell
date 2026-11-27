# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

import re
from unittest import mock

from odoo.exceptions import AccessDenied, AccessError, MissingError
from odoo.tests import TransactionCase, new_test_user

from .common import load_fake_app

APP_MODEL = "app.shell.fake.app"


class TestSyncMixin(TransactionCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        load_fake_app(cls)
        cls.user = new_test_user(cls.env, login="sync_user", groups="base.group_user")
        cls.portal = new_test_user(
            cls.env, login="sync_portal", groups="base.group_portal"
        )

    def test_identifier(self):
        """The identifier of an app is its model and its id."""
        self.assertEqual(self.app.get_app_identifier(), f"{APP_MODEL}:{self.app.id}")

    def test_get_app_from_identifier(self):
        """The app of an identifier is found, through any model of the mixin."""
        found = self.env["app.shell.mixin.sync"].get_app_from_identifier(
            f"{APP_MODEL}:{self.app.id}"
        )
        self.assertEqual(found, self.app)

    def test_get_app_from_identifier_not_an_app(self):
        """Identifiers that designate no app of the mixin are all unknown."""
        for app_id in (
            f"{APP_MODEL}:0",
            f"{APP_MODEL}:{self.app.id + 1000}",
            f"{APP_MODEL}:x",
            f"{APP_MODEL}:٣",
            "res.partner:1",
            "no.such.model:1",
            "",
            None,
        ):
            with self.subTest(app_id=app_id), self.assertRaises(MissingError):
                self.env["app.shell.mixin.sync"].get_app_from_identifier(app_id)

    def test_sync_state(self):
        """The state holds the identifier, the version, the data and its hashes."""
        state = self.app.get_app_sync_state()
        self.assertEqual(state["app_id"], f"{APP_MODEL}:{self.app.id}")
        self.assertEqual(state["version"], "2")
        self.assertEqual(state["data"], {"config": {"name": "demo"}})
        self.assertEqual(list(state["data_hashes"]), ["config"])
        self.assertTrue(re.fullmatch(r"[0-9a-f]{64}", state["data_hashes"]["config"]))

    def test_sync_state_hash_follows_data(self):
        """The hash of a key is stable, and changes with its data."""
        before = self.app.get_app_sync_state()["data_hashes"]
        self.assertEqual(self.app.get_app_sync_state()["data_hashes"], before)
        self.app.name = "changed"
        self.assertNotEqual(self.app.get_app_sync_state()["data_hashes"], before)

    def test_sync_info(self):
        """The app info gets the sync route and the forced reload flag."""
        self.assertEqual(
            self.app.get_app_sync_info(),
            {
                "sync_route": f"/appshell/{APP_MODEL}:{self.app.id}/sync",
                "force_reload_on_outdated": True,
            },
        )

    def test_sync_info_custom_route(self):
        """An app serving its own route gives its own route."""
        with mock.patch.object(
            type(self.app), "get_app_sync_route", lambda self: "/my/app/sync"
        ):
            self.assertEqual(self.app.get_app_sync_info()["sync_route"], "/my/app/sync")

    def test_sync_info_for_user_outside_debug(self):
        """The flag is debug only, yet the app info gives it to any user."""
        app = self.app.with_user(self.user)
        with self.assertRaises(AccessError):
            app.read(["force_reload_on_outdated"])
        self.assertTrue(app.get_app_sync_info()["force_reload_on_outdated"])

    def test_check_access_public(self):
        """The public user cannot sync the app."""
        public = self.env.ref("base.public_user")
        with self.assertRaises(AccessDenied):
            self.app.with_user(public).check_app_sync_access()

    def test_check_access_user(self):
        """A user who can read the app can sync it."""
        self.app.with_user(self.user).check_app_sync_access()

    def test_check_access_user_without_read(self):
        """A user who cannot read the app cannot sync it."""
        with self.assertRaises(AccessError):
            self.app.with_user(self.portal).check_app_sync_access()

    def test_sync_notify_off(self):
        """Nothing is sent when the app does not sync on config change."""
        with mock.patch.object(type(self.env["bus.bus"]), "_sendone") as sendone:
            self.app._sync_notify(["config"])
        sendone.assert_not_called()

    def test_sync_notify_on(self):
        """The app channel is notified of the keys, with the app identifier."""
        self.app.sync_on_config_change = True
        with mock.patch.object(type(self.env["bus.bus"]), "_sendone") as sendone:
            self.app._sync_notify(["config"])
        sendone.assert_called_once_with(
            "fake_app/demo",
            "app.sync",
            {"app_id": f"{APP_MODEL}:{self.app.id}", "keys": ["config"]},
        )
