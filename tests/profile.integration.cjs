/* Run with NODE_PATH pointing to a Playwright installation and PHP_BIN if needed. */
const {chromium, request} = require('playwright');
const {spawn, execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const php = process.env.PHP_BIN || 'C:/xampp/php/php.exe';
const database = `notecine_test_${crypto.randomBytes(6).toString('hex')}`;
const password = crypto.randomBytes(18).toString('hex');
const env = {...process.env, NOTECINE_DB_NAME: database, NOTECINE_TEST_PASSWORD: password};
const base = 'http://127.0.0.1:8787';
const output = path.join(root, 'artifacts/profile');
fs.mkdirSync(output, {recursive:true});
let server, browser;
const uploads = new Set();
const checks = [];
const ok = message => { checks.push(message); console.log('PASS', message); };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function api(client, action, fields = {}) {
    const response = await client.post(`${base}/api.php`, {form: {action, ...fields}});
    assert.equal(response.status(), 200);
    return response.json();
}
async function login(client, username) {
    const data = await api(client, 'login', {login: username, password});
    assert.equal(data.success, true, JSON.stringify(data));
    return data.user;
}
async function ready(page) { await page.locator('#profile-content-wrap').waitFor({state:'visible'}); await page.waitForFunction(() => document.querySelector('#profile-content-wrap').getAttribute('aria-busy') !== 'true'); }
async function loadVisibleImages(page) {
    await page.evaluate(async () => {
        const images=[...document.querySelectorAll('.profile-sections img')].filter(img=>img.getClientRects().length);
        // Expand lazy loading for full-page visual inspection only.
        images.forEach(img=>img.loading='eager');
        await Promise.all(images.map(img=>img.decode().catch(()=>{})));
    });
}
async function openProfile(page, username='perfil_teste') {
    const user = await login(page.request, username);
    await page.goto(`${base}/login.html`);
    await page.evaluate(user => localStorage.setItem('cineaura_user', JSON.stringify(user)), user);
    await page.goto(`${base}/perfil.html`); await ready(page);
}
async function assertNoOverflow(page) {
    const overflow = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        return [...document.querySelectorAll('.profile-shell *, .site-header *, .modal-overlay[style*="flex"] *')].filter(el => {
            const box = el.getBoundingClientRect();
            if (!box.width || !box.height || el.closest('[hidden]') || getComputedStyle(el).position === 'absolute') return false;
            return box.right > width + 1 || box.left < -1;
        }).map(el => `${el.tagName}.${el.className}#${el.id}`);
    });
    assert.deepEqual(overflow, [], `Overflow at ${page.viewportSize().width}px`);
    assert.equal(await page.locator('#stat-plan-name').evaluate(el => el.scrollWidth <= el.clientWidth), true);
}
(async () => {
    try {
        console.log('Fixture:', execFileSync(php, [path.join(__dirname, 'profile-fixture.php'), database], {env, encoding:'utf8'}).trim());
        server = spawn(php, ['-S', '127.0.0.1:8787', '-t', root, path.join(__dirname, 'profile-router.php')], {cwd:root, env, windowsHide:true, stdio:['ignore','pipe','pipe']});
        let serverLog=''; server.stderr.on('data', chunk => serverLog += chunk);
        for (let i=0; i<50; i++) { try { await fetch(`${base}/login.html`); break; } catch { await delay(100); } }
        browser = await chromium.launch({channel:'chrome', headless:true});
        const context = await browser.newContext({viewport:{width:1440,height:1100}, reducedMotion:'reduce'});
        const page = await context.newPage();
        const errors=[]; page.on('pageerror', error => errors.push(error.message));
        const consoleErrors=[]; page.on('console', message => { if(message.type()==='error') consoleErrors.push(message.text()); });
        await openProfile(page);
        const original = await api(page.request, 'get_profile_data');
        assert.equal(await page.locator('#movies-grid .profile-film').count(), original.top_movies.length);
        assert.equal(await page.locator('#characters-grid .profile-character').count(), original.top_characters.length);
        assert.equal(await page.locator('#movies-grid .profile-add').count(), 1);
        assert.equal(await page.locator('#stat-rating-avg').innerText(), '9.0');
        ok('Existing collections, sparse character slots, ratings and one add card');
        for (const width of [320,375,768,1024,1440,1920,2560]) {
            await page.setViewportSize({width,height:1100}); await assertNoOverflow(page);
        }
        ok('Responsive layouts at 320, 375, 768, 1024, 1440, 1920 and 2560 pixels');
        await page.setViewportSize({width:1440,height:1100});
        await loadVisibleImages(page);
        console.log('Image diagnostics:', await page.locator('#movies-grid img').evaluateAll(imgs=>imgs.map(i=>({src:i.src,complete:i.complete,width:i.naturalWidth}))));
        assert.ok(await page.locator('#movies-grid img').evaluateAll(imgs=>imgs.every(i=>i.complete&&i.naturalWidth>0)));
        ok('Poster images decoded and displayed');
        await page.screenshot({path:path.join(output,'desktop-dark.png'),fullPage:true});
        await page.locator('#theme-toggle').click();
        assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
        await page.reload(); await ready(page);
        assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
        await loadVisibleImages(page);
        await page.screenshot({path:path.join(output,'desktop-light.png'),fullPage:true});
        await page.locator('#theme-toggle').click();
        await page.setViewportSize({width:375,height:900});
        await page.screenshot({path:path.join(output,'mobile-dark.png'),fullPage:true});
        ok('Light/dark theme persistence and reduced motion');
        await page.setViewportSize({width:1440,height:1100});
        for (const tab of ['movies','characters','reviews','favorites','overview']) {
            await page.locator(`[data-tab="${tab}"]`).click();
            assert.equal(await page.locator('.profile-tabs .is-active').getAttribute('data-tab'),tab);
        }
        ok('Profile section navigation');
        await page.locator('.profile-button.primary').click();
        await page.locator('#edit-display-name').fill('Nome de exibição atualizado');
        await page.locator('#edit-username').fill('perfil_editado');
        await page.locator('#edit-bio').fill('Biografia atualizada na base isolada.');
        await page.locator('#btn-save-profile').click();
        await page.locator('#modal-profile').waitFor({state:'hidden'}); await ready(page);
        await page.reload(); await ready(page);
        assert.equal(await page.locator('#user-name').innerText(),'Nome de exibição atualizado');
        assert.equal(await page.locator('#user-handle').innerText(),'@perfil_editado');
        ok('Username, display name and biography survive reload');
        await page.locator('#btn-decor').click();
        await page.locator('[data-frame="blue"]').click();
        await page.locator('[data-effect="galaxy"]').click();
        await page.locator('#decor-banner-y').fill('25');
        await page.locator('#decor-banner-x').fill('70');
        await page.locator('#decor-banner-fit').selectOption('contain');
        await page.locator('#decor-background').selectOption('aurora');
        await page.locator('[data-accent="#06B6D4"]').click();
        assert.equal(await page.locator('#preview-live-banner').evaluate(el=>el.style.backgroundPosition),'70% 25%');
        await page.setViewportSize({width:375,height:900}); await assertNoOverflow(page);
        await page.locator('#btn-save-decor').click();
        await page.locator('#modal-decor').waitFor({state:'hidden'}); await ready(page);
        await page.reload(); await ready(page);
        let saved = await api(page.request,'get_profile_data');
        assert.equal(saved.user.banner_position_y,25); assert.equal(saved.user.banner_fit,'contain');
        assert.equal(saved.user.profile_background,'aurora'); assert.equal(saved.user.avatar_frame,'blue');
        assert.equal(saved.user.profile_effect,'galaxy'); assert.equal(saved.user.accent_color,'#06B6D4');
        await page.locator('#btn-decor').click(); await page.locator('[data-frame="gold"]').click(); await page.keyboard.press('Escape');
        saved = await api(page.request,'get_profile_data'); assert.equal(saved.user.avatar_frame,'blue');
        ok('Decoration preview, cancellation, position, framing, effects, accent and background persist');
        // Validate upload in both decoration and character editing through the real PHP API.
        const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6wXQAAAAASUVORK5CYII=','base64');
        await page.locator('#btn-decor').click();
        await page.locator('#decor-avatar-file').setInputFiles({name:'test-avatar.png',mimeType:'image/png',buffer:png});
        await page.locator('#decor-banner').setInputFiles({name:'test-banner.png',mimeType:'image/png',buffer:png});
        await page.locator('#btn-save-decor').click(); await page.locator('#modal-decor').waitFor({state:'hidden'}); await ready(page);
        saved=await api(page.request,'get_profile_data'); uploads.add(saved.user.avatar_url); uploads.add(saved.user.banner_url);
        assert.notEqual(saved.user.avatar_url, original.user.avatar_url);
        assert.notEqual(saved.user.banner_url, original.user.banner_url);
        await page.reload(); await ready(page);
        assert.ok((await page.locator('#user-avatar').getAttribute('style')).includes(saved.user.avatar_url));
        ok('Avatar and banner uploads in decoration modal save correctly');
        await page.locator('[data-tab="characters"]').click();
        await page.locator('#characters-grid .profile-add').click();
        await page.locator('#char-name').fill('Personagem de teste'); await page.locator('#char-reason').fill('Obra de teste');
        await page.locator('#char-image').setInputFiles({name:'test-char.png',mimeType:'image/png',buffer:png});
        await page.locator('#modal-character .btn-submit').click(); await page.locator('#modal-character').waitFor({state:'hidden'}); await ready(page);
        saved=await api(page.request,'get_profile_data');
        uploads.add(saved.top_characters.find(c=>c.character_name==='Personagem de teste').image_url);
        assert.equal(saved.top_characters.length, original.top_characters.length+1);
        await page.reload(); await ready(page);
        const char=page.locator('.profile-character').filter({hasText:'Personagem de teste'});
        await char.locator('button').click(); await page.locator('#char-name').fill('Personagem substituído');
        await page.locator('#modal-character .btn-submit').click(); await page.locator('#modal-character').waitFor({state:'hidden'}); await ready(page);
        await page.locator('.profile-character').filter({hasText:'Personagem substituído'}).locator('button').click();
        page.once('dialog', d=>d.accept()); await page.locator('#btn-delete-char').click(); await page.locator('#modal-character').waitFor({state:'hidden'}); await ready(page);
        assert.equal((await api(page.request,'get_profile_data')).top_characters.length,original.top_characters.length);
        ok('Add, edit, reload and remove characters without changing other slots');
        await page.locator('[data-tab="movies"]').click();
        const before=(await api(page.request,'get_profile_data')).top_movies.length;
        assert.equal((await api(page.request,'add_top_movie',{movie_id:'movie:9999901',title:'Filme de teste'})).success,true);
        await page.reload(); await ready(page);
        await page.locator('.profile-film').filter({hasText:'Filme de teste'}).locator('button').click();
        await page.waitForFunction(n=>document.querySelectorAll('#movies-grid .profile-film').length===n,before);
        assert.equal((await api(page.request,'get_profile_data')).top_movies.length,before);
        ok('Add and remove profile films; administrator remains unlimited');
        // Exercise the exact reusable catalog button twice: it must stay absolutely positioned.
        await page.setViewportSize({width:1440,height:1100});
        await page.evaluate(()=>{
            const card=createMovieCard({id:9999902,media_type:'movie',title:'Marcador de teste'});
            card.id='bookmark-test'; document.querySelector('.profile-shell').prepend(card);
        });
        const bookmark=page.locator('#bookmark-test [data-action="favorite"]');
        await bookmark.click(); await page.waitForFunction(()=>document.querySelector('#bookmark-test button[data-action="favorite"]').disabled===false);
        assert.equal(await bookmark.getAttribute('aria-pressed'),'true');
        assert.equal(await bookmark.evaluate(el=>getComputedStyle(el).position),'absolute');
        await bookmark.click(); await page.waitForFunction(()=>document.querySelector('#bookmark-test button[data-action="favorite"]').disabled===false);
        await delay(550);
        assert.equal(await bookmark.getAttribute('aria-pressed'),'false'); assert.equal(await bookmark.isVisible(),true);
        assert.equal(await bookmark.evaluate(el=>getComputedStyle(el).position),'absolute');
        assert.equal(await page.locator('.fa-heart, .movie-card__heart, .heart-removing').count(),0);
        ok('Bookmark toggles without disappearing, shifting position or restoring heart animation');
        await bookmark.click(); await page.waitForFunction(()=>document.querySelector('#bookmark-test button[data-action="favorite"]').disabled===false);
        await page.reload(); await ready(page); await page.locator('[data-tab="favorites"]').click();
        assert.equal(await page.locator('#profile-favorites-grid .profile-film').filter({hasText:'Marcador de teste'}).count(),1);
        await page.locator('#profile-favorites-grid .profile-film').filter({hasText:'Marcador de teste'}).locator('button').click();
        await page.waitForFunction(()=>!document.querySelector('#profile-favorites-grid').textContent.includes('Marcador de teste'));
        ok('Favorites persist after reload and can be removed from the profile tab');
        await api(page.request,'logout');
        await openProfile(page,'perfil_editado');
        saved=await api(page.request,'get_profile_data'); assert.equal(saved.user.banner_position_y,25);
        ok('Profile customization survives logout/login');
        for(let i=0;i<12;i++) assert.equal((await api(page.request,'add_top_movie',{movie_id:`movie:${97000+i}`,title:'Teste administrador'})).success,true);
        assert.ok((await api(page.request,'get_profile_data')).top_movies.length>10);
        await page.reload(); await ready(page);
        assert.equal(await page.locator('#movies-grid .profile-add').count(),1);
        ok('Administrator can exceed ten films and still sees the add action');
        const regular=await request.newContext(); await login(regular,'visitante_teste');
        assert.equal((await api(regular,'get_users')).success,false);
        assert.equal((await api(regular,'save_decor',{frame:'gold'})).success,false);
        for(let i=0;i<5;i++) assert.equal((await api(regular,'add_top_movie',{movie_id:`movie:${99000+i}`,title:'Teste limite'})).success,true);
        assert.equal((await api(regular,'add_top_movie',{movie_id:'movie:99900',title:'Excedente'})).success,false);
        assert.equal((await api(regular,'toggle_top_movie',{movie_id:'movie:99901',slot_position:6,title:'Excedente'})).success,false);
        for(let i=0;i<5;i++) {
            const response=await regular.post(`${base}/api.php`, {multipart:{action:'save_character',slot_position:String(i),name:'Teste personagem',work:'Teste plano',char_image:{name:'test-char.png',mimeType:'image/png',buffer:png}}});
            const result=await response.json(); assert.equal(result.success,true); uploads.add(result.image);
        }
        assert.equal((await api(regular,'save_character',{slot_position:5,name:'Excedente',work:'Teste plano'})).success,false);
        assert.equal((await api(regular,'save_character',{slot_position:0,name:'Editado no limite',work:'Teste plano'})).success,true);
        assert.equal((await api(regular,'delete_character',{slot_position:0})).success,true);
        ok('Character limits are enforced on the server while editing/removal remain available');
        for(const [username,limit] of [['premium_teste',10],['plus_teste',7]]) {
            const client=await request.newContext(); await login(client,username);
            for(let i=0;i<limit;i++) assert.equal((await api(client,'add_top_movie',{movie_id:`tv:${98000+i}`,title:'Teste plano'})).success,true);
            assert.equal((await api(client,'add_top_movie',{movie_id:'tv:98999',title:'Excedente'})).success,false);
            await client.dispose();
        }
        const publicPage=await context.newPage(); await openProfile(publicPage,'visitante_teste');
        assert.equal(await publicPage.locator('#admin-link').isVisible(),false);
        assert.equal(await publicPage.locator('#btn-decor').isVisible(),false);
        assert.equal(await publicPage.locator('#movies-grid .profile-add').count(),0);
        await publicPage.goto(`${base}/perfil.html?username=perfil_editado`); await ready(publicPage);
        assert.equal(await publicPage.locator('#profile-action-buttons').isVisible(),false);
        assert.equal(await publicPage.locator('.profile-film-remove, .character-edit, .profile-add').count(),0);
        ok('Server permissions, plan limits (5/7/10), public profile and owner-only management');
        const newAccount=await api(regular,'register',{username:'vazio_teste',email:'vazio@example.invalid',password});
        assert.equal(newAccount.success,true);
        await openProfile(publicPage,'vazio_teste');
        assert.equal(await publicPage.locator('#movies-grid .profile-empty').count(),1);
        assert.equal(await publicPage.locator('#characters-grid .profile-empty').count(),1);
        assert.equal(await publicPage.locator('.slot-card').count(),0);
        assert.equal(await publicPage.locator('#stat-rating-avg').innerText(),'—');
        ok('Registration, empty collections and missing rating state');
        await publicPage.route('**/api.php?action=get_profile_data&**', async route=>{
            await delay(1200); await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:false,message:'Falha simulada para verificar a recuperação.'})});
        });
        await publicPage.reload({waitUntil:'domcontentloaded'});
        assert.equal(await publicPage.locator('.profile-skeleton').isVisible(),true);
        await publicPage.locator('#profile-error-state').waitFor({state:'visible'});
        await publicPage.unroute('**/api.php?action=get_profile_data&**');
        await publicPage.locator('#profile-error-state button').click(); await ready(publicPage);
        ok('Loading skeleton, error state and successful retry');
        const guest=await request.newContext();
        assert.equal((await api(guest,'save_profile',{bio:'unauthorized'})).success,false);
        const guarded=await guest.get(`${base}/perfil.html`); assert.ok(guarded.url().endsWith('login.html'));
        ok('Login guard and unauthorized write rejection');
        assert.deepEqual(errors,[]); assert.deepEqual(consoleErrors,[]); ok('No browser JavaScript exceptions or console errors');
        // External resource errors are reported separately, never hidden.
        const summary={checks, javascriptErrors:errors, consoleErrors, screenshots:['desktop-dark.png','desktop-light.png','mobile-dark.png'], databaseIsolation:true};
        fs.writeFileSync(path.join(output,'test-results.json'),JSON.stringify(summary,null,2));
        fs.writeFileSync(path.join(output,'php-server.log'),serverLog);
        console.log(JSON.stringify(summary,null,2));
        await regular.dispose(); await guest.dispose();
    } finally {
        if(browser) await browser.close();
        if(server) { server.kill(); await delay(150); }
        execFileSync(php,[path.join(__dirname,'profile-fixture.php'),database,'cleanup'],{env});
        for(const relative of uploads) {
            if(/^uploads\/(avatar|char|banner)_[12]_[a-f0-9]{16}\.png$/.test(relative)) fs.rmSync(path.join(root,relative),{force:true});
        }
    }
})().catch(error=>{console.error(error);process.exitCode=1;});
