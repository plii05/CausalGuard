"""Run with python tests/browser_e2e.py [--screenshots] after installing Playwright."""
import argparse
import csv
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from math import isclose
import os
from pathlib import Path
import threading

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'web'


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def download(page, selector):
    with page.expect_download() as event:
        page.locator(selector).click()
    return json.loads(event.value.path().read_text(encoding='utf-8'))


def capture(page, name, last):
    bounds = page.locator(last).bounding_box()
    page.screenshot(path=ROOT / 'docs' / 'images' / (name + '.png'),
                    clip=dict(x=0, y=0, width=1280, height=int(bounds['y'] + bounds['height'] + 15)))


def examples(page, url, screenshots):
    page.goto(url)
    expect(page.locator('#rec')).not_to_be_empty()
    for language in ('zh', 'en'):
        if language == 'en':
            page.locator('#lang').click()
        if screenshots:
            capture(page, 'workspace-' + language, '.metrics')
    page.locator('#scene').select_option(index=1)
    expect(page.locator('#headline')).to_contain_text('allocation')
    page.locator('a[href="cookie-cats.html"]').click()
    expect(page.locator('#outcome')).to_contain_text('19.02%')
    for language in ('en', 'zh'):
        if language == 'zh':
            page.locator('#lang').click()
        if screenshots:
            capture(page, 'cookie-cats-' + language, '.grid .card:first-child')
    page.locator('[data-day="1"]').click()
    expect(page.locator('#outcome')).to_contain_text('44.82%')
    page.locator('#volume').fill('20000')
    expect(page.locator('#projection')).to_contain_text('118')
    report = download(page, '#saveReport')
    assert report == json.loads((WEB / 'cookie-cats.json').read_text())
    assert report == json.loads(page.locator('#json').text_content())


def upload(page, url):
    page.goto(url + 'import.html')
    page.locator('#file').set_input_files(WEB / 'example.csv')
    page.locator('#y').select_option(label='refund')
    page.locator('#run').click()
    expect(page.locator('#err')).to_be_empty()
    expect(page.locator('#result')).to_contain_text('refund')
    report = download(page, '#export')
    with (WEB / 'example.csv').open() as stream:
        rows = list(csv.DictReader(stream))
    means = []
    for arm in ('0', '1'):
        values = [int(r['refund']) for r in rows if r['treatment'] == arm]
        means.append(sum(values)/len(values))
    assert report['fields']['y'] == report['metric'] == 'refund'
    assert report['n'] == len(rows)
    assert isclose(report['effects']['raw']['effect'], means[1] - means[0])
    expect(page.locator('.next-step')).to_have_text(report['next_step'])
    expect(page.locator('#result details').filter(has_text='整体效应').first).to_contain_text(
        format(report['effects']['raw']['effect'], '.5g'))
    page.locator('#y').select_option(label='retained')
    expect(page.locator('#export')).to_have_count(0)
    page.locator('#run').click()
    assert download(page, '#export')['metric'] == 'retained'
    page.goto(url + 'import.html?demo=ctr')
    page.locator('[data-look="1000"]').click()
    assert download(page, '#export')['n'] == 1000


def check_imbalance(page, url):
    rows = ['user_id,treatment,prior_active,tier,retained']
    for arm in (0, 1):
        for i in range(500):
            tier = 'VIP' if i < (400 if arm else 100) else 'basic'
            rows.append(f'{arm*500+i},{arm},{i%5},{tier},{int(i%10 < 3+2*arm)}')
    for path in ('import.html', 'offline.html'):
        page.goto(url + path)
        page.locator('#file').set_input_files(dict(
            name='imbalance.csv', mimeType='text/csv', buffer='\n'.join(rows).encode()))
        page.locator('#run').click()
        expect(page.locator('#result')).to_contain_text('tier=VIP')
        report = download(page, '#export')
        assert report['recommendation'] == report['business']['status'] == 'review'
        assert sum(row['flagged'] for row in report['balance']) == 2
        assert not report['baseline']['flagged'] and not report['strata']['reversal']


def reliability(page, url):
    page.goto(url + 'reliability.html')
    page.locator('[data-n="24000"]').click()
    expect(page.locator('#segments')).to_contain_text('200 / 200')
    data = json.loads((WEB / 'segment-benchmark.json').read_text())
    for case, methods in data['cases'].items():
        page.locator('#scenario').select_option(case)
        for i, method in enumerate(('tier', 'linear', 't', 'x')):
            row = page.locator('#comparison tbody tr').nth(i)
            event = methods[method]['any_negative']
            expect(row).to_contain_text(f"{event['hits']} / {event['trials']}")
    page.set_viewport_size(dict(width=390, height=844))
    page.locator('#lang').click()
    expect(page.locator('#scenario')).to_have_value('null')
    expect(page.locator('#comparison')).to_contain_text('False alarm')
    assert page.locator('#comparison .scroll').evaluate('e => e.scrollWidth <= e.clientWidth')
    assert download(page, 'a[download="segment-benchmark.json"]') == data


def run(screenshots):
    handler = partial(Handler, directory=str(WEB))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as api:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}/'
        browser = api.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        try:
            page = browser.new_page(viewport=dict(width=1280, height=1200), color_scheme='light')
            page.set_default_timeout(8000)
            errors = []
            page.on('pageerror', lambda err: errors.append(str(err)))
            examples(page, url, screenshots)
            upload(page, url)
            check_imbalance(page, url)
            reliability(page, url)
            assert not errors, errors
        finally:
            browser.close()
            server.shutdown()
    print('Chromium smoke tests passed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--screenshots', action='store_true')
    run(parser.parse_args().screenshots)
