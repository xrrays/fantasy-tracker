"""Local archive metrics and a separate, writable bookmark store."""

from collections import Counter
from contextlib import closing
from datetime import timedelta
from functools import lru_cache
from heapq import heappush, heappushpop
import json
import sqlite3

from . import group_chat as chat


BOOKMARKS = chat.DATA / 'group_chat_bookmarks.sqlite3'
MIN_LEADERBOARD_MESSAGES = 100


def local_day(timestamp):
    return (chat.EPOCH + timedelta(milliseconds=timestamp)).astimezone(chat.CALGARY).date().isoformat()


def archive_bounds(first, last):
    floor = chat.day_start(first) if first else 0
    ceiling = chat.day_start(last + timedelta(days=1)) if last else 2**63 - 1
    return floor, ceiling


def archive_version():
    info = chat.DATABASE.stat()
    return info.st_mtime_ns, info.st_size


@lru_cache(maxsize=1)
def daily_counts(version):
    with chat.read_archive() as db:
        db.create_function('chat_day', 1, local_day, deterministic=True)
        rows = db.execute("""
            SELECT chat_day(timestamp_ms) AS day, sender, COUNT(*) AS count
            FROM visible_messages GROUP BY day, sender ORDER BY day, sender
        """)
        return tuple(tuple(row) for row in rows)


def activity(first, last, people):
    labels = chat.sender_labels()
    totals = {}
    for day, sender, count in daily_counts(archive_version()):
        if (first and day < first.isoformat()) or (last and day > last.isoformat()):
            continue
        if people and sender not in people:
            continue
        key = (day, sender if people else '')
        totals[key] = totals.get(key, 0) + count
    return [[day, labels.get(sender, sender) or 'Everyone', count] for (day, sender), count in totals.items()]


def term_activity(db, query, first, last):
    floor, ceiling = archive_bounds(first, last)
    tokens = chat.TOKENS.findall(query)
    source = 'visible_messages m'
    if tokens:
        source += ' JOIN message_search ON message_search.rowid = m.id'
        match = 'message_search MATCH ?'
        term = 'body : "' + ' '.join(tokens) + '"'
    else:
        match = 'instr(m.body, ?) > 0'
        term = query
    db.create_function('chat_day', 1, local_day, deterministic=True)
    return [list(row) for row in db.execute(f"""
        SELECT chat_day(m.timestamp_ms) AS day, COUNT(*)
        FROM {source} WHERE {match} AND m.timestamp_ms >= ? AND m.timestamp_ms < ?
        GROUP BY day ORDER BY day
    """, (term, floor, ceiling))]


@lru_cache(maxsize=1)
def reaction_statistics(version):
    with chat.read_archive() as db:
        leaders, received, given, reactions = [], Counter(), Counter(), Counter()
        for row in db.execute("""
            SELECT id, timestamp_ms, sender, reactions FROM visible_messages
            WHERE reactions != '[]'
        """):
            groups = json.loads(row['reactions'])
            count = 0
            for emoji, group in groups:
                if isinstance(group, int):
                    size = group
                else:
                    actors = [actor for actor in group if actor != chat.HIDDEN_SENDER]
                    given.update(actor for actor in actors if actor)
                    size = len(actors)
                if size:
                    symbol = emoji.replace('\ufe0f', '').replace('\ufe0e', '')
                    reactions['❤️' if symbol in {'❤', '🤍'} else emoji] += size
                    count += size
            if not count:
                continue
            received[row['sender']] += count
            entry = (count, -row['timestamp_ms'], -row['id'])
            if len(leaders) < 7:
                heappush(leaders, entry)
            else:
                heappushpop(leaders, entry)
        return reactions, given, received, sorted(leaders, reverse=True)


