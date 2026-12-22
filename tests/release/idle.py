"""Measure room reads from two visible, idle clients, excluding initial joins."""
import os
from playwright.sync_api import sync_playwright
base = 'http://127.0.0.1:4187'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    pages = [browser.new_page(extra_http_headers={'x-test-user':str(i)}) for i in range(2)]
    reads, streams = [0,0], [0,0]
    def count(req, i):
        if req.url.endswith('/api/v1-game') and req.post_data_json['cmd']=='get':
            reads[i]+=1
        if req.url.endswith('/api/room-events'):
            streams[i]+=1
    room = pages[0].request.post(base+'/api/v1-game',data=dict(cmd='create',room=None,payload=dict(mode='mixed',title='Idle'))).json()['data']['id']
    for i,p in enumerate(pages):
        p.on('request',lambda req,i=i:count(req,i))
        p.goto(base+'/?room='+room)
        p.locator('.v1-invite').wait_for()
    pages[0].get_by_role('button',name='Lancer la partie').click()
    for p in pages:
        p.locator('.v1-track-form').wait_for()
        assert p.evaluate('!document.hidden')
    pages[0].wait_for_timeout(2500)
    reads[:]=[0,0]
    pages[0].wait_for_timeout(60000)
    print('60s idle: reads per player',reads,'streams since join',streams,flush=True)
    assert all(1<=n<=2 for n in reads) and streams==[1,1]
    browser.close()
