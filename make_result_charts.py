"""
Regenerates the three "Key results" charts in docs/images/ directly from the
pipeline's PostGIS output (rail_segment_risk, powerline_span_risk,
v_rail_tree_risk, v_powerline_tree_risk -- see notebooks/stage3a_postgis_rail.ipynb
and stage3b_postgis_power.ipynb for how those tables are built).

Run this after Stage 3a/3b (or any time the corrected data changes) to keep
the README's charts in sync with the real database, instead of hand-editing
one-off exports.

Environment: Windows, conda env `pointcloud` (same one the API uses).

Usage:
    cd <repo root>
    conda activate pointcloud
    set SPESSARTBAHN_PG_PASSWORD=<your local Postgres password>
    python make_result_charts.py
"""

import os

import matplotlib.pyplot as plt
import pandas as pd
from sqlalchemy import create_engine, text

# -- Connection -- same DB/schema/env-var convention as the notebooks
# (notebooks/stage3a_postgis_rail.ipynb Cell 1) and api/.env (PG_* vars).
PG_HOST = "localhost"
PG_PORT = 5432
PG_DB = "bahnkorridor"
PG_USER = "postgres"
PG_PASS = os.environ.get("SPESSARTBAHN_PG_PASSWORD", "")
SCHEMA = "spessart"

OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "docs", "images")

# -- Shared palette -- matches the categories already used in the README text
# and in the existing risk-model diagrams (High=red, Medium=orange,
# None=green, Low confidence=gray, Tunnel=dark charcoal).
COLORS = {
    "high": "#c0392b",
    "medium": "#e8a33d",
    "none": "#2e8b57",
    "low_confidence": "#a6a6a6",
    "tunnel": "#2b2b2b",
}
TIER_ORDER = ["big_380kV", "medium_110kV", "small_20kV"]
TIER_LABELS = {"big_380kV": "380 kV", "medium_110kV": "110 kV", "small_20kV": "20 kV"}


def engine():
    return create_engine(
        f"postgresql+psycopg2://{PG_USER}:{PG_PASS}@{PG_HOST}:{PG_PORT}/{PG_DB}",
        pool_pre_ping=True,
    )


def run_query(conn, sql):
    """Run a query and return a DataFrame, bypassing pd.read_sql entirely.

    pd.read_sql's own SQLAlchemy-vs-DBAPI2 auto-detection can be broken by a
    pandas/SQLAlchemy version mismatch (seen in practice: it falls through to
    calling .cursor() on a plain SQLAlchemy Connection, which doesn't have
    one). Running the query directly via SQLAlchemy's own execute() sidesteps
    that detection altogether.
    """
    result = conn.execute(text(sql))
    return pd.DataFrame(result.fetchall(), columns=list(result.keys()))


