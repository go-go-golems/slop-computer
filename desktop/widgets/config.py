"""Generate the widget build overlay and two distinct entitlement sets from desktop/."""
import json
import os
import pathlib
import plistlib

out = pathlib.Path("resources/bin/widgets")
out.mkdir(parents=True, exist_ok=True)
group = os.environ["SLOP_WIDGET_GROUP"]
version = os.environ["SLOP_WIDGET_VERSION"]
groups = {"com.apple.security.application-groups": [group]}
host = plistlib.loads(pathlib.Path("resources/entitlements.mac.plist").read_bytes())
host.update(groups)
(out / "host.plist").write_bytes(plistlib.dumps(host))
(out / "extension.plist").write_bytes(plistlib.dumps({**groups, "com.apple.security.app-sandbox": True}))

config = {
    "extends": "./electron-builder.yml",
    "mac": {
        "bundleVersion": version,
        "minimumSystemVersion": "14.0",
        "entitlements": str(out / "host.plist"),
        "signIgnore": [r"/Contents/PlugIns/SlopWidgets\.appex(/|$)"],
        "extendInfo": {
            "SlopWidgetGroup": group,
            "CFBundleURLTypes": [{
                "CFBundleURLName": "Slop widget",
                "CFBundleURLSchemes": ["slop-widget"],
            }],
        },
        "extraFiles": [
            {"from": str(out / "product" / "SlopWidgets.appex"), "to": "PlugIns/SlopWidgets.appex"},
            {"from": str(out / "SlopWidgets.node"), "to": "Resources/SlopWidgets.node"},
        ],
    },
}
(out / "builder.json").write_text(json.dumps(config, indent=2))
