import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VIDEO_ADDON, videoCredits } from '../../lib/billing/plans'
import { parseLookupKey, videoLookupKey } from '../../lib/stripe'

test('crédits vidéo proportionnels à la durée', () => {
  assert.equal(videoCredits(5), 5 * VIDEO_ADDON.creditsPerSecond)
  assert.equal(videoCredits(10), 250)
  assert.equal(videoCredits(4.2), 125)
  assert.equal(videoCredits(-3), 0)
})

test('lookup key de l’option vidéo', () => {
  assert.equal(videoLookupKey('month'), 'fp_video_month')
  assert.deepEqual(parseLookupKey('fp_video_year'), { type: 'video', interval: 'year' })
  assert.equal(parseLookupKey('fp_video_week'), null)
})

test('option vidéo réservée aux offres payantes', () => {
  assert.ok(!VIDEO_ADDON.eligiblePlans.includes('free'))
  assert.ok(VIDEO_ADDON.eligiblePlans.includes('starter'))
})