def statistics(db):
    version = archive_version()
    day_counts, month_counts, year_counts, senders = Counter(), Counter(), Counter(), Counter()
    sender_days = Counter()
    for day, sender, count in daily_counts(version):
        day_counts[day] += count
        month_counts[day[:7]] += count
        year_counts[day[:4]] += count
        senders[sender] += count
        sender_days[sender] += 1
    reactions, given, received, leaders = reaction_statistics(version)
    labels = chat.sender_labels()
    eligible = {sender for sender, count in senders.items() if count >= MIN_LEADERBOARD_MESSAGES}
    messages_per_day = {sender: senders[sender] / sender_days[sender] for sender in eligible}
    reactions_per_message = {sender: received[sender] / senders[sender] for sender in eligible}
    reaction_balance = received.copy()
    reaction_balance.subtract(given)

    def ranked(values):
        rows = [(labels.get(sender, sender), values.get(sender, 0)) for sender in eligible]
        return sorted(rows, key=lambda row: (-row[1], row[0].casefold(), row[0]))

    most_reacted = []
    rows = [
        db.execute('SELECT * FROM messages WHERE id = ?', (-negative_id,)).fetchone()
        for _, _, negative_id in leaders
    ]
    for (count, _, _), message in zip(leaders, chat.pack_messages(db, rows), strict=True):
        media = list(message['attachments'])
        for table, label in (('photos', 'Photo'), ('videos', 'Video')):
            if message[table] and not any(item['available'] for item in message[table]):
                media = [f'{label} Unavailable' if item == label else item for item in media]
        if message['voice_notes']:
            playable = any(note['playable'] for note in message['voice_notes'])
            media.append('Voice Note' if playable else 'Voice Note Unavailable')
        most_reacted.append({
            'id': message['id'], 'day': local_day(message['timestamp_ms']),
            'sender': message['sender'], 'excerpt': message['body'].strip()[:180],
            'count': count, 'media': media,
        })
    return {
        'messages': sum(day_counts.values()), 'active_days': len(day_counts), 'participants': len(senders),
        **{
            table: db.execute(f"""
                SELECT COUNT(*) FROM {table} p JOIN visible_messages m ON m.id = p.message_id
                WHERE p.local_name IS NOT NULL
            """).fetchone()[0] if chat.has_media_index(db, table) else None
            for table in ('photos', 'videos')
        },
        'voice_notes': db.execute("""
            SELECT COUNT(*) FROM voice_notes v JOIN messages m ON m.id = v.message_id WHERE m.sender != ?
        """, (chat.HIDDEN_SENDER,)).fetchone()[0],
        'busiest_day': next(iter(day_counts.most_common(1)), None),
        'busiest_month': next(iter(month_counts.most_common(1)), None),
        'busiest_year': next(iter(year_counts.most_common(1)), None),
        'reactions': [(emoji, count) for emoji, count in reactions.most_common() if count >= 10],
        'reaction_count': sum(reactions.values()),
        'leaderboard_min_messages': MIN_LEADERBOARD_MESSAGES,
        'most_reacted': most_reacted,
        'top_senders': ranked(senders),
        'top_givers': ranked(given),
        'top_receivers': ranked(received),
        'messages_per_active_day': ranked(messages_per_day),
        'reactions_per_message': ranked(reactions_per_message),
        'reaction_balance': ranked(reaction_balance),
    }


def list_bookmarks():
    if not BOOKMARKS.is_file():
        return []
    with closing(sqlite3.connect(f'{BOOKMARKS.as_uri()}?mode=ro', uri=True)) as db:
        db.row_factory = sqlite3.Row
        if not db.execute("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'bookmarks'").fetchone():
            return []
        return [dict(row) for row in db.execute('SELECT * FROM bookmarks ORDER BY id DESC')]


def save_bookmark(archive, title, summary, first_day, last_day, message_id, bookmark_id=None):
    if message_id is not None:
        row = archive.execute("""
            SELECT id, timestamp_ms FROM visible_messages WHERE id = ?
        """, (message_id,)).fetchone()
        if row is None:
            raise LookupError('Message not found.')
        event_day = local_day(row['timestamp_ms'])
        first = first_day.isoformat() if first_day else event_day
        last = last_day.isoformat() if last_day else event_day
        if not first <= event_day <= last:
            raise ValueError('The selected message is outside the bookmark dates.')
    else:
        floor, ceiling = archive_bounds(first_day, last_day)
        row = archive.execute("""
            SELECT id, timestamp_ms FROM visible_messages WHERE timestamp_ms >= ? AND timestamp_ms < ?
            ORDER BY timestamp_ms, id LIMIT 1
        """, (floor, ceiling)).fetchone()
        if row is None:
            raise LookupError('No messages in that date range.')
        message_id = row['id']
        first, last = first_day.isoformat(), last_day.isoformat()
        event_day = local_day(row['timestamp_ms'])

    with closing(sqlite3.connect(BOOKMARKS)) as db, db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS bookmarks (
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL,
                first_day TEXT NOT NULL, last_day TEXT NOT NULL, message_id INTEGER NOT NULL,
                event_day TEXT NOT NULL
            )
        """)
        values = (title, summary, first, last, message_id, event_day)
        if bookmark_id is None:
            bookmark_id = db.execute("""
                INSERT INTO bookmarks (title, summary, first_day, last_day, message_id, event_day)
                VALUES (?, ?, ?, ?, ?, ?)
            """, values).lastrowid
        elif not db.execute("""
            UPDATE bookmarks SET title=?, summary=?, first_day=?, last_day=?, message_id=?, event_day=?
            WHERE id=?
        """, (*values, bookmark_id)).rowcount:
            raise LookupError('Bookmark not found.')
        return {
            'id': bookmark_id, 'title': title, 'summary': summary, 'first_day': first,
            'last_day': last, 'message_id': message_id, 'event_day': event_day,
        }


def delete_bookmark(bookmark_id):
    if not BOOKMARKS.is_file():
        return False
    with closing(sqlite3.connect(BOOKMARKS)) as db, db:
        return bool(db.execute('DELETE FROM bookmarks WHERE id = ?', (bookmark_id,)).rowcount)
