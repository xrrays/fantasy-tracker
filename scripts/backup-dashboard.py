"""Create a portable, consistent copy of the private dashboard SQLite database."""
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path


def main():
    data = Path(__file__).resolve().parents[1] / 'data'
    source = data / 'dashboard.sqlite3'
    folder = data / 'backups'
    folder.mkdir(exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    target = folder / f'dashboard-{stamp}.sqlite3'
    temporary = target.with_suffix('.tmp')
    try:
        with closing(sqlite3.connect(source.as_uri() + '?mode=ro', uri=True)) as live:
            with closing(sqlite3.connect(temporary)) as copy:
                live.backup(copy)
                if copy.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
                    raise RuntimeError('Database backup failed integrity verification.')
        temporary.rename(target)
    finally:
        temporary.unlink(missing_ok=True)
    print(target)


if __name__ == '__main__':
    main()
