# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

from odoo_test_helper import FakeModelLoader


def load_fake_app(cls):
    """Load the fake app model for a test class and create one app.

    Internal users can read the fake apps.
    """
    cls.loader = FakeModelLoader(cls.env, cls.__module__)
    cls.loader.backup_registry()
    # Restore the registry once the class is done, whatever happens next:
    # a fake model failing to load must not stay in the registry of the
    # next test classes.
    cls.addClassCleanup(cls.loader.restore_registry)
    from .models import FakeApp

    cls.loader.update_registry((FakeApp,))
    # Odoo checks that tests do not add attributes to the models: the fake
    # model is new, so its own attributes are the expected ones.
    cls.attrs_before[FakeApp._name] = {
        *vars(cls.registry[FakeApp._name]),
        "__annotations__",
        "__annotate_func__",
        "__annotations_cache__",
        "_rec_name",
    }
    cls.env["ir.model.access"].create(
        {
            "name": "fake app: users read",
            "model_id": cls.env["ir.model"]._get_id(FakeApp._name),
            "group_id": cls.env.ref("base.group_user").id,
            "perm_read": True,
        }
    )
    cls.app = cls.env[FakeApp._name].create({"name": "demo"})