# ---------------------------------------------------------------------------
# Chart 1: segment/span risk-severity distribution
# ---------------------------------------------------------------------------
def chart_risk_distribution(conn):
    power = run_query(
        conn,
        f"SELECT tier, category, count(*) AS n FROM {SCHEMA}.powerline_span_risk "
        f"GROUP BY tier, category",
    )
    rail = run_query(
        conn,
        f"SELECT category, count(*) AS n FROM {SCHEMA}.rail_segment_risk "
        f"GROUP BY category",
    )

    fig, (ax_power, ax_rail) = plt.subplots(1, 2, figsize=(11, 4.5))

    # -- power: stacked bar per tier, category order high/medium/none/low_confidence
    cat_order_power = ["high", "medium", "none", "low_confidence"]
    power_pivot = (
        power.pivot(index="tier", columns="category", values="n")
        .reindex(TIER_ORDER)
        .reindex(columns=cat_order_power)
        .fillna(0)
    )
    bottom = pd.Series(0, index=power_pivot.index)
    for cat in cat_order_power:
        vals = power_pivot[cat]
        bars = ax_power.bar(
            [TIER_LABELS[t] for t in power_pivot.index],
            vals,
            bottom=bottom,
            color=COLORS[cat],
            label=cat.replace("_", " ").title(),
        )
        for bar, v in zip(bars, vals):
            if v > 0:
                ax_power.text(
                    bar.get_x() + bar.get_width() / 2,
                    bar.get_y() + bar.get_height() / 2,
                    f"{int(v)}",
                    ha="center",
                    va="center",
                    fontweight="bold",
                )
        bottom += vals
    ax_power.set_ylabel("Number of power spans")
    n_power = int(power["n"].sum())
    per_tier = "+".join(str(int(power_pivot.loc[t].sum())) for t in TIER_ORDER)
    ax_power.set_xlabel(f"n = {n_power} spans total ({per_tier} per tier)")
    ax_power.legend(loc="upper left", bbox_to_anchor=(0, 1.25), ncol=4, frameon=False)

    # -- rail: single bar per category, including tunnel (not scored)
    cat_order_rail = ["high", "medium", "low_confidence", "none", "tunnel"]
    rail_counts = rail.set_index("category")["n"].reindex(cat_order_rail).fillna(0)
    labels = [
        "Tunnel\n(not scored)" if c == "tunnel" else c.replace("_", " ").title()
        for c in cat_order_rail
    ]
    bars = ax_rail.bar(labels, rail_counts, color=[COLORS[c] for c in cat_order_rail])
    for bar, v in zip(bars, rail_counts):
        ax_rail.text(
            bar.get_x() + bar.get_width() / 2,
            bar.get_height(),
            f"{int(v)}",
            ha="center",
            va="bottom",
            fontweight="bold",
        )
    ax_rail.set_ylabel("Number of rail segments")
    ax_rail.set_xlabel(f"n = {int(rail_counts.sum())} segments total (250 m each)")

    fig.tight_layout()
    out = os.path.join(OUT_DIR, "key-results-risk-distribution.png")
    fig.savefig(out, dpi=150)
    plt.close(fig)
    print(f"wrote {out}")
    print("  rail segment_risk by category:")
    print(rail_counts.astype(int).to_string())
    print("  powerline_span_risk by tier x category:")
    print(power_pivot.astype(int).to_string())


