import { expect, test } from '@playwright/test'

test('shows the starting address fallback when location is denied', async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (
      _success: PositionCallback,
      error?: PositionErrorCallback,
    ) => {
      error?.({
        code: 1,
        message: 'User denied Geolocation',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      })
    }
  })

  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'Plan a trip' })).toBeVisible()
  await expect(page.getByText('Location is off')).toBeVisible()
  await expect(page.getByLabel('Starting address')).toBeVisible()
  await expect(page.getByLabel('City or town')).toBeVisible()
  await expect(page.getByLabel('Province or region')).toBeVisible()
  await expect(page.locator('#starting-address')).toBeVisible()
  await expect(page.locator('.trip-map')).toBeVisible()
  await expect(page.getByText('Mapbox public token is missing.')).toBeVisible()
})
