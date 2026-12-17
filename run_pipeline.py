"""
run_pipeline.py
================
Single entry point that executes the full 10-stage pipeline end to end,
headlessly, via `jupyter nbconvert`. Intended for anyone cloning this repo
who wants to run the whole thing with one command instead of opening each
notebook by hand.

Usage:
    conda activate pointcloud
    python setup_credentials.py        # once per machine, if not done yet
    python run_pipeline.py

Reads the same environment variables the notebooks themselves read
(SPESSARTBAHN_PG_PASSWORD, SPESSARTBAHN_GS_PASSWORD, SPESSARTBAHN_BASE_DIR,
etc.) from a local .env file if present (see setup_credentials.py), or from
variables already set in your shell. Nothing is hardcoded here — this file
is safe to commit.

Stages run in the order documented in the README:
    stage1a -> stage1b -> stage2a -> stage2b -> stage3a -> stage3b
    -> stage4a -> stage4b -> stage5a -> stage5b

Pass --only stage1a stage2a ... to run a subset, or --from-stage stage3a
to resume partway through. Stops on the first failure by default; pass
--keep-going to run every remaining stage regardless.
"""

import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent
NOTEBOOK_DIR = REPO_ROOT / "notebooks"
LOG_DIR = NOTEBOOK_DIR / "run_logs"

STAGE_ORDER = [
    "stage1a_rail_infrastructure",
    "stage1b_power_corridor_reclass",
    "stage2a_rail_derivation",
    "stage2b_power_derivation",
    "stage3a_postgis_rail",
    "stage3b_postgis_power",
    "stage4a_geoserver_rail",
    "stage4b_geoserver_power",
    "stage5a_rail_octrees",
    "stage5b_power_octrees",
]


def load_dotenv(env_path: Path) -> None:
    """Minimal .env loader -- no extra dependency beyond the stdlib.
    Only sets a variable if it isn't already present in the environment,
    so an explicitly-exported shell variable always wins over .env."""
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


def resolve_stage_list(args) -> list[str]:
    if args.only:
        unknown = [s for s in args.only if s not in STAGE_ORDER]
        if unknown:
            sys.exit(f"Unknown stage name(s): {unknown}\nValid stages: {STAGE_ORDER}")
        return args.only
    if args.from_stage:
        if args.from_stage not in STAGE_ORDER:
            sys.exit(f"Unknown stage name: {args.from_stage}\nValid stages: {STAGE_ORDER}")
        idx = STAGE_ORDER.index(args.from_stage)
        return STAGE_ORDER[idx:]
    return STAGE_ORDER


def run_stage(name: str, timeout_s: int) -> bool:
    nb_path = NOTEBOOK_DIR / f"{name}.ipynb"
    if not nb_path.exists():
        print(f"  [SKIP] {name} -- notebook not found at {nb_path}")
        return False

    LOG_DIR.mkdir(exist_ok=True)
    log_path = LOG_DIR / f"{name}.log"

    cmd = [
        sys.executable,
        "-m",
        "jupyter",
        "nbconvert",
        "--to",
        "notebook",
        "--execute",
        "--inplace",
        f"--ExecutePreprocessor.timeout={timeout_s}",
        str(nb_path),
    ]

    print(f"  Running {name} ...", end="", flush=True)
    start = time.time()
    with open(log_path, "w", encoding="utf-8") as log_fh:
        result = subprocess.run(cmd, cwd=NOTEBOOK_DIR, stdout=log_fh, stderr=subprocess.STDOUT)
    elapsed = time.time() - start

    if result.returncode == 0:
        print(f" OK ({elapsed:.0f}s)")
        return True
    print(f" FAILED ({elapsed:.0f}s) -- see {log_path.relative_to(REPO_ROOT)}")
    return False


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--only", nargs="+", metavar="STAGE", help="Run only these stages, in the order given."
    )
    parser.add_argument(
        "--from-stage", metavar="STAGE", help="Start from this stage and run every stage after it."
    )
    parser.add_argument(
        "--keep-going", action="store_true", help="Don't stop after the first failing stage."
    )
    parser.add_argument(
        "--timeout", type=int, default=1800, help="Per-stage timeout in seconds (default: 1800)."
    )
    args = parser.parse_args()

    load_dotenv(REPO_ROOT / ".env")

    stages = resolve_stage_list(args)
    print(f"Spessartbahn pipeline -- running {len(stages)} stage(s):")
    for s in stages:
        print(f"  - {s}")
    print()

    failed = []
    for stage in stages:
        ok = run_stage(stage, args.timeout)
        if not ok:
            failed.append(stage)
            if not args.keep_going:
                print(
                    f"\nStopped after failure in {stage}. "
                    f"Fix it, then resume with:\n"
                    f"  python run_pipeline.py --from-stage {stage}"
                )
                sys.exit(1)

    print()
    if failed:
        print(f"Done, with failures in: {failed}")
        sys.exit(1)
    print("All stages completed successfully.")


if __name__ == "__main__":
    main()