# ---------------------------------------------------------------------------
# Chart 2: rail grow-in / fall-in breakdown (horizontal 100% stacked bar)
# ---------------------------------------------------------------------------
def chart_rail_growin_fallin(conn):
    row = run_query(
        conn,
        f"""
        SELECT
            count(*) AS n_total,
            count(*) FILTER (WHERE near_tunnel) AS n_tunnel,
            count(*) FILTER (WHERE NOT near_tunnel AND grow_in_severity IS NULL) AS n_grow_not_footprint,
            count(*) FILTER (WHERE grow_in_severity = 'high') AS n_grow_high,
            count(*) FILTER (WHERE grow_in_severity = 'medium') AS n_grow_medium,
            count(*) FILTER (WHERE grow_in_severity = 'none') AS n_grow_none,
            count(*) FILTER (WHERE NOT near_tunnel AND fall_in_severity IS NULL) AS n_fall_none,
            count(*) FILTER (WHERE fall_in_severity = 'medium') AS n_fall_medium,
            count(*) FILTER (WHERE fall_in_severity = 'high') AS n_fall_high,
            count(*) FILTER (WHERE fall_in_severity = 'high' OR fall_in_severity = 'medium') AS n_fall_at_risk,
            count(*) FILTER (WHERE grow_in_severity = 'high' OR grow_in_severity = 'medium') AS n_grow_at_risk,
            count(*) FILTER (
                WHERE fall_in_severity IN ('high', 'medium')
                   OR grow_in_severity IN ('high', 'medium')
            ) AS n_at_risk_combined
        FROM {SCHEMA}.v_rail_tree_risk
        """,
    ).iloc[0]

    fig, ax = plt.subplots(figsize=(10, 3.4))
    n_total = row["n_total"]

    # Rows are added in this order, so matplotlib puts "Grow-in" at y=0
    # (bottom) and "Fall-in" at y=1 (top) on this categorical axis.
    ROW_Y = {"Grow-in\n(footprint entry)": 0, "Fall-in\n(severity)": 1}

    def label_segment(row_label, left, val, color, min_frac=0.035):
        """Label a stacked segment with its count. Wide segments get the
        number centered inside them; segments narrower than min_frac of the
        bar (e.g. grow-in's 76-tree footprint-high slice, ~1.6% of 4718)
        can't hold text inside without overlapping neighbors, so those get
        an external label above/below the bar with a leader line instead.
        """
        if val <= 0:
            return
        y = ROW_Y[row_label]
        center = left + val / 2
        if val / n_total >= min_frac:
            text_color = "black" if color == "#d9d9d9" else "white"
            ax.text(
                center, y, f"{int(val)}",
                ha="center", va="center", fontsize=9, fontweight="bold",
                color=text_color,
            )
        else:
            # Grow-in (bottom row) labels drop below; Fall-in (top row)
            # labels rise above, so neither leader line crosses the other bar.
            direction = -1 if y == 0 else 1
            ax.annotate(
                f"{int(val)}",
                xy=(center, y + direction * 0.4), xycoords="data",
                xytext=(center, y + direction * 1.05), textcoords="data",
                ha="center", va="center", fontsize=9, fontweight="bold",
                arrowprops=dict(arrowstyle="-", lw=0.8, color="#555555"),
            )

    # Grow-in row: tunnel / not-in-footprint / footprint(none/medium/high)
    grow_segments = [
        ("tunnel", row["n_tunnel"], COLORS["tunnel"], "Tunnel (excluded)", "////"),
        (
            "not_footprint",
            row["n_grow_not_footprint"],
            "#d9d9d9",
            "Not in footprint",
            "xxx",
        ),
        ("footprint_none", row["n_grow_none"], COLORS["none"], None, None),
        ("footprint_medium", row["n_grow_medium"], COLORS["medium"], None, None),
        (
            "footprint_high",
            row["n_grow_high"],
            COLORS["high"],
            "In footprint (High)",
            "xx",
        ),
    ]
    left = 0
    for _, val, color, label, hatch in grow_segments:
        ax.barh(
            "Grow-in\n(footprint entry)",
            val,
            left=left,
            color=color,
            hatch=hatch,
            edgecolor="white" if hatch else None,
            label=label,
        )
        label_segment("Grow-in\n(footprint entry)", left, val, color)
        left += val

    # Fall-in row: tunnel / none / medium / high
    fall_segments = [
        (row["n_tunnel"], COLORS["tunnel"], None, "////"),
        (row["n_fall_none"], COLORS["none"], "None", None),
        (row["n_fall_medium"], COLORS["medium"], "Medium", None),
        (row["n_fall_high"], COLORS["high"], "High", None),
    ]
    left = 0
    for val, color, label, hatch in fall_segments:
        ax.barh(
            "Fall-in\n(severity)",
            val,
            left=left,
            color=color,
            hatch=hatch,
            edgecolor="white" if hatch else None,
            label=label,
        )
        label_segment("Fall-in\n(severity)", left, val, color)
        left += val

    ax.set_xlabel(f"Number of rail-corridor trees · n = {int(n_total)}")
    ax.set_xlim(0, n_total)
    ax.set_ylim(-1.0, 2.0)  # headroom above/below for the leader-line labels
    handles, labels_ = ax.get_legend_handles_labels()
    by_label = dict(zip(labels_, handles))
    ax.legend(
        by_label.values(),
        by_label.keys(),
        loc="upper center",
        bbox_to_anchor=(0.5, -0.25),
        ncol=4,
        frameon=False,
    )
    fig.tight_layout()
    out = os.path.join(OUT_DIR, "key-results-growin-fallin-rail.png")
    fig.savefig(out, dpi=150, bbox_inches="tight")
    plt.close(fig)
    print(f"wrote {out}")
    print(f"  n_total={int(n_total)}  n_tunnel={int(row['n_tunnel'])}")
    print(
        f"  grow-in: not_footprint={int(row['n_grow_not_footprint'])} "
        f"footprint_none={int(row['n_grow_none'])} "
        f"footprint_medium={int(row['n_grow_medium'])} "
        f"footprint_high={int(row['n_grow_high'])} "
        f"(at_risk=medium+high={int(row['n_grow_at_risk'])})"
    )
    print(
        f"  fall-in: none={int(row['n_fall_none'])} "
        f"medium={int(row['n_fall_medium'])} "
        f"high={int(row['n_fall_high'])} "
        f"(at_risk=medium+high={int(row['n_fall_at_risk'])})"
    )
    print(
        f"  at_risk_combined (fall-in medium/high OR grow-in medium/high, "
        f"not double-counted) = {int(row['n_at_risk_combined'])}"
    )


