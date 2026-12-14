"""GENERATED from contract/retail_sales.yaml by figcheck/contract.py. Do not edit;
edit the contract and run `python run.py`.

Every test runs on every dataset: `trusted` (the Delta table) must pass all of
them; `workbook_as_declared` and the `mutant_*` sets are expected to fail the
tests that catch their faults. That is the point of running them."""
import pytest

from figcheck import checks
from figcheck.datasets import load

DATASETS = ['trusted', 'workbook_as_declared', 'mutant_duplicate_key', 'mutant_null_value', 'mutant_ecommerce_above_total', 'mutant_province_in_dollars', 'mutant_canada_in_dollars', 'mutant_missing_month', 'mutant_stale_month', 'mutant_adjustment_swap', 'mutant_ecommerce_added_to_total', 'mutant_latest_not_provisional', 'mutant_bad_geo_label', 'mutant_bad_month_format', 'mutant_negative_value', 'mutant_wrong_scalar_factor', 'mutant_typo_province', 'mutant_typo_ecommerce_large', 'mutant_typo_ecommerce_small']


@pytest.fixture(scope="module", params=DATASETS)
def ds(request):
    sets = load()
    return request.param, sets[request.param], sets["trusted"]


def _run(test, ds, fn, *args, **kwargs):
    name, df, trusted = ds
    try:
        bad = fn(df, *args, **kwargs)
    except checks.NotApplicable as e:
        pytest.skip(str(e))
    checks.record(test, name, bad)
    assert bad.empty, f"{len(bad)} failing rows"


def test_ref_date_required(ds):
    """Column ref_date: required."""
    name, df, trusted = ds
    _run("test_ref_date_required", ds, checks.required, "ref_date")


def test_ref_date_pattern(ds):
    """Column ref_date: pattern."""
    name, df, trusted = ds
    _run("test_ref_date_pattern", ds, checks.pattern, "ref_date", '^\\d{4}-(0[1-9]|1[0-2])$')


def test_geo_required(ds):
    """Column geo: required."""
    name, df, trusted = ds
    _run("test_geo_required", ds, checks.required, "geo")


def test_geo_allowed_values(ds):
    """Column geo: allowed."""
    name, df, trusted = ds
    _run("test_geo_allowed_values", ds, checks.allowed, "geo", ['Canada', 'Newfoundland and Labrador', 'Prince Edward Island', 'Nova Scotia', 'New Brunswick', 'Quebec', 'Ontario', 'Manitoba', 'Saskatchewan', 'Alberta', 'British Columbia', 'Yukon', 'Northwest Territories', 'Nunavut'])


def test_naics_required(ds):
    """Column naics: required."""
    name, df, trusted = ds
    _run("test_naics_required", ds, checks.required, "naics")


def test_naics_allowed_values(ds):
    """Column naics: allowed."""
    name, df, trusted = ds
    _run("test_naics_allowed_values", ds, checks.allowed, "naics", ['Retail trade [44-45]'])


def test_sales_required(ds):
    """Column sales: required."""
    name, df, trusted = ds
    _run("test_sales_required", ds, checks.required, "sales")


def test_sales_allowed_values(ds):
    """Column sales: allowed."""
    name, df, trusted = ds
    _run("test_sales_allowed_values", ds, checks.allowed, "sales", ['Total retail sales', 'Retail e-commerce sales'])


def test_adjustment_required(ds):
    """Column adjustment: required."""
    name, df, trusted = ds
    _run("test_adjustment_required", ds, checks.required, "adjustment")


def test_adjustment_allowed_values(ds):
    """Column adjustment: allowed."""
    name, df, trusted = ds
    _run("test_adjustment_allowed_values", ds, checks.allowed, "adjustment", ['Seasonally adjusted', 'Unadjusted'])


def test_uom_required(ds):
    """Column uom: required."""
    name, df, trusted = ds
    _run("test_uom_required", ds, checks.required, "uom")


def test_uom_allowed_values(ds):
    """Column uom: allowed."""
    name, df, trusted = ds
    _run("test_uom_allowed_values", ds, checks.allowed, "uom", ['Dollars'])


def test_scalar_factor_required(ds):
    """Column scalar_factor: required."""
    name, df, trusted = ds
    _run("test_scalar_factor_required", ds, checks.required, "scalar_factor")


def test_scalar_factor_allowed_values(ds):
    """Column scalar_factor: allowed."""
    name, df, trusted = ds
    _run("test_scalar_factor_allowed_values", ds, checks.allowed, "scalar_factor", ['thousands'])


def test_value_required(ds):
    """Column value: required."""
    name, df, trusted = ds
    _run("test_value_required", ds, checks.required, "value", numeric=True)


def test_value_is_integer(ds):
    """Column value: integer."""
    name, df, trusted = ds
    _run("test_value_is_integer", ds, checks.integer, "value")


def test_value_min(ds):
    """Column value: min."""
    name, df, trusted = ds
    _run("test_value_min", ds, checks.min_value, "value", 0)


def test_vector_required(ds):
    """Column vector: required."""
    name, df, trusted = ds
    _run("test_vector_required", ds, checks.required, "vector")


def test_vector_pattern(ds):
    """Column vector: pattern."""
    name, df, trusted = ds
    _run("test_vector_pattern", ds, checks.pattern, "vector", '^v\\d+$')


