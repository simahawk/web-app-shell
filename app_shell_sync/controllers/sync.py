# Copyright 2026 Camptocamp SA (http://www.camptocamp.com)
# @author Simone Orsi <simone.orsi@camptocamp.com>
# License LGPL-3.0 or later (http://www.gnu.org/licenses/lgpl.html).

from werkzeug.http import HTTP_STATUS_CODES

from odoo import http
from odoo.exceptions import AccessDenied, AccessError, MissingError
from odoo.http import request

from ..errors import AppOutdatedError

# Version of the app code run by the client, sent with every call
CLIENT_VERSION_HEADER = "APP-VERSION"


class AppSyncEndpointMixin:
    """Logic of the sync endpoint of an app, independent of the HTTP binding.

    It's not a controller: it works on an environment, so it can be tested
    without HTTP, and bound to a route by any controller (or JSON dispatcher):
    errors are plain exceptions, and the result is a plain dict.
    An app serving its own route inherits it in its controller, overrides
    `_sync_get_app` to find its record, and sets the route in `get_app_sync_route`.
    """

    def _sync_get_app(self, env, app_id):
        """Return the app record designated by the route.

        Override it if the route does not carry the identifier of the app.

        :param env: environment of the request
        :param app_id: identifier of the app, eg: `shopfloor.app:3`
        :raises MissingError: if no app matches
        """
        return env["app.shell.mixin.sync"].get_app_from_identifier(app_id)

    def _sync_run(self, env, app_id, client_version=None):
        """Return the state of the app for the client.

        :param env: environment of the request
        :param app_id: identifier of the app
        :param client_version: version of the app code run by the client
        :raises MissingError: if no app matches
        :raises AccessDenied: if the user cannot sync the app
        :raises AppOutdatedError: if the server does not support the client
        :return: dict, see `get_app_sync_state`
        """
        app = self._sync_get_app(env, app_id)
        app.check_app_sync_access()
        if not app.is_app_client_supported(client_version):
            raise AppOutdatedError(version=app.get_app_sync_version())
        return app.get_app_sync_state()


class AppShellSyncController(AppSyncEndpointMixin, http.Controller):
    """Default route of the sync of the apps.

    The route is public so that the app decides how its users authenticate,
    in `check_app_sync_access`: by default, only authenticated users who can
    read the app get the state.
    """

    @http.route(
        "/appshell/<string:app_id>/sync",
        type="http",
        auth="public",
        methods=["POST"],
        csrf=False,
    )
    def sync(self, app_id):
        """Return the state of the app as JSON."""
        client_version = request.httprequest.headers.get(CLIENT_VERSION_HEADER)
        return self._sync_response(request.env, app_id, client_version)

    def _sync_response(self, env, app_id, client_version):
        """Run the sync and turn its result or error into a JSON response."""
        try:
            state = self._sync_run(env, app_id, client_version)
        except AppOutdatedError as exc:
            return self._json_error(409, exc.description, **exc.rest_json_info)
        except MissingError:
            return self._json_error(404)
        except (AccessDenied, AccessError):
            return self._json_error(403)
        return request.make_json_response(state)

    def _json_error(self, status, description=None, **extra):
        """Return a JSON error response, in the format of the JSON APIs."""
        body = {"code": status, "name": HTTP_STATUS_CODES[status]}
        if description:
            body["description"] = description
        return request.make_json_response({**body, **extra}, status=status)
