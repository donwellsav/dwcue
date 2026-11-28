#!/usr/bin/env python3
"""Collect pinned, unmodified OFL fonts into project-local staging for review.

Does not install fonts into the operating system or the application. Keep the
upstream copyright/license and metadata alongside each binary. Installation
into public assets is a separate, reviewed step.
"""
import hashlib
import json
from pathlib import Path
import re
import urllib.parse
import urllib.request

REVISION = '06bfe0d62a98375cb09c942fa18e68bd32cff057'
FAMILIES = (
    'inter', 'roboto', 'notosans', 'notoserif', 'notosansmono',
    'robotocondensed', 'oswald', 'barlowcondensed', 'bebasneue', 'anton',
    'abrilfatface', 'playfairdisplay', 'lora', 'merriweather', 'sourceserif4',
    'dmserifdisplay', 'spacegrotesk', 'montserrat', 'poppins', 'nunitosans',
    'atkinsonhyperlegible', 'jetbrainsmono', 'ibmplexmono', 'firacode',
    'orbitron', 'oxanium', 'caveat', 'dancingscript', 'notosansarabic',
    'notosansdevanagari',
)
ROOT = Path(__file__).resolve().parent.parent
STAGING = ROOT / '.scratch' / 'card-fonts' / REVISION
BASE = f'https://raw.githubusercontent.com/google/fonts/{REVISION}/ofl'


def fetch(family, filename):
    if not re.fullmatch(r'[A-Za-z0-9_.,\[\]-]+', filename):
        raise ValueError('Unsafe upstream filename')
    url = f'{BASE}/{family}/{urllib.parse.quote(filename, safe="")}'
    req = urllib.request.Request(url, headers={'User-Agent': 'DonWellsCue-font-provenance'})
    with urllib.request.urlopen(req, timeout=30) as response:
        data = response.read(20 * 1024 * 1024 + 1)
    if len(data) > 20 * 1024 * 1024:
        raise ValueError('Font source exceeds reviewed size budget')
    return data, url


def digest(data):
    return hashlib.sha256(data).hexdigest()


def field(block, key):
    match = re.search(r'^\s*' + re.escape(key) + r': "([^"\r\n]*)"', block, re.M)
    if not match:
        raise ValueError(f'Missing metadata field {key}')
    return match.group(1)


def main():
    STAGING.mkdir(parents=True, exist_ok=True)
    manifest = {'source': 'google/fonts', 'revision': REVISION, 'families': []}
    failures = []
    for family in FAMILIES:
        try:
            metadata, metadata_url = fetch(family, 'METADATA.pb')
            license_data, license_url = fetch(family, 'OFL.txt')
            meta = metadata.decode('utf-8')
            license_text = license_data.decode('utf-8')
            if field(meta, 'license') != 'OFL' or 'SIL OPEN FONT LICENSE' not in license_text.upper():
                raise ValueError('Manual license review needed')
            blocks = re.findall(r'^fonts \{(.*?)^\}', meta, re.M | re.S)
            normal = [b for b in blocks if field(b, 'style') == 'normal']
            variable = [b for b in normal if '[' in field(b, 'filename')]
            regular = [b for b in normal if re.search(r'^\s*weight: 400$', b, re.M)]
            selected = (variable or regular or normal)[:1]
            if not selected:
                raise ValueError('No normal face found')
            italic = [b for b in blocks if field(b, 'style') == 'italic']
            italic_variable = [b for b in italic if '[' in field(b, 'filename')]
            italic_regular = [b for b in italic if re.search(r'^\s*weight: 400$', b, re.M)]
            selected += (italic_variable or italic_regular)[:1]
            directory = STAGING / family
            directory.mkdir(exist_ok=True)
            (directory / 'OFL.txt').write_bytes(license_data)
            (directory / 'METADATA.pb').write_bytes(metadata)
            axes = {}
            for block in re.findall(r'^axes \{(.*?)^\}', meta, re.M | re.S):
                axes[field(block, 'tag')] = [float(re.search(r'min_value: ([\d.-]+)', block)[1]),
                                           float(re.search(r'max_value: ([\d.-]+)', block)[1])]
            faces = []
            for block in selected:
                filename = field(block, 'filename')
                if not filename.endswith('.ttf'):
                    raise ValueError('Unexpected font container')
                binary, url = fetch(family, filename)
                if binary[:4] not in (b'\x00\x01\x00\x00', b'OTTO'):
                    raise ValueError('Not an OpenType font')
                (directory / filename).write_bytes(binary)
                faces.append({'filename': filename, 'style': field(block, 'style'),
                              'weight': axes.get('wght', [400, 400]) if '[' in filename else [400, 400],
                              'sha256': digest(binary), 'bytes': len(binary), 'url': url})
            manifest['families'].append({'id': family, 'family': field(meta, 'name'),
                'version': REVISION, 'category': field(meta, 'category'),
                'subsets': re.findall(r'^subsets: "([^"]+)"', meta, re.M),
                'axes': axes, 'faces': faces, 'license': 'OFL-1.1',
                'licenseSha256': digest(license_data), 'licenseUrl': license_url,
                'metadataSha256': digest(metadata), 'metadataUrl': metadata_url,
                'reservedNameLines': [line for line in license_text.splitlines()[:20] if 'reserved' in line.lower()]})
            print(f'{family}: {sum(f["bytes"] for f in faces)} bytes, {len(faces)} face(s)', flush=True)
        except Exception as error:
            failures.append({'family': family, 'error': str(error)})
            print(f'{family}: {error}', flush=True)
    manifest['failures'] = failures
    (STAGING / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(f'Collected {len(manifest["families"])}/{len(FAMILIES)} families at {STAGING.relative_to(ROOT)}')
    if failures:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
