import { test, expect } from '@playwright/test';
import { getMidiMockScript } from './fixtures/midi-mock';

test.describe('KeySutra Web E2E Suite', () => {
  test('injects Web MIDI mock and loads homepage', async ({ page }) => {
    await page.addInitScript(getMidiMockScript());
    // Verify script injection
    await page.goto('/');
    const mockExists = await page.evaluate(() => typeof (window as any).__mockMIDIAccess !== 'undefined');
    expect(mockExists).toBe(true);
    await expect(page).toHaveTitle(/KeySutra|Shera Sounds|Instrumento/i);
  });
});
