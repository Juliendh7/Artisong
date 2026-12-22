"""Run alongside v16-browser.mjs (TEST_REALTIME=1). Refusals, slow and lost network."""
import os
from playwright.sync_api import sync_playwright
base='http://127.0.0.1:4187'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    pages,errors=[],[]
    for i in range(3):
        p=browser.new_context(viewport=dict(width=390,height=844),extra_http_headers={'x-test-user':str(i)}).new_page()
        p.on('pageerror',lambda e:errors.append(str(e)));p.set_default_timeout(10000);pages.append(p)
    a,b,c=pages
    def rpc(p,cmd,room=None,**payload):
        return p.request.post(base+'/api/v1-game',data=dict(cmd=cmd,room=room,payload=payload)).json()['data']
    click=lambda p,name:p.get_by_role('button',name=name,exact=True).first.click()
    room=rpc(a,'create',title='Lent',mode='classic')['id']
    for p in (b,c):rpc(p,'join',room)
    rpc(a,'start',room,n=1)
    for i,p in enumerate(pages):rpc(p,'submit',room,n=1,title='T%d'%i,artist='X')
    a.goto(base+'/?room='+room);a.locator('.v1-vote-card').nth(1).wait_for()
    order="()=>[...document.querySelectorAll('.v1-vote-card')].map(c=>c.dataset.track)"
    a.locator('.v1-handle').first.press('ArrowDown');kept=a.evaluate(order)

    # Refused ballot: shown as pending, then the ranking comes back untouched with the reason.
    def refuse(route):
        if route.request.post_data_json['cmd']!='ballot':return route.continue_()
        a.wait_for_timeout(500);route.fulfill(status=400,json=dict(error='Un morceau a changé.'))
    a.route('**/api/v1-game',refuse)
    click(a,'Enregistrer mon classement')
    a.locator('.v1-sending').wait_for();assert a.get_by_text('en cours d’envoi').count()==1
    a.locator('.v1-vote-card').nth(1).wait_for()
    assert a.evaluate(order)==kept and 'Un morceau a changé' in a.locator('#error').inner_text()
    a.unroute('**/api/v1-game')

    # Slow answer: going home works at once, and the late answer does not pull the player back.
    held=[]
    def hold(route):
        if route.request.post_data_json['cmd']=='ballot':held.append(route)
        else:route.continue_()
    a.route('**/api/v1-game',hold)
    click(a,'Enregistrer mon classement');a.locator('.v1-sending').wait_for()
    a.get_by_role('button',name='Revenir à l’accueil').click()
    a.locator('.home-panel').wait_for();held[0].continue_();a.wait_for_timeout(800)
    assert a.locator('.home-panel').count()==1 and rpc(a,'get',room)['voted']==1
    a.unroute('**/api/v1-game')

    # Reopening shows the known state, then the saved ballot.
    click(a,'Reprendre');a.locator('.v1-check').wait_for()
    click(a,'‹ Modifier mon classement');a.locator('.v1-vote-card').nth(1).wait_for();assert a.evaluate(order)==kept
    click(a,'‹ Retour à l’accueil');a.locator('.v1-home-room').first.wait_for()

    # Relaunch without the API: last home screen, explicit message, working retry.
    a.route('**/api/**',lambda r:r.abort());a.reload()
    a.locator('.v1-home-room').first.wait_for();retry=a.locator('#error button');retry.wait_for()
    a.unroute('**/api/**');retry.click();a.wait_for_timeout(600)
    assert not a.locator('#error').inner_text()
    click(a,'Reprendre');a.locator('.v1-vote-card').nth(1).wait_for()

    # Images already shown are moved, not reloaded, when a friend's action redraws the room.
    a.evaluate("()=>{window.kept=document.querySelector('.v1-handle img')}")
    others=[t for t in rpc(b,'get',room)['tracks'] if not t.get('mine')]
    rpc(b,'ballot',room,n=1,ranking=[t['id'] for t in others],guesses={},versions={t['id']:t['revision'] for t in others})
    a.wait_for_timeout(700);assert a.evaluate('window.kept.isConnected')
    # Leaving removes the room from the home screen at once.
    a.on('dialog',lambda d:d.accept());click(a,'Fermer le salon');a.locator('.home-panel').wait_for()
    assert a.get_by_text('Lent',exact=True).count()==0
    # Another identity never sees the stored screen of the previous one for long.
    a.context.set_extra_http_headers({'x-test-user':'2'});a.reload()
    a.get_by_text('Bonjour Camille !').wait_for()
    assert not errors,errors
    print('V1.9 : refus, lenteur, coupure, reprise, images OK')
    browser.close()
