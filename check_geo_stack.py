"""
check_geo_stack.py
====================
Verifies PostgreSQL, PostGIS, and GeoServer are reachable and correctly
configured BEFORE running the stage3a/stage3b (PostGIS) and stage4a/stage4b
(GeoServer) notebooks.

Run from the pointcloud conda env, project root:
    python check_geo_stack.py

Uses the same connection settings and environment variables as the
notebooks' own Cell 2 config (SPESSARTBAHN_PG_PASSWORD,
SPESSARTBAHN_GS_PASSWORD) — see setup_credentials.py.
"""

import os
import socket

# ── Connection settings -- must match stage3a/stage4a Cell 2 exactly --------
PG_HOST = "localhost"
PG_PORT = 5432
PG_DB = "bahnkorridor"
# setup_credentials.py lets you pick a non-default username -- read it back
# the same way, so this checker validates against what was actually written
# to .env instead of silently assuming postgres/admin.
PG_USER = os.environ.get("SPESSARTBAHN_PG_USER", "postgres")
PG_PASS = os.environ.get("SPESSARTBAHN_PG_PASSWORD", "")

GS_URL = "http://localhost:8080/geoserver"
GS_USER = os.environ.get("SPESSARTBAHN_GS_USER", "admin")
GS_PASS = os.environ.get("SPESSARTBAHN_GS_PASSWORD", "")


def check_port(host, port, label):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(3)
    try:
        s.connect((host, port))
        print(f"  [OK]   {label} — {host}:{port} is reachable")
        return True
    except Exception as e:
        print(f"  [FAIL] {label} — {host}:{port} NOT reachable ({e})")
        return False
    finally:
        s.close()


def check_postgres():
    print("\n--- PostgreSQL ---")
    ok = check_port(PG_HOST, PG_PORT, "PostgreSQL")
    if not ok:
        print("       → Is PostgreSQL installed and running?")
        print("       → Check Windows Services: 'postgresql-x64-17'")
        return False
    try:
        import psycopg2

        conn = psycopg2.connect(
            host=PG_HOST,
            port=PG_PORT,
            dbname="postgres",
            user=PG_USER,
            password=PG_PASS,
            connect_timeout=5,
        )
        cur = conn.cursor()
        cur.execute("SELECT version();")
        ver = cur.fetchone()[0]
        print(f"  [OK]   Login successful as '{PG_USER}'")
        print(f"         {ver.split(',')[0]}")

        cur.execute("SELECT 1 FROM pg_database WHERE datname = %s;", (PG_DB,))
        db_exists = cur.fetchone() is not None
        print(
            f"  [{'OK' if db_exists else '--'}]   Database '{PG_DB}' "
            f"{'exists' if db_exists else 'does not exist yet (stage3a/stage3b will create it)'}"
        )

        cur.close()
        conn.close()
        return True
    except Exception as e:
        print(f"  [FAIL] Could not log in as user '{PG_USER}': {e}")
        print("       → Check SPESSARTBAHN_PG_PASSWORD")
        return False


def check_postgis_extension():
    try:
        import psycopg2

        conn = psycopg2.connect(
            host=PG_HOST,
            port=PG_PORT,
            dbname="postgres",
            user=PG_USER,
            password=PG_PASS,
            connect_timeout=5,
        )
        cur = conn.cursor()
        cur.execute("SELECT 1 FROM pg_available_extensions WHERE name='postgis';")
        available = cur.fetchone() is not None
        cur.close()
        conn.close()
        print(
            f"  [{'OK' if available else 'FAIL'}]   PostGIS extension "
            f"{'available' if available else 'NOT FOUND — run Stack Builder and add PostGIS'}"
        )
        return available
    except Exception as e:
        print(f"  [FAIL] Could not check PostGIS extension: {e}")
        return False


def check_geoserver():
    print("\n--- GeoServer ---")
    from urllib.parse import urlparse

    parsed = urlparse(GS_URL)
    host, port = parsed.hostname, parsed.port or 8080
    ok = check_port(host, port, "GeoServer")
    if not ok:
        print("       → Install GeoServer (https://geoserver.org/download/) and")
        print("         start it, or double-click its startup.bat if already installed")
        return False
    try:
        import requests
        from requests.auth import HTTPBasicAuth

        rest = f"{GS_URL}/rest"
        auth = HTTPBasicAuth(GS_USER, GS_PASS)
        r = requests.get(f"{rest}/about/version.json", auth=auth, timeout=5)
        if r.status_code == 200:
            ver = r.json()["about"]["resource"][0]["Version"]
            print(f"  [OK]   Login successful — GeoServer {ver}")
            return True
        else:
            print(
                f"  [FAIL] Login failed (HTTP {r.status_code}) — " f"check SPESSARTBAHN_GS_PASSWORD"
            )
            return False
    except Exception as e:
        print(f"  [FAIL] Could not reach GeoServer REST API: {e}")
        return False


def main():
    print("=" * 62)
    print(" Geo stack readiness check")
    print("=" * 62)
    print(f"  PostgreSQL : {PG_HOST}:{PG_PORT}/{PG_DB}")
    print(f"  GeoServer  : {GS_URL}\n")

    pg_ok = check_postgres()
    if pg_ok:
        check_postgis_extension()

    gs_ok = check_geoserver()

    print("\n" + "=" * 62)
    if pg_ok and gs_ok:
        print(" READY — you can run the stage3a/stage3b and stage4a/stage4b notebooks.")
    else:
        print(" NOT READY — fix the [FAIL] items above first")
        if not pg_ok:
            print("   → Install PostgreSQL + PostGIS, or check it's running")
        if not gs_ok:
            print("   → Install GeoServer and make sure it's running on :8080")
    print("=" * 62)


if __name__ == "__main__":
    main()
