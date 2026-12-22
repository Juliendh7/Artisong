"""Run alongside v16-browser.mjs using Python Playwright and Chromium."""
from playwright.sync_api import sync_playwright
import os
base='http://127.0.0.1:4187'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--disable-dev-shm-usage'])
    pages=[]
    errors=[]
    for i,w in enumerate([390,1280,360]):
        p=browser.new_page(viewport={'width':w,'height':844},extra_http_headers={'x-test-user':str(i)},reduced_motion='reduce')
        p.on('pageerror',lambda e: errors.append(str(e)))
        p.set_default_timeout(10000)
        pages.append(p)
    a,b,c=pages
    def click(p,name):
        p.get_by_role('button',name=name,exact=True).first.click()
    def wake(p):
        if os.getenv("TEST_REALTIME")=="1": return
        p.evaluate("window.dispatchEvent(new Event('focus'))")
    def rpc(cmd,payload):
        return a.request.post(base+'/api/v1-game',data=dict(cmd=cmd,room=None,payload=payload)).json()['data']
    try:
        for mode in ['mixed','classic','mystery']:
            room=rpc('create',dict(title='Friday Mix',mode=mode))
            for p in pages:
                p.goto(base+'/?room='+room['id'])
                p.locator('.v1-invite').wait_for()
            wake(a)
            click(a,'Lancer la partie')
            for p in pages:
                wake(p)
                p.locator('.v1-track-form').wait_for()
            for i,p in enumerate(pages):
                p.get_by_label('Titre',exact=True).fill('Morceau '+str(i))
                p.get_by_label('Artiste',exact=True).fill('Artiste '+str(i))
                if i==0:
                    p.reload()
                    assert p.get_by_label('Titre',exact=True).input_value()=='Morceau 0'
                    p.context.set_offline(True)
                    p.locator('#sync').wait_for()
                    p.context.set_offline(False)
                    p.locator('#sync').wait_for(state='hidden')
                click(p,'Proposer mon morceau')
                p.locator('.v1-own .v1-track').wait_for()
                if mode!='classic' and i<2: assert not p.locator('.v1-vote-card').count()
            for i,p in enumerate(pages):
                wake(p)
                cards=p.locator('.v1-vote-card')
                cards.nth(1).wait_for()
                if mode!='mystery': p.locator('.v1-handle').first.press('ArrowDown')
                if mode!='classic':
                    for j in range(2):
                        author=['Alice','Basile','Camille'][int(cards.nth(j).locator('strong').first.inner_text()[-1])]
                        cards.nth(j).get_by_role('button',name=author,exact=True).click()
                order=cards.evaluate_all('cs=>cs.map(c=>c.dataset.track)')
                if i==0:
                    p.reload()
                    cards.nth(1).wait_for()
                    assert cards.evaluate_all('cs=>cs.map(c=>c.dataset.track)')==order
                    if mode!='classic': assert p.locator('button[aria-pressed=true]').count()==2
                send='Enregistrer mon classement' if mode=='classic' else 'Enregistrer mon bulletin'
                click(p,send)
                if i<2:p.locator('.v1-check').wait_for()
                if i==0:
                    p.evaluate("Object.keys(sessionStorage).filter(k=>k.includes(':vote:')).forEach(k=>sessionStorage.removeItem(k))")
                    p.reload()
                    click(p,'‹ Modifier mon bulletin' if mode=='mystery' else '‹ Modifier mon classement')
                    cards.nth(1).wait_for()
                    assert cards.evaluate_all('cs=>cs.map(c=>c.dataset.track)')==order
                    if mode!='classic': assert p.locator('button[aria-pressed=true]').count()==2
                    click(p,send)
                    p.locator('.v1-check').wait_for()
            for p in pages:
                wake(p)
                p.locator('.v1-winner').wait_for()
                if os.getenv('ARTISONG_CAPTURE') and mode=='mixed':
                    p.screenshot(path=os.path.join(os.environ['ARTISONG_CAPTURE'],str(p.viewport_size['width'])+'.png'),full_page=True)
                assert p.locator('.v1-final .v1-result-row[data-rank]').count()==3
                for width in ([960,1100,1280] if p==b else [p.viewport_size['width']]):
                    p.set_viewport_size(dict(width=width,height=844))
                    assert p.evaluate('''() => {
                      const sidebar=document.querySelector('.v1-aside').getBoundingClientRect();
                      return !sidebar.width || [...document.querySelectorAll('.v1-result-card,.v1-winner')].every(e=>e.getBoundingClientRect().right<=sidebar.left);
                    }''')
                assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
                click(p,'‹ Retour à l’accueil')
                p.locator('.home-panel').wait_for()
                p.reload()
                p.locator('.home-panel').wait_for()
            assert not errors,errors
            print(mode,'OK')
    except Exception:
        print(errors)
        for p in pages: print(p.locator('body').inner_text()[:250].replace('\n',' '))
        raise
    finally:
        browser.close()
