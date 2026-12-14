"""Build and browse the private, local Instagram group chat archive."""

from calendar import monthrange
from collections import Counter, defaultdict
from contextlib import contextmanager
from datetime import UTC, date, datetime, time, timedelta
import json
import os
from pathlib import Path, PurePosixPath
import re
import sqlite3
from tempfile import mkstemp
from zoneinfo import ZoneInfo


DATA = Path(__file__).resolve().parents[1] / 'data'
SOURCE = DATA / 'group chat'
DATABASE = DATA / 'group_chat.sqlite3'
SENDER_LABELS = SOURCE / 'sender_labels.json'
AUDIO_TYPES = {'.aac', '.mp4', '.m4a'}
CALGARY = ZoneInfo('America/Edmonton')
EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
PAGE_SIZE = 60
MAX_VOICE_BATCH = 32
MAX_PHOTO_BATCH = 32
MAX_VIDEO_BATCH = 32
TOKENS = re.compile(r'[^\W_]+', re.UNICODE)
HIDDEN_SENDER = 'Meta AI'
OTHER_SENDER = '__other__'
RARE_SENDER_LIMIT = 2

SCHEMA = """
CREATE TABLE messages (
    id INTEGER PRIMARY KEY,
    timestamp_ms INTEGER NOT NULL,
    sender TEXT NOT NULL,
    body TEXT NOT NULL,
    attachments TEXT NOT NULL,
    reactions TEXT NOT NULL
);
CREATE TABLE voice_notes (
    id INTEGER PRIMARY KEY,
    message_id INTEGER NOT NULL REFERENCES messages(id),
    local_name TEXT
);
CREATE INDEX voice_notes_message ON voice_notes(message_id);
CREATE INDEX voice_notes_playable ON voice_notes(id) WHERE local_name IS NOT NULL;
CREATE TABLE photos (
    id INTEGER PRIMARY KEY,
    message_id INTEGER NOT NULL REFERENCES messages(id),
    local_name TEXT
);
CREATE INDEX photos_message ON photos(message_id);
CREATE TABLE videos (
    id INTEGER PRIMARY KEY,
    message_id INTEGER NOT NULL REFERENCES messages(id),
    local_name TEXT
);
CREATE INDEX videos_message ON videos(message_id);
CREATE INDEX messages_time ON messages(timestamp_ms, id);
CREATE INDEX messages_sender ON messages(sender, timestamp_ms, id);
CREATE TABLE senders (name TEXT PRIMARY KEY);
CREATE VIRTUAL TABLE message_search USING fts5(
    body, sender, content='messages', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
"""


def repair_text(value):
    # Instagram sometimes serializes UTF-8 bytes as individual Latin-1 characters.
    try:
        return value.encode('latin-1').decode('utf-8')
    except UnicodeError:
        return value


def media_filenames(folder, suffix=None):
    # The extracted folder is flat. Accept a filename only if it resolves unambiguously.
    candidates = defaultdict(list)
    for path in folder.glob('*'):
        if path.is_file() and (suffix is None or path.suffix.lower() == suffix):
            candidates[path.name.casefold()].append(path.name)
    return {name: matches[0] for name, matches in candidates.items() if len(matches) == 1}


