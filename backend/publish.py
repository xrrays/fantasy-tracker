"""Publish only dashboard data. Run from the project root with python -m backend.publish."""
import argparse
import base64
import gzip
import json
import time
import subprocess
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
FIELDS = """league teams matchups players draft transactions daily daily_by_week pickups
pickups_loaded transactions_complete roster_owners rosters_loaded roster_profiles credited
trade_production drake_editions jordog_editions records recent recent_pool stat_labels
players_loaded managers_loaded updated_at""".split()


def encode(snapshot):
    data = snapshot.get('data') or {}
    if (snapshot.get('running') or snapshot.get('error') or 'paused' in snapshot.get('message','').lower()
            or len(data.get('teams', [])) != 16 or not data.get('players') or not data.get('updated_at')
            or not data.get('matchups') or not data.get('transactions_complete')):
        raise ValueError('Incomplete snapshot. Previous publication retained.')
    clean = {key: data[key] for key in FIELDS if key in data}
    def check(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if any(word in key.lower() for word in ('secret','password','oauth','token','chat','email','api_key')):
                    raise ValueError('Unexpected private field')
                check(child)
        elif isinstance(value, list):
            for item in value:
                check(item)
    check(clean)
    raw = json.dumps(clean, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()
    return base64.b64encode(gzip.compress(raw, mtime=0)).decode()


def dashboard(refresh):
    api = 'http://127.0.0.1:8001/api/v1/'
    session = requests.Session()
    session.trust_env = False
    def call(path='dashboard'):
        response = session.request('GET' if path == 'dashboard' else 'POST', api + path,
                                   timeout=30, headers={'X-Ray-Local':'1'}, allow_redirects=False)
        response.raise_for_status()
        return response.json()
    try:
        state = call()
    except requests.ConnectionError:
        from .cache import DashboardCache
        from .service import DashboardService
        from .yahoo_client import YahooClient
        from .keys import LEAGUE_ID
        cache = DashboardCache(ROOT / 'data/dashboard.sqlite3')
        service = DashboardService(YahooClient(store=cache), store=cache, league_key=LEAGUE_ID)
        if refresh:
            service.start()
            while service.running:
                time.sleep(3)
        return service.snapshot()
    if refresh and not state['running']:
        state = call('refresh')
    while state['running']:
        time.sleep(10)
        state = call()
    return state


def publisher_secret():
    # DPAPI ciphertext is bound to this Windows account.
    return subprocess.check_output([
        r'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
        r"$env:PSModulePath = $PSHOME + '\Modules'; $s = ConvertTo-SecureString (Get-Content data/publish.key -Raw); "
        "[System.Net.NetworkCredential]::new('', $s).Password"
    ], cwd=ROOT, text=True, creationflags=subprocess.CREATE_NO_WINDOW).strip()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--refresh', action='store_true')
    parser.add_argument('--upload', action='store_true')
    args = parser.parse_args()
    state = dashboard(args.refresh)
    body = encode(state)
    print('Snapshot', state['data']['updated_at'], len(body), 'bytes')
    if args.upload:
        config = dict(line.split('=',1) for line in (ROOT / 'frontend/.env.hosted.local').read_text().splitlines() if '=' in line)
        url = config['VITE_SUPABASE_URL']
        if url != 'https://xubfzwlwlatiysgjjqwx.supabase.co':
            raise ValueError('Unexpected destination')
        response = requests.post(url + '/rest/v1/rpc/publish_snapshot',
            headers={'apikey': config['VITE_SUPABASE_KEY']},
            json={'secret': publisher_secret(), 'body': body},
            timeout=40, allow_redirects=False)
        if response.status_code not in (200,204):
            raise RuntimeError(f'Upload rejected ({response.status_code})')
        print('Published')


if __name__ == '__main__':
    main()