# ---------------------------------------------------------------------------
# Chart 3: power grow-in / fall-in breakdown by voltage tier
# ---------------------------------------------------------------------------
def chart_power_growin_fallin(conn):
    df = (
        run_query(
            conn,
            f"""
        SELECT
            span_tier,
            count(*) AS n_total,
            count(*) FILTER (WHERE grow_in_severity IS NULL) AS n_grow_none,
            count(*) FILTER (WHERE grow_in_severity = 'medium') AS n_grow_medium,
            count(*) FILTER (WHERE grow_in_severity = 'high') AS n_grow_high,
            count(*) FILTER (WHERE fall_in_severity IS NULL) AS n_fall_none,
            count(*) FILTER (WHERE fall_in_severity = 'medium') AS n_fall_medium,
            count(*) FILTER (WHERE fall_in_severity = 'high') AS n_fall_high
        FROM {SCHEMA}.v_powerline_tree_risk
        GROUP BY span_tier
        """,
        )
        .set_index("span_tier")
        .reindex(TIER_ORDER)
    )
    combined = run_query(
        conn,
        f"""
        SELECT count(*) FILTER (
            WHERE fall_in_severity IN ('high', 'medium')
               OR grow_in_severity IN ('high', 'medium')
        ) AS n_at_risk_combined
        FROM {SCHEMA}.v_powerline_tree_risk
        """,
    ).iloc[0]["n_at_risk_combined"]

    fig, (ax_grow, ax_fall) = plt.subplots(1, 2, figsize=(11, 4.5))

    # NOTE: unlike rail, power's grow_in_severity has no separate "footprint
    # candidate" gate (see stage3b_postgis_power.ipynb Cell 8) -- every
    # evaluated tree gets none/medium/high directly, same population as
    # fall-in -- so both panels are titled "all evaluated trees".
    for ax, prefix, title in [
        (ax_grow, "grow", "Grow-in (all evaluated trees)"),
        (ax_fall, "fall", "Fall-in (all evaluated trees)"),
    ]:
        bottom = [0] * len(TIER_ORDER)
        for cat, color in [
            ("none", COLORS["none"]),
            ("medium", COLORS["medium"]),
            ("high", COLORS["high"]),
        ]:
            vals = df[f"n_{prefix}_{cat}"].fillna(0)
            pct = vals / df["n_total"] * 100
            bars = ax.bar(
                [TIER_LABELS[t] for t in TIER_ORDER],
                pct,
                bottom=bottom,
                color=color,
                label=cat.title(),
            )
            for bar, v, b in zip(bars, vals, bottom):
                if v > 0:
                    ax.text(
                        bar.get_x() + bar.get_width() / 2,
                        b + bar.get_height() / 2,
                        f"{int(v)}",
                        ha="center",
                        va="center",
                        fontweight="bold",
                        color="white",
                    )
            bottom = [b + p for b, p in zip(bottom, pct)]
        ax.set_title(title)
        ax.set_ylabel("Share of evaluated trees (%)")
        for i, t in enumerate(TIER_ORDER):
            ax.text(i, 102, f"n={int(df.loc[t, 'n_total'])}", ha="center", fontsize=9)
        ax.set_ylim(0, 110)

    handles, labels_ = ax_fall.get_legend_handles_labels()
    fig.legend(
        handles,
        labels_,
        loc="upper center",
        bbox_to_anchor=(0.5, 1.08),
        ncol=3,
        frameon=False,
    )
    fig.tight_layout()
    out = os.path.join(OUT_DIR, "key-results-growin-fallin-power.png")
    fig.savefig(out, dpi=150, bbox_inches="tight")
    plt.close(fig)
    print(f"wrote {out}")
    print(df.astype(int).to_string())
    n_fall_at_risk = int((df["n_fall_medium"] + df["n_fall_high"]).sum())
    n_grow_at_risk = int((df["n_grow_medium"] + df["n_grow_high"]).sum())
    print(
        f"  totals: n_total={int(df['n_total'].sum())} "
        f"fall_at_risk(medium+high)={n_fall_at_risk} "
        f"grow_at_risk(medium+high)={n_grow_at_risk} "
        f"at_risk_combined(not double-counted)={int(combined)}"
    )


if __name__ == "__main__":
    os.makedirs(OUT_DIR, exist_ok=True)
    # Pass an explicit Connection, not the bare Engine -- pandas.read_sql on
    # some pandas/SQLAlchemy version combinations tries to call .cursor()
    # directly on what it's given, which only a Connection (or a raw DBAPI
    # connection) supports, not an Engine.
    with engine().connect() as conn:
        chart_risk_distribution(conn)
        chart_rail_growin_fallin(conn)
        chart_power_growin_fallin(conn)
    print("Done. Review the 3 PNGs in docs/images/ before committing.")