def import_archive(source=SOURCE, database=DATABASE):
    parts = sorted(
        (int(path.stem.removeprefix('message_')), path)
        for path in (source / 'messages').glob('message_*.json')
        if re.fullmatch(r'message_[1-9]\d*', path.stem)
    )
    if not parts or [number for number, _ in parts] != list(range(1, len(parts) + 1)):
        raise ValueError('Expected consecutive message_1.json, message_2.json, ... in messages/.')

    audio = {
        path.name.casefold(): path.name for path in (source / 'audio').glob('*')
        if path.is_file() and path.suffix.lower() in AUDIO_TYPES
    }
    photos = media_filenames(source / 'photos')
    videos = media_filenames(source / 'videos', '.mp4')
    database.parent.mkdir(parents=True, exist_ok=True)
    handle, name = mkstemp(prefix='group-chat-', suffix='.sqlite3', dir=database.parent)
    os.close(handle)
    temporary = Path(name)
    connection = sqlite3.connect(temporary)
    senders = set()
    thread = None
    counts = Counter()
    try:
        connection.executescript(SCHEMA)
        with connection:
            for number, path in parts:
                page = json.loads(path.read_bytes())
                if not page.get('thread_path') or (thread and page['thread_path'] != thread):
                    raise ValueError(f'{path.name} is missing a thread or belongs to a different chat.')
                thread = page['thread_path']
                if len(page['messages']) >= 1_000_000:
                    raise ValueError(f'{path.name} has too many rows to assign stable message IDs.')
                rows, voices, pictures, clips = [], [], [], []
                for position, message in enumerate(page['messages'], 1):
                    # The part number and 1-based row survive rebuilds of this export.
                    key = number * 1_000_000 + position
                    sender = repair_text(message['sender_name'])
                    senders.add(sender)
                    notes = message.get('audio_files') or []
                    kinds = [
                        kind for field, kind in (
                            ('photos', 'Photo'), ('videos', 'Video'), ('share', 'Shared post'),
                            ('sticker', 'Sticker'), ('gifs', 'GIF'), ('files', 'File'),
                        ) if message.get(field)
                    ]
                    if 'call_duration' in message:
                        kinds.append('Call')
                    reactions = defaultdict(list)
                    for item in message.get('reactions') or []:
                        if item.get('reaction'):
                            actor = repair_text(item.get('actor') or '')
                            if actor != HIDDEN_SENDER:
                                reactions[repair_text(item['reaction'])].append(actor)
                    rows.append((
                        key, message['timestamp_ms'], sender, repair_text(message.get('content') or ''),
                        json.dumps(kinds), json.dumps(list(reactions.items())),
                    ))
                    for note in notes:
                        uri = note.get('uri', '')
                        filename = None if '://' in uri else audio.get(Path(uri).name.casefold())
                        voices.append((key, filename))
                        counts['playable'] += filename is not None
                    for field, filenames, attachments in (('photos', photos, pictures), ('videos', videos, clips)):
                        for item in message.get(field) or []:
                            uri = item.get('uri') or ''
                            filename = None if '://' in uri else filenames.get(PurePosixPath(uri).name.casefold())
                            attachments.append((key, filename))
                            counts[f'{field}_matched'] += filename is not None
                connection.executemany('INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?)', rows)
                connection.executemany('INSERT INTO voice_notes(message_id, local_name) VALUES (?, ?)', voices)
                connection.executemany('INSERT INTO photos(message_id, local_name) VALUES (?, ?)', pictures)
                connection.executemany('INSERT INTO videos(message_id, local_name) VALUES (?, ?)', clips)
                counts['messages'] += len(rows)
                counts['voice_notes'] += len(voices)
                counts['photos'] += len(pictures)
                counts['videos'] += len(clips)
            connection.executemany('INSERT INTO senders VALUES (?)', ((name,) for name in senders))
            connection.execute("INSERT INTO message_search(message_search) VALUES ('rebuild')")
            connection.execute("INSERT INTO message_search(message_search, rank) VALUES ('integrity-check', 1)")
            if connection.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
                raise sqlite3.DatabaseError('The group chat archive did not pass its integrity check.')
        connection.close()
        os.replace(temporary, database)
    finally:
        connection.close()
        temporary.unlink(missing_ok=True)
    return {'parts': len(parts), **counts}


@contextmanager
def read_archive(database=None):
    database = database or DATABASE
    connection = sqlite3.connect(f'{database.resolve().as_uri()}?mode=ro', uri=True)
    try:
        connection.row_factory = sqlite3.Row
        # Keep Instagram's generated notifications in the archive, outside chat and metrics.
        connection.execute(f"""
            CREATE TEMP VIEW visible_messages AS
            SELECT * FROM messages WHERE sender != '{HIDDEN_SENDER}'
              AND NOT (
                  attachments = '[]' AND reactions = '[]' AND (
                      trim(body) LIKE '% reacted _% to your message'
                      OR trim(body) LIKE 'Reacted _% to your message'
                      OR (trim(body) LIKE '% liked a message'
                          AND instr(trim(body), ' ') = length(trim(body)) - length(' liked a message') + 1)
                  )
              )
        """)
        yield connection
    finally:
        connection.close()


