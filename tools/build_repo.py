#!/usr/bin/env python3
# builds the jinsb source: source/ -> repo/ (repo.json, packages/*.json, icons/)
import base64, hashlib, json, os, re, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'source')
OUT = os.path.join(ROOT, 'repo')
KINDS = {'switch', 'slider', 'text', 'choice', 'note'}
INDEX = ('id', 'name', 'version', 'author', 'description', 'section', 'only', 'app')


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def die(msg):
    sys.exit('build_repo: ' + msg)


src = load(os.path.join(SRC, 'source.json'))
if not isinstance(src.get('name'), str) or not src['name']:
    die('source.json needs "name"')

os.makedirs(os.path.join(OUT, 'packages'), exist_ok=True)
os.makedirs(os.path.join(OUT, 'icons'), exist_ok=True)
repo = {'name': src['name'], 'description': src.get('description', ''), 'packages': []}

icon = os.path.join(SRC, src.get('icon', 'icon.png'))
if os.path.isfile(icon):
    shutil.copyfile(icon, os.path.join(OUT, 'icon.png'))
    repo['icon'] = 'icon.png'

tweaks = os.path.join(SRC, 'tweaks')
seen = set()
for name in sorted(os.listdir(tweaks)) if os.path.isdir(tweaks) else []:
    d = os.path.join(tweaks, name)
    pkg = os.path.join(d, 'package.json')
    if not os.path.isfile(pkg):
        continue
    p = load(pkg)
    for k in ('id', 'name', 'version'):
        if not isinstance(p.get(k), str) or not p[k]:
            die(f'{name}: package.json needs "{k}"')
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,99}', p['id']):
        die(f'{name}: "id" may hold letters, digits, ".", "-", "_"')
    if p['id'] in seen:
        die(f'{name}: the id {p["id"]} is used twice')
    seen.add(p['id'])
    if p.get('only') not in (None, 'duo', 'bar'):
        die(f'{name}: "only" is "duo" or "bar"')
    for pref in p.get('prefs', []):
        if pref.get('kind') not in KINDS:
            die(f'{name}: a setting needs "kind"')
    js = os.path.join(d, 'tweak.js')
    if not os.path.isfile(js):
        die(f'{name}: no tweak.js')

    body = {k: p[k] for k in INDEX if k in p}
    body['prefs'] = p.get('prefs', [])
    with open(js, encoding='utf-8') as f:
        body['script'] = f.read()
    token = '/* TILCAYO_ASSETS */ {}'
    if p['id'] == 'com.vityaig1.tilcayo':
        if body['script'].count(token) != 1:
            die(f'{name}: expected one sprite placeholder')
        art = {}
        for key in ('walk-0', 'walk-1', 'walk-2', 'corners', 'sleep', 'sleep-z'):
            with open(os.path.join(d, key + '.png'), 'rb') as f:
                png = f.read(16385)
            if not png.startswith(b'\x89PNG\r\n\x1a\n') or len(png) > 16384:
                die(f'{name}: {key}.png must be a PNG of at most 16 KiB')
            art[key] = base64.b64encode(png).decode('ascii')
        body['script'] = body['script'].replace(token, json.dumps(art, separators=(',', ':')))
    if p['id'] == 'com.vityaig1.welcomelabel':
        slot = '/* WELCOME_ART */ {}'
        if body['script'].count(slot) != 1:
            die(f'{name}: expected one badge placeholder')
        with open(os.path.join(d, 'badge.png'), 'rb') as f:
            badge = f.read(24577)
        if not badge.startswith(b'\x89PNG\r\n\x1a\n') or len(badge) > 24576:
            die(f'{name}: badge.png must be a PNG of at most 24 KiB')
        body['script'] = body['script'].replace(slot, json.dumps({'badge': base64.b64encode(badge).decode('ascii')}, separators=(',', ':')))
    data = json.dumps(body, ensure_ascii=False, indent=1).encode('utf-8')
    rel = f'packages/{p["id"]}-{p["version"]}.json'
    with open(os.path.join(OUT, rel), 'wb') as f:
        f.write(data)

    entry = {k: p[k] for k in INDEX if k in p}
    entry['file'] = rel
    entry['sha256'] = hashlib.sha256(data).hexdigest()
    ticon = os.path.join(d, 'icon.png')
    if os.path.isfile(ticon):
        shutil.copyfile(ticon, os.path.join(OUT, 'icons', p['id'] + '.png'))
        entry['icon'] = f'icons/{p["id"]}.png'
    repo['packages'].append(entry)

if not repo['packages']:
    die('no tweak found in source/tweaks')

with open(os.path.join(OUT, 'repo.json'), 'w', encoding='utf-8') as f:
    json.dump(repo, f, ensure_ascii=False, indent=1)
print(f'repo/repo.json: {len(repo["packages"])} tweak(s)')
