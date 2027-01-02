"""Check public production responses against the checked-out release catalog."""

import json
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import BadZipFile, ZipFile

BASE = "https://start.mugsun.com"
SOURCES = ("boot", "pc", "app")
ROOT = "release-check"


def require(condition, field):
    if not condition:
        raise ValueError(f"Missing or inconsistent {field}")


def fetch(path, dest, payload=None):
    args = ["curl", "--fail", "--silent", "--show-error", "--max-time", "60",
            "--connect-timeout", "10", "--max-filesize", str(128 << 20),
            "--header", "Cache-Control: no-cache", "--output", str(dest)]
    if payload:
        args.extend(["--header", "Content-Type: application/json",
                     "--data-binary", json.dumps(payload)])
    subprocess.run([*args, BASE + path], check=True)


def check_api(catalog, metadata, health):
    platform = catalog["platform"]
    require(metadata["catalogVersion"] == health["catalogVersion"] == catalog["catalogVersion"],
            "metadata/healthz catalogVersion")
    require(metadata["platform"] == platform and platform["javaVersion"] == "25", "platform / JDK")
    require(metadata["databases"] == catalog["databases"], "database capabilities")
    require(health["mugsunCoreVersion"] == platform["mugsunCoreVersion"], "healthz core")
    require(health["status"] == "UP", "healthz status")
    for repo in SOURCES:
        source = health["sources"][repo]
        version = platform[repo + "Version"]
        require(metadata["sourcesReady"][repo] is True and source["ready"] is True, repo + " readiness")
        require(source["version"] == version, repo + " version")
        info = source["provenance"]
        require(info["origin"] == "release" and info["tag"] == "v" + version, repo + " release")
        require(re.fullmatch("[0-9a-f]{40}", info["commit"]), repo + " commit")
        require(re.fullmatch("[0-9a-f]{64}", info["sha256"]), repo + " digest")


def member(path, name):
    # Inspect only the expected file in memory. Never unpack or execute the project.
    with ZipFile(path) as archive:
        matches = [item for item in archive.infolist() if item.filename == ROOT + "/" + name]
        require(len(matches) == 1 and matches[0].file_size <= 256 * 1024, name)
        return archive.read(matches[0])


def check_starter(path, platform):
    pom = ET.fromstring(member(path, "pom.xml"))
    for element, key in (("properties/java.version", "javaVersion"),
                         ("properties/mugsun.version", "mugsunCoreVersion"),
                         ("parent/version", "springBootVersion")):
        require(pom.findtext(element, namespaces={"": "http://maven.apache.org/POM/4.0.0"})
                == platform[key], "starter.zip " + element)


def check_snapshot(path, catalog, health):
    lines = member(path, "SOURCE-MANIFEST.properties").decode().splitlines()
    props = dict(line.split("=", 1) for line in lines if line and not line.startswith("#"))
    require(props["catalogVersion"] == catalog["catalogVersion"], "ZIP catalogVersion")
    for repo in SOURCES:
        source = health["sources"][repo]
        require(props[repo + ".version"] == source["version"], repo + " ZIP version")
        for field in ("origin", "commit", "tag", "archiveSha256"):
            key = "sha256" if field == "archiveSha256" else field
            require(props[repo + "." + field] == source["provenance"][key], repo + " ZIP " + field)


def main():
    catalog = json.loads(Path("catalog/catalog.json").read_text())
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        fetch("/api/v1/metadata", root / "metadata")
        fetch("/healthz", root / "health")
        health = json.loads((root / "health").read_bytes())
        check_api(catalog, json.loads((root / "metadata").read_bytes()), health)
        request = {"artifactId": ROOT, "baseDir": ROOT}
        path = root / "starter.zip"
        fetch("/starter.zip", path, {**request, "projectType": "starter-service", "starters": ["web"]})
        check_starter(path, catalog["platform"])
        fetch("/starter.zip", path, {**request, "projectType": "fullstack", "includeApp": True})
        check_snapshot(path, catalog, health)
    print("Verified metadata, healthz, starter POM and fullstack + app manifest",
          catalog["catalogVersion"], "JDK", catalog["platform"]["javaVersion"])


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, BadZipFile, ET.ParseError, subprocess.CalledProcessError) as exc:
        detail = str(exc) if type(exc) is ValueError and str(exc).startswith("Missing or inconsistent") else type(exc).__name__
        sys.exit("Release check failed: " + detail)
