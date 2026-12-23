"""Sheets with a huge blank-but-formatted tail must not be read to the bottom."""
from excel_reader import until_blank_run


def test_stops_after_long_blank_run():
    data = [[1, "a"], [2, "b"]] + [[None, ""]] * 5000 + [[3, "never reached"]]
    out = list(until_blank_run(iter(data), limit=100))
    assert out == [[1, "a"], [2, "b"]]


def test_keeps_short_blank_gaps_inside_table():
    data = [[1], [None], ["  "], [2]]
    assert list(until_blank_run(iter(data), limit=100)) == [[1], [None], ["  "], [2]]


def test_lazy_on_infinite_blank_stream():
    def rows():
        yield ["x"]
        while True:
            yield [None]
    assert list(until_blank_run(rows(), limit=10)) == [["x"]]


def test_xlsb_sheet_copied_to_temp_file_in_chunks(monkeypatch):
    """The sheet must reach pyxlsb's Worksheet through a temp file, not one big read()."""
    import io as _io
    import zipfile
    import pyxlsb.worksheet
    import excel_reader

    payload = b"\x01\x02" * 3_000_000  # 6 MB
    buf = _io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("xl/worksheets/sheet1.bin", payload)
    zf = zipfile.ZipFile(buf)
    reads = []
    real_open = zf.open

    def spy_open(*a, **k):
        f = real_open(*a, **k)
        orig = f.read
        f.read = lambda n=-1: (reads.append(n), orig(n))[1]
        return f

    monkeypatch.setattr(zf, "open", spy_open)
    captured = {}

    class FakeWorksheet:
        def __init__(self, name, fp, rels_fp, stringtable, debug):
            captured.update(name=name, data=fp.read())

    monkeypatch.setattr(pyxlsb.worksheet, "Worksheet", FakeWorksheet)
    wb = type("WB", (), {"_sheets": [("MASTER", "worksheets/sheet1.bin")], "_zf": zf, "stringtable": None, "_debug": False})()
    excel_reader._open_xlsb_sheet(wb, 0)
    assert captured == {"name": "MASTER", "data": payload}
    assert -1 not in reads and all(n <= 1024 * 1024 for n in reads)


def test_xlsb_falls_back_for_other_pyxlsb_versions():
    import excel_reader

    class OtherWB:
        def get_sheet(self, idx):
            return f"sheet {idx}"

    assert excel_reader._open_xlsb_sheet(OtherWB(), 0) == "sheet 1"
