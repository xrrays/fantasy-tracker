"""Local routes for the group chat archive, voice notes and bookmarks."""

from contextlib import contextmanager
from datetime import date
from pathlib import Path
import sqlite3
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, StringConstraints

from . import group_chat
from . import group_chat_insights as insights


def require_local_browser(request: Request):
    # Allow the same-origin dashboard and local clients without browser fetch metadata.
    if request.headers.get('sec-fetch-site') in {'cross-site', 'same-site'}:
        raise HTTPException(403, 'Open the local dashboard to browse the archive.')


router = APIRouter(prefix='/api/v1/group-chat', dependencies=[Depends(require_local_browser)])


def validate_range(first, last):
    if (first and last and first > last) or date.max in (first, last):
        raise HTTPException(422, 'Choose a valid date range.')


class BookmarkInput(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    first_day: date | None = None
    last_day: date | None = None
    message_id: int | None = None


@contextmanager
def archive():
    if not group_chat.DATABASE.is_file():
        raise HTTPException(404, 'The group chat archive has not been imported.')
    try:
        with group_chat.read_archive() as connection:
            yield connection
    except LookupError as error:
        raise HTTPException(404, str(error)) from error
    except sqlite3.Error as error:
        raise HTTPException(503, 'The group chat archive is unavailable.') from error


@router.get('')
def summary():
    with archive() as connection:
        return group_chat.describe(connection)


@router.get('/messages')
def messages(
    q: Annotated[str, Query(max_length=160)] = '',
    sender: Annotated[str, Query(max_length=200)] = '',
    first: date | None = None,
    last: date | None = None,
    before: int | None = None,
    after: int | None = None,
    day: date | None = None,
    year: Annotated[int | None, Query(ge=1, le=9998)] = None,
    month: Annotated[int | None, Query(ge=1, le=12)] = None,
    day_of_month: Annotated[int | None, Query(ge=1, le=31)] = None,
    sort: Literal['newest', 'oldest'] = 'newest',
):
    if (first and last and first > last) or date.max in (first, last, day):
        raise HTTPException(422, 'Choose a valid date range.')
    if before is not None and after is not None:
        raise HTTPException(422, 'Choose one page direction.')
    with archive() as connection:
        return group_chat.list_messages(connection, q.strip(), sender, first, last, before, after, day,
                                        year=year, month=month, day_of_month=day_of_month, sort=sort)


@router.get('/messages/{message_id}/context')
def context(message_id: int):
    with archive() as connection:
        return group_chat.message_context(connection, message_id)


@router.get('/activity')
def activity(first: date | None = None, last: date | None = None,
             people: Annotated[list[str] | None, Query(max_length=8)] = None):
    validate_range(first, last)
    with archive():
        return insights.activity(first, last, set(people or []))


@router.get('/term-activity')
def term_activity(q: Annotated[str, Query(min_length=1, max_length=160)],
                  first: date | None = None, last: date | None = None):
    validate_range(first, last)
    if not q.strip():
        raise HTTPException(422, 'Enter a term to search.')
    with archive() as connection:
        return insights.term_activity(connection, q.strip(), first, last)


@router.get('/statistics')
def statistics():
    with archive() as connection:
        return insights.statistics(connection)


@router.get('/term-comparison')
def term_comparison(terms: Annotated[list[str], Query(min_length=1, max_length=4)],
                    first: date | None = None, last: date | None = None):
    validate_range(first, last)
    if any(not term.strip() or len(term) > 160 for term in terms):
        raise HTTPException(422, 'Enter up to four terms of 160 characters each.')
    with archive() as connection:
        return [
            [day, term, count] for term in terms
            for day, count in insights.term_activity(connection, term.strip(), first, last)
        ]


@router.get('/bookmarks')
def bookmarks():
    return insights.list_bookmarks()


@router.post('/bookmarks', status_code=201)
def add_bookmark(payload: BookmarkInput):
    return write_bookmark(payload)


@router.post('/bookmarks/{bookmark_id}/edit')
def edit_bookmark(bookmark_id: int, payload: BookmarkInput):
    return write_bookmark(payload, bookmark_id)


def write_bookmark(payload, bookmark_id=None):
    validate_range(payload.first_day, payload.last_day)
    if bool(payload.first_day) != bool(payload.last_day) or (
        payload.message_id is None and payload.first_day is None
    ):
        raise HTTPException(422, 'Choose a message or enter both bookmark dates.')
    with archive() as connection:
        try:
            return insights.save_bookmark(connection, payload.title, payload.summary, payload.first_day,
                                          payload.last_day, payload.message_id, bookmark_id)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error


@router.post('/bookmarks/{bookmark_id}/delete')
def delete_bookmark(bookmark_id: int):
    if not insights.delete_bookmark(bookmark_id):
        raise HTTPException(404, 'Bookmark not found.')
    return {'id': bookmark_id}


@router.get('/random-photos')
def random_photos(
    exclude: Annotated[list[int] | None, Query(max_length=group_chat.MAX_PHOTO_BATCH)] = None,
    limit: Annotated[int, Query(ge=1, le=group_chat.MAX_PHOTO_BATCH)] = 2,
):
    with archive() as connection:
        return group_chat.random_visual_media(connection, 'photos', exclude or [], limit)


@router.get('/random-videos')
def random_videos(
    exclude: Annotated[list[int] | None, Query(max_length=group_chat.MAX_VIDEO_BATCH)] = None,
    limit: Annotated[int, Query(ge=1, le=group_chat.MAX_VIDEO_BATCH)] = 9,
):
    with archive() as connection:
        return group_chat.random_visual_media(connection, 'videos', exclude or [], limit)


@router.get('/voice-notes')
def voice_notes(
    exclude: Annotated[list[int] | None, Query(max_length=group_chat.MAX_VOICE_BATCH)] = None,
    limit: Annotated[int, Query(ge=1, le=group_chat.MAX_VOICE_BATCH)] = 6,
):
    with archive() as connection:
        return group_chat.random_voice_notes(connection, exclude or [], limit)


@router.get('/voice-notes/{note_id}/audio')
def voice_audio(note_id: int):
    with archive() as connection:
        note = connection.execute("""
            SELECT v.local_name FROM voice_notes v JOIN messages m ON m.id = v.message_id
            WHERE v.id = ? AND m.sender != ?
        """, (note_id, group_chat.HIDDEN_SENDER)).fetchone()
    if note is None or not note['local_name']:
        raise HTTPException(404, 'This voice note is unavailable.')
    root = (group_chat.SOURCE / 'audio').resolve()
    path = (root / Path(note['local_name']).name).resolve()
    if path.parent != root or path.suffix.lower() not in group_chat.AUDIO_TYPES or not path.is_file():
        raise HTTPException(404, 'This voice note is unavailable.')
    # The Instagram export uses .aac and .mp4 for audio in an MP4 container.
    with path.open('rb') as media:
        is_mp4 = media.read(8)[4:8] == b'ftyp'
    media_type = 'audio/mp4' if is_mp4 else 'audio/aac'
    return FileResponse(path, media_type=media_type, headers={'Cross-Origin-Resource-Policy': 'same-origin'})


def image_media_type(signature):
    if signature.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg'
    if signature.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png'
    if signature.startswith((b'GIF87a', b'GIF89a')):
        return 'image/gif'
    if signature[:4] == b'RIFF' and signature[8:12] == b'WEBP':
        return 'image/webp'
    return None


@router.get('/photos/{photo_id}')
def photo_file(photo_id: int):
    return visual_file('photos', photo_id, 'photo', image_media_type)


@router.get('/videos/{video_id}')
def video_file(video_id: int):
    return visual_file('videos', video_id, 'video', mp4_media_type)


def mp4_media_type(signature):
    return 'video/mp4' if signature[4:8] == b'ftyp' else None


def visual_file(table, media_id, label, identify):
    unavailable = f'This {label} is unavailable.'
    with archive() as connection:
        if not group_chat.has_media_index(connection, table):
            raise HTTPException(404, unavailable)
        item = connection.execute(f"""
            SELECT p.local_name FROM {table} p JOIN messages m ON m.id = p.message_id
            WHERE p.id = ? AND m.sender != ?
        """, (media_id, group_chat.HIDDEN_SENDER)).fetchone()
    if item is None or not item['local_name']:
        raise HTTPException(404, unavailable)
    root = (group_chat.SOURCE / table).resolve()
    path = (root / Path(item['local_name']).name).resolve()
    if path.parent != root:
        raise HTTPException(404, unavailable)
    try:
        with path.open('rb') as media:
            media_type = identify(media.read(16))
    except OSError as error:
        raise HTTPException(404, unavailable) from error
    if not media_type:
        raise HTTPException(415, f'This {label} format is unsupported.')
    return FileResponse(path, media_type=media_type, headers={
        'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
    })
