import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

if (!process.env.GOO_HEADLESS_WAYLAND) throw Error('Run inside with-headless-wayland.sh')
const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    headless: false,
    args: ['--ozone-platform=wayland', '--disable-accelerated-2d-canvas']
})
try {
    const page = await browser.newPage({ viewport: {width: 1440, height: 900} })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const base = process.argv[2] || 'http://127.0.0.1:8754/'
    const ready = async () => {
        await page.waitForFunction(() => /^(Compiled|Updated|Check)/.test(document.querySelector('output').textContent))
        assert.equal(await page.locator('pre').textContent(), '')
    }
    await page.goto(new URL('playground/', base).href)
    let reference
    for (const language of ['csharp', 'fsharp', 'gsharp', 'visual-basic', 'powershell']) {
        if (language !== 'csharp') await page.getByLabel('Language').selectOption(language)
        await ready()
        const ps = language === 'powershell'
        const view = page.locator(ps ? '#native' : 'canvas')
        const before = await view.screenshot()
        reference ??= before
        if (!ps) assert(before.equals(reference), language + ' initial render')
        const width = (await view.boundingBox()).width
        await view.click({position: {x: 80, y: ps ? Math.round(width * 85 / 600) : 85}})
        if (ps) await ready()
        assert(!before.equals(await view.screenshot()), language + ' click')
        await page.locator('#reset').click()
        await ready()
        assert(before.equals(await view.screenshot()), language + ' reset')
        console.log(language, 'passed')
    }
    await page.goto(new URL('api/', base).href)
    const sidebar = page.getByRole('navigation', {name: 'Docs'})
    const search = sidebar.getByRole('searchbox')
    const position = await search.boundingBox()
    await search.fill('platform')
    await sidebar.getByRole('link', {name: 'TrayStatus', exact: true}).scrollIntoViewIfNeeded()
    assert.deepEqual(await search.boundingBox(), position, 'search stays fixed above results')
    await search.fill('Rebuild')
    await sidebar.getByRole('link', {name: 'Cell', exact: true}).click()
    assert.equal(await page.locator('h1').textContent(), 'Goo.Cell')
    assert(await sidebar.getByRole('link', {name: 'Cell', exact: true}).isVisible())
    await sidebar.getByRole('link', {name: 'Classes', exact: true}).click()
    await page.getByRole('main').getByRole('link', {name: 'Button', exact: true}).click()
    await page.getByPlaceholder('Filter members').fill('OnClick')
    await page.getByRole('complementary').getByRole('link', {name: 'OnClick', exact: true}).click()
    assert.equal(await page.locator('h1').textContent(), 'Goo.Element')
    assert.equal(new URL(page.url()).hash, '#OnClick')
    assert.deepEqual(errors, [])
} finally {
    await browser.close()
}
