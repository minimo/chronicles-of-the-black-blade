import { expect, type Page } from '@playwright/test'

/** 序文の残りをすべて出し、旅に出る。マウスの位置を変えないよう、キーで進める */
export async function skipPrologue (page: Page): Promise<void> {
  const next = page.getByTestId('prologue-next')
  await expect(next).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(next).toHaveText('旅に出る')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('prologue')).toBeHidden()
}