def test_coordinate_required(ds):
    """Column coordinate: required."""
    name, df, trusted = ds
    _run("test_coordinate_required", ds, checks.required, "coordinate")


def test_coordinate_pattern(ds):
    """Column coordinate: pattern."""
    name, df, trusted = ds
    _run("test_coordinate_pattern", ds, checks.pattern, "coordinate", '^\\d+\\.\\d+\\.\\d+\\.\\d+$')


def test_status_required(ds):
    """Column status: required."""
    name, df, trusted = ds
    _run("test_status_required", ds, checks.required, "status")


def test_status_allowed_values(ds):
    """Column status: allowed."""
    name, df, trusted = ds
    _run("test_status_allowed_values", ds, checks.allowed, "status", ['A', 'B', 'C', 'D', 'E'])


def test_release_status_required(ds):
    """Column release_status: required."""
    name, df, trusted = ds
    _run("test_release_status_required", ds, checks.required, "release_status")


def test_release_status_allowed_values(ds):
    """Column release_status: allowed."""
    name, df, trusted = ds
    _run("test_release_status_allowed_values", ds, checks.allowed, "release_status", ['provisional', 'revised', 'subject to revision'])


def test_csv_line_required(ds):
    """Column csv_line: required."""
    name, df, trusted = ds
    _run("test_csv_line_required", ds, checks.required, "csv_line", numeric=True)


def test_csv_line_is_integer(ds):
    """Column csv_line: integer."""
    name, df, trusted = ds
    _run("test_csv_line_is_integer", ds, checks.integer, "csv_line")


def test_csv_line_min(ds):
    """Column csv_line: min."""
    name, df, trusted = ds
    _run("test_csv_line_min", ds, checks.min_value, "csv_line", 2)


def test_one_row_per_grain(ds):
    """Two different values must never claim the same month, geography, sales type and adjustment."""
    name, df, trusted = ds
    _run("test_one_row_per_grain", ds, checks.unique, ['ref_date', 'geo', 'sales', 'adjustment'])


def test_ecommerce_within_total(ds):
    """For the same month, geography and adjustment, e-commerce must be smaller than total retail sales, because it is part of it."""
    name, df, trusted = ds
    _run("test_ecommerce_within_total", ds, checks.ecommerce_within_total)


def test_canada_total_in_thousands(ds):
    """A Canada monthly total outside $20B to $200B (in thousands) means the unit is wrong."""
    name, df, trusted = ds
    _run("test_canada_total_in_thousands", ds, checks.magnitude, {'geo': 'Canada', 'sales': 'Total retail sales'}, 20000000, 200000000)


def test_province_below_canada(ds):
    """A province or territory can never sell more than Canada in the same month; if it does, it is in the wrong unit."""
    name, df, trusted = ds
    _run("test_province_below_canada", ds, checks.part_below_whole)


def test_parts_sum_to_canada(ds):
    """The 13 provinces and territories add up to Canada (within rounding) for each month, sales type and adjustment. Skipped when not all 13 are present."""
    name, df, trusted = ds
    _run("test_parts_sum_to_canada", ds, checks.parts_sum_to_whole, 10)


def test_no_missing_months(ds):
    """Every series has every month from its first to its last, with no gaps."""
    name, df, trusted = ds
    _run("test_no_missing_months", ds, checks.complete_months)


def test_ecommerce_not_added_to_total(ds):
    """A value labelled total retail sales must not equal the trusted total plus trusted e-commerce; that counts e-commerce twice."""
    name, df, trusted = ds
    _run("test_ecommerce_not_added_to_total", ds, checks.not_total_plus_ecommerce, trusted)


def test_adjustment_matches_label(ds):
    """A value labelled seasonally adjusted must not equal the unadjusted figure for the same month (or the reverse); that means the two were mixed."""
    name, df, trusted = ds
    _run("test_adjustment_matches_label", ds, checks.matches_other_adjustment, trusted)


def test_value_is_current_month(ds):
    """A value must not equal the same series in an earlier month; that is a stale month carried forward."""
    name, df, trusted = ds
    _run("test_value_is_current_month", ds, checks.matches_earlier_month, trusted, 3)


def test_unit_is_thousands(ds):
    """A value must not be 1000 times the trusted figure; that is dollars entered where thousands were declared."""
    name, df, trusted = ds
    _run("test_unit_is_thousands", ds, checks.thousand_times_reference, trusted)


def test_latest_month_is_provisional(ds):
    """The latest month must be marked provisional, so nobody quotes it as final."""
    name, df, trusted = ds
    _run("test_latest_month_is_provisional", ds, checks.latest_month_status)


def test_claude_value_differs_from_trusted(ds):
    """Flags values more than 1% away from the official figure for the same month, geography, sales type and adjustment, such as total plus e-commerce double counting or hand-edited numbers."""
    name, df, trusted = ds
    _run("test_claude_value_differs_from_trusted", ds, checks.sql_failing_rows, trusted, 'SELECT d.ref_date, d.geo, d.sales, d.adjustment, d.value, t.value AS trusted_value, d.value - t.value AS diff FROM dataset d JOIN trusted t ON d.ref_date = t.ref_date AND d.geo = t.geo AND d.sales = t.sales AND d.adjustment = t.adjustment WHERE abs(d.value - t.value) > 0.01 * t.value')
