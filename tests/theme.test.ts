import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { contrast, hexToOklch, oklchToHex, palette, PRESETS, themeStyle, type Theme } from '@/lib/theme';
import { setup, teardown, type Ctx } from './helpers';
import { setMyTheme } from '@/lib/services/users';
import { setStoreTheme, getStore } from '@/lib/services/store';
import { actorFromToken, createSession } from '@/lib/auth';

const IVORY = '#faf8f5';

function checkReadable(t: Theme) {
  const p = palette(t);
  const label = JSON.stringify(t);
  expect(contrast('#ffffff', p.primary['800']), `white on button ${label}`).toBeGreaterThanOrEqual(4.5);
  expect(contrast('#ffffff', p.primary['700']), `white on hover ${label}`).toBeGreaterThanOrEqual(4.5);
  expect(contrast(p.primary['950'], IVORY), `heading on page ${label}`).toBeGreaterThanOrEqual(7);
  expect(contrast(p.primary['950'], p.accent['500']), `text on highlight button ${label}`).toBeGreaterThanOrEqual(4.5);
  expect(contrast(p.accent['700'], p.accent['100']), `badge text ${label}`).toBeGreaterThanOrEqual(4.5);
  expect(contrast('#ffffff', p.sidebar.from), `menu text ${label}`).toBeGreaterThanOrEqual(4.5);
}

describe('theme colours', () => {
  it('round-trips hex through OKLCH', () => {
    for (const h of ['#582d62', '#c39a3e', '#1f4e79', '#000000', '#ffffff']) expect(oklchToHex(hexToOklch(h))).toBe(h);
  });
  it('every preset keeps text readable', () => {
    for (const preset of PRESETS) checkReadable({ preset, textSize: 'normal' });
  });
  it('any custom colours keep text readable (even extreme picks)', () => {
    const picks = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ffffff', '#000000', '#ff69b4', '#00ffff', '#808080', '#ffa500'];
    for (const primary of picks) for (const accent of picks) {
      checkReadable({ preset: 'custom', primary, accent, sidebar: primary, textSize: 'normal' });
    }
  });
  it('default theme changes nothing; invalid input falls back safely', () => {
    expect(themeStyle({ preset: 'plum', textSize: 'normal' })).toEqual({});
    expect(themeStyle({ preset: 'plum', textSize: 'large' })).toEqual({ 'font-size': '112.5%' });
    expect(themeStyle({ preset: 'hacker', primary: 'red;}' })).toEqual({});
    expect(themeStyle(null)).toEqual({});
    expect(Object.keys(themeStyle({ preset: 'ocean' }))).toContain('--color-plum-800');
  });
});

describe('theme preferences', () => {
  let c: Ctx;
  beforeEach(async () => { c = await setup(); });
  afterEach(async () => { await teardown(c); });

  it('each user saves their own theme; it is loaded with their session', async () => {
    await setMyTheme(c.employee, { preset: 'forest', textSize: 'large' });
    const { token } = await createSession(c.employee.id);
    expect((await actorFromToken(token))!.theme).toEqual({ preset: 'forest', textSize: 'large' });
    const mamaToken = (await createSession(c.mama.id)).token;
    expect((await actorFromToken(mamaToken))!.theme).toBeNull();
    await setMyTheme(c.mama, { preset: 'custom', primary: '#123456', accent: '#abcdef', sidebar: '#222222' }); // read-only role may still style their own screen
    await setMyTheme(c.employee, null);
    expect((await actorFromToken(token))!.theme).toBeNull();
  });
  it('rejects malformed themes', async () => {
    await expect(setMyTheme(c.owner, { preset: 'custom', primary: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(setMyTheme(null, { preset: 'ocean' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
  it('only the owner sets the store default', async () => {
    await expect(setStoreTheme(c.mama, { preset: 'rose' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(setStoreTheme(c.employee, { preset: 'rose' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await setStoreTheme(c.owner, { preset: 'rose' });
    expect((await getStore()).theme).toEqual({ preset: 'rose', textSize: 'normal' });
  });
});
