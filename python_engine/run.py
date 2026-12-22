"""Command-line import of a Report 316 file (same code path as the website upload).

Usage:  python run.py "CR316 report.xlsx"
"""
import json
import sys

from excel_bot import ImportFailed, process_report_316

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    try:
        result = process_report_316(sys.argv[1], progress=lambda pct, stage: print(f"[{pct:3d}%] {stage}"))
    except ImportFailed as exc:
        print(f"❌ Import failed: {exc}")
        sys.exit(2)
    print(json.dumps({k: v for k, v in result.items() if k != "unknown_agent_sample"}, indent=2, default=str))