def sender_labels():
    try:
        return json.loads(SENDER_LABELS.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return {}


def rare_senders(connection):
    rows = connection.execute("""
        SELECT name FROM senders WHERE name != ? AND (
            SELECT COUNT(*) FROM (
                SELECT 1 FROM visible_messages WHERE sender = senders.name LIMIT ?
            )
        ) <= ?
    """, (HIDDEN_SENDER, RARE_SENDER_LIMIT + 1, RARE_SENDER_LIMIT))
    return [row['name'] for row in rows]


def describe(connection):
    result = dict(connection.execute("""
        SELECT
            COUNT(*) AS message_count, MIN(timestamp_ms) AS first_ms, MAX(timestamp_ms) AS last_ms,
            (SELECT COUNT(*) FROM voice_notes v JOIN visible_messages m ON m.id = v.message_id
             WHERE v.local_name IS NOT NULL) AS audio_count
        FROM visible_messages
    """).fetchone())
    rare = set(rare_senders(connection))
    labels = sender_labels()
    result['senders'] = [
        {'value': row['name'], 'label': labels.get(row['name'], row['name'])}
        for row in connection.execute('SELECT name FROM senders WHERE name != ? ORDER BY name COLLATE NOCASE',
                                      (HIDDEN_SENDER,))
        if row['name'] not in rare
    ]
    if rare:
        result['senders'].append({'value': OTHER_SENDER, 'label': 'Other'})
    result['days'] = available_days(connection, result['first_ms'])
    return result


def pack_reactions(raw, labels):
    return [
        # Older archives contain counts only. Reimport to recover the names.
        [emoji, group if isinstance(group, int) else [labels.get(actor, actor) for actor in group]]
        for emoji, group in json.loads(raw)
    ]


def has_media_index(connection, table):
    return connection.execute(
        "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?", (table,),
    ).fetchone() is not None


def pack_messages(connection, rows):
    if not rows:
        return []
    ids = [row['id'] for row in rows]
    labels = sender_labels()
    placeholders = ','.join('?' for _ in ids)
    voices = {}
    for note in connection.execute(
        f'SELECT * FROM voice_notes WHERE message_id IN ({placeholders}) ORDER BY id', ids,
    ):
        voices.setdefault(note['message_id'], []).append({
            'id': note['id'], 'playable': note['local_name'] is not None,
        })
    media = {'photos': {}, 'videos': {}}
    for table, by_message in media.items():
        if has_media_index(connection, table):
            for item in connection.execute(
                f'SELECT * FROM {table} WHERE message_id IN ({placeholders}) ORDER BY id', ids,
            ):
                by_message.setdefault(item['message_id'], []).append({
                    'id': item['id'], 'available': item['local_name'] is not None,
                })
    return [
        {
            'id': row['id'], 'timestamp_ms': row['timestamp_ms'],
            'sender': labels.get(row['sender'], row['sender']),
            'body': row['body'], 'attachments': json.loads(row['attachments']),
            'reactions': pack_reactions(row['reactions'], labels), 'voice_notes': voices.get(row['id'], []),
            **{table: by_message.get(row['id'], []) for table, by_message in media.items()},
        }
        for row in rows
    ]


def day_start(value):
    midnight_utc = datetime.combine(value, time.min, CALGARY).astimezone(UTC)
    return (midnight_utc - EPOCH) // timedelta(milliseconds=1)


def available_days(connection, timestamp_ms):
    days = []
    while timestamp_ms is not None:
        day = (EPOCH + timedelta(milliseconds=timestamp_ms)).astimezone(CALGARY).date()
        days.append(day.isoformat())
        # Use the time index to jump straight to the first message on the next active day.
        row = connection.execute("""
            SELECT timestamp_ms FROM visible_messages WHERE timestamp_ms >= ?
            ORDER BY timestamp_ms LIMIT 1
        """, (day_start(day + timedelta(days=1)),)).fetchone()
        timestamp_ms = row['timestamp_ms'] if row else None
    return days


def date_filter_ranges(connection, year, month, day_of_month):
    if year and not month and not day_of_month:
        return [(day_start(date(year, 1, 1)), day_start(date(year + 1, 1, 1)))]
    if year:
        years = (year,)
    else:
        first, last = connection.execute('SELECT MIN(timestamp_ms), MAX(timestamp_ms) FROM messages').fetchone()
        if first is None:
            return []
        start_year, end_year = (
            (EPOCH + timedelta(milliseconds=stamp)).astimezone(CALGARY).year for stamp in (first, last)
        )
        years = range(start_year, end_year + 1)
    ranges = []
    for selected_year in years:
        for selected_month in ((month,) if month else range(1, 13)):
            length = monthrange(selected_year, selected_month)[1]
            if day_of_month and day_of_month > length:
                continue
            start = date(selected_year, selected_month, day_of_month or 1)
            end = start + timedelta(days=1 if day_of_month else length)
            ranges.append((day_start(start), day_start(end)))
    return ranges


def list_messages(connection, query='', sender='', first=None, last=None, before=None, after=None, day=None,
                  *, year=None, month=None, day_of_month=None, sort='newest'):
    filters, params = ['1'], []
    source = 'visible_messages AS m'
    if query:
        tokens = TOKENS.findall(query)
        if tokens:
            phrase = (
                '"' + ' '.join(tokens) + '"' if query.startswith('"') and query.endswith('"')
                else ' AND '.join(f'"{token}"*' for token in tokens)
            )
            source += ' JOIN message_search ON message_search.rowid = m.id'
            filters.append('message_search MATCH ?')
            params.append(phrase)
        else:
            filters.append('(instr(m.body, ?) > 0 OR instr(m.sender, ?) > 0)')
            params.extend([query, query])
    if sender == OTHER_SENDER:
        rare = rare_senders(connection)
        filters.append(f"m.sender IN ({','.join('?' for _ in rare)})")
        params.extend(rare)
    elif sender:
        filters.append('m.sender = ?')
        params.append(sender)
    if first:
        filters.append('m.timestamp_ms >= ?')
        params.append(day_start(first))
    if last:
        filters.append('m.timestamp_ms < ?')
        params.append(day_start(last + timedelta(days=1)))
    if year or month or day_of_month:
        ranges = date_filter_ranges(connection, year, month, day_of_month)
        filters.append('(' + ' OR '.join('(m.timestamp_ms >= ? AND m.timestamp_ms < ?)' for _ in ranges) + ')'
                       if ranges else '0')
        for start, end in ranges:
            params.extend((start, end))
    cursor = before if before is not None else after
    if cursor is not None:
        row = connection.execute('SELECT timestamp_ms FROM messages WHERE id = ?', (cursor,)).fetchone()
        if row is None:
            raise LookupError('Message cursor not found.')
        comparison = '<' if before is not None else '>'
        filters.append(f'(m.timestamp_ms, m.id) {comparison} (?, ?)')
        params.extend([row['timestamp_ms'], cursor])
    from_start = day is not None and cursor is None
    where = ' WHERE ' + ' AND '.join(filters)
    start = ' AND m.timestamp_ms >= ?' if from_start else ''
    start_params = (day_start(day),) if from_start else ()
    ascending = after is not None or (cursor is None and (from_start or sort == 'oldest'))
    direction = 'ASC' if ascending else 'DESC'
    rows = connection.execute(
        f'SELECT m.* FROM {source}{where}{start} ORDER BY m.timestamp_ms {direction}, m.id {direction} LIMIT ?',
        (*params, *start_params, PAGE_SIZE + 1),
    ).fetchall()
    more = len(rows) > PAGE_SIZE
    rows = rows[:PAGE_SIZE]
    if not ascending:
        rows.reverse()
    has_older = more if not ascending else after is not None
    if from_start and rows:
        has_older = connection.execute(
            f'SELECT 1 FROM {source}{where} AND m.timestamp_ms < ? LIMIT 1',
            (*params, start_params[0]),
        ).fetchone() is not None
    return {
        'messages': pack_messages(connection, rows),
        'has_older': bool(rows) and has_older,
        'has_newer': bool(rows) and (more if ascending else before is not None),
    }


def message_context(connection, message_id):
    anchor = connection.execute('SELECT * FROM visible_messages WHERE id = ?', (message_id,)).fetchone()
    if anchor is None:
        raise LookupError('Message not found.')
    older = connection.execute("""
        SELECT * FROM visible_messages WHERE (timestamp_ms, id) < (?, ?)
        ORDER BY timestamp_ms DESC, id DESC LIMIT 26
    """, (anchor['timestamp_ms'], anchor['id'])).fetchall()
    newer = connection.execute("""
        SELECT * FROM visible_messages WHERE (timestamp_ms, id) > (?, ?)
        ORDER BY timestamp_ms ASC, id ASC LIMIT 26
    """, (anchor['timestamp_ms'], anchor['id'])).fetchall()
    return {
        'messages': pack_messages(connection, [*reversed(older[:25]), anchor, *newer[:25]]),
        'has_older': len(older) > 25, 'has_newer': len(newer) > 25,
    }


def random_voice_notes(connection, excluding, limit=6):
    rows = connection.execute("""
        SELECT v.id, v.message_id, m.timestamp_ms, m.sender
        FROM voice_notes v JOIN messages m ON m.id = v.message_id
        WHERE v.local_name IS NOT NULL AND m.sender != ?
        ORDER BY v.id IN (SELECT value FROM json_each(?)), random() LIMIT ?
    """, (HIDDEN_SENDER, json.dumps(excluding), limit))
    labels = sender_labels()
    return [dict(row, sender=labels.get(row['sender'], row['sender'])) for row in rows]


def random_visual_media(connection, table, excluding, limit):
    if not has_media_index(connection, table):
        return []
    rows = connection.execute(f"""
        SELECT p.id, p.message_id, m.timestamp_ms, m.sender
        FROM {table} p JOIN visible_messages m ON m.id = p.message_id
        WHERE p.local_name IS NOT NULL
        ORDER BY p.id IN (SELECT value FROM json_each(?)), random() LIMIT ?
    """, (json.dumps(excluding), limit))
    labels = sender_labels()
    return [dict(row, sender=labels.get(row['sender'], row['sender'])) for row in rows]


if __name__ == '__main__':
    print(json.dumps(import_archive()))
